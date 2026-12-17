import type { BlastRadiusEdge, HopLevel } from "./types.js";

type Links = Map<string, Set<string>>;
export function links(edges: BlastRadiusEdge[], reverse = false) {
  const result: Links = new Map();
  for (const { source, target } of edges) {
    const [from, to] = reverse ? ([target, source] as const) : ([source, target] as const);
    const neighbors = result.get(from) ?? new Set<string>();
    neighbors.add(to);
    result.set(from, neighbors);
  }
  return result;
}
export function radius(changed: string[], callers: Links, maxDepth: HopLevel) {
  const distances = new Map<string, HopLevel>();
  for (const file of changed) distances.set(file, 0);
  for (const [file, hop] of distances) {
    if (hop >= maxDepth) continue;
    for (const caller of callers.get(file) ?? [])
      if (!distances.has(caller)) distances.set(caller, (hop + 1) as HopLevel);
  }
  return distances;
}

export function omittedImporters(hops: Map<string, HopLevel>, callers: Links, maxDepth: HopLevel) {
  const total = new Set<string>();
  const byFile = new Map<string, number>();
  for (const [file, hop] of hops) {
    if (hop !== maxDepth) continue;
    let count = 0;
    for (const caller of callers.get(file) ?? []) {
      if (hops.has(caller)) continue;
      count += 1;
      total.add(caller);
    }
    if (count) byFile.set(file, count);
  }
  return { total: total.size, byFile };
}

// Iterative Tarjan: a long import chain must not exhaust the JavaScript call stack.
export function components(graph: Links) {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const active = new Set<string>();
  const stack: string[] = [];
  const groups: string[][] = [];
  function enter(file: string) {
    low.set(file, index.size);
    index.set(file, index.size);
    active.add(file);
    stack.push(file);
    return { file, children: (graph.get(file) ?? new Set<string>()).values() };
  }
  for (const start of graph.keys()) {
    if (index.has(start)) continue;
    const frames = [enter(start)];
    while (frames.length) {
      const frame = frames.at(-1);
      if (!frame) break;
      const { file, children } = frame;
      const next = children.next();
      if (!next.done) {
        const child = next.value;
        if (!index.has(child)) frames.push(enter(child));
        else if (active.has(child))
          low.set(file, Math.min(low.get(file) ?? Infinity, index.get(child) ?? Infinity));
        continue;
      }
      frames.pop();
      const parent = frames.at(-1)?.file;
      if (parent) low.set(parent, Math.min(low.get(parent) ?? Infinity, low.get(file) ?? Infinity));
      if (low.get(file) !== index.get(file)) continue;
      const members: string[] = [];
      while (stack.length) {
        const member = stack.pop();
        if (!member) break;
        members.push(member);
        active.delete(member);
        if (member === file) break;
      }
      if (members.length > 1 || graph.get(file)?.has(file)) groups.push(members.sort());
    }
  }
  return groups.sort(([a = ""], [b = ""]) => compare(a, b));
}
export function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Collapse cycles before ordering: a caller of a cycle is not itself a cycle breaker.
export function order(changed: string[], graph: Links, callers: Links, cycles: string[][]) {
  const owner = new Map<string, string>();
  for (const members of cycles)
    for (const member of members) owner.set(member, members[0] ?? member);
  const component = (file: string) => owner.get(file) ?? file;
  const pending = new Map<string, Set<string>>();
  const dependencies = new Map<string, Set<string>>();
  for (const file of changed) {
    const key = component(file);
    const members = pending.get(key) ?? new Set();
    members.add(file);
    pending.set(key, members);
  }
  for (const [file, imports] of graph) {
    const key = component(file);
    const deps = dependencies.get(key) ?? new Set();
    for (const dep of imports) if (component(dep) !== key) deps.add(component(dep));
    dependencies.set(key, deps);
  }
  // Preserve dependencies through unchanged intermediaries.
  const needs = new Map<string, Set<string>>();
  for (const key of pending.keys()) {
    const seen = new Set(dependencies.get(key));
    const required = new Set<string>();
    for (const child of seen) {
      if (pending.has(child)) required.add(child);
      else for (const dep of dependencies.get(child) ?? []) seen.add(dep);
    }
    needs.set(key, required);
  }
  const result: string[] = [];
  while (pending.size) {
    const ready: string[] = [];
    for (const [key, members] of pending) if (!needs.get(key)?.size) ready.push(...members);
    const degree = (file: string) =>
      Array.from(graph.get(file) ?? []).filter((dep) => pending.get(component(file))?.has(dep))
        .length;
    const impact = (file: string) => callers.get(file)?.size ?? 0;
    ready.sort((a, b) => degree(a) - degree(b) || impact(b) - impact(a) || compare(a, b));
    const file = ready[0];
    if (!file) throw new Error("Unexpected cycle in condensed graph");
    result.push(file);
    const key = component(file);
    const members = pending.get(key);
    members?.delete(file);
    if (!members?.size) {
      pending.delete(key);
      for (const deps of needs.values()) deps.delete(key);
    }
  }
  return result;
}
