import type { FileDiffMetadata } from '@pierre/diffs';

import { matchesCollapsePattern } from './collapsePatterns';
import { fileDiffStats } from './diffsHubDataAccumulator';
import type { DiffsHubDiffStats } from './types';

// One loaded file's share of the sidebar's Diff Stats, kept by the patch
// loader as files reach the viewer so the panel can leave some files out
// (auto-collapsed or reviewed ones) without re-walking the diff. The
// fingerprint is the one reviewed marks store, so a mark only counts while
// it still matches the file as rendered. `autoCollapse` caches whether the
// name matches `autoCollapseFor` (the applied patterns when last checked),
// so recounting as files stream in doesn't re-run every pattern on every
// file.
export interface DiffStatsFileEntry {
  addedLines: number;
  autoCollapse?: boolean;
  autoCollapseFor?: readonly RegExp[];
  deletedLines: number;
  fingerprint: string;
  name: string;
  totalLinesOfCode: number;
}

// Which files the Diff Stats panel leaves out of its counts.
export interface DiffStatsExclusions {
  // Files whose path matches the viewer's auto-collapse patterns.
  autoCollapsed: boolean;
  // Files marked reviewed whose mark still matches their current diff.
  reviewed: boolean;
}

export const NO_DIFF_STATS_EXCLUSIONS: DiffStatsExclusions = {
  autoCollapsed: false,
  reviewed: false,
};

export interface FilteredDiffStats {
  stats: DiffsHubDiffStats;
  // How many files the exclusions left out, for the panel's note.
  excludedFiles: number;
}

// The per-file entry for `fileDiff`, with the fingerprint its reviewed mark
// would carry.
export function diffStatsFileEntry(
  fileDiff: FileDiffMetadata,
  fingerprint: string
): DiffStatsFileEntry {
  return { ...fileDiffStats(fileDiff), fingerprint, name: fileDiff.name };
}

// Whether `exclusions` can leave anything out, given the applied patterns.
export function excludesAnyFiles(
  exclusions: DiffStatsExclusions,
  patterns: readonly RegExp[]
): boolean {
  return (
    exclusions.reviewed || (exclusions.autoCollapsed && patterns.length > 0)
  );
}

function matchesAutoCollapse(
  file: DiffStatsFileEntry,
  patterns: readonly RegExp[]
): boolean {
  if (file.autoCollapseFor !== patterns) {
    file.autoCollapseFor = patterns;
    file.autoCollapse = matchesCollapsePattern(file.name, patterns);
  }
  return file.autoCollapse === true;
}

// `stats` (the whole diff's counts) minus the files `exclusions` leave out,
// found among `files` (those loaded so far), or null when that leaves out
// nothing, so callers show `stats` itself. Subtracting from the totals,
// rather than re-summing the entries, keeps the panel equal to the
// unfiltered counts whenever nothing is excluded, even while the loaded
// entries trail the published totals mid-stream. A file that is both
// reviewed and auto-collapsed is left out once.
export function filterDiffStats(
  stats: DiffsHubDiffStats,
  files: Iterable<DiffStatsFileEntry>,
  exclusions: DiffStatsExclusions,
  reviewed: ReadonlyMap<string, string>,
  patterns: readonly RegExp[]
): FilteredDiffStats | null {
  if (!excludesAnyFiles(exclusions, patterns)) {
    return null;
  }
  const checkPatterns = exclusions.autoCollapsed && patterns.length > 0;
  let excludedFiles = 0;
  let addedLines = 0;
  let deletedLines = 0;
  let totalLinesOfCode = 0;
  for (const file of files) {
    const excluded =
      (exclusions.reviewed && reviewed.get(file.name) === file.fingerprint) ||
      (checkPatterns && matchesAutoCollapse(file, patterns));
    if (excluded) {
      excludedFiles++;
      addedLines += file.addedLines;
      deletedLines += file.deletedLines;
      totalLinesOfCode += file.totalLinesOfCode;
    }
  }
  if (excludedFiles === 0) {
    return null;
  }
  return {
    excludedFiles,
    stats: {
      addedLines: Math.max(0, stats.addedLines - addedLines),
      deletedLines: Math.max(0, stats.deletedLines - deletedLines),
      fileCount: Math.max(0, stats.fileCount - excludedFiles),
      totalLinesOfCode: Math.max(0, stats.totalLinesOfCode - totalLinesOfCode),
    },
  };
}
