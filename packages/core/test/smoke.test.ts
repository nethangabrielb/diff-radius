import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync } from "oxc-parser";
import { ResolverFactory } from "oxc-resolver";
import { describe, expect, it } from "vitest";
import manifest from "../package.json" with { type: "json" };
import { CORE_VERSION, createEmptyBlastRadiusGraph } from "../src/index.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const basicFixtureRoot = path.resolve(currentDir, "../../../fixtures/basic-graph");

describe("@diff-radius/core smoke", () => {
  it("creates an empty blast-radius graph with expected defaults", () => {
    const graph = createEmptyBlastRadiusGraph({
      repoRoot: "/tmp/example",
      baseRef: "HEAD",
      mode: "working",
    });

    expect(CORE_VERSION).toBe(manifest.version);
    expect(graph.maxDepth).toBe(3);
    expect(graph.nextHopImporterCount).toBe(0);
    expect(graph.nodes).toEqual([]);
    expect(graph.edges).toEqual([]);
    expect(graph.stats.totalNodes).toBe(0);
  });

  it("parses TypeScript fixture source with oxc-parser", () => {
    const leafPath = path.join(basicFixtureRoot, "src/leaf.ts");
    const source = readFileSync(leafPath, "utf8");
    const result = parseSync(leafPath, source);

    expect(result.errors).toHaveLength(0);
    expect(result.program.body.length).toBeGreaterThan(0);
  });

  it("resolves tsconfig path aliases with oxc-resolver", () => {
    const consumerPath = path.join(basicFixtureRoot, "src/consumer.ts");
    const resolver = new ResolverFactory({
      tsconfig: "auto",
      extensions: [".ts", ".tsx", ".js", ".mjs"],
    });

    const resolved = resolver.resolveFileSync(consumerPath, "@/barrel");
    expect(resolved.error).toBeUndefined();
    expect(resolved.path).toBe(path.join(basicFixtureRoot, "src/barrel.ts"));
  });
});
