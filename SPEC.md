# DiffRadius (`diff-radius`) — Technical & Product Specification

## 1. Overview & Mission

**DiffRadius** is an open-source, local-first visual PR blast-radius and code diff review workbench for TypeScript and JavaScript repositories.

Modern agentic and multi-file workflows routinely produce 15–30 file diffs, making human review—not code generation—the primary bottleneck. Alphabetical diffs destroy dependency context, heavy IDEs add friction for terminal-first workflows, and whole-repo dependency graphs turn into unreadable hairballs.

DiffRadius solves this with a zero-config CLI (`npx diff-radius`) that launches a calm, fast localhost workbench centered strictly on the active `git diff`:

1. **Exact Blast Radius:** Maps directly modified files & exported symbols (**Hop 0**) to direct callers/importers (**Hop 1**) and downstream consumers (**Hop 2–3**).
2. **New Cycle Detection:** Diffs `<base>` vs. `HEAD` dependency graphs to flag **newly introduced circular dependencies** separately from pre-existing cycles.
3. **Topological Review Order:** Guides reviewers through Hop 0 files leaf-dependencies first, inside a syntax-highlighted diff drawer, without opening an editor.
4. **PR Export:** Generates a copy-ready Mermaid diagram and Markdown risk summary for PR descriptions.

---

## 2. Core Principles & Non-Negotiables

- **Local-first & Private:** Zero backend, zero accounts, zero telemetry. The local server binds to `127.0.0.1` only.
- **Harness-agnostic:** Reads standard `git` state and TS/JS source files only. No coupling to any AI CLI or vendor log format.
- **Zero-config:** Works out of the box in single-package repos and monorepos using existing `tsconfig.json` and `package.json` metadata.
- **Anti-clutter Graph UX:** Left-to-right layered ELK layout grouped by workspace package or top-level directory; opens at **Hop 0 + Hop 1** by default with instant depth toggling (`0 / 1 / 2 / 3`) and quick search.
- **Native-feeling Speed:** Sub-second parse and module resolution on typical TS/JS repos via Rust-backed `oxc-parser` and `oxc-resolver`.

---

## 3. CLI Specification (`diff-radius`)

### Commands & Flags

| Invocation                      | Behavior                                                                             |
| ------------------------------- | ------------------------------------------------------------------------------------ |
| `diff-radius`                   | Diffs uncommitted + staged changes against `HEAD` (default).                         |
| `diff-radius <base>`            | Diffs current working state against `<base>` ref or commit (e.g., `main`, `HEAD~3`). |
| `diff-radius --staged`          | Diffs staged index changes only against `HEAD`.                                      |
| `diff-radius --watch`           | Watches repository files and pushes live graph updates to the browser over SSE.      |
| `diff-radius --port <port>`     | Sets preferred localhost port (defaults to `4321`, auto-increments if occupied).     |
| `diff-radius --no-open`         | Starts the server and prints the URL without opening a browser tab.                  |
| `diff-radius --max-depth <0-3>` | Sets maximum computed blast-radius depth (default `3`; UI opens at `1`).             |

### Browser Auto-Open

Opens `http://127.0.0.1:<port>` safely via `node:child_process` `execFile` (never shell string interpolation):

- macOS: `open`
- WSL2: `wslview` (with fallback to `cmd.exe /c start`)
- Linux: `xdg-open`

---

## 4. Architecture & Package Boundaries

```text
diff-radius/
├── packages/
│   ├── core/    # @diff-radius/core — pure git + AST + graph analysis library
│   ├── cli/     # diff-radius — CLI entrypoint, local HTTP/SSE server, static SPA host
│   └── web/     # @diff-radius/web — React 19 + React Flow v13 + ELK + @pierre/diffs UI
└── fixtures/    # Small realistic TS repo fixtures for automated core tests
```

### 4.1 `packages/core` (`@diff-radius/core`)

Pure analysis engine with no HTTP server or browser dependencies.

1. **Git Adapter (`execFile` only):**
   - Resolves repo root via `git rev-parse --show-toplevel`.
   - Parses changed files and line-level hunks via `git diff --unified=0 --no-color` (plus `--cached` for staged mode, and `git status --porcelain=v1 -z` for untracked files in working-tree mode).
   - Reads historical file snapshots from `<base>` via `git show <base>:<path>` for base-graph cycle comparison and before/after diffs.
