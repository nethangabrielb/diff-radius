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

[Source and limitations](https://github.com/nethangabrielb/diff-radius#limits-and-recovery) · MIT
