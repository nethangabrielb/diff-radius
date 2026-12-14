export const width = 224,
  height = 92;
export function directory(path: string) {
  const prefix = path.slice(0, path.lastIndexOf("/") + 1);
  if (prefix.length <= 25) return prefix || "./";
  const parent = prefix.split("/").at(-2) ?? "";
  return `…/${parent.slice(-21)}/`;
}
export function edgeKind(cycle: boolean, related: boolean) {
  return cycle ? "cycle" : related ? "related" : "normal";
}
