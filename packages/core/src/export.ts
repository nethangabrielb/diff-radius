import type { BlastRadiusGraph, BlastRadiusNode } from "./types.js";

function label(value: string) {
  return value.replace(/[^a-zA-Z0-9_./@ -]/gu, (char) => `#${char.codePointAt(0)};`);
}
export function toMermaid(graph: BlastRadiusGraph) {
  const beyond = graph.nextHopImporterCount ?? 0;
  const title = `At least ${beyond} more ${beyond === 1 ? "importer" : "importers"} beyond depth ${graph.maxDepth}`;
  const lines = beyond ? ["---", `title: ${title}`, "---", "flowchart LR"] : ["flowchart LR"];
  const ids = new Map<string, string>();
  const groups = new Map<string, BlastRadiusNode[]>();
  for (const node of graph.nodes) {
    ids.set(node.id, `n${ids.size}`);
    const members = groups.get(node.group) ?? [];
    members.push(node);
    groups.set(node.group, members);
  }
  let i = 0;
  for (const [group, nodes] of groups) {
    lines.push(`  subgraph g${i++}["${label(group)}"]`);
    for (const node of nodes) lines.push(`    ${ids.get(node.id)}["${label(node.filePath)}"]`);
    lines.push("  end");
  }
  for (const edge of graph.edges)
    lines.push(`  ${ids.get(edge.source)} --> ${ids.get(edge.target)}`);
  for (const node of graph.nodes) {
    const styles = [];
    if (!node.hop) styles.push("fill:#dbeafe", "color:#172554");
    if (node.hasNewCycle) styles.push("stroke:#dc2626", "stroke-width:2px");
    if (styles.length) lines.push(`  style ${ids.get(node.id)} ${styles.join(",")}`);
  }
  graph.edges.forEach((edge, index) => {
    if (edge.isNewCycle) lines.push(`  linkStyle ${index} stroke:#dc2626,stroke-dasharray:5 4`);
  });
  return lines.join("\n");
}
export function toRiskSummary(graph: BlastRadiusGraph) {
  const s = graph.stats;
  const beyond = graph.nextHopImporterCount ?? 0;
  return [
    beyond
      ? `| Risk summary (included through depth ${graph.maxDepth}) | Count |`
      : "| Risk summary | Count |",
    "| --- | ---: |",
    `| Changed files | ${s.hop0Count} |`,
    `| Modified exports | ${s.modifiedExportCount} |`,
    `| Direct importers | ${s.hop1Count} |`,
    `| Indirect importers | ${s.hop2Count + s.hop3Count} |`,
    `| New cycles | ${s.newCycleCount} |`,
    `| Existing cycles | ${s.existingCycleCount} |`,
    ...(beyond ? [`| More importers beyond depth ${graph.maxDepth} (at least) | ${beyond} |`] : []),
  ].join("\n");
}
