import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { AnalyzeOptions, DiffHunk, FileChangeStatus, FileContentPayload } from "./types.js";

export const extensions = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
export function source(file: string) {
  return extensions.includes(path.posix.extname(file));
}
function relevant(file: string) {
  if (/(^|\/)(node_modules|dist|build|\.git)(\/|$)|(^|\/)\.env/.test(file)) return false;
  return source(file) || /^(package|[tj]sconfig(?:\..+)?)\.json$/.test(path.posix.basename(file));
}
function validate(file: string) {
  if (
    !relevant(file) ||
    path.isAbsolute(file) ||
    file.includes("\\") ||
    file.split("/").some((part) => !part || part === "." || part === "..")
  )
    throw new Error("Invalid repository path");
}
const run = promisify(execFile);
const maxBuffer = 256 * 1024 * 1024;
async function git(cwd: string, ...args: string[]) {
  return (await run("git", args, { cwd, maxBuffer })).stdout;
}
export interface Change {
  status: FileChangeStatus;
  oldPath: string;
  hunks: DiffHunk[];
  patch: string | null;
}
function ranges(patch: string) {
  return Array.from(patch.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm), (m) => ({
    oldStart: Number(m[1]),
    oldLines: Number(m[2] ?? 1),
    newStart: Number(m[3]),
    newLines: Number(m[4] ?? 1),
  }));
}

// Raw NUL-separated paths and patches appear in the same order. Never parse quoted patch filenames.
function changesFromDiff(diff: string) {
  const changes = new Map<string, Change>();
  if (!diff) return changes;
  const boundary = diff.indexOf("\0\0");
  const raw = diff.slice(0, boundary).split("\0");
  const patches = diff.slice(boundary + 2).split(/^(?=diff --git )/m);
  for (let i = 0, p = 0; i < raw.length; p++) {
    const [before, after, , , code] = raw[i++]?.split(" ") ?? [];
    const oldPath = raw[i++] ?? "";
    const file = code?.startsWith("R") ? (raw[i++] ?? "") : oldPath;
    const patch = patches[p] ?? "";
    const had = before?.startsWith(":100") && relevant(oldPath);
    const has = after?.startsWith("100") && relevant(file);
    if (!had && !has) continue;
    const status = !had ? "added" : !has ? "deleted" : file !== oldPath ? "renamed" : "modified";
    changes.set(has ? file : oldPath, { oldPath, status, patch, hunks: ranges(patch) });
  }
  return changes;
}
async function comparison(options: AnalyzeOptions) {
  const root = await realpath(
    (await git(options.cwd, "rev-parse", "--show-toplevel")).replace(/\r?\n$/, ""),
  );
  const baseRef = options.baseRef ?? "HEAD";
  const base = (
    await git(root, "rev-parse", "--verify", "--end-of-options", `${baseRef}^{commit}`)
  ).trim();
  const staged = options.mode === "staged";
  const diff = await git(
    root,
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    "--unified=0",
    "--inter-hunk-context=0",
    "--find-renames",
    "--raw",
    "-z",
    "--patch",
    ...(staged ? ["--cached"] : []),
    base,
    "--",
    ...extensions.map((ext) => `*${ext}`),
    "*package.json",
    "*tsconfig*.json",
    "*jsconfig*.json",
    ...["node_modules", "dist", "build", ".env*"].map((dir) => `:(exclude,glob)**/${dir}/**`),
    ":(exclude,glob)**/.env*",
  );
  const changes = changesFromDiff(diff);
  if (!staged) {
    const records =
      // Do not refresh the index and trigger our own watch subscription.
      (
        await git(
          root,
          "--no-optional-locks",
          "status",
          "--porcelain=v1",
          "-z",
          "--untracked-files=all",
        )
      ).split("\0");
    for (let i = 0; i < records.length; i++) {
      const record = records[i] ?? "";
      if (/[RC]/.test(record.slice(0, 2))) i++;
      if (!record.startsWith("?? ")) continue;
      const file = record.slice(3);
      if (!relevant(file) || !(await lstat(path.join(root, file))).isFile()) continue;
      const existing = changes.get(file);
      changes.set(file, {
        oldPath: file,
        status: existing ? "modified" : "added",
        patch: null,
        hunks: [],
      });
    }
  }
  return { root, base, baseRef, staged, changes };
}
type Comparison = Awaited<ReturnType<typeof comparison>>;
async function current(ctx: Comparison, file: string) {
  validate(file);
  if (ctx.staged) return git(ctx.root, "show", `:${file}`);
  const absolute = path.join(ctx.root, file);
  if ((await realpath(absolute)) !== absolute) throw new Error("Refusing symlink outside snapshot");
  return readFile(absolute, "utf8");
}
async function addedPatch(root: string, file: string): Promise<string> {
  try {
    return await git(
      root,
      "diff",
      "--no-index",
      "--no-ext-diff",
      "--no-textconv",
      "--unified=0",
      "--no-color",
      "--",
      "/dev/null",
      file,
    );
  } catch (error) {
    // --no-index implies --exit-code: 1 means Git emitted a difference.
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === 1 &&
      "stdout" in error &&
      typeof error.stdout === "string"
    )
      return error.stdout;
    throw error;
  }
}
function binary(text: string | null | undefined, patch?: string | null) {
  return text?.includes("\0") || /^Binary files .* differ$/m.test(patch ?? "");
}
function lineCount(text: string) {
  return text ? text.split("\n").length - Number(text.endsWith("\n")) : 0;
}
export function reviewKey(
  root: string,
  mode: AnalyzeOptions["mode"],
  baseRef: string,
  file: string,
  change: Change | undefined,
  before: string | null,
  after: string | null,
) {
  return createHash("sha256")
    .update(
      JSON.stringify([root, mode, baseRef, file, change?.oldPath, change?.status, before, after]),
    )
    .digest("hex");
}
export async function getFileContent(
  options: AnalyzeOptions,
  filePath: string,
): Promise<FileContentPayload> {
  validate(filePath);
  const ctx = await comparison(options);
  const change = ctx.changes.get(filePath);
  const status = change?.status ?? "unchanged";
  const oldContent =
    status === "added"
      ? null
      : await git(ctx.root, "show", `${ctx.base}:${change?.oldPath ?? filePath}`);
  const newContent = status === "deleted" ? null : await current(ctx, filePath);
  if (binary(oldContent, change?.patch) || binary(newContent))
    throw new Error("Binary files cannot be reviewed as source.");
  const diff = change?.patch ?? (status === "added" ? await addedPatch(ctx.root, filePath) : null);
  return {
    filePath,
    status,
    oldContent,
    newContent,
    diff,
    reviewKey: reviewKey(
      ctx.root,
      options.mode,
      ctx.baseRef,
      filePath,
      change,
      oldContent,
      newContent,
    ),
  };
}

