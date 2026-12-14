import type { FileContentPayload } from "@diff-radius/core";
import { type CodeViewItem, parseDiffFromFile } from "@pierre/diffs";
export function item(
  { filePath: name, oldContent, newContent }: FileContentPayload,
  full: boolean,
): CodeViewItem<undefined> | null {
  const contents = newContent ?? oldContent;
  if (full ? !contents : !oldContent && !newContent) return null;
  if (full && contents) return { type: "file", id: "source", file: { name, contents } };
  if (oldContent === newContent) return null;
  return {
    type: "diff",
    id: "source",
    fileDiff: parseDiffFromFile(
      oldContent === null ? null : { name, contents: oldContent },
      newContent === null ? null : { name, contents: newContent },
    ),
  };
}
export function jump(lineNumber: number) {
  return { id: "source", type: "line", lineNumber, align: "center", behavior: "instant" } as const;
}
