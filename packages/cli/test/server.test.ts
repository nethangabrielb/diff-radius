import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import type { BlastRadiusGraph, FileContentPayload } from "@diff-radius/core";
import { expect, it, onTestFinished } from "vitest";
import manifest from "../package.json" with { type: "json" };
import * as cli from "../src/index.js";

async function fixture() {
  const dir = await mkdtemp(path.join(tmpdir(), "radius cli "));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const cwd = path.join(dir, "repo");
  const web = path.join(dir, "web");
  await mkdir(path.join(cwd, "src"), { recursive: true });
  const git = (...args: string[]) => promisify(execFile)("git", args, { cwd });
  const put = (name: string, text: string) => writeFile(path.join(cwd, name), text);
  await git("init", "-q");
  await put("src/a.ts", "export default 1;");
  await put("b.ts", "import './src/a';");
  await put("old.js", "export default 4;");
  await git("add", ".");
  const tree = (await git("write-tree")).stdout.trim();
  const id = await git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=test@example.invalid",
    "commit-tree",
    tree,
    "-m",
    "fixture",
  );
  await git("update-ref", "HEAD", id.stdout.trim());
  await git("tag", "baseline");
  async function start(args: string[] = [], port = 0) {
    const server = await cli.startServer(
      { ...cli.parseCliArgs(args), port },
      path.join(cwd, "src"),
      web,
    );
    onTestFinished(() => server.close());
    const get = (route: string, init?: RequestInit) => fetch(server.url + route, init);
    const json = async (route: string) => {
      const response = await get(route);
      expect(response.status).toBe(200);
      return response.json();
    };
    return { ...server, get, json };
  }
  return { start, put, git, cwd, web, dir };
}

it("exports the complete analyzed graph, not a client depth projection", async () => {
  const { put, start } = await fixture();
  await put("src/a.ts", "export default 2;");
  const { json, get } = await start();
  const result = (await json("/api/export")) as Record<string, string>;
  expect(result.mermaid).toContain("n1 --> n0");
  expect(result.summary).toContain("| Direct importers | 1 |");
  expect(result.generatedAt).toBe(((await json("/api/graph")) as BlastRadiusGraph).generatedAt);
  expect(
    (await get("/api/export", { headers: { origin: "https://example.invalid" } })).status,
  ).toBe(403);
});

it("exposes the next-hop lower bound in truncated graph and export payloads", async () => {
  const { put, start } = await fixture();
  await put("src/a.ts", "export default 2;");
  const { json } = await start(["baseline", "--max-depth=0"]);
  const graph = (await json("/api/graph")) as BlastRadiusGraph;
  expect(graph).toMatchObject({
    maxDepth: 0,
    nextHopImporterCount: 1,
    nodes: [{ id: "src/a.ts", hop: 0, omittedImporterCount: 1 }],
  });
  const exported = (await json("/api/export")) as Record<string, string>;
  expect(exported.generatedAt).toBe(graph.generatedAt);
  expect(exported.mermaid).toMatch(/^---\ntitle: At least 1 more importer beyond depth 0\n---\n/);
  expect(exported.summary).toContain("| Risk summary (included through depth 0) | Count |");
  expect(exported.summary).toContain("| More importers beyond depth 0 (at least) | 1 |");
});

it("matches graph and file fingerprints but rejects stale review identity for same-sized edits", async () => {
  const { put, start, git } = await fixture();
  await put("src/a.ts", "export default 2;");
  await git("add", ".");
  const { json } = await start();
  const key = ((await json("/api/graph")) as BlastRadiusGraph).nodes[0]?.reviewKey;
  expect(key).toMatch(/^[a-f0-9]{64}$/);
  const file = () => json("/api/file?mode=diff&path=src/a.ts") as Promise<FileContentPayload>;
  expect((await file()).reviewKey).toBe(key);
  for (const args of [["--staged"], ["baseline"]])
    expect(
      ((await (await start(args)).json("/api/graph")) as BlastRadiusGraph).nodes[0]?.reviewKey,
    ).not.toBe(key);
  await put("src/a.ts", "export default 3;");
  expect((await file()).reviewKey).not.toBe(key);
});

it.each([
  "--unknown",
  "--port",
  "--port 0",
  "--port 65536",
  "--port 1e3",
  "--port 4 --port 5",
  "--max-depth -1",
  "--max-depth 4",
  "--max-depth 1.5",
  "--watch=false",
  "--watch false",
  "--staged true",
  "--staged main",
  "main next",
  "--no-open --open",
  "-- --bad",
])("rejects %s instead of starting with unintended settings", (input) => {
  expect(() => cli.parseCliArgs(input.split(" "))).toThrow();
});

