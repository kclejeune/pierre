'use client';

import {
  IconAt,
  IconCheck,
  IconComment,
  IconEye,
  IconEyeSlash,
  IconInbox,
  IconInReview,
  IconLayers2,
  IconPencil,
  IconPeople,
  IconPersonStatus,
  IconPin,
  IconSortDown,
} from '@pierre/icons';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';

import { revealScrollbarWhileScrolling } from '@/components/autoHideScrollbar';
import { Button } from '@/components/Button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ButtonGroup';
import { openCommandPaletteAtTop } from '@/components/CommandPalette';
import {
  type CommandPaletteContextValue,
  type PalettePageGroups,
  type PaletteRunnableEntry,
  type PaletteRunnableGroup,
  useCommandPaletteContext,
} from '@/components/commandPaletteContext';
import {
  DashboardSectionState,
  SectionError,
  SkeletonRows,
} from '@/components/DashboardSectionState';
import {
  DashboardShell,
  SECTION_CARD_CLASS,
} from '@/components/DashboardShell';
import {
  DropdownMenu,
  DropdownMenuBareRadioItem,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuSeparator,
} from '@/components/DropdownMenu';
import { useGitHubEnvironment } from '@/components/GitHubEnvironmentProvider';
import { storedGitHubToken } from '@/components/githubSession';
import { GitHubTokenControl } from '@/components/GitHubTokenControl';
import { PullBatchBar, usePullBatch } from '@/components/PullBatchBar';
import { FilterTrigger, PullFilterMenus } from '@/components/PullFilterMenus';
import {
  prefetchPullPreview,
  PullPreviewPane,
} from '@/components/PullPreviewPane';
import { PullQueryBar } from '@/components/PullQueryBar';
import { PullQueueIdContext } from '@/components/PullQueueLinkContext';
import { PullQuickLook } from '@/components/PullQuickLook';
import { PullRequestRow } from '@/components/PullRequestRow';
import {
  BRANCH_UPDATES,
  muteWithUndo,
  type PullRowAction,
} from '@/components/PullRowActions';
import { PULL_STATE_DISPLAY } from '@/components/pullStateDisplay';
import { ScopeIcon } from '@/components/RepoName';
import { RepoPinStrip, ScopeChip } from '@/components/RepoPinStrip';
import { formatShortcut, useModifierKey } from '@/components/ShortcutHint';
import { Spinner } from '@/components/Spinner';
import { Switch } from '@/components/Switch';
import {
  type PullSearchRequest,
  useDashboardPulls,
} from '@/components/useDashboardPulls';
import { useGitHubToken } from '@/components/useGitHubToken';
import { useLatestValueRef } from '@/components/useLatestValueRef';
import { useMediaQuery } from '@/components/useMediaQuery';
import { useMutedAuthors } from '@/components/useMutedAuthors';
import { useMuteRules } from '@/components/useMuteRules';
import type { PullSearchRepos } from '@/components/usePalettePullSearch';
import { usePinnedRepos } from '@/components/usePinnedRepos';
import { usePullSelection } from '@/components/usePullSelection';
import { usePullStatuses } from '@/components/usePullStatuses';
import { cn } from '@/lib/cn';
import { copyToClipboard } from '@/lib/copyToClipboard';
import { GITHUB_APP_OWNER_FIX } from '@/lib/githubAppAccess';
import {
  effectiveMutedAuthors,
  effectiveMutedBranches,
  githubPullURL,
  involvementsUseReviewRequests,
  normalizePullInvolvements,
  PULL_ACTIVITY_LABELS,
  PULL_INVOLVEMENTS,
  type PullAudience,
  type PullInvolvement,
  pullKey,
  type PullSummary,
  pullSummaryFromDetails,
  staleMutingApplies,
} from '@/lib/githubPullSummaries';
import {
  authorSearchName,
  isAuthorMuted,
  MAX_MUTED_AUTHORS,
  mutedAuthorLabel,
} from '@/lib/mutedAuthors';
import {
  type BranchMutePreset,
  describeStaleDuration,
  formatStaleDuration,
  isBranchMuted,
  isLikelyBotAuthor,
  isValidBranchPrefix,
  matchesMutedBranch,
  MAX_MUTED_BRANCHES,
  parseStaleDuration,
  resolveStaleAfter,
  staleCutoff,
  type StaleDuration,
} from '@/lib/muteRules';
import { listedPullId } from '@/lib/paletteItems';
import { isPageShortcutEvent } from '@/lib/platform';
import { PrefetchGroup } from '@/lib/prefetchStore';
import { isPullBatchAction } from '@/lib/pullBatchActions';
import { buildPullRows, groupPulls } from '@/lib/pullGroups';
import { prefetchPullInfo } from '@/lib/pullInfoClient';
import {
  pullQueueId,
  type PullQueueItem,
  savePullQueue,
  withPullQueue,
} from '@/lib/pullQueue';
import {
  audienceAnyoneAllowed,
  DEFAULT_QUERY_TEXT,
  defaultAudience,
  type MutedView,
  type PullScope,
  type PullsPageState,
  readPreviewPullRef,
  readPullsPageState,
  resolveAudience,
  scopeRepos,
  scopesEqual,
  writePreviewPull,
  writePullsPageState,
} from '@/lib/pullScopes';
import {
  PULL_SORT_OPTIONS,
  type PullStateFilter,
  readPullSort,
  readPullStateFilter,
  writePullSort,
  writePullStateFilter,
} from '@/lib/pullSearchQuery';
import { recordRecentDiff } from '@/lib/recentDiffs';
import { recordRecentRepo } from '@/lib/recentRepos';

// How long the preview rests on a pull before its neighbors are prefetched.
const NEIGHBOR_PREFETCH_DELAY_MS = 150;

export function PullsDashboard() {
  const tokenState = useGitHubToken();
  const { clearToken, hasToken, hydrated, setToken, tokenVersion } = tokenState;
  const modifier = useModifierKey();
  // The desktop list + preview layout fills the viewport, so the search bar,
  // filters, and state tabs stay put while only the rows (and the preview)
  // scroll.
  const previewLayout = useMediaQuery(PREVIEW_LAYOUT_QUERY, false);
  // Only the signed-in rail + list + preview need the full-width column; the
  // signed-out card keeps the default column so it lines up with the navbar.
  const signedIn = hydrated && hasToken;

  return (
    <DashboardShell
      fillViewport={signedIn && previewLayout}
      section="pulls"
      tokenState={tokenState}
      width={signedIn ? 'full' : 'wide'}
    >
      {!hydrated ? null : hasToken ? (
        <SignedInDashboard tokenVersion={tokenVersion} />
      ) : (
        <div className={SECTION_CARD_CLASS}>
          <p className="text-muted-foreground border-b px-4 py-3 text-sm">
            Sign in with GitHub to search pull requests across your
            repositories, or narrow to one repository with{' '}
            {formatShortcut(modifier, 'K')}.
          </p>
          <GitHubTokenControl
            active={hasToken}
            className="px-4 py-3"
            onClear={clearToken}
            onSave={setToken}
            title="GitHub access"
          />
        </div>
      )}
    </DashboardShell>
  );
}

