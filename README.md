# DiffRadius

[Website](https://nethangabrielb.github.io/diff-radius/) · [npm](https://www.npmjs.com/package/diff-radius) · [Release notes](https://github.com/nethangabrielb/diff-radius/releases/latest)

**See what your TypeScript or JavaScript changes could break.** DiffRadius turns a Git diff into an interactive map of changed files and their importers. Review dependencies before callers, spot new cycles, and export a Mermaid diagram and risk summary for your pull request.

Analysis runs locally. No account, hosted service, or telemetry.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/split.png">
  <img src="docs/images/unified.png" alt="DiffRadius showing two changed files, three importers, a new cycle, and the diff for core.ts">
</picture>

[Unified diff in light mode](docs/images/unified.png) · [Split diff in dark mode](docs/images/split.png)

## Install and run

From a Git checkout with **Node.js 22.12 or newer**, run:

```sh
npx diff-radius
```

The [CLI on npm](https://www.npmjs.com/package/diff-radius) includes the web app. For programmatic analysis, use [@diff-radius/core](https://www.npmjs.com/package/@diff-radius/core).

The target must have a valid `HEAD` commit. You can start in a subdirectory. Open the printed `http://127.0.0.1:4321` URL if the browser doesn't open automatically. Press Ctrl+C in the terminal to stop the server.

## Choose a comparison

```sh
npx diff-radius                       # Working tree vs HEAD, including staged changes
npx diff-radius main                  # Working tree vs the local main ref
npx diff-radius HEAD~3 --max-depth 2  # Include changes since three commits ago
npx diff-radius --staged              # Only what is in the index vs HEAD
npx diff-radius --watch --no-open --port 4500
```

| Argument            | Effect                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `[base]`            | Compare against a local Git ref or commit instead of `HEAD`. This is a direct comparison, not an automatic merge base or a remote fetch.   |
| `--staged`          | Ignore unstaged and untracked files. Cannot be combined with a base.                                                                       |
| `--watch`           | Rebuild after relevant filesystem or index changes and notify connected tabs. Without it, the graph stays fixed until you restart the CLI. |
| `--port <port>`     | Start at this port (1–65535, default 4321). Try the next port if occupied.                                                                 |
| `--no-open`         | Print the URL without launching a browser.                                                                                                 |
| `--max-depth <0-3>` | Compute up to this many importer hops (default 3). The UI starts at 1, or 0 if capped at 0.                                                |
| `-h`, `--help`      | Show usage.                                                                                                                                |
| `-v`, `--version`   | Print the CLI version.                                                                                                                     |

Working and base comparisons include non-ignored untracked source files. If `main` has moved since you branched and you want only your branch's changes, pass the commit ID returned by `git merge-base HEAD main` as the base.

## Review a change

1. Start with **Hop 0** (changed files). Hop 1 contains direct importers; Hops 2 and 3 show downstream consumers. Arrows point **from importer to dependency**. Changing Depth only filters the view to files already computed; the map bar reports how many files are hidden and offers **Show depth N** to reveal them. If direct importers remain beyond the CLI's depth cap, the bar also reports an at-least count and, below depth 3, how to rerun with `--max-depth 3`.
2. Press `j` to open the first file in dependency order. Compare **Unified** and **Split** diffs or switch to **Full file**. Select an edge to jump to the import statement in the caller.
3. Press `r` as you finish each file. Only changed files count toward progress. Marks are stored in browser local storage, keyed by repository, comparison, path and content. Editing the file invalidates its mark. A different browser or localhost port has separate storage.
4. Inspect the cycle counts. Dashed red edges indicate newly introduced cycles. **Export PR** provides a Mermaid diagram and Markdown risk table for the entire computed graph, even if the view is filtered. When direct importers remain beyond the depth cap, the export modal, Mermaid title and risk table report the lower bound without adding hidden paths. Check paths before sharing.

| Key       | Action                                       |
| --------- | -------------------------------------------- |
| `j` / `k` | Next / previous changed file in review order |
| `r`       | Toggle the active file's reviewed mark       |
| `/`       | Search paths and modified export names       |
| `Esc`     | Dismiss the dialog or close the file drawer  |

## Limits and recovery

- Scans `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, and `.cjs`. Dependency and output directories (`node_modules`, `dist`, `build`) are excluded. Config-only edits do not create review nodes. A clean or unsupported-only comparison shows **No TS or JS changes**.
- Binary patches and snapshots containing NUL bytes are skipped. A deleted file opens its old source. Git-detected renames use the previous path for the old snapshot. A pure rename has no text diff; use **Full file**. An unstaged move to an untracked path can appear as a deletion and addition.
- Import edges show possible impact, not runtime reachability. Static imports, re-exports and literal `require()` / `import()` calls are supported. Computed paths, bundler-specific resolution and external packages may be absent. Export changes are based on line overlap, not semantic API compatibility.
- Cycles compare strongly connected groups of files, not every possible path through a group. The depth cap limits computed impact, not the cost of reading and resolving both repository snapshots. When direct importers remain beyond that cap, DiffRadius reports the exact direct count on each cap file in the Inspector and an at-least count for the next hop in the map bar and exports, without expanding further. These counts add no hidden paths, though cycle metadata can still name members outside depth. A zero count means none were found at the next hop; older snapshots without the count make no claim. Very large snapshots can exceed the Git adapter's 256 MiB per-command output limit.
- If startup fails, check the target checkout, `HEAD`, and any base ref. In watch mode, restore missing refs or files and let the CLI retry. **Refresh graph** retries the browser request. If a file no longer matches a fixed snapshot, restart the CLI or use `--watch`.

## Development

`packages/core` handles Git, parsing, resolution, graph analysis and export. `packages/cli` serves the API, events and built UI on loopback. `packages/web` is the React workbench. The root build compiles core and the web app before copying the web assets into the CLI's `dist/web`.

Use pnpm 10 (the workspace pins 10.33.0). Run `pnpm install --frozen-lockfile`, then run checks in order from the workspace root:

```sh
pnpm typecheck && pnpm lint && pnpm test && pnpm build
```

To try the local build, set `CLI="$PWD/packages/cli/dist/index.js"` in the workspace root, switch to the target checkout, then run `node "$CLI" --watch`.

For iterative tests, run `pnpm test:watch`. Integration tests create temporary Git repositories from synthetic fixtures. To try UI changes against a real comparison, rebuild and restart the CLI from the target checkout. `--watch` watches the comparison, not the workbench source.

### Benchmark a working diff

After building, run `node scripts/benchmark.mjs /path/to/repository` from this workspace. Use a stable working tree with representative TS/JS changes. The script reports the first analysis and the median of five subsequent runs in one Node process, plus graph counts. Timings include Git, both snapshots, parsing, resolution and graph construction. They exclude startup, HTTP and browser rendering. The first run is not a cold filesystem-cache measurement.

Example measurements on Linux x64 with Node 24.15.0, using synthetic workspaces with package imports, aliases, barrels, and cycles at depth 3:

| Workspace packages | TS/JS files incl. untracked | Changed | Nodes / edges | First  | Warm median |
| ------------------ | --------------------------- | ------- | ------------- | ------ | ----------- |
| 8                  | 508                         | 21      | 321 / 446     | 204 ms | 173 ms      |
| 14                 | 1,956                       | 22      | 790 / 1,163   | 616 ms | 471 ms      |

These are examples, not a latency guarantee. Source size, dependency fan-out, and temporary filesystem speed affect results.

### Test local packages without publishing

After building, pack both packages with pnpm so the CLI's workspace dependency becomes a versioned core dependency:

```sh
artifacts="$(mktemp -d)"
pnpm --filter @diff-radius/core pack --pack-destination "$artifacts"
pnpm --filter diff-radius pack --pack-destination "$artifacts"
cd "$artifacts"
# Resolve the CLI's versioned core dependency locally, not from the registry.
printf '{"private":true,"pnpm":{"overrides":{"@diff-radius/core":"file:./%s"}}}\n' diff-radius-core-*.tgz > package.json
pnpm add ./*.tgz
"$artifacts/node_modules/.bin/diff-radius" --help
```

Run that same absolute executable with `--no-open` from a Git checkout to exercise the packaged server. Use `pnpm add --offline ./*.tgz` if the required dependencies are already cached.

See the [release checklist](RELEASING.md) for archive verification, publication order, and recovery.

## License

[MIT](LICENSE)