// Read the base in one process rather than spawning git show once per source file.
async function baseFiles({ root, base }: Comparison) {
  const entries = (await git(root, "ls-tree", "-rz", base)).split("\0").flatMap((record) => {
    const tab = record.indexOf("\t");
    const file = record.slice(tab + 1);
    if (!record.startsWith("100") || !relevant(file)) return [];
    validate(file);
    return [{ file, oid: record.slice(0, tab).split(" ")[2] }];
  });
  const files = new Map<string, string>();
  if (!entries.length) return files;
  const batch = run("git", ["cat-file", "--batch"], { cwd: root, encoding: "buffer", maxBuffer });
  batch.child.stdin?.end(`${entries.map((e) => e.oid).join("\n")}\n`);
  const { stdout } = await batch;
  let cursor = 0;
  for (const { file, oid } of entries) {
    const end = stdout.indexOf(10, cursor);
    const [id, type, size] = stdout.toString("ascii", cursor, end).split(" ");
    if (id !== oid || type !== "blob") throw new Error("Invalid Git blob");
    cursor = end + 1;
    files.set(file, stdout.toString("utf8", cursor, cursor + Number(size)));
    cursor += Number(size) + 1;
  }
  return files;
}
export async function snapshots(options: AnalyzeOptions) {
  const ctx = await comparison(options);
  const { changes } = ctx;
  if (![...changes.keys()].some(source))
    return { ...ctx, before: new Map<string, string>(), after: new Map<string, string>() };
  const before = await baseFiles(ctx);
  const after = new Map(before);
  for (const change of changes.values()) {
    if (change.status === "deleted" || change.status === "renamed") after.delete(change.oldPath);
  }
  for (const [file, change] of changes) {
    const text = change.status === "deleted" ? null : await current(ctx, file);
    // Exclude both sides: a binary-to-text change cannot produce a reviewable diff.
    if (binary(before.get(change.oldPath), change.patch) || binary(text)) {
      before.delete(change.oldPath);
      after.delete(file);
      changes.delete(file);
      continue;
    }
    if (text === null) continue;
    after.set(file, text);
    if (change.patch === null)
      change.hunks = [
        {
          oldStart: 1,
          oldLines: lineCount(before.get(file) ?? ""),
          newStart: 1,
          newLines: lineCount(text),
        },
      ];
  }
  // Unchanged binary blobs must not participate as importers either.
  for (const [file, text] of before) {
    if (!binary(text)) continue;
    before.delete(file);
    after.delete(file);
  }
  return { ...ctx, before, after };
}
