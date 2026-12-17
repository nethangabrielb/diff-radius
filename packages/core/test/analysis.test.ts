import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { expect, it, onTestFinished } from "vitest";
import {
  analyze,
  type BlastRadiusGraph,
  getFileContent,
  toMermaid,
  toRiskSummary,
} from "../src/index.js";

async function repository(fixture = "basic-graph", extra: Record<string, string> = {}) {
  const cwd = await mkdtemp(path.join(tmpdir(), "radius test "));
  onTestFinished(() => rm(cwd, { recursive: true, force: true }));
  await cp(path.resolve(import.meta.dirname, "../../../fixtures", fixture), cwd, {
    recursive: true,
  });
  const git = (...args: string[]) => promisify(execFile)("git", args, { cwd });
  async function put(file: string, text: string) {
    const dest = path.join(cwd, file);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, text);
  }
  const read = (file: string) => readFile(path.join(cwd, file), "utf8");
  await git("init", "-q");
  for (const [file, text] of Object.entries(extra)) await put(file, text);
  await git("add", ".");
  // Create synthetic history without committing anything in the project checkout.
  async function snapshot() {
    const tree = (await git("write-tree")).stdout.trim();
    const parent = (await git("rev-parse", "--verify", "HEAD").catch(() => null))?.stdout.trim();
    const id = await git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=test@example.invalid",
      "commit-tree",
      tree,
      ...(parent ? ["-p", parent] : []),
      "-m",
      "fixture",
    );
    await git("update-ref", "HEAD", id.stdout.trim());
  }
  await snapshot();
  return { cwd, git, read, put, snapshot, working: { cwd, mode: "working" as const } };
}
const leaf = "src/leaf.ts";

it("returns an empty review for clean, non-source and binary-only changes", async () => {
  const { working, put, git } = await repository();
  const empty = {
    reviewOrder: [],
    nodes: [],
    edges: [],
    cycles: [],
    nextHopImporterCount: 0,
    stats: { totalNodes: 0 },
  };
  expect(await analyze(working)).toMatchObject(empty);
  await put("notes.md", "docs");
  await put("image.js", "\0binary");
  expect(await analyze(working)).toMatchObject(empty);
  await git("add", "image.js");
  expect(await analyze({ ...working, mode: "staged" })).toMatchObject(empty);
});

it("keeps binary snapshots out of the viewer without hiding adjacent text edits", async () => {
  const { working, put } = await repository("basic-graph", { "old.js": "\0blob" });
  await put("old.js", "export const converted = true;");
  await put("next.ts", "export const next = 1;");
  expect((await analyze(working)).reviewOrder).toEqual(["next.ts"]);
  await expect(getFileContent(working, "old.js")).rejects.toThrow(/binary/i);
});

it("orders deleted dependencies before deleted callers", async () => {
  const { working, git } = await repository("basic-graph", {
    "a.ts": "import './z';",
    "z.ts": "export const z = 1;",
  });
  await git("rm", "a.ts", "z.ts");
  expect(await analyze(working)).toMatchObject({
    reviewOrder: ["z.ts", "a.ts"],
    edges: [{ source: "a.ts", target: "z.ts", importLine: 1 }],
    cycles: [],
  });
});

it("retains deleted cycle edges for review without reporting a live cycle", async () => {
  const { working, git } = await repository("basic-graph", {
    "a.ts": "import './b';",
    "b.ts": "import './a';",
  });
  await git("rm", "a.ts", "b.ts");
  const graph = await analyze(working);
  expect(graph.reviewOrder).toEqual(["a.ts", "b.ts"]);
  expect(graph.edges).toHaveLength(2);
  expect(graph.cycles).toEqual([]);
});

