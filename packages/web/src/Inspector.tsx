import type { BlastRadiusGraph, BlastRadiusNode, FileContentPayload } from "@diff-radius/core";
import { lazy, Suspense, useEffect, useState } from "react";
import { fileBeyondLabel } from "./Depth";
import { fileUrl, load, type Mode, request, verify } from "./data";
import { follow, type Target } from "./review";
import { Boundary, Delta } from "./ui";

const Viewer = lazy(() => import("./Viewer"));
type Common = { graph: BlastRadiusGraph; open: (target: Target) => void };
export function Queue({ graph, open, marks }: Common & { marks: Set<string> }) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const order = graph.reviewOrder.flatMap((id) => byId.get(id) ?? []);
  const next = order.find((n) => !marks.has(n.reviewKey ?? ""));
  return (
    <>
      <div className="bar">
        <h2>Review order</h2>
        <span className="muted">Dependencies first</span>
      </div>
      <div className="scroll">
        {order.length > 0 && (
          <div className="pad row">
            {next ? (
              <button className="primary" type="button" onClick={() => open({ id: next.id })}>
                {next === order[0] ? "Start review" : "Next unreviewed"} →
              </button>
            ) : (
              <strong className="good">✓ Review complete</strong>
            )}
            <span>
              <kbd>k</kbd> Previous　<kbd>j</kbd> Next
            </span>
          </div>
        )}
        {order.map((n) => (
          <button className="entry" type="button" key={n.id} onClick={() => open({ id: n.id })}>
            <span className={marks.has(n.reviewKey ?? "") ? "good number" : "number"}>
              {marks.has(n.reviewKey ?? "") ? "✓" : n.reviewOrder}
            </span>
            <span className="grow">
              <strong>{n.fileName}</strong>{" "}
              <span className={n.hasNewCycle ? "danger" : "muted"}>
                {n.status}
                {n.hasNewCycle ? " · new cycle" : n.isCycleMember ? " · existing cycle" : ""}
              </span>
              <small>{n.filePath}</small>
              {n.modifiedExports.length > 0 && (
                <small className="exports">
                  ƒ {n.modifiedExports.map((s) => s.name).join(", ")}
                </small>
              )}
            </span>
            <Delta file={n} />
          </button>
        ))}
        {!order.length && <p className="message">Changed TS and JS files will appear here.</p>}
      </div>
    </>
  );
}
type Props = Common & {
  node: BlastRadiusNode;
  active: Target;
  mode: Mode;
  change: (mode: Mode) => void;
  dark: boolean;
  wide: boolean;
  expand: () => void;
  close: () => void;
  marked: boolean;
  mark: () => void;
  prev: string | undefined;
  next: string | undefined;
};
export function Inspector({
  graph,
  node,
  active,
  mode,
  change,
  dark,
  wide,
  expand,
  close,
  marked,
  mark,
  prev,
  next,
  open,
}: Props) {
  const [file, setFile] = useState<FileContentPayload | null>();
  const [attempt, retry] = useState(0);
  // Both API modes return the same pair. Keep it across view and line changes, not snapshot changes.
  const [url] = useState(() => fileUrl(node, mode));
  const { filePath, reviewKey } = node;
  useEffect(() => {
    if (attempt) setFile(undefined);
    return load(
      async (signal) => {
        const data = await request<FileContentPayload>(url, signal);
        verify({ filePath, ...(reviewKey ? { reviewKey } : {}) }, data);
        return data;
      },
      setFile,
      () => setFile(null),
    );
  }, [url, filePath, reviewKey, attempt]);
  const links = graph.edges.filter((e) => e.source === node.id || e.target === node.id);
  const omittedNote = fileBeyondLabel(node.omittedImporterCount ?? 0, node.hop);
  return (
    <>
      <div className="bar">
        <button type="button" onClick={close} title="Review order (Esc)">
          ‹ Review order
        </button>
        <span className="muted">
          {node.reviewOrder
            ? `${node.reviewOrder} of ${graph.reviewOrder.length}`
            : `Hop ${node.hop}`}
        </span>
        <button type="button" onClick={expand} className="expand">
          {wide ? "Restore" : "Expand"}
        </button>
      </div>
      <div className="details pad stack">
        <div className="row">
          <strong>{filePath}</strong>
          <Delta file={node} />
        </div>
        <div className="row wrap">
          <span>
            {node.status === "deleted" ? "Deleted · base snapshot" : node.status}
            {node.isCycleMember ? (
              <b className={node.hasNewCycle ? "danger" : ""}>
                {" "}
                · {node.hasNewCycle ? "New" : "Existing"} cycle
              </b>
            ) : null}
          </span>
          {links.length > 0 && (
            <details>
              <summary>Connections ({links.length})</summary>
              <div className="links">
                {links.map((e) => (
                  <button
                    type="button"
                    className="entry"
                    key={e.id}
                    onClick={(event) => {
                      event.currentTarget.closest("details")?.removeAttribute("open");
                      open(follow(e));
                    }}
                  >
                    <span>
                      {e.source}:{e.importLine} → {e.target}
                      <small>
                        {e.isReexport ? "Re-export" : e.isTypeOnly ? "Import type" : "Import"} ·{" "}
                        {e.importedSymbols.join(", ") || "Side effect"}
                        {e.isNewCycle ? " · New cycle" : ""}
                      </small>
                    </span>
                  </button>
                ))}
              </div>
            </details>
          )}
        </div>
        {omittedNote && <p className="muted depth-note">{omittedNote}</p>}
        {node.modifiedExports.length > 0 && (
          <div className="exports">
            Modified exports · {node.modifiedExports.map((s) => s.name).join(", ")}
          </div>
        )}
        <div className="segments">
          {(["unified", "split", "full"] as const).map((m) => (
            <button
              key={m}
              type="button"
              disabled={!!node.hop && m !== "full"}
              aria-pressed={m === mode}
              onClick={() => change(m)}
            >
              {m === "full" ? "Full file" : m}
            </button>
          ))}
        </div>
        {active.edge && (
          <button className="location" type="button" onClick={() => open(active)}>
            L{active.line} · {active.edge.importedSymbols.join(", ") || "Side effect"} →{" "}
            {active.edge.target}
          </button>
        )}
      </div>
      <div className="code">
        {file === null ? (
          <div className="message" role="alert">
            Snapshot unavailable or changed. Retry, or restart the CLI if not watching.{" "}
            <button type="button" onClick={() => retry((n) => n + 1)}>
              Retry
            </button>
          </div>
        ) : file ? (
          <Boundary label="this view" key={mode}>
            <Suspense fallback={<p className="message">Preparing code…</p>}>
              <Viewer file={file} mode={mode} active={active} dark={dark} />
            </Suspense>
          </Boundary>
        ) : (
          <p className="message">Loading file…</p>
        )}
      </div>
      <footer className="bar wrap">
        <button type="button" disabled={!prev} onClick={() => prev && open({ id: prev })}>
          ‹ Prev <kbd>k</kbd>
        </button>
        <button type="button" aria-pressed={marked} disabled={!reviewKey} onClick={mark}>
          {marked ? "✓ Reviewed" : "Mark reviewed"} <kbd>r</kbd>
        </button>
        <button type="button" disabled={!next} onClick={() => next && open({ id: next })}>
          Next <kbd>j</kbd> ›
        </button>
      </footer>
    </>
  );
}
