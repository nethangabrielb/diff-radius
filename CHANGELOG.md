# Changelog

## 0.2.0 (2026-12-17)

- See how many files the depth filter hides and reveal them in one step.
- Find files with direct importers beyond the analysis limit. The workbench and PR exports report a lower bound on omitted impact by counting distinct importers one hop past the limit.
- Read `nextHopImporterCount` on the graph and `omittedImporterCount` on affected nodes in `@diff-radius/core`.

## [0.1.0](https://github.com/nethangabrielb/diff-radius/releases/tag/v0.1.0) (2026-12-14)

First public release of [DiffRadius on npm](https://www.npmjs.com/package/diff-radius/v/0.1.0), a local Git review workbench for TypeScript and JavaScript.

- Compare the working tree, staged changes, or a local Git ref. Use `--watch` to refresh as files change.
- Trace affected importers through three hops, including workspace imports, path aliases and re-exports.
- See modified exports and distinguish new circular dependencies from existing ones.
- Review dependencies before callers with keyboard navigation, persistent review marks, and unified or split diffs.
- Follow an edge to its import line and export a Mermaid graph and Markdown risk summary for your PR.

Requires Git and Node.js 22.12 or newer. The browser UI ships with `diff-radius`; `@diff-radius/core` provides the analysis engine for Node.js callers.