it("keeps a pure rename reviewable with unchanged callers and matching snapshots", async () => {
  const { working, git, read } = await repository();
  const text = await read(leaf);
  const moved = "src/new leaf.ts";
  await git("mv", leaf, moved);
  const graph = await analyze(working);
  expect(graph.reviewOrder).toEqual([moved]);
  expect(graph.stats.hop1Count).toBe(1);
  expect(await getFileContent(working, moved)).toMatchObject({
    status: "renamed",
    oldContent: text,
    newContent: text,
    reviewKey: graph.nodes[0]?.reviewKey,
  });
});

it("preserves renamed re-export edges through a star barrel and escapes Mermaid labels", async () => {
  const { working, put, read } = await repository("basic-graph", {
    "one.ts": `export { formatCurrency as price } from './src/leaf';`,
    "two.ts": `export * from './one';`,
    "view[1].tsx": `import { price as render } from './two';`,
  });
  await put(leaf, (await read(leaf)).replace("toFixed(2)", "toFixed(3)"));
  const graph = await analyze(working);
  expect(graph.edges).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        source: "one.ts",
        target: leaf,
        importedSymbols: ["formatCurrency"],
        isReexport: true,
      }),
      expect.objectContaining({
        source: "two.ts",
        target: "one.ts",
        importedSymbols: ["*"],
        isReexport: true,
      }),
      expect.objectContaining({
        source: "view[1].tsx",
        target: "two.ts",
        importedSymbols: ["price"],
        isReexport: false,
      }),
    ]),
  );
  expect(graph.nodes.find((n) => n.id === "view[1].tsx")?.hop).toBe(3);
  expect(toMermaid(graph)).toContain("view#91;1#93;.tsx");
});

it("rejects invalid refs instead of silently falling back to HEAD", async () => {
  const { working } = await repository();
  await expect(analyze({ ...working, mode: "base", baseRef: "--invalid" })).rejects.toThrow();
});

it("skips untracked symlinks and never follows one for file content", async () => {
  const { working, put } = await repository();
  await symlink("leaf.ts", path.join(working.cwd, "src/link.ts"));
  await put("src/extra.ts", "export type Extra = string;");
  const graph = await analyze(working);
  expect(graph.reviewOrder).toEqual(["src/extra.ts"]);
  await expect(getFileContent(working, "src/link.ts")).rejects.toThrow();
});

it("orders through unchanged barrels and chooses the shortest of competing routes", async () => {
  const { working, put, read } = await repository("basic-graph", {
    "one.ts": `import './src/barrel';\nimport './src/leaf';`,
    "two.ts": `import './one';`,
  });
  await put(leaf, (await read(leaf)).replace("USD", "GBP"));
  await put("src/consumer.ts", `${await read("src/consumer.ts")}\nexport enum Color { Red }`);
  const graph = await analyze(working);
  expect(graph.reviewOrder).toEqual([leaf, "src/consumer.ts"]);
  expect(graph.nodes.find((n) => n.id === "one.ts")?.hop).toBe(1);
  expect(graph.nodes.find((n) => n.id === "two.ts")?.hop).toBe(2);
  expect(graph.nodes[0]?.modifiedExports).toMatchObject([{ name: "Color", kind: "enum" }]);
});

it("renders a self-contained diff for untracked files without a trailing newline", async () => {
  const { working, put } = await repository();
  await put("new file.ts", "export const one=1;");
  const file = await getFileContent(working, "new file.ts");
  expect(file).toMatchObject({
    status: "added",
    oldContent: null,
    diff: expect.stringContaining("@@ -0,0 +1 @@\n+export const one=1;"),
  });
});

it("keeps existing cycles existing when a member moves and imports are updated", async () => {
  const { working, git, put, read } = await repository("cycle-graph");
  await git("mv", "src/b.ts", "src/moved file.ts");
  await put("src/a.ts", (await read("src/a.ts")).replace("./b", "./moved file"));
  const graph = await analyze(working);
  expect(graph.nodes.find((n) => n.id === "src/moved file.ts")).toMatchObject({
    status: "renamed",
    additions: 0,
    deletions: 0,
  });
  expect(graph.cycles).toMatchObject([
    { status: "existing", nodes: ["src/a.ts", "src/moved file.ts"] },
  ]);
});

