import type { BlastRadiusGraph } from "@diff-radius/core";
import { useEffect, useRef, useState } from "react";
import { BeyondMessage } from "./Depth";
import { copy, load, request } from "./data";
import { search, type Target } from "./review";
import { Dialog } from "./ui";

type Props = { graph: BlastRadiusGraph; close: () => void };
export function Search({ graph, close, open }: Props & { open: (target: Target) => void }) {
  const [query, change] = useState("");
  const [index, move] = useState(0);
  const matches = search(graph.nodes, query);
  const current = Math.min(index, Math.max(0, matches.length - 1));
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Newer Chromium returns a promise, not a React cleanup function.
    list.current?.children[current]?.scrollIntoView({ block: "nearest" });
  }, [current]);
  function choose(id: string) {
    close();
    open({ id });
  }
  return (
    <Dialog title="Find file or export" close={close}>
      <input
        type="text"
        autoComplete="off"
        spellCheck={false}
        aria-label="File path or modified export"
        placeholder="Search all hops by path or export…"
        value={query}
        onChange={(e) => {
          change(e.target.value);
          move(0);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            move(
              Math.max(0, Math.min(matches.length - 1, current + (e.key === "ArrowDown" ? 1 : -1))),
            );
          }
          const hit = matches[current];
          if (e.key === "Enter" && hit) choose(hit.id);
        }}
      />
      <div ref={list} className="results">
        {matches.map((n, i) => (
          <button
            type="button"
            className="entry"
            key={n.id}
            aria-current={i === current}
            onClick={() => choose(n.id)}
          >
            <span>
              {n.filePath}
              <small>{n.modifiedExports.map((s) => s.name).join(", ")}</small>
            </span>
            <span className="hop">Hop {n.hop}</span>
          </button>
        ))}
        {!matches.length && <p className="message">No matches. Try a shorter name or path.</p>}
      </div>
      <div className="bar muted" aria-live="polite">
        Matches: {matches.length} · ↑ ↓ navigate · Enter to open{" "}
        <span className="sr-only">{matches[current]?.filePath}</span>
      </div>
    </Dialog>
  );
}
export function Cycles({ graph, close, open }: Props & { open: (target: Target) => void }) {
  const files = new Set(graph.nodes.map((n) => n.id));
  return (
    <Dialog title="Circular dependencies" close={close}>
      <div className="results">
        {graph.cycles
          .toSorted((a, b) => b.status.localeCompare(a.status))
          .map((c) => (
            <section key={c.id}>
              <h2 className={`pad ${c.status === "new" ? "danger" : ""}`}>
                {c.status === "new" ? "New cycle" : "Existing cycle"} · Files: {c.nodes.length}
              </h2>
              {c.nodes.map((id) => (
                <button
                  type="button"
                  className="entry"
                  key={id}
                  disabled={!files.has(id)}
                  onClick={() => {
                    close();
                    open({ id });
                  }}
                >
                  {id}
                  {!files.has(id) && <small>Outside computed depth</small>}
                </button>
              ))}
            </section>
          ))}
      </div>
    </Dialog>
  );
}
type Output = { generatedAt: string; summary: string; mermaid: string };
export function Export({ graph, close }: Props) {
  const [output, set] = useState<Output | null>();
  const [kind, select] = useState<"summary" | "mermaid" | "both">("both");
  const [notice, tell] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(
    () =>
      load(
        (signal) => request<Output>("/api/export", signal),
        (data) => set(data.generatedAt === graph.generatedAt ? data : null),
        () => set(null),
      ),
    [graph.generatedAt],
  );
  const text = output
    ? kind === "both"
      ? `${output.summary}\n\n\`\`\`mermaid\n${output.mermaid}\n\`\`\``
      : output[kind]
    : "";
  async function save() {
    const success = await copy(
      text,
      (value) => navigator.clipboard.writeText(value),
      () => area.current?.select(),
    );
    if (area.current?.value === text)
      tell(success ? "Copied" : "Selected text. Press Ctrl+C or ⌘C to copy.");
  }
  return (
    <Dialog title="Export for pull request" close={close}>
      <div className="pad stack">
        <p>
          Files: {graph.nodes.length} · Includes all hops through depth {graph.maxDepth}, regardless
          of the canvas filter. <BeyondMessage graph={graph} period />
        </p>
        <div className="segments">
          {(["both", "mermaid", "summary"] as const).map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={kind === k}
              onClick={() => {
                select(k);
                tell("");
              }}
            >
              {k === "both" ? "PR Markdown" : k === "summary" ? "Risk summary" : "Mermaid"}
            </button>
          ))}
        </div>
        {output ? (
          <>
            <textarea ref={area} aria-label="Export text" value={text} readOnly rows={14} />
            <div className="row">
              <span role="status">{notice}</span>
              <button type="button" className="primary" onClick={save}>
                Copy {kind === "both" ? "Markdown" : kind}
              </button>
            </div>
          </>
        ) : (
          <p role="status">
            {output === null
              ? "Export unavailable or graph changed. Close and reopen to retry."
              : "Preparing export…"}
          </p>
        )}
      </div>
    </Dialog>
  );
}
