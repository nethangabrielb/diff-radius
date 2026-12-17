import type {
  BlastRadiusEdge,
  BlastRadiusGraph,
  BlastRadiusNode,
  HopLevel,
} from "@diff-radius/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DepthNotices } from "./Depth";
import { Export } from "./Dialogs";
import { Inspector } from "./Inspector";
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

function displayNode(id: string, hop: HopLevel, omitted?: number): BlastRadiusNode {
  const base: BlastRadiusNode = {
    id,
    filePath: id,
    fileName: id,
    group: "root",
    hop,
    status: hop ? "unchanged" : "modified",
    additions: 1,
    deletions: 1,
    modifiedExports: [],
    isCycleMember: false,
    hasNewCycle: false,
    reviewKey: id,
    reviewOrder: hop ? null : 1,
  };
  return omitted ? { ...base, omittedImporterCount: omitted } : base;
}

function displayGraph(
  nodes: BlastRadiusNode[],
  maxDepth: HopLevel,
  nextHopImporterCount?: number,
): BlastRadiusGraph {
  const base: BlastRadiusGraph = {
    repoRoot: "/fixture",
    baseRef: "HEAD",
    mode: "working",
    generatedAt: "2026-01-01",
    maxDepth,
    nodes,
    edges: [],
    cycles: [],
    reviewOrder: nodes.filter((n) => !n.hop).map((n) => n.id),
    stats: {
      totalNodes: nodes.length,
      hop0Count: nodes.filter((n) => n.hop === 0).length,
      hop1Count: nodes.filter((n) => n.hop === 1).length,
      hop2Count: nodes.filter((n) => n.hop === 2).length,
      hop3Count: nodes.filter((n) => n.hop === 3).length,
      newCycleCount: 0,
      existingCycleCount: 0,
      modifiedExportCount: 0,
    },
  };
  return nextHopImporterCount === undefined ? base : { ...base, nextHopImporterCount };
}

function renderNotices(graph: BlastRadiusGraph, visible: number) {
  return renderToStaticMarkup(
    createElement(DepthNotices, { graph, visible, onShowDepth: () => {} }),
  );
}

function renderInspector(node: BlastRadiusNode, graph: BlastRadiusGraph) {
  return renderToStaticMarkup(
    createElement(Inspector, {
      graph,
      node,
      active: { id: node.id },
      mode: "full",
      change: () => {},
      dark: false,
      wide: false,
      expand: () => {},
      close: () => {},
      marked: false,
      mark: () => {},
      prev: undefined,
      next: undefined,
      open: () => {},
    }),
  );
}

it("renders filtered and beyond-depth causes independently and together", () => {
  const both = renderNotices(
    displayGraph([displayNode("a", 0), displayNode("b", 1), displayNode("c", 1)], 1, 3),
    1,
  );
  expect(both).toContain('role="status"');
  expect(both).toContain("2 files hidden by depth");
  expect(both).toContain("Show depth 1");
  expect(both).toContain("At least 3 more importers beyond depth 1");
  expect(both).toContain("Rerun with");
  expect(both).toContain("--max-depth 3");
  const hiddenOnly = renderNotices(
    displayGraph(
      [displayNode("a", 0), displayNode("b", 1), displayNode("c", 2), displayNode("d", 3)],
      3,
      0,
    ),
    2,
  );
  expect(hiddenOnly).toContain("2 files hidden by depth");
  expect(hiddenOnly).toContain("Show depth 3");
  expect(hiddenOnly).not.toContain("At least");
  expect(hiddenOnly).not.toContain("--max-depth 3");
});