it("attributes separate hunks only to the touched bindings and publicly exported names", async () => {
  const text = `export const a = 1,\n b = 2;\nexport enum Kind { First }\nfunction local(){\n return 1;\n}\nexport {local as publicName};\n`;
  const { working, put } = await repository("basic-graph", { "bindings.ts": text });
  await put("bindings.ts", text.replace("b = 2", "b = 3").replace("return 1", "return 2"));
  const graph = await analyze(working);
  expect(
    graph.nodes[0]?.modifiedExports.map((s) => [s.name, s.kind, s.startLine, s.endLine]),
  ).toEqual([
    ["b", "variable", 2, 2],
    ["publicName", "function", 4, 6],
  ]);
});

it("distinguishes import and require conditions for the same workspace package", async () => {
  const { working, put } = await repository("basic-graph", {
    "lib/package.json": JSON.stringify({
      name: "dual",
      exports: { import: "./esm.mts", require: "./common.cts" },
    }),
    "lib/esm.mts": "export default 1",
    "lib/common.cts": "module.exports=1",
    "first.cjs": `require('dual')`,
    "second.mjs": `import 'dual'`,
  });
  await put("lib/common.cts", "module.exports=2");
  expect((await analyze(working)).nodes.map((n) => n.id)).toEqual(["lib/common.cts", "first.cjs"]);
});

