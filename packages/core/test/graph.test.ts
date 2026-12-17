import { expect, it } from "vitest";
import { links, omittedImporters, radius } from "../src/graph.js";
import type { BlastRadiusEdge, HopLevel } from "../src/types.js";

it("counts distinct next-hop callers outside the radius without expanding further", () => {
  const hops = new Map<string, HopLevel>([
    ["leaf", 0],
    ["barrel", 1],
    ["left", 1],
    ["right", 1],
  ]);
  const callers = new Map([
    ["leaf", new Set(["barrel", "left", "right"])],
    ["barrel", new Set(["barrel", "left", "consumer", "hidden"])],
    ["left", new Set(["hidden"])],
    ["right", new Set(["hidden"])],
    ["hidden", new Set(["beyond"])],
  ]);
  const result = omittedImporters(hops, callers, 1);
  expect(result.total).toBe(2);
  expect([...result.byFile]).toEqual([
    ["barrel", 2],
    ["left", 1],
    ["right", 1],
  ]);
});

it("counts shared and self callers at the depth-zero roots accurately", () => {
  const hops = new Map<string, HopLevel>([
    ["a", 0],
    ["b", 0],
  ]);
  const callers = new Map([
    ["a", new Set(["a", "shared"])],
    ["b", new Set(["b", "shared", "other"])],
  ]);
  const result = omittedImporters(hops, callers, 0);
  expect(result.total).toBe(2);
  expect([...result.byFile]).toEqual([
    ["a", 1],
    ["b", 2],
  ]);
});

it("deduplicates repeated edges and ignores callers of the next hop", () => {
  const edge = (id: string, source: string, target: string): BlastRadiusEdge => ({
    id,
    source,
    target,
    importedSymbols: [],
    importLine: 1,
    isTypeOnly: false,
    isReexport: false,
    isNewCycle: false,
  });
  const edges = [
    edge("1", "left", "leaf"),
    edge("2", "left", "leaf"),
    edge("3", "shared", "left"),
    edge("4", "shared", "left"),
    edge("5", "solo", "shared"),
  ];
  const callers = links(edges, true);
  const hops = radius(["leaf"], callers, 1);
  expect([...hops]).toEqual([
    ["leaf", 0],
    ["left", 1],
  ]);
  const result = omittedImporters(hops, callers, 1);
  expect(result.total).toBe(1);
  expect([...result.byFile]).toEqual([["left", 1]]);
});
