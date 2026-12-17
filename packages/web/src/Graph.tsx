import type { BlastRadiusEdge, BlastRadiusNode } from "@diff-radius/core";
import {
  Background,
  BaseEdge,
  Controls,
  type Edge,
  Handle,
  type Node,
  Position,
  ReactFlow,
  useEdge,
  useNode,
  useReactFlow,
  useViewportStore,
} from "@xyflow/react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { fileBeyondLabel } from "./Depth";
import { directory, edgeKind, height, width } from "./geometry";
import type { Layout, Topology } from "./layout";
import { follow, type Target, type View } from "./review";
import { Delta } from "./ui";

type Props = {
  view: View;
  active: Target | undefined;
  marks: Set<string>;
  open: (target: Target) => void;
};
type Card = Node<
  {
    file: BlastRadiusNode;
    marked: boolean;
    active: boolean;
    related: boolean;
    open: Props["open"];
  },
  "file"
>;
type Folder = Node<{ name: string }, "folder">;
type Link = Edge<
  { edge: BlastRadiusEdge; path: string; related: boolean; active: boolean },
  "import"
>;
const FileNode = memo(function FileNode({ id }: { id: string }) {
  const data = useNode<Card>(id)?.data;
  const density = useViewportStore((s) =>
    s.transform[2] < 0.42 ? "overview" : s.transform[2] < 0.65 ? "compact" : "detail",
  );
  if (!data) return null;
  const { file: n, marked, active, related, open } = data;
  const cue = fileBeyondLabel(n.omittedImporterCount ?? 0, n.hop);
  return (
    <>
      <Handle type="target" position={Position.Left} />
      <button
        type="button"
        aria-pressed={active}
        aria-label={`${n.filePath}, ${n.status}, hop ${n.hop}${cue ? `, ${cue}` : ""}${marked ? ", reviewed" : ""}`}
        title={`${n.filePath} · Hop ${n.hop} · ${n.status} · +${n.additions} −${n.deletions} · ${n.modifiedExports.length} modified exports${cue ? ` · ${cue}` : ""}`}
        data-density={density}
        className={`file-card ${n.hop ? "caller" : "changed"} ${related ? "neighbor" : ""}`}
        onClick={() => open({ id: n.id })}
      >
        <span className="row">
          <strong className="truncate">
            {density === "overview" && /^index\./.test(n.fileName)
              ? (n.filePath.split("/").at(-2) ?? n.fileName)
              : n.fileName}
          </strong>
          {density !== "detail" && marked && <b className="good">✓</b>}
          <span className="hop" title={cue ? cue : undefined}>
            Hop {n.hop}
            {cue && <span aria-hidden="true">…</span>}
          </span>
        </span>
        <span className="path truncate">{directory(n.filePath)}</span>
        <span className="row meta">
          <span className={n.hasNewCycle ? "danger" : ""}>
            {n.hop ? "Importer" : n.status}
            {n.isCycleMember ? (n.hasNewCycle ? " ↻ new" : " ↻") : ""}
          </span>
          {!n.hop && (
            <>
              <Delta file={n} />
              <span title="Modified exports">ƒ {n.modifiedExports.length}</span>
            </>
          )}
          {marked && <b className="good">✓</b>}
        </span>
      </button>
      <Handle type="source" position={Position.Right} />
    </>
  );
});
function GroupNode({ id }: { id: string }) {
  const name = useNode<Folder>(id)?.data.name;
  return (
    <div className="group-box truncate" title={name}>
      {name}
    </div>
  );
}
function ImportEdge({ id }: { id: string }) {
  const data = useEdge<Link>(id)?.data;
  if (!data) return null;
  const { edge, path, related, active } = data;
  const kind = edgeKind(edge.isNewCycle, related);
  return (
    <g className={`wire ${kind} ${active ? "current" : ""}`}>
      <title>{describe(edge)}</title>
      <BaseEdge path={path} markerEnd={`url(#arrow-${kind})`} interactionWidth={18} />
    </g>
  );
}
function describe(e: BlastRadiusEdge) {
  return `${e.source}:${e.importLine} ${e.isReexport ? "re-exports" : "imports"} ${e.importedSymbols.join(", ") || "for side effects"} from ${e.target}${e.isNewCycle ? " · new cycle" : ""}`;
}
const nodeTypes = { file: FileNode, folder: GroupNode },
  edgeTypes = { import: ImportEdge };
