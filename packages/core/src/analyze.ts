import path from "node:path";
import { dependencyPair } from "./dependencies.js";
import { type Change, reviewKey, snapshots, source } from "./git.js";
import { compare, components, links, omittedImporters, order, radius } from "./graph.js";
import type { AnalyzeOptions, BlastRadiusGraph, CycleInfo, ExportedSymbol } from "./types.js";

function modified(
  change: Change | undefined,
  before: ExportedSymbol[] = [],
  after: ExportedSymbol[] = [],
) {
  if (!change) return [];
  const result = new Map<string, ExportedSymbol>();
  for (const [symbols, old] of [
    [after, false],
    [before, true],
  ] as const) {
    for (const symbol of symbols) {
      const hit = change.hunks.some((h) => {
        const start = old ? h.oldStart : h.newStart;
        const count = old ? h.oldLines : h.newLines;
        return count > 0 && start <= symbol.endLine && start + count > symbol.startLine;
      });
      if (hit && !result.has(symbol.name))
        result.set(symbol.name, {
          ...(old ? (after.find((s) => s.name === symbol.name) ?? symbol) : symbol),
          modified: true,
        });
    }
  }
  return [...result.values()].sort((a, b) => a.startLine - b.startLine);
}
export async function analyze(options: AnalyzeOptions): Promise<BlastRadiusGraph> {
  const { root, baseRef, before, after, changes } = await snapshots(options);
  const maxDepth = options.maxDepth ?? 3;
  const changed = [...changes.keys()].filter(source).sort();
  const { base, current } = dependencyPair(before, after);
  const graph = links(current.edges);
  const groups = components(graph);
  const previousCycles = components(links(base.edges));
  // Preserve references broken by a removal, but never feed historical edges to cycle detection.
  const removed = new Map<string, string>();
  for (const file of changed) {
    const change = changes.get(file);
    if (change?.status === "deleted" || change?.status === "renamed")
      removed.set(change.oldPath, file);
  }
  const prior = new Set(
    previousCycles.map((nodes) =>
      JSON.stringify(nodes.map((file) => removed.get(file) ?? file).sort()),
    ),
  );
  const edges = [...current.edges];
  const resolved = new Set(current.edges.map((edge) => edge.id));
  for (const edge of base.edges) {
    const target = removed.get(edge.target);
    if (
      target &&
      (changes.get(edge.source)?.status === "deleted" ||
        before.get(edge.source) === after.get(edge.source)) &&
      !resolved.has(edge.id)
    )
      edges.push({ ...edge, target });
  }
  const callers = links(edges, true);
  const hops = radius(changed, callers, maxDepth);
  const omitted = omittedImporters(hops, callers, maxDepth);
  const cycles: CycleInfo[] = [];
  const membership = new Map<string, CycleInfo>();
  for (const nodes of groups) {
    if (!nodes.some((file) => hops.has(file))) continue;
    const id = JSON.stringify(nodes);
    const cycle: CycleInfo = { id, nodes, status: prior.has(id) ? "existing" : "new" };
    cycles.push(cycle);
    for (const file of nodes) membership.set(file, cycle);
  }
  // Order removed dependencies too, without reporting historical cycles as live.
  const reviewGraph = edges.length === current.edges.length ? graph : links(edges);
  const reviewOrder = order(
    changed,
    reviewGraph,
    callers,
    reviewGraph === graph ? groups : components(reviewGraph),
  );
  const positions = new Map(reviewOrder.map((file, index) => [file, index + 1]));
  const nodes = [...hops]
    .sort(([a, x], [b, y]) => x - y || compare(a, b))
    .map(([file, hop]) => {
      const change = changes.get(file);
      const oldPath = change?.oldPath ?? file;
      const cycle = membership.get(file);
      const omittedCount = omitted.byFile.get(file);
      return {
        id: file,
        reviewKey: reviewKey(
          root,
          options.mode,
          baseRef,
          file,
          change,
          change?.status === "added" ? null : (before.get(oldPath) ?? null),
          after.get(file) ?? null,
        ),
        filePath: file,
        fileName: path.posix.basename(file),
        group: current.groups.get(file) ?? base.groups.get(oldPath) ?? "root",
        hop,
        status: change?.status ?? "unchanged",
        additions: change?.hunks.reduce((sum, h) => sum + h.newLines, 0) ?? 0,
        deletions: change?.hunks.reduce((sum, h) => sum + h.oldLines, 0) ?? 0,
        modifiedExports: modified(change, base.symbols.get(oldPath), current.symbols.get(file)),
        isCycleMember: !!cycle,
        hasNewCycle: cycle?.status === "new",
        reviewOrder: positions.get(file) ?? null,
        ...(omittedCount ? { omittedImporterCount: omittedCount } : {}),
      };
    });
  const visible = edges.filter((e) => hops.has(e.source) && hops.has(e.target));
  for (const edge of visible) {
    const cycle = membership.get(edge.source);
    edge.isNewCycle = cycle?.status === "new" && cycle === membership.get(edge.target);
  }
  const count = (level: number) => nodes.filter((n) => n.hop === level).length;
  const newCycleCount = cycles.filter((c) => c.status === "new").length;
  return {
    repoRoot: root,
    baseRef,
    mode: options.mode,
    generatedAt: new Date().toISOString(),
    maxDepth,
    nextHopImporterCount: omitted.total,
    nodes,
    edges: visible,
    cycles,
    reviewOrder,
    stats: {
      totalNodes: nodes.length,
      hop0Count: changed.length,
      hop1Count: count(1),
      hop2Count: count(2),
      hop3Count: count(3),
      newCycleCount,
      existingCycleCount: cycles.length - newCycleCount,
      modifiedExportCount: nodes.reduce((sum, n) => sum + n.modifiedExports.length, 0),
    },
  };
}
