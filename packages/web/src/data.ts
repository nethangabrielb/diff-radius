import type { BlastRadiusGraph, FileContentPayload } from "@diff-radius/core";
import { useEffect, useRef, useState } from "react";
export type Mode = "split" | "unified" | "full";
type Snapshot = Pick<FileContentPayload, "filePath" | "reviewKey">;
export function fileUrl(node: Snapshot, mode: Mode) {
  return `/api/file?${new URLSearchParams({ path: node.filePath, mode: mode === "full" ? "full" : "diff" })}`;
}
export function verify(node: Snapshot, file: Snapshot) {
  if (node.filePath !== file.filePath || node.reviewKey !== file.reviewKey)
    throw Error("Snapshot changed");
}
export async function request<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
  });
  if (!response.ok) throw Error("Unavailable");
  return response.json();
}
export function load<T>(
  get: (signal: AbortSignal) => Promise<T>,
  publish: (value: T) => void,
  failed: () => void,
) {
  const controller = new AbortController();
  const signal = controller.signal;
  void get(signal).then(
    (value) => {
      if (!signal.aborted) publish(value);
    },
    () => {
      if (!signal.aborted) failed();
    },
  );
  return () => controller.abort();
}
// Serialize graph reads. A notification during a read invalidates that result and queues just one successor.
export function refresh<T>(
  get: (signal: AbortSignal) => Promise<T>,
  publish: (value: T) => void,
  failed: () => void,
) {
  let queued = false;
  let cancel: (() => void) | undefined;
  function finish(commit: () => void) {
    cancel = undefined;
    if (queued) run();
    else commit();
  }
  function run() {
    if (cancel) {
      queued = true;
      return;
    }
    queued = false;
    cancel = load(
      get,
      (v) => finish(() => publish(v)),
      () => finish(failed),
    );
  }
  return { run, stop: () => cancel?.() };
}
export function useGraph() {
  const [graph, setGraph] = useState<BlastRadiusGraph>();
  const [offline, setOffline] = useState(false);
  const [failed, setFailed] = useState(false);
  const retry = useRef<() => void>(() => {});
  useEffect(() => {
    let timer: number | undefined;
    const events = new EventSource("/api/events");
    const reader = refresh(
      (signal) => request<BlastRadiusGraph>("/api/graph", signal),
      (next) => {
        clearTimeout(timer);
        setFailed(false);
        setGraph((old) =>
          old?.generatedAt === next.generatedAt && old.repoRoot === next.repoRoot ? old : next,
        );
      },
      () => {
        setFailed(true);
        clearTimeout(timer);
        timer = window.setTimeout(reader.run, 3000);
      },
    );
    retry.current = reader.run;
    events.onopen = () => {
      setOffline(false);
      reader.run();
    };
    events.onerror = () => setOffline(true);
    events.addEventListener("graph-updated", reader.run);
    reader.run();
    return () => {
      events.close();
      events.removeEventListener("graph-updated", reader.run);
      reader.stop();
      clearTimeout(timer);
    };
  }, []);
  return { graph, offline, failed, retry: () => retry.current() };
}
export async function copy(
  text: string,
  write: (text: string) => Promise<void>,
  fallback: () => void,
) {
  try {
    await write(text);
    return true;
  } catch {
    fallback();
    return false;
  }
}