it("respects a new tsconfig alias when comparing cycles to the base graph", async () => {
  const { working, put } = await repository("basic-graph", {
    "src/self.ts": `import '@/other';`,
    "src/other.ts": "export default 1;",
  });
  await put(
    "tsconfig.json",
    JSON.stringify({ compilerOptions: { paths: { "@/other": ["./src/self.ts"] } } }),
  );
  await put("src/self.ts", `import '@/other';\nexport class Self {}`);
  const graph = await analyze(working);
  expect(graph.cycles).toMatchObject([{ nodes: ["src/self.ts"], status: "new" }]);
  expect(graph.nodes[0]?.modifiedExports).toMatchObject([{ kind: "class", name: "Self" }]);
});
it("walks real re-export and alias edges, applying depth after shortest-path traversal", async () => {
  const { working, put, read } = await repository("basic-graph", {
    "view.tsx": `import './src/consumer'`,
    "far.mjs": `import './view'`,
  });
  expect((await analyze(working)).nodes).toEqual([]);
  await put(leaf, (await read(leaf)).replace("toFixed(2)", "toFixed(3)"));
  const graph = await analyze({ ...working, cwd: path.join(working.cwd, "src") });
  expect(graph.nodes.map((n) => [n.id, n.hop])).toEqual([
    [leaf, 0],
    ["src/barrel.ts", 1],
    ["src/consumer.ts", 2],
    ["view.tsx", 3],
  ]);
  expect(graph.nodes[0]).toMatchObject({
    additions: 1,
    deletions: 1,
    modifiedExports: [
      { name: "formatCurrency", kind: "function", startLine: 6, endLine: 9, modified: true },
    ],
  });
  expect(graph.edges).toContainEqual(
    expect.objectContaining({
      source: "src/barrel.ts",
      target: leaf,
      isReexport: true,
      importedSymbols: ["formatCurrency", "Money"],
      importLine: 1,
      isTypeOnly: false,
    }),
  );
  expect((await analyze({ ...working, maxDepth: 1 })).stats).toMatchObject({
    totalNodes: 2,
    hop2Count: 0,
    modifiedExportCount: 1,
  });
});
it("isolates the staged graph and content from unstaged edits, deletions and ignored files", async () => {
  const { working, put, git, read } = await repository("basic-graph", {
    ".gitignore": "ignored.ts\n",
  });
  const old = await read(leaf);
  const staged = old.replace("USD", "GBP");
  await put(leaf, staged);
  await git("add", leaf);
  await put("src/barrel.ts", "");
  await put("tsconfig.json", "{}");
  await put("ignored.ts", "export default 2");
  await put("dist/file.ts", "");
  await put("space file.ts", "export default 1");
  await rm(path.join(working.cwd, leaf));
  const options = { ...working, mode: "staged" as const };
  const graph = await analyze(options);
  expect(graph.stats).toMatchObject({ totalNodes: 3, hop0Count: 1, hop2Count: 1 });
  expect(graph.nodes[0]?.modifiedExports.map((s) => s.name)).toEqual(["Money"]);
  expect(await getFileContent(options, leaf)).toMatchObject({
    oldContent: old,
    newContent: staged,
    diff: expect.stringContaining("GBP"),
  });
  expect((await analyze(working)).reviewOrder.sort()).toEqual([
    "space file.ts",
    "src/barrel.ts",
    leaf,
  ]);
  expect(await getFileContent(working, leaf)).toMatchObject({
    status: "deleted",
    newContent: null,
    oldContent: old,
  });
  await expect(getFileContent(working, "../outside.ts")).rejects.toThrow();
});
it("retains callers of deleted files and old-only export ranges", async () => {
  const { working } = await repository();
  await rm(path.join(working.cwd, leaf));
  const graph = await analyze(working);
  expect(graph.stats).toMatchObject({ hop1Count: 1, hop2Count: 1, modifiedExportCount: 2 });
  expect(graph.nodes[0]).toMatchObject({ status: "deleted", deletions: 9 });
});
it("compares an explicit base to committed plus untracked changes and orders dependencies first", async () => {
  const { working, put, git, snapshot } = await repository();
  await put(leaf, "export const one=1;\n");
  await git("add", ".");
  await snapshot();
  await put("a.ts", `export * from './src/leaf.js'`);
  const graph = await analyze({ ...working, mode: "base", baseRef: "HEAD~1", maxDepth: 0 });
  expect(graph.reviewOrder).toEqual([leaf, "a.ts"]);
  expect(graph.stats.hop0Count).toBe(2);
  expect(graph.nodes.find((n) => n.id === "a.ts")).toMatchObject({
    status: "added",
    additions: 1,
    reviewOrder: 2,
  });
});
it("classifies SCCs across the full snapshot and marks only edges within new cycles", async () => {
  const { working, put, read } = await repository("cycle-graph", {
    "other.ts": `import './other'`,
  });
  await put("src/a.ts", `${await read("src/a.ts")}\nimport '../x';`);
  await put("x.ts", `import './y';`);
  await put("y.ts", `import './x';`);
  const graph = await analyze(working);
  expect(graph.cycles).toMatchObject([
    { nodes: ["src/a.ts", "src/b.ts"], status: "existing" },
    { nodes: ["x.ts", "y.ts"], status: "new" },
  ]);
  expect(
    graph.edges
      .filter((e) => e.isNewCycle)
      .map((e) => e.source)
      .sort(),
  ).toEqual(["x.ts", "y.ts"]);
  expect(graph.reviewOrder).toEqual(["x.ts", "y.ts", "src/a.ts"]);
  const partial = await analyze({ ...working, maxDepth: 0 });
  expect(partial.stats.existingCycleCount).toBe(1);
  expect(partial.nodes.map((n) => n.id)).toEqual(["src/a.ts", "x.ts", "y.ts"]);
  expect(partial.nodes.find((n) => n.id === "src/b.ts")).toBeUndefined();
  expect(partial.cycles).toMatchObject([
    { nodes: ["src/a.ts", "src/b.ts"], status: "existing" },
    { nodes: ["x.ts", "y.ts"], status: "new" },
  ]);
  expect(partial.nodes.find((n) => n.id === "src/a.ts")).toMatchObject({
    hop: 0,
    omittedImporterCount: 1,
    isCycleMember: true,
    hasNewCycle: false,
  });
  expect(partial.nextHopImporterCount).toBe(1);
  expect(partial.edges.map((e) => `${e.source}->${e.target}`).sort()).toEqual([
    "src/a.ts->x.ts",
    "x.ts->y.ts",
    "y.ts->x.ts",
  ]);
  const diagram = toMermaid(graph);
  expect(diagram).toContain("flowchart LR");
  expect(diagram).toContain("subgraph");
  expect(diagram).toContain("stroke-dasharray");
  expect(toRiskSummary(graph)).toMatch(/New cycles\s*\|\s*1/);
});
it("resolves workspace entrypoints, literal calls and mixed JS/TS extensions without external nodes", async () => {
  const { working, put } = await repository("basic-graph", {
    "packages/lib/package.json": '{"name":"@local/lib","exports":"./src/index.ts"}',
    "packages/lib/src/index.ts": "export default 1;",
    "a.cts": `// 🐈\nrequire('@local/lib');\nimport(name);`,
    "b.mts": `import type {A as T} from '@local/lib';`,
    "c.jsx": `import D, * as ns from '@local/lib';`,
    "d.cjs": `function load(){return import('@local/lib')}`,
    "e.js": `import 'outside';\nexport * from '@local/lib';`,
  });
  await put("packages/lib/src/index.ts", "export default 2;");
  const graph = await analyze(working);
  expect(graph.nodes[0]).toMatchObject({
    group: "@local/lib",
    modifiedExports: [{ kind: "default" }],
  });
  expect(graph.stats.hop1Count).toBe(5);
  expect(graph.edges).toHaveLength(5);
  expect(graph.edges).toContainEqual(expect.objectContaining({ source: "a.cts", importLine: 2 }));
  expect(graph.edges).toContainEqual(
    expect.objectContaining({ source: "b.mts", isTypeOnly: true, importedSymbols: ["A"] }),
  );
  expect(graph.edges).toContainEqual(
    expect.objectContaining({ source: "c.jsx", importedSymbols: ["default", "*"] }),
  );
});

