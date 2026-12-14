# DiffRadius

See which files import the code you changed, find new dependency cycles, and review a TypeScript or JavaScript diff in dependency order. DiffRadius opens a browser workbench on `127.0.0.1`. Your source stays local.

## Quick start

From a Git checkout with at least one commit, using Node.js 22.12 or newer:

```sh
npx diff-radius                 # Working tree vs HEAD
npx diff-radius main            # Compare directly with a local ref
npx diff-radius --staged        # Index vs HEAD
npx diff-radius --watch         # Refresh as files change
npx diff-radius --no-open --port 4500 --max-depth 2
```

Start at Hop 0 (changed files), then follow direct and indirect importers. Select an edge to open the caller at the import line. Dashed red edges mark new cycles. Export a Mermaid diagram and Markdown risk summary for your PR.

Press `j` or `k` to navigate, `r` to mark reviewed, `/` to search, and `Esc` to close. Stop the CLI with Ctrl+C.

[Full guide and screenshots](https://github.com/nethangabrielb/diff-radius#readme) · [Report an issue](https://github.com/nethangabrielb/diff-radius/issues) · MIT
