import {
  type BindingPattern,
  type ModuleExportName,
  parseSync,
  type Statement,
  Visitor,
} from "oxc-parser";
import type { BlastRadiusEdge, ExportedSymbol, ExportKind } from "./types.js";

interface Reference
  extends Pick<BlastRadiusEdge, "importLine" | "importedSymbols" | "isTypeOnly" | "isReexport"> {
  specifier: string;
  commonJS: boolean;
}
function name(node: ModuleExportName) {
  return node.type === "Identifier" ? node.name : node.value;
}
function bindings(pattern: BindingPattern): string[] {
  switch (pattern.type) {
    case "Identifier":
      return [pattern.name];
    case "AssignmentPattern":
      return bindings(pattern.left);
    case "ObjectPattern":
      return pattern.properties.flatMap((p) =>
        bindings(p.type === "RestElement" ? p.argument : p.value),
      );
    case "ArrayPattern":
      return pattern.elements.flatMap((p) =>
        p ? bindings(p.type === "RestElement" ? p.argument : p) : [],
      );
  }
}
export function parseSource(file: string, text: string) {
  const { program } = parseSync(file, text);
  const references: Reference[] = [];
  const symbols: ExportedSymbol[] = [];
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  function line(offset: number) {
    let low = 0,
      high = starts.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if ((starts[mid] ?? 0) <= offset) low = mid + 1;
      else high = mid;
    }
    return low;
  }
  function link(
    start: number,
    specifier: string,
    importedSymbols: string[],
    isTypeOnly = false,
    isReexport = false,
    commonJS = false,
  ) {
    references.push({
      commonJS,
      specifier,
      importLine: line(start),
      importedSymbols,
      isTypeOnly,
      isReexport,
    });
  }
  const aliases = new Map<string, string[]>();
  for (const node of program.body) {
    if (node.type !== "ExportNamedDeclaration" || node.source) continue;
    for (const spec of node.specifiers) {
      const key = name(spec.local);
      const names = aliases.get(key) ?? [];
      names.push(name(spec.exported));
      aliases.set(key, names);
    }
  }
  for (const node of program.body) {
    function add(name: string, kind: ExportKind, span: { start: number; end: number } = node) {
      symbols.push({
        name,
        kind,
        startLine: line(span.start),
        endLine: line(span.end - 1),
        modified: false,
      });
    }
    function declaration(d: Statement, exported: boolean) {
      function record(id: string, kind: ExportKind, span: { start: number; end: number } = node) {
        if (exported) add(id, kind, span);
        for (const alias of aliases.get(id) ?? []) add(alias, kind, span);
      }
      switch (d.type) {
        case "VariableDeclaration":
          for (const decl of d.declarations)
            for (const id of bindings(decl.id))
              record(id, "variable", d.declarations.length > 1 ? decl : node);
          break;
        case "FunctionDeclaration":
          if (d.id) record(d.id.name, "function");
          break;
        case "ClassDeclaration":
          if (d.id) record(d.id.name, "class");
          break;
        case "TSInterfaceDeclaration":
          record(d.id.name, "interface");
          break;
        case "TSTypeAliasDeclaration":
          record(d.id.name, "type");
          break;
        case "TSEnumDeclaration":
          record(d.id.name, "enum");
          break;
      }
    }
    switch (node.type) {
      case "ImportDeclaration": {
        const specs = node.specifiers;
        link(
          node.start,
          node.source.value,
          specs.map((s) =>
            s.type === "ImportSpecifier"
              ? name(s.imported)
              : s.type === "ImportDefaultSpecifier"
                ? "default"
                : "*",
          ),
          node.importKind === "type" ||
            (specs.length > 0 &&
              specs.every((s) => s.type === "ImportSpecifier" && s.importKind === "type")),
        );
        break;
      }
      case "ExportDefaultDeclaration":
        add("default", "default");
        break;
      case "ExportAllDeclaration":
        link(node.start, node.source.value, ["*"], node.exportKind === "type", true);
        add(node.exported ? name(node.exported) : "*", "reexport");
        break;
      case "ExportNamedDeclaration": {
        const specs = node.specifiers;
        if (node.source)
          link(
            node.start,
            node.source.value,
            specs.map((s) => name(s.local)),
            node.exportKind === "type" ||
              (specs.length > 0 && specs.every((s) => s.exportKind === "type")),
            true,
          );
        for (const spec of specs)
          add(name(spec.exported), "reexport", specs.length > 1 ? spec : node);
        if (node.declaration) declaration(node.declaration, true);
        break;
      }
      default:
        if (aliases.size) declaration(node, false);
    }
  }
  new Visitor({
    ImportExpression(node) {
      if (node.source.type === "Literal" && typeof node.source.value === "string")
        link(node.start, node.source.value, ["*"]);
    },
    CallExpression(node) {
      const arg = node.arguments[0];
      if (
        node.callee.type === "Identifier" &&
        node.callee.name === "require" &&
        arg?.type === "Literal" &&
        typeof arg.value === "string"
      )
        link(node.start, arg.value, ["*"], false, false, true);
    },
  }).visit(program);
  return { references: references.sort((a, b) => a.importLine - b.importLine), symbols };
}
