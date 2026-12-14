import { describe, expect, it } from "vitest";
import { parseCliArgs } from "../src/index.js";

describe("diff-radius CLI smoke", () => {
  it("defaults to working tree mode against HEAD", () => {
    const config = parseCliArgs([]);
    expect(config).toEqual({
      mode: "working",
      baseRef: "HEAD",
      watch: false,
      port: 4321,
      open: true,
      maxDepth: 3,
      helpRequested: false,
      versionRequested: false,
    });
  });

  it("parses base ref and flags", () => {
    const config = parseCliArgs([
      "main",
      "--watch",
      "--port",
      "5123",
      "--no-open",
      "--max-depth",
      "2",
    ]);
    expect(config).toEqual({
      mode: "base",
      baseRef: "main",
      watch: true,
      port: 5123,
      open: false,
      maxDepth: 2,
      helpRequested: false,
      versionRequested: false,
    });
  });

  it("supports --staged mode", () => {
    const config = parseCliArgs(["--staged"]);
    expect(config.mode).toBe("staged");
    expect(config.baseRef).toBe("HEAD");
  });
});
