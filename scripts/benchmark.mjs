import { analyze } from "../packages/core/dist/index.js";

const cwd = process.argv[2];
if (!cwd) throw new Error("Usage: node scripts/benchmark.mjs <repository>");

async function measure() {
  const start = performance.now();
  const graph = await analyze({ cwd, mode: "working" });
  const ms = performance.now() - start;
  if (!graph.stats.hop0Count) throw new Error("Choose a repository with TS or JS changes.");
  const { nodes, edges, stats } = graph;
  return { ms, nodes: nodes.length, edges: edges.length, changed: stats.hop0Count };
}

const first = await measure();
const times = [];
for (let i = 0; i < 5; i++) {
  const run = await measure();
  if (run.nodes !== first.nodes || run.edges !== first.edges || run.changed !== first.changed)
    throw new Error("Graph counts changed during the benchmark. Retry with a stable diff.");
  times.push(run.ms);
}
times.sort((a, b) => a - b);
console.log({
  node: process.version,
  changed: first.changed,
  nodes: first.nodes,
  edges: first.edges,
  firstMs: first.ms,
  medianMs: times[2],
  warmMs: times,
});
