import manifest from "../package.json" with { type: "json" };
import type { BlastRadiusGraph, DiffMode, HopLevel } from "./types.js";

export { analyze } from "./analyze.js";
export { toMermaid, toRiskSummary } from "./export.js";
export { getFileContent } from "./git.js";

export type {
  AnalyzeOptions,
  BlastRadiusEdge,
  BlastRadiusGraph,
  BlastRadiusNode,
  BlastRadiusStats,
  CycleInfo,
  CycleStatus,
  DiffHunk,
  DiffMode,
  ExportedSymbol,
  ExportKind,
  FileChangeStatus,
  FileContentPayload,
  HopLevel,
} from "./types.js";

export const CORE_VERSION = manifest.version;

export function createEmptyBlastRadiusGraph(params: {
  repoRoot: string;
  baseRef: string;
  mode: DiffMode;
  maxDepth?: HopLevel;
}): BlastRadiusGraph {
  return {
    repoRoot: params.repoRoot,
    baseRef: params.baseRef,
    mode: params.mode,
    generatedAt: new Date().toISOString(),
    maxDepth: params.maxDepth ?? 3,
    nextHopImporterCount: 0,
    nodes: [],
    edges: [],
    cycles: [],
    reviewOrder: [],
    stats: {
      totalNodes: 0,
      hop0Count: 0,
      hop1Count: 0,
      hop2Count: 0,
      hop3Count: 0,
      newCycleCount: 0,
      existingCycleCount: 0,
      modifiedExportCount: 0,
    },
  };
}
