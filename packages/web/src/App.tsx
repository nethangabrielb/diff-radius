import type { BlastRadiusGraph } from "@diff-radius/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DepthNotices } from "./Depth";
import { Cycles, Export, Search } from "./Dialogs";
import { useGraph } from "./data";
import { Graph } from "./Graph";
import { Inspector, Queue } from "./Inspector";
import {
  chooseMode,
  count,
  project,
  resolve,
  restore,
  shortcut,
  step,
  type Target,
  toggle,
} from "./review";
import { Boundary } from "./ui";

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
export function App() {
  const { graph, failed, offline, retry } = useGraph();
  const [dark, theme] = useState(() => read("radius:theme") === "dark");
  function switchTheme() {
    theme(!dark);
    write("radius:theme", dark ? "light" : "dark");
  }
  return (
    <div data-theme={dark ? "dark" : "light"} className="shell flex h-full flex-col">
      {(failed || offline) && (
        <div role="status" className="warning">
          {failed ? "Analysis unavailable. Retrying…" : "Connection interrupted. Reconnecting…"}{" "}
          {graph && "Showing the last snapshot."}{" "}
          <button type="button" onClick={retry}>
            Refresh graph
          </button>
        </div>
      )}
      {graph ? (
        <Workspace
          key={JSON.stringify([graph.repoRoot, graph.mode, graph.baseRef])}
          graph={graph}
          dark={dark}
          switchTheme={switchTheme}
        />
      ) : (
        <p className="message">
          {failed ? "Check that the local CLI is running." : "Loading comparison…"}
        </p>
      )}
    </div>
  );
}
const storage = "radius:review:v1";
function Workspace({
  graph,
  dark,
  switchTheme,
}: {
  graph: BlastRadiusGraph;
  dark: boolean;
  switchTheme: () => void;
}) {
  const [depth, setDepth] = useState(Math.min(graph.maxDepth, 1));
  const maxDepthButton = useRef<HTMLButtonElement>(null);
  const [target, setTarget] = useState<Target>();
  const [marks, setMarks] = useState(() => restore(read(storage)));
  const [temporary, warn] = useState(false);
  const [modal, show] = useState<"search" | "export" | "cycles" | null>(null);
  const [{ mode }, setMode] = useState(() => chooseMode("unified"));
  const [wide, resize] = useState(false);
  const view = useMemo(() => project(graph, depth), [graph, depth]);
  const active = useMemo(() => resolve(view, target), [view, target]);
  const node = view.nodes.find((n) => n.id === active?.id);
  const open = useCallback(
    (to: Target) => {
      const file = graph.nodes.find((n) => n.id === to.id);
      if (!file) return;
      const dependency = graph.nodes.find((n) => n.id === to.edge?.target);
      setDepth((d) => Math.max(d, file.hop, dependency?.hop ?? 0));
      setTarget(to);
      setMode(({ diff }) => chooseMode(diff, to.edge || file.hop ? "full" : diff));
    },
    [graph.nodes],
  );
  useEffect(() => {
    if (target && !active) setTarget(undefined);
    // Keep explicit edge intent: a bare importer would auto-select a different import.
  }, [target, active]);
  const previous = step(graph.reviewOrder, node?.id, -1),
    next = step(graph.reviewOrder, node?.id, 1);
  const progress = count(graph.nodes, marks);
  function mark() {
    if (!node?.reviewKey) return;
    const updated = toggle(marks, node.reviewKey);
    setMarks(updated);
    warn(!write(storage, JSON.stringify([...updated].slice(-3000))));
  }
  function close() {
    setTarget(undefined);
    resize(false);
    requestAnimationFrame(() => document.getElementById("queue")?.focus());
  }
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      const el = e.target;
      const editable =
        el instanceof HTMLElement &&
        (el.isContentEditable || el.matches("input,textarea,select,[role=textbox]"));
      const key = shortcut(e, editable, !!modal);
      if (!key || (!window.getSelection()?.isCollapsed && key !== "Escape")) return;
      switch (key) {
        case "/":
          show("search");
          break;
        case "Escape":
          if (!node) return;
          close();
          break;
        case "r":
          mark();
          break;
        case "j":
          if (next) open({ id: next });
          break;
        case "k":
          if (previous) open({ id: previous });
          break;
      }
      e.preventDefault();
    }
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  });
  const { stats } = graph;
  const repo = graph.repoRoot.split(/[\\/]/).at(-1);
  const expanded = !!node && wide;
  return (
    <>
      <header>
        <div className="identity">
          <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
            <g fill="none" stroke="currentColor" strokeWidth="2.4">
              <circle cx="7" cy="14" r="4" />
              <path d="M11 14h2c3 0 3-8 7-8M11 14h2c3 0 3 8 7 8" />
              <circle cx="22" cy="6" r="3" />
              <circle cx="22" cy="22" r="3" />
            </g>
          </svg>
          <h1>DiffRadius</h1>
        </div>
        <div className="context">
          <strong className="truncate">{repo}</strong>
          <small className="truncate" title={graph.baseRef}>
            {graph.mode === "staged" ? "Index" : "Working tree"} vs {graph.baseRef}
          </small>
        </div>
        <button
          type="button"
          className="find"
          onClick={() => show("search")}
          aria-label="Search files and exports"
        >
          <span>
            Search <span className="hint">files or exports</span>
          </span>
          <kbd>/</kbd>
        </button>
        <div className="progress" role="status">
          {progress} / {graph.reviewOrder.length} reviewed
          <progress
            aria-label="Changed files reviewed"
            value={progress}
            max={graph.reviewOrder.length || 1}
          />
        </div>
        <button
          type="button"
          className="export-button"
          disabled={!graph.nodes.length}
          onClick={() => show("export")}
          title="Export PR Mermaid and risk summary"
        >
          Export PR ↗
        </button>
        <button
          type="button"
          className="theme"
          aria-label={`Use ${dark ? "light" : "dark"} theme`}
          onClick={switchTheme}
        >
          {dark ? "☀" : "☾"}
        </button>
      </header>
      {temporary && (
        <p className="warning" role="status">
          Storage unavailable. Progress is temporary.
        </p>
      )}
      <main className={expanded ? "wide" : ""}>
        <section className="map" aria-label="Blast radius">
          <div className="bar wrap">
            <div className="row">
              <h2>Blast radius</h2>
              <span className="muted">
                Changed: {stats.hop0Count} · Importers: {view.nodes.length - stats.hop0Count}
              </span>
            </div>
            <div className="row">
              Depth{" "}
              <div className="segments">
                {[0, 1, 2, 3].map((d) => (
                  <button
                    ref={d === graph.maxDepth ? maxDepthButton : undefined}
                    type="button"
                    key={d}
                    disabled={d > graph.maxDepth}
                    title={
                      d > graph.maxDepth
                        ? `CLI computed through depth ${graph.maxDepth}`
                        : `Show through hop ${d}`
                    }
                    aria-pressed={d === Math.min(graph.maxDepth, depth)}
                    onClick={() => setDepth(d)}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
            <DepthNotices
              graph={graph}
              visible={view.nodes.length}
              onShowDepth={(cap) => {
                setDepth(cap);
                maxDepthButton.current?.focus();
              }}
            />
          </div>
          <div className="canvas">
            {graph.nodes.length ? (
              <Boundary label="the dependency map">
                <Graph view={view} active={active} open={open} marks={marks} />
              </Boundary>
            ) : (
              <div className="message">
                <h2>No TS or JS changes</h2>
                <p>Change a source file and run again, or use --watch.</p>
              </div>
            )}
          </div>
          <div className="bar legend wrap">
            <span>Importer → dependency</span>
            {graph.cycles.length > 0 && (
              <button
                type="button"
                onClick={() => show("cycles")}
                title="Inspect all circular dependencies"
              >
                <b className={stats.newCycleCount ? "danger" : ""}>↻ {stats.newCycleCount} new</b> ·{" "}
                {stats.existingCycleCount} existing · View cycles
              </button>
            )}
          </div>
        </section>
        <aside id="queue" tabIndex={-1} aria-label="Review">
          {node && active ? (
            <Inspector
              key={node.reviewKey ?? node.id}
              graph={graph}
              open={open}
              node={node}
              active={active}
              mode={node.hop ? "full" : mode}
              change={(value) => setMode(({ diff }) => chooseMode(diff, value))}
              dark={dark}
              wide={expanded}
              expand={() => resize((v) => !v)}
              close={close}
              marked={marks.has(node.reviewKey ?? "")}
              mark={mark}
              prev={previous}
              next={next}
            />
          ) : (
            <Queue graph={graph} open={open} marks={marks} />
          )}
        </aside>
      </main>
      {modal === "cycles" && <Cycles graph={graph} open={open} close={() => show(null)} />}
      {modal === "search" && <Search graph={graph} open={open} close={() => show(null)} />}
      {modal === "export" && (
        <Export key={graph.generatedAt} graph={graph} close={() => show(null)} />
      )}
    </>
  );
}
