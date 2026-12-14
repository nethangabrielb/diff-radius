import type { DiffMode, HopLevel } from "@diff-radius/core";
import cac from "cac";
import manifest from "../package.json" with { type: "json" };

export const version = manifest.version;
export interface CliConfig {
  mode: DiffMode;
  baseRef: string;
  watch: boolean;
  port: number;
  open: boolean;
  maxDepth: HopLevel;
  helpRequested: boolean;
  versionRequested: boolean;
}

// cac coerces numeric strings (including exponents) and accepts inverse flags.
// Reject ambiguous spellings and duplicates before that information is lost.
function validateFlags(argv: readonly string[]) {
  const seen = new Set<string>();
  for (const [i, arg] of argv.entries()) {
    if (!arg.startsWith("-")) continue;
    const flag = arg.split("=", 1)[0] ?? "";
    if (seen.has(flag)) throw new Error(`Specify ${flag} only once.`);
    seen.add(flag);
    if ((flag === "--watch" || flag === "--staged") && /^(true|false)$/.test(argv[i + 1] ?? ""))
      throw new Error(`${flag} takes no value. Put a base ref before the flags.`);
    if (flag === "--port" || flag === "--max-depth") {
      const raw = arg === flag ? argv[i + 1] : arg.slice(flag.length + 1);
      const min = flag === "--port" ? 1 : 0;
      const max = flag === "--port" ? 65535 : 3;
      if (!raw || !/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max)
        throw new Error(`${flag} requires an integer from ${min} to ${max}.`);
    } else if (
      !["--watch", "--staged", "--no-open", "-h", "--help", "-v", "--version"].includes(arg)
    )
      throw new Error("Unknown option or unexpected option value. See --help.");
  }
}
export function parseCliArgs(argv: readonly string[]): CliConfig {
  validateFlags(argv);
  const cli = cac("diff-radius");
  cli
    .command("[base]", "Compare working changes against HEAD or a Git ref")
    .option("--staged", "Compare the staged index only against HEAD")
    .option("--watch", "Rebuild and notify clients on repository changes")
    .option("--port <port>", "Preferred localhost port", { default: 4321 })
    .option("--no-open", "Do not open a browser")
    .option("--max-depth <depth>", "Maximum blast-radius depth (0-3)", { default: 3 });
  cli.help().version(version);
  const { args, options } = cli.parse(["node", "diff-radius", ...argv], { run: false });
  const base = args[0];
  if (args.length > 1 || (base !== undefined && !base.trim()))
    throw new Error("Provide at most one non-empty base ref.");
  if (base && options.staged) throw new Error("Use either --staged or a base ref, not both.");
  const depth = Number(options.maxDepth);
  if (depth !== 0 && depth !== 1 && depth !== 2 && depth !== 3)
    throw new Error("Invalid --max-depth.");
  return {
    mode: options.staged ? "staged" : base ? "base" : "working",
    baseRef: base ?? "HEAD",
    watch: Boolean(options.watch),
    port: Number(options.port),
    open: options.open !== false,
    maxDepth: depth,
    helpRequested: Boolean(options.help),
    versionRequested: Boolean(options.version),
  };
}