// The page's URL-backed state (scope, involvement chips, team-requests
// switch, search text) with
// history handling: switching scope pushes an entry so Back returns to the
// previous repository, while filter edits replace the current one.
function usePullsPageState() {
  const [state, setState] = useState(() =>
    readPullsPageState(window.location.search, window.location.pathname)
  );
  useEffect(() => {
    // Canonicalizes the URL once (e.g. a legacy ?bucket= link becomes the
    // ?involves= it maps onto, and ?repo= moves into the /owner/repo/pulls
    // path).
    window.history.replaceState(
      window.history.state,
      '',
      writePullsPageState(new URL(window.location.href), state)
    );
    const onPopState = () =>
      setState(
        readPullsPageState(window.location.search, window.location.pathname)
      );
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
    // Mount-only: later writes go through `update`.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const update = useCallback(
    (next: PullsPageState, mode: 'push' | 'replace' = 'replace') => {
      setState(next);
      const url = writePullsPageState(new URL(window.location.href), next);
      if (mode === 'push') {
        window.history.pushState(window.history.state, '', url);
      } else {
        window.history.replaceState(window.history.state, '', url);
      }
    },
    []
  );
  return [state, update] as const;
}

// The current /pulls path and query with ?pull= set to `pull` (dropped for
// null, which leaves just the list's filters, naming the list on screen).
function listPath(pull: PullSummary | null): string {
  const url = writePreviewPull(new URL(window.location.href), pull);
  return `${url.pathname}${url.search}`;
}

// The pull shown in the preview pane, mirrored into ?pull= so a refresh
// reopens it. Kept as the row's summary (not just its key) so the pane stays
// put while the list refetches or filters change around it; that summary is
// why a reload can't restore the preview on its own. Instead the key read
// from the URL waits for the list: the returned restore callback (fed every
// fetched pull, including ones folded into a collapsed group) previews the
// matching pull once it appears. If the list finishes loading without it
// (closed since the link was shared, on a later page, or outside the
// filters) the pull is loaded on its own and previewed from its details, so
// a shared link still opens it. Back and Forward restore the key their
// entry names the same way. Any explicit selection, including closing the
// pane, supersedes a pending restore.
function usePersistedPreview() {
  const [preview, setPreviewState] = useState<PullSummary | null>(null);
  // The ?pull= this page is waiting to preview, read fresh on load and on
  // each history step, so object identity tells one wait from the next.
  const pending = useRef(readPreviewPullRef(window.location.search));
  // The rows last fed to `restorePreview` and the list path they belong to.
  const lastList = useRef<{
    pulls: readonly PullSummary[];
    loading: boolean;
    url: string;
  }>({ pulls: [], loading: true, url: '' });
  const setPreview = useCallback((pull: PullSummary | null) => {
    pending.current = null;
    setPreviewState(pull);
    window.history.replaceState(
      window.history.state,
      '',
      writePreviewPull(new URL(window.location.href), pull)
    );
  }, []);
  // Previews the pending pull from `pulls` (the URL already names the pull,
  // so only the state changes). Once `settled` (the list is done loading
  // without it), the pull is loaded from /api/pull-info and previewed unless
  // a selection superseded the wait meanwhile; one that can't be read leaves
  // the pane closed. The load goes through the prefetch store, so the pane's
  // own read of the pull takes this response, and repeat calls while it's in
  // flight share one request.
  const matchPending = useCallback(
    (pulls: readonly PullSummary[], settled: boolean) => {
      const ref = pending.current;
      if (ref == null) {
        return;
      }
      const key = pullKey(ref);
      const match = pulls.find((pull) => pullKey(pull) === key);
      if (match != null) {
        pending.current = null;
        setPreviewState(match);
      } else if (settled) {
        void prefetchPullInfo(ref, storedGitHubToken())
          .then((info) => {
            if (pending.current === ref && info.details != null) {
              setPreviewState(pullSummaryFromDetails(ref, info.details));
            }
          })
          .catch(() => undefined)
          .finally(() => {
            if (pending.current === ref) {
              pending.current = null;
            }
          });
      }
    },
    []
  );
  // The list's rows report: `pulls` are the rows of the list at `url`.
  const restorePreview = useCallback(
    (pulls: readonly PullSummary[], loading: boolean, url: string) => {
      lastList.current = { pulls, loading, url };
      matchPending(pulls, !loading);
    },
    [matchPending]
  );
  useEffect(() => {
    const onPopState = () => {
      const ref = readPreviewPullRef(window.location.search);
      const key = ref == null ? null : pullKey(ref);
      setPreviewState((current) =>
        current != null && pullKey(current) === key ? current : null
      );
      pending.current = ref;
      // The entry's list may already be on screen. When the entry names a
      // different list, the rows on screen may be the outgoing one's: match
      // against them, but don't count them as settled, so the fallback waits
      // for the destination rows instead of starting early. lastList itself
      // keeps only what the rows reported: if the destination's search is
      // identical, its rows never report again, and a guard stored there
      // would never clear.
      const last = lastList.current;
      matchPending(last.pulls, !last.loading && last.url === listPath(null));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [matchPending]);
  return [preview, setPreview, restorePreview] as const;
}

// Matches Tailwind's `lg` breakpoint (laptops and up): from here a row click
// previews the pull in a pane beside the list instead of navigating.
const PREVIEW_LAYOUT_QUERY = '(min-width: 64rem)';
// Matches Tailwind's `2xl` breakpoint: from here the scope and involvement
// filters move into a sticky side rail, so the list starts at the top of the
// page instead of under three rows of controls. Below it the rail would
// squeeze the list and preview until titles and metric labels truncate.
const RAIL_LAYOUT_QUERY = '(min-width: 96rem)';

// The list column in the viewport-filling layouts. The list card takes the
// height left under the search bar and filters and scrolls its own rows; when
// a short window leaves it less than its minimum (many wrapped pins, say),
// the whole column scrolls instead, so the rows and "Load more" stay
// reachable even though the page itself never scrolls.
const FILL_COLUMN_CLASS =
  'cv-autohide-scrollbar flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto';

function SignedInDashboard({ tokenVersion }: { tokenVersion: number }) {
  const modifier = useModifierKey();
  const [page, updatePage] = usePullsPageState();
  const { hydrated, pinned, toggle } = usePinnedRepos();
  const mutedAuthors = useMutedAuthors();
  const muteRules = useMuteRules();
  const { muting: mutingConfig, webURL } = useGitHubEnvironment();
  // This view renders only after hydration (below), so the client value is
  // the first one painted.
  const previewLayout = useMediaQuery(PREVIEW_LAYOUT_QUERY, false);
  const railLayout = useMediaQuery(RAIL_LAYOUT_QUERY, false);
  const orientation = railLayout ? 'vertical' : 'horizontal';
  const [preview, setPreview, restorePreview] = usePersistedPreview();
  // The quick look (components/PullQuickLook) over the list, showing the
  // previewed pull's diff: its place among the list's rows, or null while
  // closed. index -1 means the pull isn't among the rows on screen.
  const [quickLook, setQuickLook] = useState<{
    index: number;
    total: number;
  } | null>(null);
  // The quick look shows the previewed pull, so it closes whenever the
  // preview is cleared (a scope switch, Back, or closing the pane); left open,
  // the next row selection would reopen it at a stale position. Adjusted
  // during render rather than in an effect, so no frame paints the mismatch.
  if (preview == null && quickLook != null) {
    setQuickLook(null);
  }
  // Bumped when the preview pane changed a pull, so the list refetches.
  const [listVersion, setListVersion] = useState(0);
  // The list's rows on screen, kept current by PullList (J/K, the quick
  // look, and opening a diff read them at event time).
  const queueRef = useRef<readonly PullSummary[]>([]);
  // The id of those rows as the diff view's queue (lib/pullQueue). It goes
  // on every diff link from this list as ?queue= (PullQueueIdContext), and
  // opening a diff saves the rows under it, with the /pulls URL they came
  // from, so the diff can step through them and lead back to these filters.
  // State only changes when the rows do, so a refetch that returns the same
  // rows doesn't re-render them.
  const [queueId, setQueueId] = useState(() => pullQueueId([]));
  const queueIdRef = useLatestValueRef(queueId);
  // Whether the list is loading with no rows on screen yet, kept current by
  // PullList. Hover and J/K prefetches wait it out, so the list search
  // doesn't queue behind preview requests for the same token
  // (lib/githubFetch); once rows show (cached, or a stale page being
  // revalidated) the viewer can act on them, so prefetching resumes.
  const listWaitingRef = useRef(false);
  const openDiff = useCallback(
    (pull: PullSummary) => {
      recordRecentDiff({ path: pull.viewerPath, title: pull.title });
      // The way back previews the pull that was opened.
      // Saved under the id the rows' links already carry.
      savePullQueue(queueIdRef.current, {
        items: toQueueItems(queueRef.current),
        listPath: listPath(pull),
      });
    },
    [queueIdRef]
  );
  // The list's filters: `page` written onto the URL, without the previewed
  // pull.
  const listUrl = useMemo(() => {
    const url = writePreviewPull(
      writePullsPageState(new URL(window.location.href), page),
      null
    );
    return `${url.pathname}${url.search}`;
  }, [page]);
  // A dependency on the list URL makes PullList report again whenever the
  // URL changes, even when two URLs search the same thing (a lone pinned
  // repository and its own scope) and the rows stay put, so a pending
  // ?pull= restore always hears which list is on screen.
  const onRowsChange = useCallback(
    (
      rows: readonly PullSummary[],
      fetched: readonly PullSummary[],
      loading: boolean
    ) => {
      queueRef.current = rows;
      // The filters are part of the id, so a different filter showing the
      // same rows gets its own.
      setQueueId(pullQueueId(toQueueItems(rows), listUrl));
      restorePreview(fetched, loading, listUrl);
    },
    [listUrl, restorePreview]
  );
  // The pinned scope with nothing pinned shows a hint instead of a list, so
  // it hands the preview restore an empty, finished list itself (a shared
  // ?pull= link there then loads the pull on its own). Waits for the pin read, since pins
  // that haven't loaded yet look the same as none.
  const noPinnedList =
    hydrated && page.scope.kind === 'pinned' && pinned.length === 0;
  useEffect(() => {
    if (noPinnedList) {
      restorePreview([], false, listUrl);
    }
  }, [listUrl, noPinnedList, restorePreview]);

  // J/K move the preview one row at a time, so the rows on either side of
  // the previewed pull are the likeliest next selections: their data is
  // prefetched once the preview settles (lib/prefetchStore). The settle
  // delay skips rows a held J only passes through, and the pull the
  // preview just left is skipped, since the pane already loaded it.
  const lastPreviewKey = useRef<string | null>(null);
  // One prefetch group per neighbor pull, so moving on cancels only the
  // pulls that are neither a neighbor any more nor the one now previewed.
  // Cancelling the previewed pull's group would abort the requests the
  // pane is about to take (its details wait on its info's head commit).
  const neighborPrefetches = useRef(new Map<string, PrefetchGroup>());
  useEffect(() => {
    const groups = neighborPrefetches.current;
    return () => {
      for (const group of groups.values()) {
        group.cancel();
      }
      groups.clear();
    };
  }, []);
  useEffect(() => {
    const cameFrom = lastPreviewKey.current;
    lastPreviewKey.current = preview == null ? null : pullKey(preview);
    if (preview == null) {
      return;
    }
    const timer = setTimeout(() => {
      if (listWaitingRef.current) {
        return;
      }
      const rows = queueRef.current;
      const index = rows.findIndex((row) => pullKey(row) === pullKey(preview));
      if (index === -1) {
        return;
      }
      // Settling on a new row abandons the old neighbors' requests that
      // nothing took. Not done in the effect's cleanup, which runs before
      // the preview pane's own effects take the pull it just moved to.
      const neighbors = [rows[index + 1], rows[index - 1]].filter(
        (neighbor): neighbor is PullSummary =>
          neighbor != null && pullKey(neighbor) !== cameFrom
      );
      const keep = new Set([pullKey(preview), ...neighbors.map(pullKey)]);
      const groups = neighborPrefetches.current;
      for (const [key, group] of groups) {
        if (!keep.has(key)) {
          group.cancel();
          groups.delete(key);
        }
      }
      for (const neighbor of neighbors) {
        const key = pullKey(neighbor);
        if (!groups.has(key)) {
          const group = new PrefetchGroup();
          groups.set(key, group);
          prefetchPullPreview(neighbor, group);
        }
      }
    }, NEIGHBOR_PREFETCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [preview]);

  // Opens the quick look on `pull`, which also becomes the previewed pull
  // (the list's selection follows the quick look as it steps).
  const openQuickLook = useCallback((pull: PullSummary) => {
    const rows = queueRef.current;
    setPreview(pull);
    setQuickLook({
      index: rows.findIndex((row) => pullKey(row) === pullKey(pull)),
      total: rows.length,
    });
  }, []);
  // J/K in the quick look: the neighboring row, like J/K in the list. The
  // previewed pull is found by key at step time, since a refetch or an
  // expanded group can move it after the quick look opened.
  const stepQuickLook = useCallback(
    (delta: -1 | 1) => {
      const rows = queueRef.current;
      const index =
        preview == null
          ? -1
          : rows.findIndex((row) => pullKey(row) === pullKey(preview));
      const next = index === -1 ? undefined : rows[index + delta];
      if (next != null) {
        openQuickLook(next);
      }
    },
    [openQuickLook, preview]
  );

  const selectScope = (scope: PullScope) => {
    if (scope.kind === 'repo') {
      recordRecentRepo(scope.repo);
    }
    if (scopesEqual(scope, page.scope)) {
      return;
    }
    // Each scope starts on its own default chips (yours across everything,
    // everyone's inside chosen repos); the search text carries over.
    updatePage({ ...page, involves: defaultAudience(scope), scope }, 'push');
    // A new scope is a new list, so its entry starts without the previewed
    // pull. This runs after the push, so the entry left behind keeps ?pull=
    // for Back.
    setPreview(null);
  };
  const applyText = (text: string) => updatePage({ ...page, text });
  // The preview header's action handler (PullHeaderActions), set while its
  // menu is mounted, so the palette's actions on the previewed pull run
  // through the same head-pinned batch runner, and reload the overview, as
  // that menu does.
  const previewActionRef = useRef<((action: PullRowAction) => void) | null>(
    null
  );
  const getPageGroups = usePullPaletteGroups({
    muted: mutedAuthors.muted,
    openDiff,
    openQuickLook,
    preview: previewLayout ? preview : null,
    previewActionRef,
    queueId,
    queueRef,
    setPreview: previewLayout ? setPreview : null,
    webURL,
  });
  usePullsPaletteContext(
    pinned,
    page.scope,
    selectScope,
    page.text,
    applyText,
    getPageGroups
  );

  // Wait for the single post-mount pin read: the pinned scope searches the
  // pinned list, and fetching before it loads would search everything.
  // The muted list loads the same way, and searching before it does would
  // flash the bots it hides.
  if (!hydrated || !mutedAuthors.hydrated || !muteRules.hydrated) {
    return null;
  }
  const staleAfter = resolveStaleAfter(
    muteRules.rules,
    mutingConfig.defaultStaleAfter
  );

  const involves = resolveAudience(page);
  const repos = scopeRepos(page.scope, pinned);
  // Only searches with a review-request term carry the switch's value, so
  // flipping it doesn't refetch (or re-key the cache for) the others.
  const usesReviewRequests =
    involves !== 'anyone' && involvementsUseReviewRequests(involves);
  // Showing muted pulls (dimmed) sends no mute rules at all; listing only
  // them sends the rules to match instead of exclude.
  const showMuted = page.mutedView === 'show';
  const request: PullSearchRequest = {
    involves,
    mutedAuthors: showMuted ? undefined : mutedAuthors.muted,
    mutedBranches: showMuted ? undefined : muteRules.rules.branches,
    mutedOnly: page.mutedView === 'only',
    owned: page.scope.kind === 'owned',
    repos,
    reviewRequests: usesReviewRequests ? page.reviewRequests : undefined,
    staleAfter:
      showMuted || staleAfter == null
        ? undefined
        : formatStaleDuration(staleAfter),
    text: page.text,
  };

  const queryBar = (
    <PullQueryBar
      appliedText={page.text}
      scope={page.scope}
      onApply={applyText}
      onOpenScope={openCommandPaletteAtTop}
    />
  );
  const scopeNav = (
    <RepoPinStrip
      ariaLabel="Repository scopes"
      orientation={orientation}
      pinned={pinned}
      selectedRepo={page.scope.kind === 'repo' ? page.scope.repo : null}
      leading={
        <BroadScopeChips
          orientation={orientation}
          pinnedCount={pinned.length}
          scope={page.scope}
          onSelect={selectScope}
        />
      }
      onAddPin={openCommandPaletteAtTop}
      onSelectRepo={(repo) => selectScope({ kind: 'repo', repo })}
      onTogglePin={toggle}
    />
  );
  const audienceFilter = (
    <AudienceFilter
      anyoneAllowed={audienceAnyoneAllowed(page.scope, page.text)}
      orientation={orientation}
      value={involves}
      onChange={(next) => updatePage({ ...page, involves: next })}
    />
  );
  // Always shown, so the rail doesn't jump as involvements toggle; disabled
  // while the selection has no review-request term for it to widen.
  const teamToggle = (
    <label
      className={cn(
        'text-muted-foreground flex items-center gap-2 text-xs',
        usesReviewRequests ? 'cursor-pointer' : 'opacity-50',
        railLayout && 'justify-between px-2'
      )}
      title={
        usesReviewRequests
          ? "Also count review requests sent to teams you're on"
          : 'Applies when Review requests or Involves me is selected'
      }
    >
      Team requests
      <Switch
        checked={page.reviewRequests === 'teams'}
        disabled={!usesReviewRequests}
        onCheckedChange={(checked) =>
          updatePage({
            ...page,
            reviewRequests: checked ? 'teams' : 'direct',
          })
        }
      />
    </label>
  );
  const list = (
    <PullQueueIdContext value={queueId}>
      {noPinnedList ? (
        <div className={cn(SECTION_CARD_CLASS, 'px-4 py-6 text-sm')}>
          <p className="font-medium">No pinned repositories yet.</p>
          <p className="text-muted-foreground mt-1">
            Press {formatShortcut(modifier, 'K')}, find a repository, and press{' '}
            {formatShortcut(modifier, '↵')} to pin it. Pinned repositories
            appear
            {railLayout ? ' at the left' : ' above'} for one-click switching,
            and this view searches all of them at once.
          </p>
        </div>
      ) : (
        <PullList
          fill={previewLayout}
          listVersion={listVersion}
          muting={{
            botLoginPatterns: mutingConfig.botLoginPatterns,
            branches: muteRules.rules.branches,
            branchPresets: mutingConfig.branchPresets,
            defaultStaleAfter: mutingConfig.defaultStaleAfter,
            full: mutedAuthors.muted.length >= MAX_MUTED_AUTHORS,
            muted: mutedAuthors.muted,
            mutedView: page.mutedView,
            staleAfter,
            staleAfterPicked: muteRules.rules.staleAfter != null,
            onMute: mutedAuthors.mute,
            onMuteBranch: muteRules.muteBranch,
            onSetStaleAfter: muteRules.setStaleAfter,
            onMutedViewChange: (mutedView) =>
              updatePage({ ...page, mutedView }),
            onUnmute: mutedAuthors.unmute,
            onUnmuteBranch: muteRules.unmuteBranch,
          }}
          request={request}
          scope={page.scope}
          selectedKey={preview == null ? null : pullKey(preview)}
          tokenVersion={tokenVersion}
          onApplyText={applyText}
          onClosePreview={() => setPreview(null)}
          onOpen={openDiff}
          onPreview={previewLayout ? setPreview : undefined}
          onQuickLook={previewLayout ? openQuickLook : undefined}
          listWaitingRef={listWaitingRef}
          onRowsChange={onRowsChange}
        />
      )}
    </PullQueueIdContext>
  );
  // The quick look renders with the preview pane: both exist only in the
  // wide layout, and the dialog portals over the whole page anyway.
  const previewPane = previewLayout && (
    <PullQueueIdContext value={queueId}>
      <PullPreviewPane
        actionRef={previewActionRef}
        pull={preview}
        tokenVersion={tokenVersion}
        onClose={() => setPreview(null)}
        onOpenDiff={openDiff}
        onPullChanged={() => setListVersion((value) => value + 1)}
        onQuickLook={openQuickLook}
      />
      {quickLook != null && preview != null && (
        <PullQuickLook
          position={quickLook.index === -1 ? null : quickLook}
          pull={preview}
          onClose={() => setQuickLook(null)}
          onOpenReview={openDiff}
          onStep={stepQuickLook}
        />
      )}
    </PullQueueIdContext>
  );

  // Columns: [rail] list, preview. The pane is always present in the wide
  // layouts (empty until a row is picked) so selecting a pull never reflows
  // the list under the pointer. Two-line rows gain nothing past ~900px, so
  // extra width goes to the preview: 0.8x the list's share on laptops, an
  // even split with the rail, and 1.3x from 120rem, where the pane is wide
  // enough for its description-plus-sidebar layout. The floor keeps the
  // overview's metric bars legible.
  if (railLayout) {
    return (
      <div className="grid min-h-0 flex-1 grid-cols-[15rem_minmax(0,1fr)_minmax(26rem,1fr)] grid-rows-[minmax(0,1fr)] gap-8 min-[120rem]:grid-cols-[15rem_minmax(0,1fr)_minmax(26rem,1.3fr)]">
        <aside
          aria-label="Pull request filters"
          className="cv-autohide-scrollbar min-h-0 space-y-5 overflow-y-auto"
          onScroll={revealScrollbarWhileScrolling}
        >
          <RailSection heading="Repositories">{scopeNav}</RailSection>
          <RailSection heading="Involvement">
            {audienceFilter}
            {teamToggle}
          </RailSection>
        </aside>
        <div
          className={FILL_COLUMN_CLASS}
          onScroll={revealScrollbarWhileScrolling}
        >
          {queryBar}
          {list}
        </div>
        {previewPane}
      </div>
    );
  }
  const stacked = (
    <div
      className={previewLayout ? FILL_COLUMN_CLASS : 'min-w-0 space-y-3'}
      onScroll={previewLayout ? revealScrollbarWhileScrolling : undefined}
    >
      {queryBar}
      {scopeNav}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-1">
        {audienceFilter}
        {teamToggle}
      </div>
      {list}
    </div>
  );
  if (previewLayout) {
    return (
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(24rem,0.8fr)] grid-rows-[minmax(0,1fr)] gap-6">
        {stacked}
        {previewPane}
      </div>
    );
  }
  return stacked;
}

// A titled group in the wide layout's filter rail.
function RailSection({
  children,
  heading,
}: {
  children: ReactNode;
  heading: string;
}) {
  return (
    <section className="space-y-1.5">
      <h2 className="text-muted-foreground px-2 text-xs font-medium">
        {heading}
      </h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

// Tells the command palette that picking a repository here scopes the list
// to it, offers the broad scopes first, adds the state toggle and sort menu
// as commands, scopes its pull request search to the list's repositories,
// and hands it the previewed pull's actions and the rows on screen
// (`getPageGroups`, see usePullPaletteGroups). The callbacks are read
// through refs so the context object only changes with the pins, the
// scope, or the search text.
function usePullsPaletteContext(
  pinned: readonly string[],
  scope: PullScope,
  selectScope: (scope: PullScope) => void,
  text: string,
  applyText: (text: string) => void,
  getPageGroups: () => PalettePageGroups
) {
  const select = useLatestValueRef(selectScope);
  const apply = useLatestValueRef(applyText);
  // Kept as one value per scope, which the palette's pull search keys on.
  const searchRepos = useMemo(
    (): PullSearchRepos =>
      scope.kind === 'all' || scope.kind === 'owned'
        ? scope.kind
        : scopeRepos(scope, pinned),
    [pinned, scope]
  );
  const context = useMemo((): CommandPaletteContextValue => {
    const state = readPullStateFilter(text);
    const sort = readPullSort(text);
    const commands: PaletteRunnableEntry[] = [
      ...STATE_TOGGLES.filter((option) => option.value !== state).map(
        (option): PaletteRunnableEntry => ({
          id: `state-${option.value}`,
          label:
            option.value === 'all'
              ? 'Show pull requests in every state'
              : `Show ${option.label.toLowerCase()} pull requests`,
          keywords: 'state filter open closed merged',
          run: () => apply.current(writePullStateFilter(text, option.value)),
        })
      ),
      ...PULL_SORT_OPTIONS.filter((option) => option.value !== sort).map(
        (option): PaletteRunnableEntry => ({
          id: `sort-${option.value}`,
          label: `Sort: ${option.label}`,
          keywords: 'sort order',
          run: () => apply.current(writePullSort(text, option.value)),
        })
      ),
    ];
    const scopes: PaletteRunnableEntry[] = [
      {
        id: 'scope-all',
        label: 'All repositories',
        detail: 'Pull requests involving you, anywhere',
        icon: 'scope-all',
        run: () => select.current({ kind: 'all' }),
      },
      {
        id: 'scope-owned',
        label: 'Your repositories',
        detail: 'Pull requests in repositories you own, from anyone',
        icon: 'scope-owned',
        run: () => select.current({ kind: 'owned' }),
      },
    ];
    const pinnedCount = pinned.length;
    if (pinnedCount > 0) {
      scopes.push({
        id: 'scope-pinned',
        label: 'Pinned repositories',
        detail:
          pinnedCount === 1 ? '1 repository' : `${pinnedCount} repositories`,
        icon: 'scope-pinned',
        run: () => select.current({ kind: 'pinned' }),
      });
    }
    return {
      commands,
      getPageGroups,
      onSelectRepo: (repo) => select.current({ kind: 'repo', repo }),
      // Typed queries also find pull requests by number or title in the
      // list's scope: its repository, the pinned ones, the owned ones, or
      // every one.
      pullSearchRepos: searchRepos,
      scopes,
      selectRepoLabel: 'View pull requests',
    };
  }, [apply, getPageGroups, pinned.length, searchRepos, select, text]);
  useCommandPaletteContext(context);
}

interface PullPaletteInput {
  muted: readonly string[];
  openDiff(pull: PullSummary): void;
  openQuickLook(pull: PullSummary): void;
  // The previewed pull (null outside the wide layout, which has no
  // preview to act on).
  preview: PullSummary | null;
  previewActionRef: RefObject<((action: PullRowAction) => void) | null>;
  queueId: string;
  // The rows on screen (SignedInDashboard's queueRef).
  queueRef: RefObject<readonly PullSummary[]>;
  // Previews a picked row; null outside the wide layout, where picking one
  // opens its diff instead.
  setPreview: ((pull: PullSummary) => void) | null;
  webURL: string;
}

// The /pulls palette's page groups: the previewed pull's actions (the row
// menu's, plus quick look and opening it) and the rows on screen, found by
// number, title, repository, or author. A getter the palette calls when it
// opens, reading the latest input through a ref, so it keeps one identity
// and the palette context doesn't change with every list refresh.
function usePullPaletteGroups(
  input: PullPaletteInput
): () => PalettePageGroups {
  const latest = useLatestValueRef(input);
  return useCallback(
    () => ({
      listed: listedPullEntries(latest.current),
      selection: previewedPullActions(latest.current),
    }),
    [latest]
  );
}

// Opens `pull`'s diff in a new tab as the list's queue (recorded through
// `onOpen`), so the list stays where it was to come back to: Enter on a
// row, and the palette's entries.
function openPullInNewTab(
  pull: PullSummary,
  queueId: string | null,
  onOpen: (pull: PullSummary) => void
): void {
  onOpen(pull);
  window.open(withPullQueue(pull.viewerPath, queueId), '_blank', 'noopener');
}

// The row menu's actions (components/PullRowActions) for the previewed
// pull, plus a quick look and opening its diff or GitHub page. Approve,
// merge, update branch, and mute go through the preview header's menu
// (`previewActionRef`), so they're left out until it has loaded; merging
// can't be undone, so its entry asks again in a toast.
function previewedPullActions(
  input: PullPaletteInput
): PaletteRunnableGroup | null {
  const pull = input.preview;
  if (pull == null) {
    return null;
  }
  const key = pullKey(pull);
  const runAction = input.previewActionRef.current;
  const githubHref = githubPullURL(input.webURL, pull);
  const entries: PaletteRunnableEntry[] = [
    {
      id: 'pull-quick-look',
      label: 'Quick look',
      keywords: 'diff preview',
      run: () => input.openQuickLook(pull),
    },
    {
      id: 'pull-open-diff',
      label: 'Open diff in a new tab',
      keywords: 'review',
      run: () => openPullInNewTab(pull, input.queueId, input.openDiff),
    },
  ];
  if (runAction != null && (pull.state === 'open' || pull.state === 'draft')) {
    entries.push(
      {
        id: 'pull-approve',
        label: 'Approve',
        keywords: 'review lgtm',
        run: () => runAction('approve'),
      },
      {
        id: 'pull-merge',
        label: 'Merge when ready',
        keywords: 'merge queue',
        run: () =>
          toast(`Merge ${key} when ready?`, {
            action: { label: 'Merge', onClick: () => runAction('merge') },
            description:
              "Joins the merge queue where there is one, otherwise merges with the repository's default method.",
          }),
      },
      ...BRANCH_UPDATES.map(
        ({ action, label }): PaletteRunnableEntry => ({
          id: `pull-${action}`,
          label,
          keywords: 'update branch sync base',
          run: () => runAction(action),
        })
      )
    );
  }
  entries.push(
    {
      id: 'pull-copy-link',
      label: 'Copy link',
      keywords: 'url',
      run: () =>
        copyToClipboard(
          new URL(pull.viewerPath, window.location.origin).href,
          'Link'
        ),
    },
    {
      id: 'pull-copy-github-link',
      label: 'Copy GitHub link',
      keywords: 'url',
      run: () => copyToClipboard(githubHref, 'GitHub link'),
    },
    {
      id: 'pull-open-github',
      label: 'Open on GitHub',
      run: () => window.open(githubHref, '_blank', 'noreferrer'),
    }
  );
  // A full muted list can't take another author (the row menu disables
  // the item; the palette leaves it out).
  const author = authorSearchName(pull);
  const authorMuted = author != null && isAuthorMuted(input.muted, author);
  if (
    runAction != null &&
    author != null &&
    (authorMuted || input.muted.length < MAX_MUTED_AUTHORS)
  ) {
    entries.push({
      id: 'pull-mute',
      label: `${authorMuted ? 'Unmute' : 'Mute'} ${mutedAuthorLabel(author)}`,
      keywords: 'author hide',
      run: () => runAction(authorMuted ? 'unmute' : 'mute'),
    });
  }
  return { heading: `Selected: ${key}`, entries };
}

// The rows on screen as palette entries. Picking one previews it in the
// wide layout, and otherwise opens its diff in a new tab.
function listedPullEntries(
  input: PullPaletteInput
): PaletteRunnableGroup | null {
  const rows = input.queueRef.current;
  if (rows.length === 0) {
    return null;
  }
  const { setPreview } = input;
  return {
    heading: 'In this list',
    entries: rows.map((pull): PaletteRunnableEntry => {
      const repo = `${pull.owner}/${pull.repo}`;
      return {
        id: listedPullId(repo, pull.number),
        label: `#${pull.number} · ${pull.title}`,
        detail:
          pull.authorLogin == null ? repo : `${repo} · ${pull.authorLogin}`,
        icon: 'pull',
        keywords: `${repo} ${pull.authorLogin ?? ''}`,
        run: () =>
          setPreview != null
            ? setPreview(pull)
            : openPullInNewTab(pull, input.queueId, input.openDiff),
      };
    }),
  };
}

// The strip's leading chips: every repository, the viewer's own
// repositories, then every pinned one at once, before the individual pins.
function BroadScopeChips({
  onSelect,
  orientation,
  pinnedCount,
  scope,
}: {
  onSelect(scope: PullScope): void;
  orientation: 'horizontal' | 'vertical';
  pinnedCount: number;
  scope: PullScope;
}) {
  return (
    <>
      <ScopeChip
        fill={orientation === 'vertical'}
        selected={scope.kind === 'all'}
        onClick={() => onSelect({ kind: 'all' })}
      >
        All
      </ScopeChip>
      <ScopeChip
        fill={orientation === 'vertical'}
        selected={scope.kind === 'owned'}
        title="Search every repository your account owns"
        onClick={() => onSelect({ kind: 'owned' })}
      >
        <ScopeIcon className="size-3" scope={{ kind: 'owned' }} />
        Owned
      </ScopeChip>
      {pinnedCount > 0 && (
        <ScopeChip
          fill={orientation === 'vertical'}
          selected={scope.kind === 'pinned'}
          title={`Search all ${pinnedCount} pinned repositories`}
          onClick={() => onSelect({ kind: 'pinned' })}
        >
          <IconPin className="size-3" />
          Pinned
          <span className="text-muted-foreground tabular-nums">
            {pinnedCount}
          </span>
        </ScopeChip>
      )}
      <span
        aria-hidden="true"
        className={cn(
          'bg-border',
          orientation === 'vertical' ? 'mx-2 my-1 h-px' : 'mx-1 h-4 w-px'
        )}
      />
    </>
  );
}

// Who the list is about. "Anyone" (no involvement terms) is offered once the
// search is narrowed to some repositories; "Involves me" is the OR of every
// involvement; the remaining chips multi-select into a narrower OR, folding
// back into "Involves me" when all are selected.
function AudienceFilter({
  anyoneAllowed,
  onChange,
  orientation,
  value,
}: {
  anyoneAllowed: boolean;
  onChange(next: PullAudience): void;
  orientation: 'horizontal' | 'vertical';
  value: PullAudience;
}) {
  const vertical = orientation === 'vertical';
  // Rail rows read as a nav list (left-aligned, filled when selected, like
  // the repository rows above them) rather than a vertical segmented control.
  const itemClassName = (isSelected: boolean) =>
    vertical
      ? cn(
          'w-full justify-start',
          isSelected &&
            'bg-accent dark:bg-accent border-transparent font-medium shadow-none'
        )
      : undefined;
  const selected: readonly PullInvolvement[] = value === 'anyone' ? [] : value;
  const toggle = (involvement: PullInvolvement) =>
    onChange(
      normalizePullInvolvements(
        selected.includes(involvement)
          ? selected.filter((entry) => entry !== involvement)
          : [...selected, involvement]
      )
    );
  const everyInvolvement = value !== 'anyone' && value.length === 0;
  const rows = [
    ...(anyoneAllowed
      ? [
          {
            ...AUDIENCE_DISPLAY.anyone,
            isSelected: value === 'anyone',
            onSelect: () => onChange('anyone'),
            value: 'anyone',
          },
        ]
      : []),
    {
      ...AUDIENCE_DISPLAY.me,
      isSelected: everyInvolvement,
      onSelect: () => onChange([]),
      value: 'me',
    },
    ...PULL_INVOLVEMENTS.map((involvement) => ({
      ...AUDIENCE_DISPLAY[involvement],
      isSelected: selected.includes(involvement),
      onSelect: () => toggle(involvement),
      value: involvement,
    })),
  ];
  return (
    <ButtonGroup
      aria-label="Filter by involvement"
      // Inline, the involvements are separate chips rather than one
      // segmented tray: they toggle independently, and a tray that wraps
      // reads as a ragged block, where chips wrap into clean rows. On a
      // phone those rows run three deep above the list, so below sm they
      // become one row that scrolls sideways instead; the chip cut off at
      // the edge shows there are more.
      className={
        vertical
          ? 'w-full flex-col gap-0.5 self-stretch bg-transparent'
          : 'flex-wrap max-sm:w-full max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[scrollbar-width:none] max-sm:[&>*]:shrink-0'
      }
      size={vertical ? 'sm' : undefined}
      variant="chips"
    >
      {rows.map(
        ({
          Icon,
          isSelected,
          label,
          onSelect,
          rail = label,
          title = rail,
          value,
        }) => (
          <ButtonGroupItem
            key={value}
            className={itemClassName(isSelected)}
            selected={isSelected}
            title={title}
            value={value}
            onClick={onSelect}
          >
            {vertical && <Icon className="size-3.5" />}
            {vertical ? rail : label}
          </ButtonGroupItem>
        )
      )}
    </ButtonGroup>
  );
}

// How each involvement filter option reads. Inline chips use the short
// `label`, the row chips' wording where one exists. The wide layout's rail
// lists them as a nav list, so each row there leads with an icon and reads as
// a filter phrase (`rail`, defaulting to `label`), as GitHub's own pull
// request sidebar words it ("Authored by me"). The tooltip is `title`, or the
// rail phrase. Assigned avoids IconPerson, which the Owned scope above it
// wears.
const AUDIENCE_DISPLAY: Record<
  PullInvolvement | 'anyone' | 'me',
  { Icon: typeof IconAt; label: string; rail?: string; title?: string }
> = {
  anyone: {
    Icon: IconPeople,
    label: 'Anyone',
    title: 'Every pull request in this scope, whoever it involves',
  },
  me: {
    Icon: IconInbox,
    label: 'Involves me',
    title: 'Pull requests involving you in any way below',
  },
  'review-requested': {
    Icon: IconInReview,
    label: PULL_ACTIVITY_LABELS['review-requested'],
    rail: 'Review requests',
  },
  authored: {
    Icon: IconPencil,
    label: PULL_ACTIVITY_LABELS.authored,
    rail: 'Authored by me',
  },
  reviewed: {
    Icon: IconEye,
    label: PULL_ACTIVITY_LABELS.reviewed,
    rail: 'Reviewed by me',
  },
  commented: {
    Icon: IconComment,
    label: PULL_ACTIVITY_LABELS.commented,
    rail: 'Commented on',
  },
  mentioned: { Icon: IconAt, label: 'Mentioned', rail: 'Mentions me' },
  assigned: {
    Icon: IconPersonStatus,
    label: PULL_ACTIVITY_LABELS.assigned,
    rail: 'Assigned to me',
  },
};

// The state tabs, each led by its glyph as on GitHub's list header: the
// rows' own state glyphs (PULL_STATE_DISPLAY), shown in the tab's text
// color, plus a stack for "All", which GitHub has no tab for.
const STATE_TOGGLES: readonly {
  value: PullStateFilter;
  label: string;
  Icon: typeof IconLayers2;
}[] = [
  ...(['open', 'merged', 'closed'] as const).map((value) => ({
    value,
    label: PULL_STATE_DISPLAY[value].label,
    Icon: PULL_STATE_DISPLAY[value].Icon,
  })),
  { value: 'all', label: 'All', Icon: IconLayers2 },
];

// An empty list whose search did match pulls, so the matches seen are in
// repos the viewer's GitHub App sign-in can't read. With pages left, only
// the ones checked so far are; readable pulls may still follow.
export function getUnreadableCopy(
  totalCount: number,
  hasMore: boolean
): string {
  if (hasMore) {
    return `The pull requests checked so far are in repositories the DiffsHub GitHub App can't read. Load more to keep looking.`;
  }
  const matches =
    totalCount === 1
      ? '1 pull request matches'
      : `${totalCount.toLocaleString()} pull requests match`;
  return `${matches}, but the DiffsHub GitHub App can't read the repositories they're in. ${GITHUB_APP_OWNER_FIX}`;
}

// Where the empty list looked, as a phrase appended to its copy.
function scopeWhere(scope: PullScope): string {
  switch (scope.kind) {
    case 'repo':
      return ` in ${scope.repo}`;
    case 'pinned':
      return ' in your pinned repositories';
    case 'owned':
      return ' in your repositories';
    case 'all':
      return '';
  }
}

function getEmptyCopy(request: PullSearchRequest, scope: PullScope): string {
  const where = scopeWhere(scope);
  if (request.text.trim() !== DEFAULT_QUERY_TEXT) {
    return `No pull requests${where} match this search.`;
  }
  if (request.involves === 'anyone') {
    return `No open pull requests${where}.`;
  }
  if (request.involves.length > 0) {
    return `No open pull requests${where} match these filters.`;
  }
  return request.reviewRequests === 'teams'
    ? `No open pull requests${where} involving you or your teams.`
    : `No open pull requests${where} involving you.`;
}

// The list card: state toggle, result count, and sort menu over the rows,
// with "Load more" paging at the bottom. The toggle and the menu edit the
// search text (is:/sort: qualifiers), so the bar always shows the whole
// search.
function PullList({
  fill,
  listVersion,
  muting,
  onApplyText,
  onClosePreview,
  onOpen,
  onPreview,
  onQuickLook,
  onRowsChange,
  listWaitingRef,
  request,
  scope,
  selectedKey,
  tokenVersion,
}: {
  // Fill the column's remaining height: the header and footer stay fixed
  // and only the rows scroll (the desktop layout).
  fill: boolean;
  // Bumped by the parent to refetch after a pull changed elsewhere.
  listVersion: number;
  muting: MutingControls;
  onApplyText(text: string): void;
  onClosePreview(): void;
  // Opening a pull's diff from this list (see SignedInDashboard's openDiff).
  onOpen(pull: PullSummary): void;
  // Set in the wide layout: plain row clicks preview instead of navigating.
  onPreview?(pull: PullSummary): void;
  // Space on the previewed row opens the quick look (wide layout only).
  onQuickLook?(pull: PullSummary): void;
  // Told the rows on screen, every fetched pull (rows plus those folded into
  // collapsed groups), and whether the search is still loading, each time
  // any changes: the parent keeps the rows as the diff view's queue and
  // restores the previewed pull after a reload.
  onRowsChange(
    rows: readonly PullSummary[],
    fetched: readonly PullSummary[],
    loading: boolean
  ): void;
  // Set while the list loads with no rows yet; prefetches skip until then.
  listWaitingRef: RefObject<boolean>;
  request: PullSearchRequest;
  scope: PullScope;
  selectedKey: string | null;
  tokenVersion: number;
}) {
  const { text } = request;
  const {
    error,
    hasMore,
    loadMore,
    loading,
    loadingMore,
    mutedCount,
    pulls: listedPulls,
    refresh,
    retry,
    searchKey,
    totalCount,
  } = useDashboardPulls(request, tokenVersion);
  // The rows with their CI and review state, which load after the list
  // (components/usePullStatuses); `statusPending` rows hold the glyph's place.
  const { pending: statusPending, pulls } = usePullStatuses(
    listedPulls,
    tokenVersion
  );
  // The hovered row's prefetches (components/PullRequestRow waits for the
  // pointer to rest first). Hovering another row aborts the requests the
  // preview didn't take, so only the latest row's keep running, except
  // when the last hovered row is the one now previewed: the pane is still
  // taking its requests.
  const hoverPrefetch = useRef<{ group: PrefetchGroup; key: string } | null>(
    null
  );
  const selectedKeyRef = useLatestValueRef(selectedKey);
  useEffect(() => () => hoverPrefetch.current?.group.cancel(), []);
  const listWaiting = loading && listedPulls.length === 0;
  useEffect(() => {
    listWaitingRef.current = listWaiting;
  }, [listWaitingRef, listWaiting]);
  const prefetchHovered = useCallback(
    (pull: PullSummary) => {
      if (listWaitingRef.current) {
        return;
      }
      const previous = hoverPrefetch.current;
      if (previous != null && previous.key !== selectedKeyRef.current) {
        previous.group.cancel();
      }
      const group = new PrefetchGroup();
      hoverPrefetch.current = { group, key: pullKey(pull) };
      prefetchPullPreview(pull, group);
    },
    [listWaitingRef, selectedKeyRef]
  );
  const state = readPullStateFilter(text);
  const sort = readPullSort(text);
  const sortLabel =
    PULL_SORT_OPTIONS.find((option) => option.value === sort)?.label ??
    `sort:${sort}`;
  const showRepo = scope.kind !== 'repo';
  // The muted authors whose rows dim while muted pulls are shown, lowercased
  // once so each row's check is a set lookup. An author the query asks for
  // (author:x, e.g. from "Show only their pull requests") isn't excluded by
  // the search, so their rows show at full strength.
  const mutedNames = useMemo(
    () =>
      new Set(
        effectiveMutedAuthors(muting.muted, text).map((author) =>
          author.toLowerCase()
        )
      ),
    [muting.muted, text]
  );
  // What else dims a row while muted pulls are shown: a muted branch, or no
  // update since the staleness cutoff (when the search would hide stale
  // pulls). ISO timestamps compare as strings, and a date-only cutoff sorts
  // before every time on its own day.
  const dimmedBranches = useMemo(
    () => effectiveMutedBranches(muting.branches, text),
    [muting.branches, text]
  );
  // Tokenizes the query, so it runs per search rather than per render (the
  // list re-renders on every selection step).
  const staleApplies = useMemo(() => staleMutingApplies(text), [text]);
  const dimBefore =
    muting.staleAfter != null && staleApplies
      ? // oxlint-disable-next-line react/purity -- the cutoff is rounded to the hour or day (staleCutoff), so reading the clock per render only moves it when the search's own cutoff would move too.
        staleCutoff(muting.staleAfter, new Date())
      : undefined;
  const isRowMuted = (pull: PullSummary) =>
    mutedNames.has(authorKey(pull)) ||
    matchesMutedBranch(dimmedBranches, pull.headRefName) ||
    (dimBefore != null && pull.updatedAt < dimBefore);
  // Every muted author, for the rows' mute buttons: unlike mutedNames, it
  // includes an author the query names, who is still muted.
  const allMutedNames = useMemo(
    () => new Set(muting.muted.map((author) => author.toLowerCase())),
    [muting.muted]
  );
  // Near-duplicate pulls (same title and author) fold into one row until
  // expanded; `rows` is what's on screen, which J/K walk and the diff
  // view's queue follows.
  const groups = useMemo(() => groupPulls(pulls), [pulls]);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const rows = useMemo(
    () => buildPullRows(groups, expanded),
    [expanded, groups]
  );
  const visible = useMemo(() => rows.map((row) => row.pull), [rows]);
  useEffect(() => {
    onRowsChange(visible, pulls, loading);
  }, [onRowsChange, visible, pulls, loading]);
  // The search a running batch started from: its failures return to the
  // selection only if the list still shows that search.
  const batchSearch = useRef<string | null>(null);
  const batch = usePullBatch(({ changed, failed, origin }) => {
    // A row action's failure is reported on its own; it doesn't check rows.
    if (origin === 'selection') {
      selection.set(failed, batchSearch.current ?? undefined);
    }
    if (changed) {
      refresh();
    }
  });
  // The rows' "⋯" menus. Approve, merge, and update branch run as one-pull
  // batches (the batch bar's same head-pinned actions, toasts, and
  // refetch); mute and unmute edit the muted list, and muting offers an
  // Undo since the row leaves the list. Read through refs so the callback
  // stays stable and the memoized rows don't re-render whenever `muting` or
  // the batch rebuilds.
  const mutingRef = useLatestValueRef(muting);
  const batchRef = useLatestValueRef(batch);
  const onOpenRef = useLatestValueRef(onOpen);
  const onRowAction = useCallback(
    (pull: PullSummary, action: PullRowAction) => {
      if (isPullBatchAction(action)) {
        batchRef.current.run(action, [pull], 'row');
        return;
      }
      if (action === 'open') {
        onOpenRef.current(pull);
        return;
      }
      const author = authorSearchName(pull);
      if (author == null) {
        return;
      }
      const controls = mutingRef.current;
      if (action === 'unmute') {
        controls.onUnmute(author);
        return;
      }
      muteWithUndo(author, controls.onMute, (name) =>
        mutingRef.current.onUnmute(name)
      );
    },
    [batchRef, mutingRef, onOpenRef]
  );
  const selection = usePullSelection(
    pulls,
    rows,
    searchKey,
    batch.running != null
  );
  const toggleGroup = useCallback(
    (key: string) =>
      setExpanded((previous) => {
        const next = new Set(previous);
        if (!next.delete(key)) {
          next.add(key);
        }
        return next;
      }),
    []
  );
  // Refetch, past the browser cache, when the parent says a pull changed;
  // skip the mount run, which the hook's own first fetch covers.
  const refreshRef = useLatestValueRef(refresh);
  const seenListVersion = useRef(listVersion);
  useEffect(() => {
    if (seenListVersion.current !== listVersion) {
      seenListVersion.current = listVersion;
      refreshRef.current();
    }
  }, [listVersion, refreshRef]);
  usePreviewKeyboard(visible, selectedKey, {
    onClosePreview,
    onOpen,
    onPreview,
    onQuickLook,
    onToggleChecked: selection.toggleRow,
  });
  // The toolbar shows the batch bar while pulls are checked or a batch runs.
  const batchMode = selection.checked.length > 0 || batch.running != null;
  return (
    <section
      aria-busy={loading}
      aria-label="Pull requests"
      // min-h-64 keeps the rows reachable on short windows: past it, the
      // column scrolls instead of squeezing the list (FILL_COLUMN_CLASS).
      className={cn(
        SECTION_CARD_CLASS,
        fill && 'flex min-h-64 flex-1 flex-col'
      )}
    >
      {/* Like GitHub's list header: state toggles, then the menus as one
          group. The row wraps with space-between, so the menus sit right
          when they fit and drop left-aligned to their own line when not. */}
      <div className="bg-muted/30 @container/header flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-2 py-1.5">
        {batchMode ? (
          <PullBatchBar
            allLoadedChecked={selection.allLoadedChecked}
            checked={selection.checked}
            loadedCount={pulls.length}
            running={batch.running}
            onClear={selection.clear}
            onRun={(action) => {
              batchSearch.current = searchKey;
              batch.run(action, selection.checked);
            }}
            // Adds every loaded pull, keeping pulls checked from earlier
            // pages (a batch's failures) selected.
            onSelectAll={() => selection.set([...selection.checked, ...pulls])}
            // Unchecks every loaded pull; pulls kept from earlier pages stay
            // checked, as Select all left them.
            onDeselectAll={() => {
              const loaded = new Set(pulls.map(pullKey));
              selection.set(
                selection.checked.filter((pull) => !loaded.has(pullKey(pull)))
              );
            }}
          />
        ) : (
          <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <ButtonGroup
              aria-label="Pull request state"
              // From 20-30rem (most phones) the tabs get their own fully
              // labeled row, spaced like the menus row under them. Narrower
              // phones keep the compact tabs, and the row wraps as a last
              // resort rather than clipping its last tab.
              className="flex-wrap @max-[30rem]/header:gap-2"
              value={state}
              variant="tabs"
              onValueChange={(next) =>
                onApplyText(
                  writePullStateFilter(
                    text,
                    STATE_TOGGLES.find((option) => option.value === next)
                      ?.value ?? state
                  )
                )
              }
            >
              {STATE_TOGGLES.map((option) => (
                <ButtonGroupItem
                  key={option.value}
                  // The tooltip names the tab where only its glyph shows.
                  title={option.label}
                  className={cn(
                    state !== option.value && 'pointer-coarse:min-w-9'
                  )}
                  value={option.value}
                  count={
                    state !== option.value ? undefined : loading ? (
                      // Refetching: the count and any rows below are the
                      // previous answer until the search returns.
                      <Spinner className="size-3" />
                    ) : (
                      totalCount.toLocaleString()
                    )
                  }
                >
                  <option.Icon aria-hidden="true" className="size-3.5" />
                  {/* Below 20rem and from 30-44rem only the selected tab
                      shows its name, so the tabs fit their row; the other
                      names stay screen-reader only. */}
                  <span
                    className={cn(
                      state !== option.value &&
                        'sr-only @min-[20rem]/header:@max-[30rem]/header:not-sr-only @min-[44rem]/header:not-sr-only'
                    )}
                  >
                    {option.label}
                  </span>
                </ButtonGroupItem>
              ))}
            </ButtonGroup>
            <div className="-mx-0.5 flex items-center @max-[30rem]/header:mx-0 @max-[30rem]/header:gap-2">
              <PullFilterMenus
                muting={muting}
                pulls={pulls}
                text={text}
                onApplyText={onApplyText}
              />
              <MuteMenu
                muting={muting}
                mutedCount={mutedCount}
                pulls={pulls}
                text={text}
              />
              <DropdownMenu>
                {/* Named "Sort", not by the current order, so its width
                    never changes; the menu checks the current order. */}
                <FilterTrigger
                  active={sort !== ''}
                  aria-label={`Sort: ${sortLabel}`}
                  icon={<IconSortDown className="size-3" />}
                  label="Sort"
                  title={`Sort: ${sortLabel}`}
                />
                <DropdownMenuContent align="end">
                  {PULL_SORT_OPTIONS.map((option) => (
                    <DropdownMenuItem
                      key={option.value}
                      selected={option.value === sort}
                      className="gap-2"
                      onSelect={() =>
                        onApplyText(writePullSort(text, option.value))
                      }
                    >
                      <IconCheck
                        className={cn(
                          'size-3.5',
                          option.value !== sort && 'invisible'
                        )}
                      />
                      {option.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        )}
      </div>
      {/* No scrollbar on the pinned list: a styled scrollbar always takes
          layout space in Chromium, and its reserved gutter left every row
          short of the card's right edge. Wheel, trackpad, J/K (which scroll
          the active row into view), and "Load more" still move through it. */}
      <div
        className={
          fill
            ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
            : undefined
        }
      >
        <DashboardSectionState
          emptyLabel={
            totalCount > 0
              ? getUnreadableCopy(totalCount, hasMore)
              : getEmptyCopy(request, scope)
          }
          error={pulls.length === 0 ? error : null}
          isEmpty={pulls.length === 0}
          loading={loading}
          loadingLabel="Loading pull requests…"
          skeleton={<SkeletonRows variant="pull" />}
          onRetry={retry}
        >
          {rows.map((row) => (
            <PullRequestRow
              key={pullKey(row.pull)}
              checked={selection.isRowChecked(row)}
              groupExpanded={expanded.has(row.group.key)}
              groupKey={row.lead ? row.group.key : undefined}
              groupSize={row.group.pulls.length}
              muted={muting.mutedView === 'show' && isRowMuted(row.pull)}
              actionsBusy={batch.running != null}
              authorMuted={allMutedNames.has(authorKey(row.pull))}
              muteFull={muting.full}
              nested={!row.lead}
              pull={row.pull}
              statusPending={statusPending.has(pullKey(row.pull))}
              selected={selectedKey === pullKey(row.pull)}
              selecting={selection.checked.length > 0}
              selectionLocked={batch.running != null}
              showRepo={showRepo}
              onOpen={onOpen}
              onPrefetch={onPreview == null ? undefined : prefetchHovered}
              onPreview={onPreview}
              onToggleChecked={selection.toggleRow}
              onRowAction={onRowAction}
              onToggleGroup={toggleGroup}
            />
          ))}
        </DashboardSectionState>
        {pulls.length > 0 && error != null && (
          <div className="border-t">
            <SectionError error={error} onRetry={retry} />
          </div>
        )}
      </div>
      {/* An empty page can still have more: its hits were all unreadable. */}
      {(pulls.length > 0 || hasMore) &&
        (hasMore || totalCount > pulls.length) && (
          <div className="text-muted-foreground flex shrink-0 items-center justify-between gap-3 border-t px-3 py-2 text-xs">
            <span className="tabular-nums">
              {pulls.length.toLocaleString()} of {totalCount.toLocaleString()}
            </span>
            {hasMore ? (
              <Button
                variant="outline"
                size="xs"
                disabled={loadingMore}
                onClick={loadMore}
              >
                {loadingMore ? 'Loading…' : 'Load more'}
              </Button>
            ) : (
              // GitHub search stops paging at 1,000 results.
              <span>Narrow the search to see the rest.</span>
            )}
          </div>
        )}
    </section>
  );
}

// Keyboard control of the preview selection, active only in the wide layout
// (`onPreview` set): J/K (or the arrow keys) move through the loaded rows,
// Enter opens the focused row's diff (or the selected pull's, when no
// control has focus) in a new tab, X checks or unchecks the previewed row
// for the batch bar, and Escape closes the preview. Keys
// typed into fields, or already handled by an open menu or dialog, are left
// alone.
function usePreviewKeyboard(
  pulls: readonly PullSummary[],
  selectedKey: string | null,
  handlers: {
    onClosePreview(): void;
    onOpen(pull: PullSummary): void;
    onPreview?(pull: PullSummary): void;
    onQuickLook?(pull: PullSummary): void;
    onToggleChecked(key: string, shiftKey: boolean): void;
  }
) {
  // Diffs opened with Enter carry the list's ?queue=, like the row links.
  const queueId = use(PullQueueIdContext);
  const latest = useLatestValueRef({
    ...handlers,
    pulls,
    queueId,
    selectedKey,
  });
  const enabled = handlers.onPreview != null;
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isPageShortcutEvent(event)) {
        return;
      }
      const {
        onClosePreview,
        onOpen,
        onPreview,
        onQuickLook,
        onToggleChecked,
        pulls,
        queueId,
        selectedKey,
      } = latest.current;
      const index = pulls.findIndex((pull) => pullKey(pull) === selectedKey);
      // Space: a quick look at the previewed pull's diff, like Finder's. Only
      // with focus on the page or a pull row, so a focused button or
      // <summary> keeps its own Space.
      if (
        event.key === ' ' &&
        index !== -1 &&
        onQuickLook != null &&
        (event.target === document.body ||
          (event.target instanceof HTMLElement &&
            event.target.matches('[data-pull-row]')))
      ) {
        event.preventDefault();
        onQuickLook(pulls[index]);
        return;
      }
      if (event.key === 'x' && index !== -1) {
        event.preventDefault();
        onToggleChecked(pullKey(pulls[index]), false);
        return;
      }
      const step =
        event.key === 'j' || event.key === 'ArrowDown'
          ? 1
          : event.key === 'k' || event.key === 'ArrowUp'
            ? -1
            : 0;
      if (step !== 0 && onPreview != null && pulls.length > 0) {
        event.preventDefault();
        const next =
          pulls[
            index === -1
              ? 0
              : Math.min(pulls.length - 1, Math.max(0, index + step))
          ];
        onPreview(next);
        return;
      }
      if (event.key === 'Enter') {
        // A focused pull row: open its diff. Its native activation would be
        // a click, which the row turns into a preview, so cancel that and
        // navigate here.
        const row =
          event.target instanceof HTMLAnchorElement &&
          event.target.matches('[data-pull-row]')
            ? event.target
            : null;
        const pull =
          row != null
            ? pulls.find(
                (candidate) =>
                  candidate.viewerPath === new URL(row.href).pathname
              )
            : // Focus on no control (the page body, as after J/K from a
              // click elsewhere): open the selected pull. Any focused
              // control, from links to a description's <summary>, keeps its
              // native Enter.
              event.target === document.body
              ? pulls[index]
              : undefined;
        if (pull != null) {
          event.preventDefault();
          // A new tab, like the preview's Open diff button.
          openPullInNewTab(pull, queueId, onOpen);
          return;
        }
      }
      if (event.key === 'Escape' && selectedKey != null) {
        onClosePreview();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, latest]);

  // Keeps the selected row on screen as J/K move past the viewport edge, and
  // moves focus with the selection when focus was already on a row, so the
  // focus ring and the selection highlight never mark two different rows.
  useEffect(() => {
    if (selectedKey == null) {
      return;
    }
    const row = document.querySelector<HTMLElement>(
      '[data-pull-row][aria-current="true"]'
    );
    row?.scrollIntoView({ block: 'nearest' });
    if (
      row != null &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement.matches('[data-pull-row]')
    ) {
      row.focus({ preventScroll: true });
    }
  }, [selectedKey]);
}

// The list's muting state and controls, handed from the page (which owns
// the muted authors, the mute rules, and the ?muted= switch) to the list
// card's Muted menu and its rows.
interface MutingControls {
  // Login globs that mark machine users as bots (deployment config).
  botLoginPatterns: readonly string[];
  // Muted head-branch prefixes (lib/muteRules).
  branches: readonly string[];
  // The deployment's one-click branch mutes.
  branchPresets: readonly BranchMutePreset[];
  // The deployment's staleness default, as a duration ("60d", "off").
  defaultStaleAfter: string;
  // The muted list is at MAX_MUTED_AUTHORS, so no one else can be muted.
  full: boolean;
  muted: readonly string[];
  // Muted pulls are left out, listed dimmed, or the only ones listed.
  mutedView: MutedView;
  // How long an open pull can go without an update and still be listed;
  // undefined when stale pulls aren't hidden.
  staleAfter: StaleDuration | undefined;
  // The viewer picked their own staleness rather than the default.
  staleAfterPicked: boolean;
  onMute(authors: readonly string[]): void;
  onMuteBranch(prefix: string): void;
  // A duration or "off"; undefined returns to the deployment default.
  onSetStaleAfter(value: string | undefined): void;
  onMutedViewChange(mutedView: MutedView): void;
  onUnmute(author: string): void;
  onUnmuteBranch(prefix: string): void;
}

// A list's rows as diff-view queue entries (lib/pullQueue).
function toQueueItems(rows: readonly PullSummary[]): PullQueueItem[] {
  return rows.map((row) => ({ path: row.viewerPath, title: row.title }));
}

// The lowercased author search name rows are matched against muted
// authors by ('' for an authorless pull, which nothing mutes).
function authorKey(pull: PullSummary): string {
  return (authorSearchName(pull) ?? '').toLowerCase();
}

// Bot authors among the loaded rows that aren't muted yet, in list order:
// GitHub App bots and machine users whose logins match the deployment's bot
// patterns (renovate-bot, release_bot). The Muted menu offers them as
// one-click mutes, so the common case (bumps burying everything) needs no
// typing.
function unmutedBotAuthors(
  pulls: readonly PullSummary[],
  muted: readonly string[],
  patterns: readonly string[]
): string[] {
  const authors: string[] = [];
  for (const pull of pulls) {
    const author = authorSearchName(pull);
    if (
      author != null &&
      isLikelyBotAuthor(pull, patterns) &&
      !isAuthorMuted(muted, author) &&
      !isAuthorMuted(authors, author)
    ) {
      authors.push(author);
    }
  }
  return authors;
}

// One choice in the Muted menu's segmented rows: its label, the longer
// description shown on hover, and the value it picks.
interface MenuSegment<T extends string> {
  label: string;
  title: string;
  value: T;
}

// The Muted menu's choices for what the list does with muted pulls.
const MUTED_VIEW_OPTIONS: readonly MenuSegment<MutedView>[] = [
  { label: 'Hide', title: 'Leave muted pulls out', value: 'hide' },
  {
    label: 'Show dimmed',
    title: 'List muted pulls along with the rest, dimmed',
    value: 'show',
  },
  {
    label: 'Only muted',
    title: 'List only muted pulls, e.g. to approve bot pulls in a batch',
    value: 'only',
  },
];

// The staleness choices the Muted menu offers as one click; any other
// duration can be typed.
const STALE_OPTIONS: readonly MenuSegment<string>[] = [
  { label: '1w', title: 'Hide open pulls not updated in 1 week', value: '1w' },
  {
    label: '30d',
    title: 'Hide open pulls not updated in 30 days',
    value: '30d',
  },
  {
    label: '60d',
    title: 'Hide open pulls not updated in 60 days',
    value: '60d',
  },
  {
    label: '90d',
    title: 'Hide open pulls not updated in 90 days',
    value: '90d',
  },
  {
    label: '6mo',
    title: 'Hide open pulls not updated in 6 months',
    value: '6mo',
  },
  { label: 'Off', title: 'Keep stale pulls listed', value: 'off' },
];

// A segmented row of exclusive choices inside the Muted menu: equal-width
// segments filling the menu on the shared ButtonGroup track. Each segment is
// also a menu radio item, so arrow keys reach it like the rest of the menu
// (which traps Tab), and choosing one keeps the menu open. A value that
// matches no segment (a typed duration) leaves every segment unpicked.
function MenuSegments<T extends string>({
  label,
  onChange,
  options,
  value,
}: {
  label: string;
  onChange(value: T): void;
  options: readonly MenuSegment<T>[];
  value: string;
}) {
  return (
    <DropdownMenuRadioGroup
      asChild
      value={value}
      onValueChange={(next) => {
        const picked = options.find((option) => option.value === next);
        if (picked != null) {
          onChange(picked.value);
        }
      }}
    >
      <ButtonGroup
        aria-label={label}
        className="w-full self-stretch"
        value={value}
      >
        {options.map((option) => (
          <DropdownMenuBareRadioItem
            key={option.value}
            asChild
            value={option.value}
            onSelect={(event) => event.preventDefault()}
          >
            <ButtonGroupItem
              className="data-[highlighted]:ring-ring flex-1 px-1.5 tabular-nums outline-none data-[highlighted]:ring-2"
              title={option.title}
              value={option.value}
            >
              {option.label}
            </ButtonGroupItem>
          </DropdownMenuBareRadioItem>
        ))}
      </ButtonGroup>
    </DropdownMenuRadioGroup>
  );
}

// The list header's Muted menu: how many pulls muting hid, whether the list
// hides muted pulls, shows them dimmed, or shows only them, the staleness
// cutoff, branch mutes (the deployment's
// presets and the viewer's own prefixes), and a shortcut to mute the bots in
// view. Muting and unmuting individual authors happens where they're seen:
// the rows' mute buttons and the Author filter menu, which also lists who is
// muted.
function MuteMenu({
  muting,
  mutedCount,
  pulls,
  text,
}: {
  muting: MutingControls;
  mutedCount: number | undefined;
  pulls: readonly PullSummary[];
  text: string;
}) {
  const { branches, branchPresets, muted, mutedView, staleAfter } = muting;
  const bots = useMemo(
    () => unmutedBotAuthors(pulls, muted, muting.botLoginPatterns),
    [muted, muting.botLoginPatterns, pulls]
  );
  const room = MAX_MUTED_AUTHORS - muted.length;
  const customBranches = branches.filter(
    (prefix) =>
      !branchPresets.some((preset) => isBranchMuted([preset.prefix], prefix))
  );
  const staleValue =
    staleAfter == null ? 'off' : formatStaleDuration(staleAfter);
  const defaultStale = parseStaleDuration(muting.defaultStaleAfter);
  // "Muted" plus the count of pulls (not rules) muting hides, lit up once
  // muted pulls are shown.
  const triggerLabel =
    mutedView === 'show'
      ? 'Showing muted'
      : mutedView === 'only'
        ? 'Only muted'
        : 'Muted';
  const triggerCount =
    mutedView === 'hide' && mutedCount != null && mutedCount > 0
      ? mutedCount.toLocaleString()
      : null;
  // Shift-click range selection over the branch items (presets, then the
  // viewer's own prefixes), as on the pull rows: shift-clicking an item sets
  // every item between it and the last one clicked to the clicked item's new
  // state. Radix's onCheckedChange carries no event, so the shift key is
  // read on pointer and key down.
  const branchAnchor = useRef<string | null>(null);
  const branchShift = useRef(false);
  const branchOrder = [
    ...branchPresets.map((preset) => preset.prefix),
    ...customBranches,
  ];
  const toggleBranches = (prefix: string, mute: boolean) => {
    const anchor = branchShift.current ? branchAnchor.current : null;
    const from = anchor == null ? -1 : branchOrder.indexOf(anchor);
    const to = branchOrder.indexOf(prefix);
    const range =
      from === -1 || to === -1
        ? [prefix]
        : branchOrder.slice(Math.min(from, to), Math.max(from, to) + 1);
    for (const each of range) {
      if (mute) {
        muting.onMuteBranch(each);
      } else {
        muting.onUnmuteBranch(each);
      }
    }
    branchAnchor.current = prefix;
  };
  const branchItemProps = (prefix: string, checked: boolean) => ({
    onPointerDown: (event: { shiftKey: boolean }) => {
      branchShift.current = event.shiftKey;
    },
    onKeyDown: (event: { shiftKey: boolean }) => {
      branchShift.current = event.shiftKey;
    },
    onSelect: (event: Event) => event.preventDefault(),
    onCheckedChange: () => toggleBranches(prefix, !checked),
  });
  const stopTypeahead = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    // Keep typing inside the field instead of triggering the menu's
    // typeahead or item activation.
    event.stopPropagation();
  };
  return (
    <DropdownMenu>
      <FilterTrigger
        active={mutedView !== 'hide'}
        count={triggerCount ?? undefined}
        icon={<IconEyeSlash className="size-3" />}
        label={triggerLabel}
        title="What this list leaves out: muted authors and branches, and stale pulls"
      />
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
          Muted pulls
        </DropdownMenuLabel>
        <div className="px-2 pb-2">
          <MenuSegments
            label="Muted pulls"
            options={MUTED_VIEW_OPTIONS}
            value={mutedView}
            onChange={muting.onMutedViewChange}
          />
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
          Hide open pulls not updated in
          {!staleMutingApplies(text) && staleAfter != null && (
            <span className="block">
              (not applied: this search filters or sorts by update time, or
              isn&apos;t limited to open pulls)
            </span>
          )}
        </DropdownMenuLabel>
        <div className="flex flex-col gap-1.5 px-2 pb-2">
          <MenuSegments
            label="Hide open pulls not updated in"
            options={STALE_OPTIONS}
            value={staleValue}
            onChange={muting.onSetStaleAfter}
          />
          <StaleDurationInput
            key={staleValue}
            value={staleValue}
            onKeyDown={stopTypeahead}
            onCommit={muting.onSetStaleAfter}
          />
        </div>
        {muting.staleAfterPicked && defaultStale != null && (
          <DropdownMenuItem
            className="text-muted-foreground text-xs"
            onSelect={() => muting.onSetStaleAfter(undefined)}
          >
            Use the default (
            {defaultStale === 'off'
              ? 'off'
              : describeStaleDuration(defaultStale)}
            )
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
          Branches
        </DropdownMenuLabel>
        {branchPresets.map((preset) => {
          const checked = isBranchMuted(branches, preset.prefix);
          return (
            <DropdownMenuCheckboxItem
              key={preset.prefix}
              checked={checked}
              disabled={!checked && branches.length >= MAX_MUTED_BRANCHES}
              {...branchItemProps(preset.prefix, checked)}
            >
              <span className="flex-1">{preset.label}</span>
              <span className="text-muted-foreground font-mono text-xs">
                {preset.prefix}*
              </span>
            </DropdownMenuCheckboxItem>
          );
        })}
        {customBranches.map((prefix) => (
          <DropdownMenuCheckboxItem
            key={prefix}
            checked
            {...branchItemProps(prefix, true)}
          >
            <span className="font-mono text-xs">{prefix}*</span>
          </DropdownMenuCheckboxItem>
        ))}
        {branches.length < MAX_MUTED_BRANCHES && (
          <div className="px-2 pt-0.5 pb-1.5">
            <BranchPrefixInput
              onKeyDown={stopTypeahead}
              onAdd={muting.onMuteBranch}
            />
          </div>
        )}
        {bots.length > 0 && room > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
              Bots in this list
            </DropdownMenuLabel>
            <DropdownMenuItem
              onSelect={() => muting.onMute(bots.slice(0, room))}
            >
              {bots.length === 1
                ? `Mute ${mutedAuthorLabel(bots[0])}`
                : `Mute all ${Math.min(bots.length, room)} bots`}
            </DropdownMenuItem>
          </>
        )}
        {muted.length > 0 && (
          <DropdownMenuLabel className="text-muted-foreground border-t text-xs font-normal">
            {muted.length} muted {muted.length === 1 ? 'author' : 'authors'},
            listed in the Author filter
          </DropdownMenuLabel>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// The Muted menu's typed staleness: any duration parseStaleDuration reads
// ("36h", "2 weeks", "3mo", "off"), applied on Enter or blur. An unreadable
// entry stays in the field, outlined, until it's fixed or the menu closes.
function StaleDurationInput({
  onCommit,
  onKeyDown,
  value,
}: {
  onCommit(value: string): void;
  onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>): void;
  value: string;
}) {
  const [draft, setDraft] = useState(value);
  const valid = parseStaleDuration(draft) != null;
  const commit = () => {
    if (valid && draft.trim() !== value) {
      onCommit(draft);
    }
  };
  return (
    <input
      aria-label="Hide open pulls not updated in (a duration like 36h, 2w, or 3mo)"
      value={draft}
      placeholder="Any duration, e.g. 36h, 2w, 3mo"
      spellCheck={false}
      className={cn(
        'h-7 w-full rounded-md border bg-transparent px-2 font-mono text-xs focus:outline-none',
        !valid && 'border-destructive'
      )}
      onChange={({ currentTarget }) => setDraft(currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        onKeyDown(event);
        if (event.key === 'Enter') {
          commit();
        }
      }}
    />
  );
}

// The Muted menu's field for muting another branch prefix, added on Enter.
function BranchPrefixInput({
  onAdd,
  onKeyDown,
}: {
  onAdd(prefix: string): void;
  onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>): void;
}) {
  const [draft, setDraft] = useState('');
  const prefix = draft.trim();
  const valid = prefix === '' || isValidBranchPrefix(prefix);
  return (
    <input
      aria-label="Mute pulls from branches starting with"
      value={draft}
      placeholder="Branch prefix, e.g. release/"
      spellCheck={false}
      className={cn(
        'h-7 w-full rounded-md border bg-transparent px-2 font-mono text-xs focus:outline-none',
        !valid && 'border-destructive'
      )}
      onChange={({ currentTarget }) => setDraft(currentTarget.value)}
      onKeyDown={(event) => {
        onKeyDown(event);
        if (event.key === 'Enter' && prefix !== '' && valid) {
          onAdd(prefix);
          setDraft('');
        }
      }}
    />
  );
}