it("counts exact next-hop importers at the depth cap without expanding or serializing hidden files", async () => {
  const { working, put, read } = await repository("basic-graph", {
    "left.ts": "import './src/leaf';",
    "right.ts": "import './src/leaf';",
    "shared.ts": "import './left';\nimport './right';\nimport './left';",
    "solo.ts": "import './shared';",
    "consumer2.ts": "import './src/barrel';",
  });
  await put(leaf, (await read(leaf)).replace("toFixed(2)", "toFixed(3)"));
  const depth0 = await analyze({ ...working, maxDepth: 0 });
  expect(depth0.nextHopImporterCount).toBe(3);
  expect(depth0.nodes).toMatchObject([{ id: leaf, hop: 0, omittedImporterCount: 3 }]);
  expect(depth0.edges).toEqual([]);
  expect(JSON.stringify(depth0)).not.toContain("shared.ts");
  expect(JSON.stringify(depth0)).not.toContain("solo.ts");
  const depth1 = await analyze({ ...working, maxDepth: 1 });
  expect(depth1.nextHopImporterCount).toBe(3);
  expect(
    depth1.nodes.filter((n) => n.omittedImporterCount).map((n) => [n.id, n.omittedImporterCount]),
  ).toEqual([
    ["left.ts", 1],
    ["right.ts", 1],
    ["src/barrel.ts", 2],
  ]);
  expect(JSON.stringify(depth1)).not.toContain("shared.ts");
  expect(JSON.stringify(depth1)).not.toContain("consumer2.ts");
  const depth2 = await analyze({ ...working, maxDepth: 2 });
  expect(depth2.nextHopImporterCount).toBe(1);
  expect(depth2.nodes.find((n) => n.id === "shared.ts")?.omittedImporterCount).toBe(1);
  expect(depth2.nodes.some((n) => n.id === "solo.ts")).toBe(false);
  expect(depth2.nodes.find((n) => n.id === "left.ts")).not.toHaveProperty("omittedImporterCount");
  const depth3 = await analyze({ ...working, maxDepth: 3 });
  expect(depth3.nextHopImporterCount).toBe(0);
  expect(depth3.nodes.find((n) => n.id === "solo.ts")).toMatchObject({ hop: 3 });
  expect(depth3.nodes.every((n) => !("omittedImporterCount" in n))).toBe(true);
});

