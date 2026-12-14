import { execFile } from "node:child_process";
import { type FSWatcher, lstatSync, readdirSync, watch } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { type AnalyzeOptions, analyze, type BlastRadiusGraph } from "@diff-radius/core";
import { checkCheckout } from "./files.js";

// Watch directories rather than inodes: editors and Git replace files atomically.
// Avoid recursive fs.watch walking dependency trees and links outside the repo.
async function subscribe(cwd: string, changed: () => void) {
  const git = async (flag: string) =>
    (await promisify(execFile)("git", ["rev-parse", flag], { cwd })).stdout.replace(/\r?\n$/, "");
  const root = await git("--show-toplevel");
  const gitDir = await git("--absolute-git-dir");
  const watchers = new Map<string, FSWatcher>();
  function close() {
    for (const watcher of watchers.values()) watcher.close();
    watchers.clear();
  }
  function listen(dir: string, listener: (event: string, name: string | null) => void) {
    const watcher = watch(dir, listener);
    watchers.set(dir, watcher);
    watcher.on("error", () => {
      watcher.close();
      watchers.delete(dir);
      rescan = true;
      changed();
    });
  }
  const excluded = /^(?:node_modules|dist|build|\.git)$|^\.env/i;
  let rescan = true;
  function scan(dir: string) {
    if (!watchers.has(dir))
      listen(dir, (event, name) => {
        if (!name) {
          rescan = true;
          changed();
          return;
        }
        if (name === ".git" && dir === root) {
          watchers.get(gitDir)?.close();
          watchers.delete(gitDir);
          changed();
          return;
        }
        if (excluded.test(name)) return;
        if (event === "rename") {
          const child = path.join(dir, name);
          const wasDirectory = watchers.has(child);
          if (wasDirectory) {
            for (const [key, watcher] of watchers)
              if (key === child || key.startsWith(child + path.sep)) {
                watcher.close();
                watchers.delete(key);
              }
          }
          try {
            if (wasDirectory || lstatSync(child, { throwIfNoEntry: false })?.isDirectory()) {
              rescan = true;
              changed();
              return;
            }
          } catch {
            rescan = true;
            changed();
            return;
          }
        }
        if (
          /\.(?:[cm]?[jt]s|[jt]sx)$|^(?:package|[jt]sconfig(?:\..+)?)\.json$|^\.gitignore$/.test(
            name,
          )
        )
          changed();
      });
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && !excluded.test(entry.name)) scan(path.join(dir, entry.name));
    }
  }
  function refresh() {
    if (!watchers.has(gitDir))
      listen(gitDir, (_, name) => {
        if (!name || name === "index" || name === "HEAD") changed();
      });
    if (rescan) {
      scan(root);
      rescan = false;
    }
  }
  try {
    refresh();
  } catch (error) {
    close();
    throw error;
  }
  return { close, refresh };
}

export async function graphStore(options: AnalyzeOptions, live: boolean, notify: () => void) {
  let graph: BlastRadiusGraph | undefined;
  let root = options.cwd;
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;
  let stopped = false;
  let dirty = false;
  let retry = 500;
  function schedule(ms = 150) {
    if (stopped) return;
    dirty = true;
    clearTimeout(timer);
    if (!running)
      timer = setTimeout(() => {
        running = rebuild();
      }, ms);
  }
  const subscription = live ? await subscribe(options.cwd, () => schedule()) : undefined;
  async function rebuild() {
    dirty = false;
    try {
      await checkCheckout(root);
      if (stopped) return;
      subscription?.refresh();
      const next = await analyze({ ...options, cwd: root });
      if (next.repoRoot !== root) throw new Error("Repository changed.");
      if (!dirty && !stopped) {
        graph = next;
        notify();
      }
      retry = 500;
    } catch {
      // Invalidate connected clients once, not on every retry.
      if (graph && !stopped) {
        graph = undefined;
        notify();
      }
    } finally {
      running = undefined;
      if (dirty) schedule();
      else if (!graph) {
        schedule(retry);
        retry = Math.min(5000, retry * 2);
      }
    }
  }
  async function close() {
    stopped = true;
    clearTimeout(timer);
    subscription?.close();
    await running;
  }
  try {
    // Queue any edits during the first analysis without racing a second analysis.
    running = analyze(options).then((result) => {
      if (!dirty) graph = result;
      root = result.repoRoot;
    });
    await running;
    running = undefined;
    if (dirty) schedule();
    return { get: () => graph, close };
  } catch (error) {
    running = undefined;
    await close();
    throw error;
  }
}
