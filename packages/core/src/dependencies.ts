import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ResolverFactory } from "oxc-resolver";
import { extensions, source } from "./git.js";
import { parseSource } from "./parse.js";
import type { BlastRadiusEdge, ExportedSymbol } from "./types.js";

interface Dependencies {
  edges: BlastRadiusEdge[];
  symbols: Map<string, ExportedSymbol[]>;
  groups: Map<string, string>;
}
function packageName(text: string) {
  try {
    const name: unknown = JSON.parse(text)?.name;
    if (typeof name === "string" && /^(?:@[\w.-]+\/)?[\w-][\w.-]*$/.test(name)) return name;
  } catch {
    /* An incomplete manifest should not hide the other packages. */
  }
}

// Oxc resolves against a filesystem. Give each revision its own private layout so that
// unstaged configs, deleted files and installed external packages cannot leak into it.
function layout(root: string, files: Map<string, string>) {
  const packages = new Map<string, string>();
  const directories = new Set<string>();
  for (const [file, text] of files) {
    const dest = path.join(root, file);
    const dir = path.dirname(dest);
    if (!directories.has(dir)) {
      mkdirSync(dir, { recursive: true });
      directories.add(dir);
    }
    writeFileSync(dest, source(file) ? "" : text);
    if (path.posix.basename(file) === "package.json") {
      const name = packageName(text);
      if (name) packages.set(path.posix.dirname(file), name);
    }
  }
  const linked = new Set<string>();
  for (const [dir, name] of packages) {
    if (linked.has(name)) continue;
    const link = path.join(root, "node_modules", name);
    mkdirSync(path.dirname(link), { recursive: true });
    symlinkSync(path.join(root, dir), link, "junction");
    linked.add(name);
  }
  return packages;
}
function group(file: string, packages: Map<string, string>) {
  for (let dir = path.posix.dirname(file); dir !== "."; dir = path.posix.dirname(dir)) {
    const name = packages.get(dir);
    if (name) return name;
  }
  return file.includes("/") ? (file.split("/")[0] ?? "root") : (packages.get(".") ?? "root");
}
function dependencies(
  files: Map<string, string>,
  cache: Map<string, ReturnType<typeof parseSource>>,
): Dependencies {
  const root = mkdtempSync(path.join(tmpdir(), "diff-radius-"));
  try {
    const packages = layout(root, files);
    const options = {
      tsconfig: "auto" as const,
      extensions,
      mainFields: ["source", "module", "main"],
      extensionAlias: {
        ".js": [".ts", ".tsx", ".js", ".jsx"],
        ".mjs": [".mts", ".mjs"],
        ".cjs": [".cts", ".cjs"],
        ".jsx": [".tsx", ".jsx"],
      },
    };
    const esm = new ResolverFactory({
      ...options,
      conditionNames: ["source", "node", "import", "default"],
    });
    const cjs = esm.cloneWithOptions({
      ...options,
      conditionNames: ["source", "node", "require", "default"],
    });
    const edges: BlastRadiusEdge[] = [];
    const symbols = new Map<string, ExportedSymbol[]>();
    const groups = new Map<string, string>();
    for (const file of [...files.keys()].filter(source).sort()) {
      const text = files.get(file) ?? "";
      const parsed = cache.get(file) ?? parseSource(file, text);
      cache.set(file, parsed);
      symbols.set(file, parsed.symbols);
      groups.set(file, group(file, packages));
      for (const [index, { specifier, commonJS, ...ref }] of parsed.references.entries()) {
        const resolver = commonJS ? cjs : esm;
        const resolved = resolver.resolveFileSync(path.join(root, file), specifier).path;
        if (!resolved) continue;
        const target = path.relative(root, resolved).split(path.sep).join("/");
        if (!files.has(target) || !source(target)) continue;
        edges.push({ ...ref, id: `${file}:${index}`, source: file, target, isNewCycle: false });
      }
    }
    return { edges, symbols, groups };
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}
export function dependencyPair(before: Map<string, string>, after: Map<string, string>) {
  const cache = new Map<string, ReturnType<typeof parseSource>>();
  const base = dependencies(before, cache);
  for (const [file, text] of after) if (before.get(file) !== text) cache.delete(file);
  return { base, current: dependencies(after, cache) };
}