it("counts shared callers once across multiple changed roots at depth zero", async () => {
  const { working, put } = await repository("basic-graph", {
    "a.ts": "import './src/leaf';",
    "b.ts": "import './src/consumer';",
    "cross.ts": "import './src/leaf';\nimport './src/consumer';",
  });
  await put(leaf, "export const leaf = 1;");
  await put("src/consumer.ts", "import '@/barrel';\nexport const consumer = 2;");
  const depth0 = await analyze({ ...working, maxDepth: 0 });
  expect(depth0.nextHopImporterCount).toBe(4);
  expect(depth0.nodes).toMatchObject([
    { id: "src/consumer.ts", hop: 0, omittedImporterCount: 2 },
    { id: leaf, hop: 0, omittedImporterCount: 3 },
  ]);
  const depth1 = await analyze({ ...working, maxDepth: 1 });
  expect(depth1.nextHopImporterCount).toBe(0);
  expect(depth1.nodes.every((n) => !("omittedImporterCount" in n))).toBe(true);
});

it("does not count callers already in the radius by a same or shorter path", async () => {
  const { working, put, read } = await repository("basic-graph", {
    "cross.ts": "import './src/consumer';\nimport './src/leaf';",
  });
  await put(leaf, (await read(leaf)).replace("toFixed(2)", "toFixed(3)"));
  const graph = await analyze({ ...working, maxDepth: 2 });
  expect(graph.nodes.find((n) => n.id === "cross.ts")?.hop).toBe(1);
  expect(graph.nodes.find((n) => n.id === "src/consumer.ts")?.hop).toBe(2);
  expect(graph.nodes.find((n) => n.id === "src/consumer.ts")).not.toHaveProperty(
    "omittedImporterCount",
  );
  expect(graph.nextHopImporterCount).toBe(0);
});

it("does not count self or cycle edges already inside the computed radius", async () => {
  const { working, put, read } = await repository("cycle-graph");
  await put("src/a.ts", `${await read("src/a.ts")}\n// changed a`);
  await put("src/b.ts", `${await read("src/b.ts")}\n// changed b`);
  const graph = await analyze({ ...working, maxDepth: 0 });
  expect(graph.nextHopImporterCount).toBe(0);
  expect(graph.nodes.every((n) => !("omittedImporterCount" in n))).toBe(true);
  expect(graph.cycles).toMatchObject([{ nodes: ["src/a.ts", "src/b.ts"], status: "existing" }]);
});

it("does not count a self edge as an omitted importer", async () => {
  const { working, put } = await repository("basic-graph", {
    "loop.ts": "import './loop';\nexport const loop = 1;",
  });
  await put("loop.ts", "import './loop';\nexport const loop = 2;");
  const graph = await analyze({ ...working, maxDepth: 0 });
  expect(graph.nodes.map((n) => n.id)).toEqual(["loop.ts"]);
  expect(graph.nextHopImporterCount).toBe(0);
  expect(graph.nodes[0]).not.toHaveProperty("omittedImporterCount");
});

it("counts next-hop callers through deleted history edges", async () => {
  const { working } = await repository();
  await rm(path.join(working.cwd, leaf));
  const depth0 = await analyze({ ...working, maxDepth: 0 });
  expect(depth0.nextHopImporterCount).toBe(1);
  expect(depth0.nodes).toMatchObject([
    { id: leaf, status: "deleted", hop: 0, omittedImporterCount: 1 },
  ]);
  const depth1 = await analyze({ ...working, maxDepth: 1 });
  expect(depth1.nextHopImporterCount).toBe(1);
  expect(depth1.nodes.find((n) => n.id === "src/barrel.ts")).toMatchObject({
    hop: 1,
    omittedImporterCount: 1,
  });
});

