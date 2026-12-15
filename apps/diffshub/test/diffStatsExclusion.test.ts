import type { FileDiffMetadata } from '@pierre/diffs';
import { describe, expect, test } from 'bun:test';

import { compileCollapsePatterns } from '@/lib/collapsePatterns';
import {
  type DiffStatsFileEntry,
  diffStatsFileEntry,
  filterDiffStats,
} from '@/lib/diffStatsExclusion';
import { DEFAULT_DISPLAY_SETTINGS } from '@/lib/displaySettings';
import type { DiffsHubDiffStats } from '@/lib/types';

function entry(
  name: string,
  added: number,
  deleted: number,
  lines = added + deleted
): DiffStatsFileEntry {
  return {
    addedLines: added,
    deletedLines: deleted,
    fingerprint: `oid:${name}`,
    name,
    totalLinesOfCode: lines,
  };
}

// Three files: a source file, a lockfile, and a reviewed test.
const FILES = [
  entry('src/app.ts', 10, 2),
  entry('pnpm-lock.yaml', 500, 300),
  entry('src/app.test.ts', 20, 0),
];
const TOTALS: DiffsHubDiffStats = {
  addedLines: 530,
  deletedLines: 302,
  fileCount: 3,
  totalLinesOfCode: 832,
};
const LOCKFILES = compileCollapsePatterns(['pnpm-lock.yaml']);
const REVIEWED = new Map([['src/app.test.ts', 'oid:src/app.test.ts']]);

describe('filterDiffStats', () => {
  test('answers null (show the totals) with no exclusions on', () => {
    expect(
      filterDiffStats(
        TOTALS,
        FILES,
        { autoCollapsed: false, reviewed: false },
        REVIEWED,
        LOCKFILES
      )
    ).toBeNull();
  });

  test('leaves out auto-collapse matches', () => {
    expect(
      filterDiffStats(
        TOTALS,
        FILES,
        { autoCollapsed: true, reviewed: false },
        REVIEWED,
        LOCKFILES
      )
    ).toEqual({
      excludedFiles: 1,
      stats: {
        addedLines: 30,
        deletedLines: 2,
        fileCount: 2,
        totalLinesOfCode: 32,
      },
    });
  });

  test('leaves out reviewed files only while their mark matches', () => {
    const reviewed = filterDiffStats(
      TOTALS,
      FILES,
      { autoCollapsed: false, reviewed: true },
      REVIEWED,
      LOCKFILES
    );
    expect(reviewed?.excludedFiles).toBe(1);
    expect(reviewed?.stats.addedLines).toBe(510);
    // A mark for an older version of the file no longer counts.
    const stale = filterDiffStats(
      TOTALS,
      FILES,
      { autoCollapsed: false, reviewed: true },
      new Map([['src/app.test.ts', 'oid:older']]),
      LOCKFILES
    );
    expect(stale).toBeNull();
  });

  test('counts a file both reviewed and auto-collapsed once', () => {
    const result = filterDiffStats(
      TOTALS,
      FILES,
      { autoCollapsed: true, reviewed: true },
      new Map([...REVIEWED, ['pnpm-lock.yaml', 'oid:pnpm-lock.yaml']]),
      LOCKFILES
    );
    expect(result?.excludedFiles).toBe(2);
    expect(result?.stats).toEqual({
      addedLines: 10,
      deletedLines: 2,
      fileCount: 1,
      totalLinesOfCode: 12,
    });
  });

  test('auto-collapse exclusion with no patterns excludes nothing', () => {
    expect(
      filterDiffStats(
        TOTALS,
        FILES,
        { autoCollapsed: true, reviewed: false },
        REVIEWED,
        []
      )
    ).toBeNull();
  });

  // A multi-commit patch can change one path in several items, each in the
  // totals; every occurrence comes out, not just the last.
  test('leaves out every item for a repeated path', () => {
    const files = [entry('go.sum', 5, 5), entry('go.sum', 3, 1)];
    expect(
      filterDiffStats(
        { addedLines: 8, deletedLines: 6, fileCount: 2, totalLinesOfCode: 14 },
        files,
        { autoCollapsed: true, reviewed: false },
        new Map(),
        compileCollapsePatterns(['go.sum'])
      )
    ).toEqual({
      excludedFiles: 2,
      stats: {
        addedLines: 0,
        deletedLines: 0,
        fileCount: 0,
        totalLinesOfCode: 0,
      },
    });
  });

  test('picks up new patterns after caching matches for old ones', () => {
    const files = [entry('go.sum', 5, 5), entry('main.go', 1, 1)];
    const exclusions = { autoCollapsed: true, reviewed: false };
    const totals = {
      addedLines: 6,
      deletedLines: 6,
      fileCount: 2,
      totalLinesOfCode: 12,
    };
    expect(
      filterDiffStats(
        totals,
        files,
        exclusions,
        new Map(),
        compileCollapsePatterns(['go.sum'])
      )?.excludedFiles
    ).toBe(1);
    expect(
      filterDiffStats(
        totals,
        files,
        exclusions,
        new Map(),
        compileCollapsePatterns(['*.go'])
      )?.excludedFiles
    ).toBe(1);
    expect(
      filterDiffStats(
        totals,
        files,
        exclusions,
        new Map(),
        compileCollapsePatterns(['go.sum', '*.go'])
      )?.excludedFiles
    ).toBe(2);
  });
});

describe('diffStatsFileEntry', () => {
  test('sums the hunks and carries the given fingerprint', () => {
    const fileDiff = {
      hunks: [
        { additionLines: 3, deletionLines: 1 },
        { additionLines: 2, deletionLines: 4 },
      ],
      name: 'src/app.ts',
      newObjectId: 'abc123',
      splitLineCount: 0,
      type: 'modified',
      unifiedLineCount: 17,
    } as unknown as FileDiffMetadata;
    expect(diffStatsFileEntry(fileDiff, 'oid:abc123')).toEqual({
      addedLines: 5,
      deletedLines: 5,
      fingerprint: 'oid:abc123',
      name: 'src/app.ts',
      totalLinesOfCode: 17,
    });
  });
});

describe('Diff Stats exclusion settings', () => {
  test('both exclusions default off', () => {
    expect(DEFAULT_DISPLAY_SETTINGS.diffStatsExcludeAutoCollapsed).toBe(false);
    expect(DEFAULT_DISPLAY_SETTINGS.diffStatsExcludeReviewed).toBe(false);
  });
});
