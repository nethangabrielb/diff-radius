export type DiffMode = "working" | "staged" | "base";

export type HopLevel = 0 | 1 | 2 | 3;

export type FileChangeStatus = "modified" | "added" | "deleted" | "renamed" | "unchanged";

export type ExportKind =
  "function" | "class" | "variable" | "type" | "interface" | "enum" | "default" | "reexport";

export interface ExportedSymbol {
  name: string;
  kind: ExportKind;
  startLine: number;
  endLine: number;
  modified: boolean;
}

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
}

export interface BlastRadiusNode {
  /** Opaque identity of this file's comparison, independent of graph depth. */
  reviewKey?: string;
  id: string;
  filePath: string;
  fileName: string;
  group: string;
  hop: HopLevel;
  /** Distinct direct importer files outside the computed depth cap, present only when positive. */
  omittedImporterCount?: number;
  status: FileChangeStatus;
  additions: number;
  deletions: number;
  modifiedExports: ExportedSymbol[];
  isCycleMember: boolean;
  hasNewCycle: boolean;
  reviewOrder: number | null;
}

export interface BlastRadiusEdge {
  id: string;
  source: string;
  target: string;
  importedSymbols: string[];
  importLine: number;
  isTypeOnly: boolean;
  isReexport: boolean;
  isNewCycle: boolean;
}

export type CycleStatus = "new" | "existing";

export interface CycleInfo {
  id: string;
  nodes: string[];
  status: CycleStatus;
}

export interface BlastRadiusStats {
  totalNodes: number;
  hop0Count: number;
  hop1Count: number;
  hop2Count: number;
  hop3Count: number;
  newCycleCount: number;
  existingCycleCount: number;
  modifiedExportCount: number;
}

export interface BlastRadiusGraph {
  repoRoot: string;
  baseRef: string;
  mode: DiffMode;
  generatedAt: string;
  maxDepth: HopLevel;
  /** Distinct direct importer files beyond maxDepth, set on new graphs; absent on older snapshots. */
  nextHopImporterCount?: number;
  nodes: BlastRadiusNode[];
  edges: BlastRadiusEdge[];
  cycles: CycleInfo[];
  reviewOrder: string[];
  stats: BlastRadiusStats;
}

export interface AnalyzeOptions {
  cwd: string;
  mode: DiffMode;
  baseRef?: string;
  maxDepth?: HopLevel;
}

export interface FileContentPayload {
  reviewKey?: string;
  filePath: string;
  status: FileChangeStatus;
  oldContent: string | null;
  newContent: string | null;
  diff: string | null;
}
