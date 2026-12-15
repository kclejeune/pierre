'use client';

import { IconSymbolDiffstatFill } from '@pierre/icons';
import { memo, useEffect } from 'react';

import { StatItem } from './StatItem';
import { StatusRow } from './StatusRow';
import { Switch } from './Switch';
import type { DiffStatsExclusions } from '@/lib/diffStatsExclusion';
import type { DiffsHubDiffStats as DiffsHubDiffStatsData } from '@/lib/types';

interface DiffsHubDiffStatsProps {
  // Which files the counts leave out, and how many that is.
  exclusions: DiffStatsExclusions;
  excludedFiles: number;
  expanded: boolean;
  onExclusionsChange(next: DiffStatsExclusions): void;
  onToggle(): void;
  // The counts to show, with the exclusions already applied.
  stats: DiffsHubDiffStatsData | null;
  streaming: boolean;
}

// The sidebar's Diff Stats: files, added and deleted lines, and total lines
// for the diff, toggled with F2. Two optional switches leave out files the
// viewer has set aside (auto-collapsed by pattern, or marked reviewed), so
// the counts can answer "how much is left to read"; a note says how many
// files that dropped.
export const DiffsHubDiffStats = memo(function DiffsHubDiffStats({
  exclusions,
  excludedFiles,
  expanded,
  onExclusionsChange,
  onToggle,
  stats,
  streaming,
}: DiffsHubDiffStatsProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F2') {
        event.preventDefault();
        onToggle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onToggle]);

  if (stats == null) {
    return null;
  }

  return (
    <>
      <StatusRow icon={IconSymbolDiffstatFill}>
        <button
          type="button"
          onClick={onToggle}
          className="text-muted-foreground hover:text-foreground flex w-full cursor-pointer items-center gap-1 text-sm focus:outline-none"
          aria-expanded={expanded}
        >
          Diff Stats
          <span className="text-muted-foreground/50 hidden md:inline">
            (F2)
          </span>
          {streaming && <StreamingIndicator />}
        </button>
      </StatusRow>
      {expanded && (
        <div className="ml-10 md:mr-3">
          <StatItem
            label={
              excludedFiles > 0
                ? `Files (${excludedFiles.toLocaleString('en-US')} excluded)`
                : 'Files'
            }
            value={stats.fileCount}
            valueClassName="text-foreground font-semibold"
          />
          <StatItem
            label="Additions"
            value={stats.addedLines}
            valueClassName="text-green-600 dark:text-green-400 font-semibold"
          />
          <StatItem
            label="Deletions"
            value={stats.deletedLines}
            valueClassName="text-red-600 dark:text-red-400 font-semibold"
          />
          <StatItem
            label="Lines"
            value={stats.totalLinesOfCode}
            valueClassName="text-foreground font-semibold"
          />
          <div className="border-border/75 border-t py-1 pr-4 md:pr-0">
            <ExclusionSwitch
              checked={exclusions.autoCollapsed}
              label="Exclude auto-collapsed files"
              title="Leave out files matching your auto-collapse patterns"
              onCheckedChange={(autoCollapsed) =>
                onExclusionsChange({ ...exclusions, autoCollapsed })
              }
            />
            <ExclusionSwitch
              checked={exclusions.reviewed}
              label="Exclude reviewed files"
              title="Leave out files you marked as reviewed"
              onCheckedChange={(reviewed) =>
                onExclusionsChange({ ...exclusions, reviewed })
              }
            />
          </div>
        </div>
      )}
    </>
  );
});

function ExclusionSwitch({
  checked,
  label,
  onCheckedChange,
  title,
}: {
  checked: boolean;
  label: string;
  onCheckedChange(checked: boolean): void;
  title: string;
}) {
  return (
    <label
      className="text-muted-foreground flex cursor-pointer items-center justify-between gap-2 py-0.5 text-[12px]"
      title={title}
    >
      <span className="min-w-0 flex-1">{label}</span>
      <Switch checked={checked} onCheckedChange={onCheckedChange} />
    </label>
  );
}

function StreamingIndicator() {
  return (
    <span className="-mr-2 ml-auto rounded-full border border-yellow-500/40 bg-yellow-500/10 px-1.5 py-0.5 text-[10px] leading-none font-medium tracking-wide text-yellow-700 uppercase dark:text-yellow-300">
      streaming
    </span>
  );
}
