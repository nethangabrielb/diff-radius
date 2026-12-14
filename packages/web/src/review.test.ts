import type { BlastRadiusEdge, BlastRadiusNode } from "@diff-radius/core";
import { expect, it } from "vitest";
import * as review from "./review";

const nodes: BlastRadiusNode[] = ["lib/z.ts", "app/z.ts", "app/b.ts", "test/c.ts", "test/d.ts"].map(
  (id, i) => ({
    id,
    filePath: id,
    fileName: id.slice(id.indexOf("/") + 1),
    group: i ? "app" : "@scope/lib",
    status: i < 2 ? "modified" : "unchanged",
    hop: ([0, 0, 1, 2, 3] as const)[i] ?? 0,
    reviewKey: String(i),
    additions: 1,
    deletions: 1,
    modifiedExports:
      i === 0 ? [{ name: "Money", kind: "type", startLine: 1, endLine: 1, modified: true }] : [],
    reviewOrder: i < 2 ? i + 1 : null,
    isCycleMember: false,
    hasNewCycle: false,
  }),
);
const edges: BlastRadiusEdge[] = nodes.slice(1).map((n, i) => ({
  id: `${i}`,
  source: n.id,
  target: nodes[i]?.id ?? "",
  importLine: 100 + i,
  importedSymbols: ["Money"],
  isTypeOnly: false,
  isReexport: false,
  isNewCycle: i === 1,
}));
const graph = { nodes, edges, maxDepth: 3 as const };
it.each([0, 1, 2, 3])("shows only complete edges at depth %i", (depth) => {
  const view = review.project(graph, depth);
  expect(view.nodes).toHaveLength(depth + 2);
  expect(view.edges).toEqual(edges.slice(0, depth + 1));
});
it("honors depth caps and empty graphs", () => {
  expect(review.project({ ...graph, maxDepth: 0 }, 3).edges).toHaveLength(1);
  expect(review.project({ nodes: [], edges: [], maxDepth: 2 }, 2).nodes).toEqual([]);
});
it("opens the source at the 1-based line and drops hidden or retargeted connections", () => {
  const edge = edges[2];
  if (!edge) throw Error();
  const target = review.follow(edge);
  expect(target).toMatchObject({ id: "test/c.ts", line: 102 });
  expect(review.resolve(review.project(graph, 1), target)).toBeUndefined();
  expect(review.resolve(graph, target)?.line).toBe(102);
  expect(review.resolve({ ...graph, edges: [] }, target)?.line).toBeUndefined();
  expect(review.resolve({ ...graph, edges: [{ ...edge, importLine: 15 }] }, target)?.line).toBe(15);
});
it("follows the selected symbol when another import takes its position on refresh", () => {
  const edge = edges[0];
  if (!edge) throw Error();
  const inserted = { ...edge, importedSymbols: ["Currency"] };
  const moved = { ...edge, id: "new", importLine: 112 };
  const target = review.follow(edge);
  expect(review.resolve({ nodes, edges: [inserted, moved] }, target)?.line).toBe(112);
  expect(review.resolve({ nodes, edges: [inserted] }, target)).toEqual({ id: "app/z.ts" });
  const duplicate = { ...moved, id: "another", importLine: 120 };
  expect(review.resolve({ nodes, edges: [moved, duplicate] }, target)?.line).toBeUndefined();
});
it("finds duplicates, paths, symbols and deeper files", () => {
  expect(review.search(nodes, "z.ts")).toHaveLength(2);
  expect(review.search(nodes, "test/D")[0]?.hop).toBe(3);
  expect(review.search(nodes, "money")[0]?.id).toBe("lib/z.ts");
  expect(review.search(nodes, "absent")).toEqual([]);
});
it("restores split diffs after inspecting an import or choosing full file", () => {
  const split = review.chooseMode("unified", "split");
  const importer = review.chooseMode(split.diff, "full");
  expect(importer.mode).toBe("full");
  expect(review.chooseMode(importer.diff).mode).toBe("split");
  const unified = review.chooseMode(importer.diff, "unified");
  expect(review.chooseMode(unified.diff).mode).toBe("unified");
});
it("steps in supplied order without wrapping", () => {
  const order = ["z", "a", "b"];
  expect(review.step(order, undefined, 1)).toBe("z");
  expect(review.step(order, "z", 1)).toBe("a");
  expect(review.step(order, "a", -1)).toBe("z");
  expect(review.step(order, "z", -1)).toBeUndefined();
  expect(review.step(order, "b", 1)).toBeUndefined();
});
it("counts only matching changed snapshots, not callers or removed files", () => {
  const marked = review.toggle(new Set(["1", "2", "gone"]), "0");
  expect(review.count(nodes, marked)).toBe(2);
  expect(review.count(nodes.slice(1), marked)).toBe(1);
  expect(review.count(nodes, review.toggle(marked, "1"))).toBe(1);
  expect(
    review.count(
      nodes.map((n) => ({ ...n, reviewKey: "different" })),
      marked,
    ),
  ).toBe(0);
});
it("restores only valid digests, tolerating broken storage", () => {
  const key = "a".repeat(64);
  expect(review.restore(JSON.stringify([key, 1, "file.ts"]))).toEqual(new Set([key]));
  expect(review.restore("{")).toEqual(new Set());
});
it("protects input, modal and modified keystrokes", () => {
  for (const key of ["j", "k", "r", "/", "Escape"]) {
    expect(review.shortcut({ key }, false, false)).toBe(key);
    expect(review.shortcut({ key }, true, false)).toBeUndefined();
    expect(review.shortcut({ key }, false, true)).toBeUndefined();
    expect(review.shortcut({ key, ctrlKey: true }, false, false)).toBeUndefined();
  }
});