it("keeps capped notices free of rerun help and handles frontier-only lower bounds", () => {
  const cappedBoth = renderNotices(
    displayGraph(
      [displayNode("a", 0), displayNode("b", 1), displayNode("c", 2), displayNode("d", 3)],
      3,
      2,
    ),
    2,
  );
  expect(cappedBoth).toContain("2 files hidden by depth");
  expect(cappedBoth).toContain("Show depth 3");
  expect(cappedBoth).toContain("At least 2 more importers beyond depth 3");
  expect(cappedBoth).not.toContain("Rerun with");
  const cap = renderNotices(displayGraph([displayNode("a", 0), displayNode("b", 1)], 3, 1), 1);
  expect(cap).toContain("1 file hidden by depth");
  expect(cap).toContain("Show depth 3");
  expect(cap).toContain("At least 1 more importer beyond depth 3");
  expect(cap).not.toContain("1 more importers");
  expect(cap).not.toContain("--max-depth 3");
  const frontier = renderNotices(displayGraph([displayNode("a", 0)], 2, 1), 1);
  expect(frontier).toContain("At least 1 more importer beyond depth 2");
  expect(frontier).not.toContain("hidden by depth");
  expect(frontier).toContain("Rerun with");
});

it("keeps clean, exhausted and legacy unknown graphs quiet", () => {
  expect(renderNotices(displayGraph([], 3, 0), 0)).toBe("");
  expect(renderNotices(displayGraph([displayNode("a", 0), displayNode("b", 1)], 3, 0), 2)).toBe("");
  const legacy = displayGraph([displayNode("a", 0), displayNode("b", 1)], 3);
  expect(renderNotices(legacy, 1)).toContain("1 file hidden by depth");
  expect(renderNotices(legacy, 1)).not.toContain("At least");
  expect(renderNotices(legacy, 1)).not.toContain("beyond depth");
  expect(renderNotices(legacy, 2)).toBe("");
  const frontier = displayGraph([displayNode("a", 0)], 2, 1);
  expect(renderNotices(frontier, 1)).toContain("At least 1 more importer beyond depth 2");
  expect(renderNotices(frontier, 1)).not.toContain("hidden by depth");
  expect(renderNotices({ ...frontier, nextHopImporterCount: 0 }, 1)).toBe("");
});

it("shows exact per-file importer counts without links", () => {
  const node = displayNode("a.ts", 0, 2);
  const depth0 = displayGraph([node], 0, 2);
  const inspector = renderInspector(node, depth0);
  expect(inspector).toContain("2 direct importers outside depth 0");
  expect(inspector).not.toContain("At least");
  expect(inspector).not.toContain("not computed");
  expect(inspector).not.toContain("Connections");
  const single = displayNode("a.ts", 0, 1);
  const singular = renderInspector(single, displayGraph([single], 0, 1));
  expect(singular).toContain("1 direct importer outside depth 0");
  expect(singular).not.toContain("1 direct importers");
  const plainNode = displayNode("a.ts", 0);
  const plain = renderInspector(plainNode, displayGraph([plainNode], 0, 0));
  expect(plain).not.toContain("outside depth");
});

it("updates export copy only when truncated and keeps rerun help below depth 3", () => {
  const truncated = renderToStaticMarkup(
    createElement(Export, { graph: displayGraph([displayNode("a", 0)], 1, 2), close: () => {} }),
  );
  expect(truncated).toContain("Includes all hops through depth 1");
  expect(truncated).toContain("At least 2 more importers beyond depth 1");
  expect(truncated).toContain("Rerun with");
  expect(truncated).toContain("--max-depth 3");
  const capped = renderToStaticMarkup(
    createElement(Export, { graph: displayGraph([displayNode("a", 0)], 3, 2), close: () => {} }),
  );
  expect(capped).toContain("At least 2 more importers beyond depth 3");
  expect(capped).not.toContain("Rerun with");
  const done = renderToStaticMarkup(
    createElement(Export, { graph: displayGraph([displayNode("a", 0)], 3, 0), close: () => {} }),
  );
  expect(done).toContain("Includes all hops through depth 3, regardless of the canvas filter.");
  expect(done).not.toContain("At least");
  expect(done).not.toContain("beyond depth");
  const legacy = renderToStaticMarkup(
    createElement(Export, { graph: displayGraph([displayNode("a", 0)], 3), close: () => {} }),
  );
  expect(legacy).not.toContain("At least");
  expect(legacy).not.toContain("beyond depth");
});