it("counts next-hop callers through renamed history edges", async () => {
  const { working, git } = await repository();
  const moved = "src/new leaf.ts";
  await git("mv", leaf, moved);
  const graph = await analyze({ ...working, maxDepth: 0 });
  expect(graph.nextHopImporterCount).toBe(1);
  expect(graph.nodes).toMatchObject([
    { id: moved, status: "renamed", hop: 0, omittedImporterCount: 1 },
  ]);
});

it("counts only the next hop beyond depth three without adding deeper files", async () => {
  const { working, put, read } = await repository("basic-graph", {
    "view.tsx": "import './src/consumer';",
    "far.mjs": "import './view';",
    "beyond.ts": "import './far';",
  });
  await put(leaf, (await read(leaf)).replace("toFixed(2)", "toFixed(3)"));
  const graph = await analyze(working);
  expect(graph.maxDepth).toBe(3);
  expect(graph.nodes.map((n) => [n.id, n.hop])).toEqual([
    [leaf, 0],
    ["src/barrel.ts", 1],
    ["src/consumer.ts", 2],
    ["view.tsx", 3],
  ]);
  expect(graph.nodes.find((n) => n.id === "view.tsx")?.omittedImporterCount).toBe(1);
  expect(graph.nextHopImporterCount).toBe(1);
  expect(JSON.stringify(graph)).not.toContain("far.mjs");
  expect(JSON.stringify(graph)).not.toContain("beyond.ts");
});

it("labels truncated Mermaid and risk summaries with the computed cap and lower bound", async () => {
  const { working, put, read } = await repository("basic-graph", {
    "hidden-one.ts": "import './src/leaf';",
    "hidden-two.ts": "import './src/leaf';\nimport './src/barrel';",
    "consumer2.ts": "import './src/barrel';",
  });
  await put(leaf, (await read(leaf)).replace("toFixed(2)", "toFixed(3)"));
  const depth0 = await analyze({ ...working, maxDepth: 0 });
  expect(depth0.nextHopImporterCount).toBe(3);
  expect(toMermaid(depth0)).toMatch(
    /^---\ntitle: At least 3 more importers beyond depth 0\n---\nflowchart LR\n/,
  );
  const summary0 = toRiskSummary(depth0);
  expect(summary0).toMatch(/^\| Risk summary \(included through depth 0\) \| Count \|/);
  expect(summary0).toContain("| Direct importers | 0 |");
  expect(summary0).toContain("| More importers beyond depth 0 (at least) | 3 |");
  expect(summary0).not.toContain("hidden-one.ts");
  const depth1 = await analyze({ ...working, maxDepth: 1 });
  expect(depth1.nextHopImporterCount).toBe(2);
  const mermaid1 = toMermaid(depth1);
  expect(mermaid1).toMatch(
    /^---\ntitle: At least 2 more importers beyond depth 1\n---\nflowchart LR\n/,
  );
  expect(mermaid1.endsWith(toMermaid({ ...depth1, nextHopImporterCount: 0 }))).toBe(true);
  expect(mermaid1).not.toContain("consumer");
  expect(toRiskSummary(depth1)).toContain("| More importers beyond depth 1 (at least) | 2 |");
  const done = await analyze({ ...working, maxDepth: 3 });
  expect(done.nextHopImporterCount).toBe(0);
  expect(toMermaid(done).startsWith("flowchart LR\n")).toBe(true);
  expect(toMermaid(done)).not.toContain("title:");
  expect(toRiskSummary(done).startsWith("| Risk summary | Count |\n")).toBe(true);
  expect(toRiskSummary(done)).not.toContain("beyond");
  const legacy: BlastRadiusGraph = { ...depth1 };
  delete legacy.nextHopImporterCount;
  expect(toMermaid(legacy)).toBe(toMermaid({ ...depth1, nextHopImporterCount: 0 }));
  expect(toRiskSummary(legacy)).toBe(toRiskSummary({ ...depth1, nextHopImporterCount: 0 }));
});
