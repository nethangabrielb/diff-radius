# DiffRadius Agent Guide

DiffRadius (`diff-radius`) is a local-first TypeScript/JavaScript PR blast-radius and diff review workbench built as a `pnpm` monorepo (`core`, `cli`, `web`).

## Spec Pointer

Read [SPEC.md](./SPEC.md) before changing shared graph types, CLI flags, HTTP/SSE API contracts, graph/cycle algorithms, or UI review behavior.

## Package Boundaries

- `packages/core` (`@diff-radius/core`): Pure git, AST, resolution, graph, cycle, and Mermaid analysis. Keep it free of HTTP servers, CLI argument parsing, and DOM/React imports.
- `packages/cli` (`diff-radius`): CLI entrypoint, local HTTP + SSE server, and static serving of `@diff-radius/web` build output.
- `packages/web` (`@diff-radius/web`): Browser UI consuming `@diff-radius/core` types only (no Node built-ins or runtime `@diff-radius/core` execution in the browser bundle).
- `fixtures/`: Self-contained, deterministic TS/JS fixture repos for `@diff-radius/core` tests.

## Engineering Invariants

- **Safe subprocesses:** Run `git` and browser-open commands via `node:child_process` `execFile` with argument arrays. Avoid shell string interpolation.
- **Local-only server & path safety:** Bind the HTTP server to `127.0.0.1` by default, and verify every `/api/file` path resolves strictly inside the canonical repository root.
- **ELK bundling in Vite:** Import `elkjs/lib/elk.bundled.js` in `packages/web` rather than bare `elkjs` to avoid Vite web-worker resolution failures.
- **React Flow v13 performance:** Use `@xyflow/react/xy-theme.css` and v13 fine-grained `useNode` / `useEdge` hooks in custom graph elements.
- **ESM + strict TypeScript:** All packages are `"type": "module"` with strict TypeScript checking and Biome formatting/linting.

## Verification

Run the full check pipeline sequentially before finishing any phase or milestone:

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm build
```
