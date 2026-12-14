import type { BlastRadiusEdge, BlastRadiusGraph, BlastRadiusNode } from "@diff-radius/core";
import type { Mode } from "./data";

export function chooseMode(diff: Exclude<Mode, "full">, mode: Mode = diff) {
  return { diff: mode === "full" ? diff : mode, mode };
}
export type View = Pick<BlastRadiusGraph, "nodes" | "edges">;
export type Target = { id: string; edge?: BlastRadiusEdge; line?: number };
export function project(graph: View & Pick<BlastRadiusGraph, "maxDepth">, depth: number): View {
  const nodes = graph.nodes.filter((n) => n.hop <= Math.min(depth, graph.maxDepth));
  const ids = new Set(nodes.map((n) => n.id));
  return { nodes, edges: graph.edges.filter((e) => ids.has(e.source) && ids.has(e.target)) };
}
export function follow(edge: BlastRadiusEdge): Target {
  return { id: edge.source, line: edge.importLine, edge };
}
// Edge IDs contain the import's ordinal, which can change during watch updates.
function currentImport(edges: BlastRadiusEdge[], selected: BlastRadiusEdge) {
  const matches = edges.filter(
    (e) =>
      e.source === selected.source &&
      e.target === selected.target &&
      e.isTypeOnly === selected.isTypeOnly &&
      e.isReexport === selected.isReexport &&
      e.importedSymbols.length === selected.importedSymbols.length &&
      e.importedSymbols.every((name, i) => name === selected.importedSymbols[i]),
  );
  return matches.length === 1 ? matches[0] : matches.find((e) => e.id === selected.id);
}
export function resolve(view: View, target: Target | undefined): Target | undefined {
  if (!target) return;
  const node = view.nodes.find((n) => n.id === target.id);
  if (!node) return;
  const selected = target.edge;
  const edge = selected
    ? currentImport(view.edges, selected)
    : node.hop
      ? view.edges.find(
          (e) =>
            e.source === node.id && view.nodes.some((n) => n.id === e.target && n.hop < node.hop),
        )
      : undefined;
  return edge ? follow(edge) : { id: node.id };
}
export function search(nodes: BlastRadiusNode[], query: string) {
  const q = query.trim().toLowerCase();
  return nodes.filter(
    (n) =>
      n.filePath.toLowerCase().includes(q) ||
      n.modifiedExports.some((s) => s.name.toLowerCase().includes(q)),
  );
}
export function step(order: string[], id: string | undefined, direction: 1 | -1) {
  const index = id ? order.indexOf(id) : -1;
  return order[index < 0 ? (direction === 1 ? 0 : order.length - 1) : index + direction];
}
export function toggle(keys: Set<string>, key: string) {
  const next = new Set(keys);
  if (!next.delete(key)) next.add(key);
  return next;
}
export function count(nodes: BlastRadiusNode[], keys: Set<string>) {
  return nodes.filter((n) => !n.hop && n.reviewKey && keys.has(n.reviewKey)).length;
}
export function restore(raw: string | null): Set<string> {
  try {
    const list: unknown = JSON.parse(raw ?? "[]");
    if (Array.isArray(list))
      return new Set(list.filter((k) => typeof k === "string" && /^[a-f0-9]{64}$/.test(k)));
  } catch {
    /* Corrupt storage is not evidence of review. */
  }
  return new Set();
}
export function shortcut(e: Partial<KeyboardEvent>, editable: boolean, modal: boolean) {
  if (
    editable ||
    modal ||
    e.defaultPrevented ||
    e.isComposing ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.shiftKey ||
    e.repeat
  )
    return;
  switch (e.key) {
    case "j":
    case "k":
    case "r":
    case "/":
    case "Escape":
      return e.key;
  }
}
