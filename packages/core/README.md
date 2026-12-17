# @diff-radius/core

Node.js analysis engine for [DiffRadius](https://github.com/nethangabrielb/diff-radius). For the browser workbench, run `npx diff-radius` instead.

## Usage

Requires Git, Node.js 22.12 or newer, and a checkout with a valid `HEAD`. Install with `npm install @diff-radius/core` and use ESM:

```js
import { analyze, toMermaid, toRiskSummary } from "@diff-radius/core";

const graph = await analyze({ cwd: process.cwd(), mode: "working", maxDepth: 3 });
console.log(graph.reviewOrder);
console.log(toRiskSummary(graph));
console.log(toMermaid(graph));
```

Use `mode: "staged"` for the index only, or `mode: "base", baseRef: "main"` to compare the working tree with a local ref. The graph follows static imports, re-exports and literal dynamic imports or `require()` calls. An edge indicates a possible dependency, not proof of runtime impact.

`analyze` computes a bounded radius through `maxDepth` and leaves `stats`, node hops/edges, review order and cycles unchanged. On new graphs, `graph.nextHopImporterCount` is always a number: it counts distinct direct importer files of cap files outside the radius, without expanding beyond that next hop. The global count is an at-least lower bound, while `omittedImporterCount` on cap nodes is exact for that file. These counts add no hidden paths, though cycle metadata can still name members outside depth. Older serialized graphs may omit both fields; treat absence as unknown rather than zero.

`toRiskSummary` and `toMermaid` keep their output for non-truncated graphs. When `nextHopImporterCount` is positive, the risk table scopes its header to the included graph and adds a beyond-depth row, while Mermaid adds a YAML title before `flowchart LR` stating "At least N more importer(s) beyond depth D" without adding paths, nodes or edges.

[Source and limitations](https://github.com/nethangabrielb/diff-radius#limits-and-recovery) · MIT
