#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { parseCliArgs } from "./args.js";
import { openBrowser } from "./browser.js";
import { startServer } from "./server.js";

export { type CliConfig, parseCliArgs } from "./args.js";
export { browserCommands } from "./browser.js";
export { startServer } from "./server.js";

export async function runCli(argv: readonly string[] = process.argv.slice(2)) {
  const config = parseCliArgs(argv);
  if (config.helpRequested || config.versionRequested) return;
  const server = await startServer(config);
  const browser = new AbortController();
  const stop = () => {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    browser.abort();
    return server.close();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  console.log(server.url);
  if (config.open) void openBrowser(server.url, browser.signal);
  return { ...server, close: stop };
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  runCli().catch((error: unknown) => {
    console.error("diff-radius:", error instanceof Error ? error.message : "Could not start.");
    process.exitCode = 1;
  });
}
