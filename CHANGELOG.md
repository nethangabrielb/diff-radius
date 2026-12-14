# Changelog

## 0.1.0 (unreleased)

First public release candidate for DiffRadius, a local Git review workbench for TypeScript and JavaScript.

- Compare the working tree, staged changes, or a local Git ref. Use `--watch` to refresh as files change.
- Trace affected importers through three hops, including workspace imports, path aliases and re-exports.
- See modified exports and distinguish new circular dependencies from existing ones.
- Review dependencies before callers with keyboard navigation, persistent review marks, and unified or split diffs.
- Follow an edge to its import line and export a Mermaid graph and Markdown risk summary for your PR.

Requires Git and Node.js 22.12 or newer. The browser UI ships with `diff-radius`; `@diff-radius/core` provides the analysis engine for Node.js callers.
