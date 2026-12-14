import { expect, it } from "vitest";
import * as code from "./code";
import * as geometry from "./geometry";
import * as layout from "./layout";

it("keeps the distinguishing region in long duplicate paths", () => {
  expect(geometry.directory("app/orders/customer-invoice-renderers/region-10/index.ts")).toBe(
    "…/region-10/",
  );
  expect(geometry.directory("app/index.ts")).toBe("app/");
  expect(geometry.directory("index.ts")).toBe("./");
});

it("routes a cross-package import from caller to dependency and handles a return arc", async () => {
  const files = [
    ["a.ts", "@x/ui"],
    ["b.ts", "@x/data"],
    ["c.ts", "@x/data"],
  ] as const;
  const connections = [
    ["a", "a.ts", "b.ts"],
    ["b", "b.ts", "c.ts"],
    ["c", "c.ts", "b.ts"],
  ] as const;
  const result = await layout.arrange({ files, connections });
  expect(result.groups.map((g) => g.name).sort()).toEqual(["@x/data", "@x/ui"]);
  expect(result.positions.size).toBe(3);
  expect(result.positions.get("a.ts")?.x).toBeLessThan(result.positions.get("b.ts")?.x ?? 0);
  for (const [id] of connections) expect(result.paths.get(id)).toMatch(/^M.*L/);
});
it("distinguishes a new cycle from a selected existing edge", () => {
  expect(layout.edgeKind(true, true)).toBe("cycle");
  expect(layout.edgeKind(false, true)).toBe("related");
  expect(layout.edgeKind(false, false)).toBe("normal");
});
it.each(["added", "deleted", "modified", "renamed", "unchanged"] as const)(
  "renders %s snapshots without inventing absent sides",
  (status) => {
    const oldContent = status === "added" ? null : "const a=1;";
    const newContent =
      status === "deleted"
        ? null
        : status === "unchanged" || status === "renamed"
          ? oldContent
          : "const a=2;";
    const file = { filePath: "a.ts", status, oldContent, newContent, diff: null };
    const full = code.item(file, true);
    expect(full).toMatchObject({
      type: "file",
      file: { contents: status === "modified" || status === "added" ? "const a=2;" : "const a=1;" },
    });
    const diff = code.item(file, false);
    if (status === "unchanged" || status === "renamed") expect(diff).toBeNull();
    else {
      expect(diff?.type).toBe("diff");
      if (diff?.type === "diff") {
        expect(diff.fileDiff.additionLines.join("")).toBe(newContent ?? "");
        expect(diff.fileDiff.deletionLines.join("")).toBe(oldContent ?? "");
      }
    }
  },
);
it("shows removals when a modified file becomes empty", () => {
  expect(
    code.item(
      { filePath: "a.ts", status: "modified", oldContent: "x", newContent: "", diff: null },
      false,
    )?.type,
  ).toBe("diff");
});
it("preserves 1-based line numbers when centering a virtualized import", () => {
  expect(code.jump(455)).toMatchObject({ lineNumber: 455, align: "center", type: "line" });
});
