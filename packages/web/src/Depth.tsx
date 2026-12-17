import type { BlastRadiusGraph } from "@diff-radius/core";

type DepthGraph = Pick<BlastRadiusGraph, "maxDepth" | "nextHopImporterCount" | "nodes">;
type BeyondGraph = Pick<BlastRadiusGraph, "maxDepth" | "nextHopImporterCount">;

function importerWord(count: number) {
  return count === 1 ? "importer" : "importers";
}

export function fileBeyondLabel(count: number, depth: number) {
  return count > 0 ? `${count} direct ${importerWord(count)} outside depth ${depth}` : "";
}

export function BeyondMessage({ graph, period = false }: { graph: BeyondGraph; period?: boolean }) {
  const count = graph.nextHopImporterCount ?? 0;
  if (!count) return null;
  return (
    <>
      {beyondLabel(count, graph.maxDepth)}
      {graph.maxDepth < 3 && (
        <span>
          {" · "}Rerun with <code>--max-depth 3</code>
        </span>
      )}
      {period && "."}
    </>
  );
}

function beyondLabel(count: number, depth: number) {
  return `At least ${count} more ${importerWord(count)} beyond depth ${depth}`;
}

export function DepthNotices({
  graph,
  visible,
  onShowDepth,
}: {
  graph: DepthGraph;
  visible: number;
  onShowDepth: (depth: number) => void;
}) {
  const hidden = Math.max(0, graph.nodes.length - visible);
  const beyond = graph.nextHopImporterCount ?? 0;
  if (!hidden && !beyond) return null;
  return (
    <div className="row wrap depth-notes" role="status">
      {hidden > 0 && (
        <span>
          {hidden} {hidden === 1 ? "file" : "files"} hidden by depth{" "}
          <button type="button" onClick={() => onShowDepth(graph.maxDepth)}>
            Show depth {graph.maxDepth}
          </button>
        </span>
      )}
      {beyond > 0 && (
        <span>
          <BeyondMessage graph={graph} />
        </span>
      )}
    </div>
  );
}
