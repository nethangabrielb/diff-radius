import { fromA } from "./a";

export function fromB(): string {
  return typeof fromA === "function" ? "B" : "none";
}