it("selects argument arrays and WSL fallback without opening a browser", () => {
  const url = "http://127.0.0.1:4321";
  expect(cli.browserCommands(url, "darwin", "")).toEqual([["open", url]]);
  expect(cli.browserCommands(url, "linux", "generic")).toEqual([["xdg-open", url]]);
  expect(cli.browserCommands(url, "linux", "5.15-microsoft-standard-WSL2")).toEqual([
    ["wslview", url],
    ["cmd.exe", "/c", "start", url],
  ]);
});

it("serves working graph and complete file snapshots from a nested cwd", async () => {
  const { put, start, cwd, git } = await fixture();
  await put("src/a.ts", "export default 2;");
  await git("add", "src/a.ts");
  await put("new file.ts", "export default 3;");
  await rm(path.join(cwd, "old.js"));
  const { json, url } = await start();
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  expect(await json("/api/health")).toEqual({ ok: true, version: manifest.version });
  expect(await json("/api/graph")).toMatchObject({
    mode: "working",
    maxDepth: 3,
    stats: { hop0Count: 3, hop1Count: 1 },
  });
  expect(await json("/api/file?mode=diff&path=src/a.ts")).toMatchObject({
    filePath: "src/a.ts",
    status: "modified",
    oldContent: "export default 1;",
    newContent: "export default 2;",
    diff: expect.stringContaining("+export default 2;"),
  });
  expect(await json("/api/file?mode=full&path=b.ts")).toMatchObject({
    status: "unchanged",
    newContent: "import './src/a';",
    diff: null,
  });
  expect(await json("/api/file?mode=diff&path=new%20file.ts")).toMatchObject({
    status: "added",
    oldContent: null,
    diff: expect.stringContaining("+export default 3;"),
  });
  expect(await json("/api/file?mode=full&path=old.js")).toMatchObject({
    status: "deleted",
    oldContent: "export default 4;",
    newContent: null,
  });
});

it("isolates staged changes and honors explicit base, depth zero and port collisions", async () => {
  const { put, git, start } = await fixture();
  await put("src/a.ts", "export default 2;");
  await git("add", ".");
  await put("src/a.ts", "export default 3;");
  await put("extra.ts", "");
  const staged = await start(["--staged"]);
  expect(await staged.json("/api/graph")).toMatchObject({
    mode: "staged",
    reviewOrder: ["src/a.ts"],
  });
  expect(await staged.json("/api/file?mode=full&path=src/a.ts")).toMatchObject({
    newContent: "export default 2;",
  });
  const port = Number(new URL(staged.url).port);
  const base = await start(["baseline", "--max-depth=0"], port);
  expect(Number(new URL(base.url).port)).toBeGreaterThan(port);
  expect(await base.json("/api/graph")).toMatchObject({
    baseRef: "baseline",
    mode: "base",
    maxDepth: 0,
    stats: { totalNodes: 2, hop1Count: 0 },
  });
  await expect(start(["no-such-ref"])).rejects.toThrow(/ref/i);
});

it("rejects unsafe paths, malformed queries, foreign origins and methods", async () => {
  const { start, cwd, dir } = await fixture();
  const { get } = await start();
  await symlink(dir, path.join(cwd, "link"));
  await symlink(path.join(dir, "absent.ts"), path.join(cwd, "src/dangling.ts"));
  for (const query of [
    "path=b.ts",
    "mode=full",
    "mode=raw&path=b.ts",
    "mode=full&mode=diff&path=b.ts",
    "mode=full&path=b.ts&path=a.ts",
    "mode=full&path=%zz.ts",
  ])
    expect((await get(`/api/file?${query}`)).status).toBe(400);
  for (const name of [
    "../a.ts",
    "/a.ts",
    "src\\a.ts",
    "C:/a.ts",
    "a\0.ts",
    ".git/index",
    "package.json",
    "link/a.ts",
    "src/dangling.ts",
  ]) {
    const res = await get(`/api/file?mode=full&path=${encodeURIComponent(name)}`);
    expect([400, 403]).toContain(res.status);
    expect(await res.text()).not.toContain(dir);
  }
  expect((await get("/api/file?path=gone.ts&mode=full")).status).toBe(404);
  const post = await get("/api/graph", { method: "POST" });
  expect(post.status).toBe(405);
  expect(post.headers.get("allow")).toBe("GET");
  expect((await get("/api/graph", { headers: { origin: "https://example.invalid" } })).status).toBe(
    403,
  );
});

