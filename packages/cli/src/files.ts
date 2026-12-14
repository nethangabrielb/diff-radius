import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { type AnalyzeOptions, type BlastRadiusGraph, getFileContent } from "@diff-radius/core";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

// Git normally searches parent directories if a checkout disappears. Never
// let a long-running session follow that search into another repository.
export async function checkCheckout(root: string) {
  const marker = await lstat(path.join(root, ".git")).catch(() => null);
  if ((!marker?.isFile() && !marker?.isDirectory()) || (await realpath(root)) !== root)
    throw new HttpError(503, "Repository unavailable. Restore the checkout and retry.");
}

// Check each existing component, including dangling links. A missing suffix is
// valid for deletions or an index entry absent from the working tree.
async function contained(root: string, file: string) {
  if (
    /[\\:]/.test(file) ||
    Array.from(file).some((char) => char.charCodeAt(0) < 32) ||
    file
      .split("/")
      .some((part) => !part || part === "." || part === ".." || /^\.env|^\.git$/i.test(part))
  )
    throw new HttpError(400, "Invalid relative path.");
  let current = root;
  try {
    for (const part of file.split("/")) {
      current = path.join(current, part);
      const info = await lstat(current);
      if (info.isSymbolicLink() || (!info.isFile() && !info.isDirectory()))
        throw new HttpError(403, "Unsafe file path.");
    }
    if ((await realpath(current)) !== current) throw new HttpError(403, "Unsafe file path.");
    return (await lstat(current)).isFile() ? current : null;
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error.code === "ENOENT" || error.code === "ENOTDIR")
    )
      return null;
    throw error;
  }
}
export async function repositoryFile(
  params: URLSearchParams,
  graph: BlastRadiusGraph,
  options: AnalyzeOptions,
) {
  const file = params.get("path");
  const mode = params.get("mode");
  if (params.size !== 2 || !file || (mode !== "diff" && mode !== "full"))
    throw new HttpError(400, "Provide one path and mode=diff or mode=full.");
  if (!/\.(?:[cm]?[jt]s|[jt]sx)$/.test(file) || /(^|\/)(?:node_modules|dist|build)\//.test(file))
    throw new HttpError(400, "Expected a repository TS or JS source path.");
  await checkCheckout(graph.repoRoot);
  const current = await contained(graph.repoRoot, file);
  const node = graph.nodes.find((n) => n.filePath === file);
  if (!current && !node && options.mode !== "staged")
    throw new HttpError(404, "Source file not found.");
  try {
    // Both views use the same shared payload, including before/after and patch.
    return await getFileContent({ ...options, cwd: graph.repoRoot }, file);
  } catch {
    if (!node) throw new HttpError(404, "Source file not found.");
    throw new HttpError(503, "Unable to load this snapshot. Check the repository and retry.");
  }
}
const types = new Map(
  Object.entries({
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
  }),
);
export async function staticFile(root: string, pathname: string) {
  const file = pathname === "/" ? "index.html" : pathname.slice(1);
  const type = types.get(path.extname(file));
  const target = type ? await contained(root, file) : null;
  if (!type || !target) {
    if (file === "index.html")
      throw new HttpError(503, "Web build missing. Run pnpm build from the DiffRadius workspace.");
    throw new HttpError(404, "Asset not found.");
  }
  return { type, body: await readFile(target) };
}
