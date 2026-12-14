import type { FileContentPayload } from "@diff-radius/core";
import { CodeView, type CodeViewHandle } from "@pierre/diffs/react";
import { useEffect, useMemo, useRef } from "react";
import { item, jump } from "./code";
import type { Mode } from "./data";
import type { Target } from "./review";
export default function Viewer({
  file,
  mode,
  active,
  dark,
}: {
  file: FileContentPayload;
  mode: Mode;
  active: Target;
  dark: boolean;
}) {
  const ref = useRef<CodeViewHandle<undefined, undefined>>(null);
  const full = mode === "full";
  const items = useMemo(() => {
    const data = item(file, full);
    return data ? [data] : [];
  }, [file, full]);
  const options = useMemo(
    () =>
      ({
        themeType: dark ? "dark" : "light",
        disableFileHeader: true,
        lineDiffType: "word",
        diffStyle: mode === "split" ? "split" : "unified",
        overflow: mode === "split" ? "wrap" : "scroll",
      }) as const,
    [mode, dark],
  );
  const line = active.line;
  useEffect(() => {
    if (!active.line || !full) return;
    const target = jump(active.line);
    const frame = requestAnimationFrame(() => ref.current?.scrollTo(target));
    return () => cancelAnimationFrame(frame);
  }, [full, active]);
  if (!items.length)
    return (
      <p className="message">
        {full || (!file.oldContent && !file.newContent)
          ? "This file is empty."
          : "No text changes. Choose Full file to inspect the source."}
      </p>
    );
  return (
    <CodeView
      ref={ref}
      className="viewer"
      items={items}
      options={options}
      selectedLines={full && line ? { id: "source", range: { start: line, end: line } } : null}
    />
  );
}
