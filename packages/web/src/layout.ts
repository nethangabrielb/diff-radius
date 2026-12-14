import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js";
import { height, width } from "./geometry";
export interface Topology {
  files: readonly (readonly [string, string])[];
  connections: readonly (readonly [string, string, string])[];
}
export { edgeKind } from "./geometry";

const elk = new ELK();
export async function arrange({ files, connections }: Topology) {
  const grouped = new Map<string, ElkNode>();
  const ids = new Map<string, string>();
  const names = new Map<string, string>();
  for (const [path, group] of files) {
    let box = grouped.get(group);
    if (!box) {
      box = {
        id: `g${grouped.size}`,
        children: [],
        layoutOptions: { "elk.padding": "[top=38,left=18,bottom=18,right=18]" },
      };
      grouped.set(group, box);
      names.set(box.id, group);
    }
    const id = `n${ids.size}`;
    ids.set(path, id);
    names.set(id, path);
    box.children?.push({ id, width, height });
  }
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.spacing.nodeNode": "28",
      "elk.layered.spacing.nodeNodeBetweenLayers": "72",
      "elk.layered.spacing.edgeNodeBetweenLayers": "24",
      "elk.aspectRatio": "1.25",
    },
    children: [...grouped.values()],
    edges: connections.map(([, a, b], i) => ({
      id: `e${i}`,
      sources: [ids.get(a) ?? ""],
      targets: [ids.get(b) ?? ""],
    })),
  };
  const result = await elk.layout(graph);
  const positions = new Map<string, { x: number; y: number }>();
  const paths = new Map<string, string>();
  const groups = (result.children ?? []).map((box) => {
    const x = box.x ?? 0,
      y = box.y ?? 0;
    for (const n of box.children ?? [])
      positions.set(names.get(n.id) ?? "", { x: x + (n.x ?? 0), y: y + (n.y ?? 0) });
    return {
      id: box.id,
      x,
      y,
      width: box.width ?? 0,
      height: box.height ?? 0,
      name: names.get(box.id) ?? "",
    };
  });
  for (const box of [result, ...(result.children ?? [])])
    for (const edge of box.edges ?? []) {
      const origin = groups.find((g) => g.id === (edge.container ?? box.id));
      const section = edge.sections?.[0];
      const key = connections[Number(edge.id.slice(1))]?.[0];
      if (!section || !key) throw Error("Missing route");
      const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
      paths.set(
        key,
        `M${points.map((p) => `${p.x + (origin?.x ?? 0)},${p.y + (origin?.y ?? 0)}`).join(" L")}`,
      );
    }
  return { positions, paths, groups };
}
export type Layout = Awaited<ReturnType<typeof arrange>>;