it("does not silently switch to a parent repository if the original Git metadata moves", async () => {
  const { start, cwd, dir, put } = await fixture();
  const parent = (...args: string[]) => promisify(execFile)("git", args, { cwd: dir });
  await parent("init", "-q");
  await parent(
    "update-ref",
    "HEAD",
    (
      await parent(
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=test@example.invalid",
        "commit-tree",
        (await parent("write-tree")).stdout.trim(),
        "-m",
        "parent",
      )
    ).stdout.trim(),
  );
  await writeFile(path.join(dir, "b.ts"), "export default 42;");
  const { get } = await start(["--watch"]);
  await rename(path.join(cwd, ".git"), path.join(dir, "moved"));
  await put("b.ts", "export default 2;");
  expect((await get("/api/file?mode=full&path=b.ts")).status).toBe(503);
  await expect.poll(async () => (await get("/api/graph")).status, { timeout: 2000 }).toBe(503);
});

it("serves only built assets without shadowing API or following links", async () => {
  const { start, web, cwd } = await fixture();
  const { get } = await start();
  expect((await get("/")).status).toBe(503);
  await mkdir(path.join(web, "assets"), { recursive: true });
  await mkdir(path.join(web, "api"));
  await writeFile(path.join(web, "index.html"), "<main>test</main>");
  await writeFile(path.join(web, "assets/x.js"), "test()");
  await writeFile(path.join(web, "api/x.js"), "test()");
  await symlink(path.join(cwd, "old.js"), path.join(web, "assets/link.js"));
  expect(await (await get("/")).text()).toBe("<main>test</main>");
  expect((await get("/assets/x.js?v=1")).headers.get("content-type")).toContain("javascript");
  for (const route of [
    "/api/x.js",
    "/missing.js",
    "/assets/link.js",
    "/assets/..%2f..%2frepo/old.js",
  ])
    expect([400, 403, 404]).toContain((await get(route)).status);
});

it("coalesces writes, recovers from a missing ref and releases SSE clients", async () => {
  const { start, git, put } = await fixture();
  const server = await start(["baseline", "--watch"]);
  const events = await server.get("/api/events");
  expect(events.headers.get("content-type")).toContain("text/event-stream");
  const reader = events.body?.getReader();
  expect(reader).toBeDefined();
  const read = async () => new TextDecoder().decode((await reader?.read())?.value);
  expect(await read()).toMatch(/^:/);
  await git("tag", "-d", "baseline");
  await put("src/a.ts", "export default 5;");
  await expect
    .poll(async () => (await server.get("/api/graph")).status, { timeout: 2500 })
    .toBe(503);
  // An already connected client must learn the displayed graph is stale, too.
  expect(await read()).toContain("event: graph-updated\ndata:");
  await git("tag", "baseline");
  for (let i = 0; i < 6; i++) await put("src/a.ts", `export default ${i};`);
  expect(await read()).toContain("event: graph-updated\ndata:");
  const graph = await server.json("/api/graph");
  expect(graph).toMatchObject({ reviewOrder: ["src/a.ts"] });
  await delay(450);
  expect(await server.json("/api/graph")).toEqual(graph);
  await reader?.cancel();
  await expect.poll(() => server.clientCount()).toBe(0);
  await server.get("/api/events");
  await server.close();
  await expect(server.get("/api/health")).rejects.toThrow();
}, 10000);

it("tracks newly created directories and retries failed analysis without another edit", async () => {
  const { start, cwd, git, put } = await fixture();
  const server = await start(["baseline", "--watch"]);
  const graph = () => server.json("/api/graph");
  await mkdir(path.join(cwd, "nested"));
  await put("nested/new.ts", "export const x=1;");
  await expect.poll(graph, { timeout: 2500 }).toMatchObject({ reviewOrder: ["nested/new.ts"] });
  await git("tag", "-d", "baseline");
  await put("nested/new.ts", "export const y=1;");
  await expect
    .poll(async () => (await server.get("/api/graph")).status, { timeout: 2500 })
    .toBe(503);
  await git("tag", "baseline");
  await expect
    .poll(graph, { timeout: 3000 })
    .toMatchObject({ nodes: [{ modifiedExports: [{ name: "y" }] }] });
}, 10000);

it("notifies on index replacement alone, while non-watch graphs stay fixed", async () => {
  const { start, git, put } = await fixture();
  await put("extra.ts", "export const a=1;");
  const fixed = await start(["--staged"]);
  const live = await start(["--staged", "--watch"]);
  const stream = await live.get("/api/events");
  const reader = stream.body?.getReader();
  await reader?.read();
  await git("add", "extra.ts");
  expect(new TextDecoder().decode((await reader?.read())?.value)).toContain("graph-updated");
  expect(await live.json("/api/graph")).toMatchObject({ reviewOrder: ["extra.ts"] });
  expect(await fixed.json("/api/graph")).toMatchObject({ reviewOrder: [] });
  await reader?.cancel();
});