2. **AST & Resolution Engine (`oxc-parser` + `oxc-resolver`):**
   - Scans TS/JS source files (`.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`), respecting `.gitignore` and skipping `node_modules`, `dist`, `build`, and `.git`.
   - Uses `oxc-parser` (`parseSync`) to extract:
     - Static ESM `import` declarations (default, named, namespace, side-effect) with source line numbers.
     - Re-exports (`export { a } from './x'`, `export * from './x'`) to trace through barrel files accurately.
     - Dynamic `import('...')` and CommonJS `require('...')` calls with string-literal specifiers.
     - Exported symbol declarations (`function`, `class`, `const`/`let`/`var`, `type`, `interface`, `enum`, `export default`) with 1-based start/end line ranges.
   - Uses `oxc-resolver` (`ResolverFactory` with `tsconfig: "auto"`) to resolve relative paths, `tsconfig.json` path aliases, and workspace package imports into canonical repo-relative file paths. External `node_modules` imports are excluded from internal blast-radius nodes.
3. **Blast-Radius & Symbol Impact Engine:**
   - Marks directly modified/added/deleted TS/JS files as **Hop 0**.
   - Intersects modified diff line ranges with exported symbol ranges to identify `modifiedExports` per Hop 0 file.
   - Runs reverse BFS along importer edges up to `maxDepth` (default `3`), assigning shortest hop distance (`1`, `2`, `3`) to downstream files.
   - After BFS completes, counts distinct direct importer files of files at the depth cap that are outside the computed radius: once globally (`nextHopImporterCount`) and per cap file when positive (`omittedImporterCount`). Only the next hop is counted, never transitive expansion. The global count is an at-least lower bound beyond the cap; the per-file count is exact. Hops, nodes/edges, stats, review order and cycle metadata stay full; cycle metadata can still name members outside depth, and the new counts add no hidden paths. Absence of the new fields in older snapshots means unknown.
   - Tracks which imported specifiers/symbols connect each edge and records exact 1-based `importLine` positions so clicking an edge jumps straight to the import statement.