const fit = { padding: 18, maxZoom: 1.1 };
function Camera({ layout, active }: { layout: Layout; active: Target | undefined }) {
  const flow = useReactFlow();
  const id = active?.id;
  const paneWidth = useViewportStore((s) => s.width);
  const paneHeight = useViewportStore((s) => s.height);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const p = id && layout.positions.get(id);
      if (!p) {
        void flow.fitView(fit);
        return;
      }
      const { x, y, zoom } = flow.getViewport();
      if (!paneWidth || !paneHeight) return;
      if (
        zoom < 0.65 ||
        p.x * zoom + x < 12 ||
        p.y * zoom + y < 12 ||
        (p.x + width) * zoom + x > paneWidth - 12 ||
        (p.y + height) * zoom + y > paneHeight - 12
      ) {
        const scale = Math.max(zoom, 0.95);
        // Keep context near the perimeter instead of centering half a pane of blank space.
        function offset(center: number, pane: number, extent: number) {
          return Math.min(16, Math.max(pane - extent * scale - 16, pane / 2 - center * scale));
        }
        void flow.setViewport({
          zoom: scale,
          x: offset(
            p.x + width / 2,
            paneWidth,
            Math.max(...layout.groups.map((g) => g.x + g.width)),
          ),
          y: offset(
            p.y + height / 2,
            paneHeight,
            Math.max(...layout.groups.map((g) => g.y + g.height)),
          ),
        });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [flow, id, layout, paneWidth, paneHeight]);
  return null;
}
function Canvas({ layout, view, active, marks, open }: Props & { layout: Layout }) {
  const { nodes, edges } = useMemo(() => {
    const neighbors = new Set<string>();
    const edges: Link[] = view.edges.map((e) => {
      const related = e.source === active?.id || e.target === active?.id;
      if (related) {
        neighbors.add(e.source);
        neighbors.add(e.target);
      }
      return {
        id: encodeURIComponent(e.id),
        type: "import",
        source: encodeURIComponent(e.source),
        target: encodeURIComponent(e.target),
        ariaLabel: describe(e),
        ariaRole: "button",
        domAttributes: {
          onKeyDown: (event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              open(follow(e));
            }
          },
        },
        data: {
          edge: e,
          related,
          active: active?.edge?.id === e.id,
          path: layout.paths.get(e.id) ?? "",
        },
      };
    });
    const groups: Folder[] = layout.groups.map((g) => ({
      id: `group:${g.id}`,
      position: { x: g.x, y: g.y },
      width: g.width,
      height: g.height,
      type: "folder",
      data: { name: g.name },
      focusable: false,
      selectable: false,
      zIndex: -2,
      style: { pointerEvents: "none" },
    }));
    const files: Card[] = view.nodes.map((n) => ({
      id: encodeURIComponent(n.id),
      type: "file",
      position: layout.positions.get(n.id) ?? { x: 0, y: 0 },
      width,
      height,
      focusable: false,
      data: {
        file: n,
        marked: marks.has(n.reviewKey ?? ""),
        active: n.id === active?.id,
        related: neighbors.has(n.id),
        open,
      },
    }));
    return { nodes: [...groups, ...files], edges };
  }, [view, active, layout, marks, open]);
  return (
    <ReactFlow<Card | Folder, Link>
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onEdgeClick={(_, e) => {
        if (e.data) open(follow(e.data.edge));
      }}
      nodesConnectable={false}
      nodesDraggable={false}
      deleteKeyCode={null}
      selectionKeyCode={null}
      minZoom={0.04}
      maxZoom={2}
      fitView
      fitViewOptions={fit}
    >
      <svg aria-hidden="true" width="0" height="0">
        <defs>
          {["normal", "related", "cycle"].map((kind) => (
            <marker
              key={kind}
              id={`arrow-${kind}`}
              markerUnits="userSpaceOnUse"
              markerWidth="10"
              markerHeight="10"
              refX="9"
              refY="5"
              orient="auto"
            >
              <path d="M0,0 L10,5 L0,10 Z" fill={`var(--${kind})`} />
            </marker>
          ))}
        </defs>
      </svg>
      <Background gap={20} size={1} color="var(--dot)" />
      <Controls showInteractive={false} fitViewOptions={fit} />
      <Camera layout={layout} active={active} />
    </ReactFlow>
  );
}
export function Graph(props: Props) {
  const key = useMemo(
    () =>
      JSON.stringify({
        files: props.view.nodes.map((n) => [n.id, n.group]),
        connections: props.view.edges.map((e) => [e.id, e.source, e.target]),
      }),
    [props.view],
  );
  const cache = useRef(new Map<string, Layout>());
  const [state, set] = useState<{ key: string; layout: Layout | null }>();
  useEffect(() => {
    const hit = cache.current.get(key);
    if (hit) {
      set({ key, layout: hit });
      return;
    }
    const worker = new Worker(new URL("./layout.worker.ts", import.meta.url), { type: "module" });
    let done = false;
    function finish(layout: Layout | null) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker.terminate();
      if (layout) {
        const store = cache.current;
        if (store.size >= 4) store.delete(store.keys().next().value ?? "");
        store.set(key, layout);
      }
      set({ key, layout });
    }
    const timer = setTimeout(() => finish(null), 20000);
    worker.onmessage = ({ data }: MessageEvent<Layout | null>) => finish(data);
    worker.onerror = () => finish(null);
    worker.postMessage(JSON.parse(key) as Topology);
    return () => {
      done = true;
      worker.terminate();
      clearTimeout(timer);
    };
  }, [key]);
  if (state?.key !== key) return <p className="message">Mapping dependencies…</p>;
  if (!state.layout) throw Error("Layout unavailable");
  return <Canvas {...props} layout={state.layout} />;
}
