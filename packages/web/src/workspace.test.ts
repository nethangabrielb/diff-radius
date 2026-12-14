import type { BlastRadiusGraph, BlastRadiusNode } from "@diff-radius/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import * as dialogs from "./Dialogs";
import { Queue } from "./Inspector";

function file(id: string, order: number): BlastRadiusNode {
  return {
    id,
    fileName: id,
    filePath: id,
    hop: 0,
    status: "modified",
    reviewOrder: order,
    reviewKey: id,
    group: "root",
    additions: 2,
    deletions: 1,
    modifiedExports: [],
    isCycleMember: true,
    hasNewCycle: order === 1,
  };
}
const graph: BlastRadiusGraph = {
  repoRoot: "/fixture",
  baseRef: "HEAD",
  mode: "working",
  generatedAt: "2026-01-01",
  maxDepth: 0,
  nodes: [file("a.ts", 2), file("z<script>.ts", 1)],
  edges: [],
  cycles: [
    { id: "one", status: "new", nodes: ["z<script>.ts", "hidden.ts"] },
    { id: "two", status: "existing", nodes: ["a.ts"] },
  ],
  reviewOrder: ["z<script>.ts", "a.ts"],
  stats: {
    totalNodes: 2,
    hop0Count: 2,
    hop1Count: 0,
    hop2Count: 0,
    hop3Count: 0,
    newCycleCount: 1,
    existingCycleCount: 1,
    modifiedExportCount: 0,
  },
};
it("renders escaped paths in authoritative review order and recognizes completion", () => {
  const html = renderToStaticMarkup(
    createElement(Queue, { graph, open: () => {}, marks: new Set(graph.reviewOrder) }),
  );
  expect(html).not.toContain("<script>");
  expect(html).toMatch(/z&lt;script&gt;\.ts.*a\.ts/);
  expect(html).toContain("Review complete");
});
it("lists entire cycles, including members outside the CLI radius, without offering unavailable files", () => {
  const html = renderToStaticMarkup(
    createElement(dialogs.Cycles, { graph, open: () => {}, close: () => {} }),
  );
  expect(html).toContain("New cycle");
  expect(html).toContain("Existing cycle");
  expect(html).toContain("hidden.ts");
  expect(html).toContain("Outside computed depth");
});