4. **Cycle Diffing (Tarjan's SCC):**
   - Runs Tarjan's strongly connected components algorithm on the `HEAD`/working dependency graph and compares against the `<base>` dependency graph.
   - Classifies every detected cycle touching the blast radius as `status: "new"` (introduced by this diff) or `status: "existing"`.
5. **Topological Review Order:**
   - Computes a deterministic topological ordering of Hop 0 files (dependencies before their callers) so reviewers understand leaf changes before inspecting consumers.
   - Breaks ties and cycles deterministically by in-degree, hop impact, and lexicographical path.
6. **Mermaid & Risk Summary Generator:**
   - Emits a clean `flowchart LR` Mermaid diagram grouped by package/folder, highlighting Hop 0 changes and newly introduced cycles, paired with a concise Markdown risk summary table.
   - Preserves that output exactly when the computed graph is not truncated. When `nextHopImporterCount > 0`, Mermaid gets a YAML `title` before `flowchart LR` stating "At least N more importer(s) beyond depth D" (fixed words and numbers only; no paths or synthetic nodes/edges), and the risk table scopes its header to the included graph with an extra beyond-depth row.

### 4.2 `packages/cli` (`diff-radius`)

- Argument parsing via `cac`.
- Local HTTP server bound exclusively to `127.0.0.1`.
- API endpoints:
  - `GET /api/health` → `{ ok: true, version: string }`
  - `GET /api/graph` → `BlastRadiusGraph` JSON payload
  - `GET /api/file?path=<repoRelativePath>&mode=diff|full` → `FileContentPayload` (strictly validated against canonical repo root to prevent path traversal)
  - `GET /api/events` → Server-Sent Events (`text/event-stream`) emitting `graph-updated` notifications when `--watch` detects relevant file or `.git/index` changes (debounced).
- Serves the pre-built static assets from `@diff-radius/web`.

### 4.3 `packages/web` (`@diff-radius/web`)

- **Stack:** React 19, Vite, Tailwind CSS v4 (`@tailwindcss/vite`), `@xyflow/react` v13 (`@xyflow/react/xy-theme.css`, `useNode`/`useEdge`), `elkjs` (`elkjs/lib/elk.bundled.js`), `@pierre/diffs`.
- **Layout:** 60/40 split-pane review workspace:
  - **Top Bar:** Repo/diff summary, depth selector (`0 / 1 / 2 / 3`, default `1`), quick search (`/`), reviewed progress counter (`4 / 12 reviewed`), Export PR Mermaid button, and Light/Dark toggle (light-first default).
  - **Left Pane (60%):** Interactive blast-radius graph with left-to-right ELK layered layout grouped by workspace package or top-level folder. Compact node cards show filename, hop badge, `+add / -del`, modified export count, and reviewed checkmark. Dashed red edge styling is reserved exclusively for newly introduced cycles.
  - **Depth visibility:** The map bar reports how many computed files the depth filter hides and offers **Show depth N**, which reveals the graph and moves focus to the depth cap button. When `nextHopImporterCount > 0`, it also states "At least N more importers beyond depth D" with `--max-depth 3` rerun help only below depth 3. Clean, exhausted and legacy unknown snapshots stay quiet. Cap cards mark their hop badge and the Inspector shows the exact per-file direct importer count even without links. The visible/total legend ratio is removed. Export modal copy mentions the cap and lower bound only for truncated graphs.
  - **Right Pane (40%):** Slide-over diff & file drawer powered by `@pierre/diffs` with split/unified toggle, inline word diffs, and full-file view with highlighted import lines for Hop 1+ nodes or edge clicks.
- **Keyboard-First Review Loop:**
  - `j` / `k`: Step forward/backward through Hop 0 files in topological order and auto-focus the active node.
  - `r`: Toggle "Reviewed ✓" state on the active node (persisted locally per repo + diff signature).
  - `/`: Focus quick file/symbol search.
  - `Esc`: Close open modals or the diff drawer.

---

## 5. Core Data Contracts (`@diff-radius/core`)

All shared types live in `packages/core/src/types.ts`:

- `DiffMode`: `'working' | 'staged' | 'base'`
- `HopLevel`: `0 | 1 | 2 | 3`
- `FileChangeStatus`: `'modified' | 'added' | 'deleted' | 'renamed' | 'unchanged'`
- `ExportedSymbol`: `{ name: string; kind: 'function' | 'class' | 'variable' | 'type' | 'interface' | 'enum' | 'default' | 'reexport'; startLine: number; endLine: number; modified: boolean }`
- `BlastRadiusNode`: `{ id: string; filePath: string; fileName: string; group: string; hop: HopLevel; status: FileChangeStatus; additions: number; deletions: number; modifiedExports: ExportedSymbol[]; isCycleMember: boolean; hasNewCycle: boolean; reviewOrder: number | null; omittedImporterCount?: number }`
- `BlastRadiusEdge`: `{ id: string; source: string; target: string; importedSymbols: string[]; importLine: number; isTypeOnly: boolean; isReexport: boolean; isNewCycle: boolean }`
- `CycleInfo`: `{ id: string; nodes: string[]; status: 'new' | 'existing' }`
- `BlastRadiusGraph`: `{ repoRoot: string; baseRef: string; mode: DiffMode; generatedAt: string; maxDepth: HopLevel; nextHopImporterCount?: number; nodes: BlastRadiusNode[]; edges: BlastRadiusEdge[]; cycles: CycleInfo[]; reviewOrder: string[]; stats: BlastRadiusStats }`

`nextHopImporterCount` is always set by current `analyze` and `createEmptyBlastRadiusGraph` (including `0`) and counts distinct direct importer files beyond `maxDepth`, next hop only. These counts add no hidden paths, while cycle metadata can still name members outside depth. `omittedImporterCount` appears only when positive on cap nodes and is exact for that file. Older graphs omit both fields; absence means unknown, not exhausted.

---

## 6. Milestones

- **Phase 0 (Initialization):** Monorepo scaffolding, strict TypeScript + Biome + Vitest + Vite configs, core type contracts, fixture layout, and green `typecheck`, `lint`, `test`, and `build` pipeline.
- **Milestone 1 (Core Analysis Engine):** Git diff/show adapter, `oxc-parser` + `oxc-resolver` graph builder, barrel resolution, reverse BFS blast radius, Tarjan cycle diffing, topological review order, Mermaid exporter, and fixture integration tests.
- **Milestone 2 (CLI & Local Server):** `diff-radius` CLI (`cac`), local HTTP + SSE server (`127.0.0.1`), `/api/graph`, `/api/file`, `/api/events`, `--watch` debounced rebuilds, static web hosting, and cross-platform browser launch.
- **Milestone 3 (Web Review Workbench):** React Flow v13 canvas + grouped ELK layout, depth filter, cycle highlighting, `@pierre/diffs` split/unified drawer, edge-to-line navigation, keyboard review loop (`j`/`k`/`r`/`/`/`Esc`), Mermaid export modal, and light/dark themes.
- **Milestone 4 (Polish & Release):** Performance benchmarks on multi-package repos, edge-case hardening (empty diffs, binary files, deleted files, renames), CLI packaging check, and documentation.
