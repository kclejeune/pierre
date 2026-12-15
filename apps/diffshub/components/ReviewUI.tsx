'use client';

import { type DiffIndicators } from '@pierre/diffs';
import { type CodeViewHandle } from '@pierre/diffs/react';
import { type ColorMode } from '@pierre/theming';
import { useThemeController } from '@pierre/theming/react';
import { useRouter } from 'next/navigation';
import {
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';

import { AppPermissionsProvider } from './AppPermissionsContext';
import {
  CHROME_SEGMENT_CLASS,
  CHROME_SEGMENT_DIVIDER_CLASS,
  CHROME_SEGMENT_ITEM_CLASS,
} from './chromeButtonStyles';
import {
  type CommandPaletteContextValue,
  type PaletteRunnableEntry,
  useCommandPaletteContext,
} from './commandPaletteContext';
import { CommentStepper } from './CommentStepper';
import { DiffFindBar } from './DiffFindBar';
import type { DiscussionActions } from './DiffsHubCommentsList';
import { DiffsHubHeader } from './DiffsHubHeader';
import { DiffsHubSidebar } from './DiffsHubSidebar';
import { DiffsHubStatusPanel } from './DiffsHubStatusPanel';
import { DiffsHubViewer } from './DiffsHubViewer';
import { FileSearchPalette } from './FileSearchPalette';
import { PullAuthorContext } from './PullAuthorContext';
import { PullCommitPanel } from './PullCommitPanel';
import { PullCommitRangePicker } from './PullCommitRangePicker';
import {
  PullConflictControl,
  PullConflictResolver,
} from './PullConflictResolver';
import {
  PullDetailsControl,
  PullDetailsPanel,
  type PullDetailsPanelHostOptions,
  usePullDetailsModel,
} from './PullDetailsControl';
import { PullHeaderActions } from './PullHeaderActions';
import { ReviewSubmitControl } from './ReviewSubmitControl';
import { SidebarResizeHandle } from './SidebarResizeHandle';
import { ThemeSourceProvider } from './ThemeSourceProvider';
import { useCommentNavigation } from './useCommentNavigation';
import { useDiffSearchController } from './useDiffSearchController';
import { useDiffSearchUI } from './useDiffSearchUI';
import { useGitHubDiffFileLoader } from './useGitHubDiffFileLoader';
import { useGitHubToken } from './useGitHubToken';
import { useIsHydrated } from './useIsHydrated';
import { useLatestValueRef } from './useLatestValueRef';
import { usePatchLoader } from './usePatchLoader';
import { usePendingReviewComments } from './usePendingReviewComments';
import { usePullEditSession } from './usePullEditSession';
import { usePullInfo } from './usePullInfo';
import { usePullReviewThreads } from './usePullReviewThreads';
import { useStressTest } from './useStressTest';
import {
  docsThemeCatalog,
  themeController,
} from '@/components/themeController';
import { cn } from '@/lib/cn';
import {
  compileCollapsePatterns,
  loadCollapsePatternsText,
  parseCollapsePatterns,
  saveCollapsePatternsText,
} from '@/lib/collapsePatterns';
import { MOBILE_MEDIA_QUERY, UNRESOLVED_COMMENTS_PARAM } from '@/lib/constants';
import {
  buildDetachedCommentSections,
  mergeCommentSections,
} from '@/lib/detachedCommentSections';
import { describeDiffRefs, formatDiffSourceShorthand } from '@/lib/diffRefs';
import type { DiffStatsExclusions } from '@/lib/diffStatsExclusion';
import {
  DEFAULT_DISPLAY_SETTINGS,
  loadDisplaySettings,
  updateDisplaySettings,
} from '@/lib/displaySettings';
import { domainViewerHref } from '@/lib/getPatchViewerHref';
import { parseGitHubDiffSource } from '@/lib/githubDiffSource';
import { incrementItemVersion } from '@/lib/incrementItemVersion';
import { getOpenDocDiff } from '@/lib/isDocAnnotation';
import { onPreferencesRestored } from '@/lib/preferenceSync';
import {
  deletePullDiscussionComment,
  editPullDiscussionComment,
  postPullDiscussionComment,
  type PullRequestRef,
  type PullReviewEvent,
} from '@/lib/pullCommentsClient';
import {
  fetchPullConflicts,
  type PullConflictsResult,
} from '@/lib/pullConflictsClient';
import type { ConversationCounts } from '@/lib/pullOverview';
import { addRecentDiffTitle, recordRecentDiff } from '@/lib/recentDiffs';
import { removeSavedCommentSidebarEntry } from '@/lib/removeSavedCommentSidebarEntry';
import { docCommentTarget } from '@/lib/renderedDocDom';
import { buildDiffHeadTreePath } from '@/lib/repoBrowser';
import { scrollDocTargetIntoView } from '@/lib/scrollDocTargetIntoView';
import { consumeSearchParam } from '@/lib/searchParams';
import type { DarkThemeName, LightThemeName } from '@/lib/themeNames';
import { toastRequestError } from '@/lib/toastRequestError';
import type {
  CommentMetadata,
  DiffsHubDeletedCommentEvent,
  DiffsHubSavedCommentEntry,
  DiffsHubSavedCommentEvent,
  DiffsHubSavedCommentItem,
  PullDiscussionComment,
} from '@/lib/types';
import { upsertSavedCommentSidebarEntry } from '@/lib/upsertSavedCommentSidebarEntry';

interface ReviewUIProps {
  domain?: string;
  initialUrl: string;
  path: string;
  returnToPullPath?: string;
}

export function ReviewUI({
  domain,
  initialUrl,
  path,
  returnToPullPath,
}: ReviewUIProps) {
  // The open pull's owner, for the app-permission gates. The provider sits
  // here, above ReviewUIInner, because that component itself reads the gates
  // (through the shared usePullDetailsModel), not just its children.
  const pullOwner = useMemo(() => {
    const source =
      domain != null && domain !== '' ? undefined : parseGitHubDiffSource(path);
    return source?.kind === 'pull' ? source.repo.owner : undefined;
  }, [domain, path]);
  // Provide the diffshub-scoped theme context, then render the body BELOW it so
  // the diffs hook + selection hook can read the controller context.
  return (
    <ThemeSourceProvider controller={themeController}>
      <AppPermissionsProvider owner={pullOwner}>
        <ReviewUIInner
          domain={domain}
          initialUrl={initialUrl}
          path={path}
          returnToPullPath={returnToPullPath}
        />
      </AppPermissionsProvider>
    </ThemeSourceProvider>
  );
}

function ReviewUIInner({
  domain,
  initialUrl,
  path,
  returnToPullPath,
}: ReviewUIProps) {
  const [diffStyle, setDiffStyle] = useState<'split' | 'unified'>('split');
  // The user's explicit split/unified pick. The live diffStyle is viewport-
  // managed (mobile always renders unified), so only this preference — not
  // the effective style — persists and is restored on desktop.
  const [diffStylePreference, setDiffStylePreference] = useState<
    'split' | 'unified' | null
  >(null);
  const handleSetDiffStyle = useCallback((style: 'split' | 'unified') => {
    setDiffStylePreference(style);
    setDiffStyle(style);
    updateDisplaySettings({ diffStyle: style });
  }, []);
  const [collapseMode, setCollapseMode] = useState<'expanded' | 'collapsed'>(
    DEFAULT_DISPLAY_SETTINGS.collapseMode
  );
  const [fileTreeOverlayOpen, setFileTreeOverlayOpen] = useState(false);
  const [markdownView, setMarkdownView] = useState<'rendered' | 'raw'>(
    DEFAULT_DISPLAY_SETTINGS.markdownView
  );
  // Auto-collapse patterns are a persisted personal preference; load them
  // after mount so the SSR markup stays deterministic. These are the
  // patterns in effect; the settings menu's field keeps its own draft and
  // commits it (handleCollapsePatternsCommit).
  const [collapsePatternsText, setCollapsePatternsText] = useState('');
  useEffect(() => {
    setCollapsePatternsText(loadCollapsePatternsText());
  }, []);
  const collapsePatterns = useMemo(
    () => compileCollapsePatterns(parseCollapsePatterns(collapsePatternsText)),
    [collapsePatternsText]
  );
  const [overflow, setOverflow] = useState<'wrap' | 'scroll'>(
    DEFAULT_DISPLAY_SETTINGS.overflow
  );
  const [showBackgrounds, setShowBackgrounds] = useState<boolean>(
    DEFAULT_DISPLAY_SETTINGS.showBackgrounds
  );
  const [diffIndicators, setDiffIndicators] = useState<DiffIndicators>(
    DEFAULT_DISPLAY_SETTINGS.diffIndicators
  );
  const [lineNumbers, setLineNumbers] = useState<boolean>(
    DEFAULT_DISPLAY_SETTINGS.lineNumbers
  );
  // Header controls for the display settings with no other side effects:
  // each updates state and persists only the changed field.
  const handleSetDiffIndicators = useCallback((value: DiffIndicators) => {
    setDiffIndicators(value);
    updateDisplaySettings({ diffIndicators: value });
  }, []);
  const handleSetLineNumbers = useCallback((value: boolean) => {
    setLineNumbers(value);
    updateDisplaySettings({ lineNumbers: value });
  }, []);
  const handleSetOverflow = useCallback((value: 'wrap' | 'scroll') => {
    setOverflow(value);
    updateDisplaySettings({ overflow: value });
  }, []);
  const handleSetShowBackgrounds = useCallback((value: boolean) => {
    setShowBackgrounds(value);
    updateDisplaySettings({ showBackgrounds: value });
  }, []);
  const [stepThroughDrafts, setStepThroughDrafts] = useState<boolean>(
    DEFAULT_DISPLAY_SETTINGS.stepThroughDrafts
  );
  const handleSetStepThroughDrafts = useCallback((value: boolean) => {
    setStepThroughDrafts(value);
    updateDisplaySettings({ stepThroughDrafts: value });
  }, []);
  // Which files the sidebar's Diff Stats leave out of their counts.
  const [diffStatsExclusions, setDiffStatsExclusions] =
    useState<DiffStatsExclusions>({
      autoCollapsed: DEFAULT_DISPLAY_SETTINGS.diffStatsExcludeAutoCollapsed,
      reviewed: DEFAULT_DISPLAY_SETTINGS.diffStatsExcludeReviewed,
    });
  const handleSetDiffStatsExclusions = useCallback(
    (next: DiffStatsExclusions) => {
      setDiffStatsExclusions(next);
      updateDisplaySettings({
        diffStatsExcludeAutoCollapsed: next.autoCollapsed,
        diffStatsExcludeReviewed: next.reviewed,
      });
    },
    []
  );
  const {
    clearToken: clearGitHubToken,
    hasToken: hasGitHubToken,
    hydrated: githubTokenHydrated,
    setToken: setGitHubToken,
    token: githubToken,
    tokenVersion: githubTokenVersion,
  } = useGitHubToken();
  const { getGitHubToken, loadDiffFiles } = useGitHubDiffFileLoader({
    domain,
    hasGitHubToken,
    path,
    token: githubToken,
    tokenVersion: githubTokenVersion,
  });
  // All theming state — color mode and the light/dark theme-name picks — lives
  // in the single @pierre/theming controller (the same instance the app-wide
  // ThemeProvider is bound to). Reading it here means picking Auto/Light/Dark
  // flips both the CodeView's `themeType` and the app's <html> class, and the
  // theme-name picks persist with no separate local state.
  const themeState = useThemeController(themeController);

  // The controller reads persisted values synchronously when its module loads
  // on the client, so useSyncExternalStore would surface them on the very first
  // client render — but the server rendered the defaults. Gate every
  // theme-derived value (rendered into inline chrome styles + the CodeView
  // themeType) behind a hydration snapshot so the first client render matches
  // the SSR markup, then flips to the user's selection. This also keeps the
  // CodeView from mounting against the default palette before the persisted
  // values apply.
  const themesHydrated = useIsHydrated();

  const colorMode: ColorMode = themesHydrated ? themeState.mode : 'system';
  const appResolvedTheme = themesHydrated
    ? themeState.resolvedColorScheme
    : undefined;
  const lightThemeName = themesHydrated
    ? themeState.lightThemeName
    : docsThemeCatalog.defaultLightThemeName;
  const darkThemeName = themesHydrated
    ? themeState.darkThemeName
    : docsThemeCatalog.defaultDarkThemeName;
  const setColorMode = useCallback((mode: ColorMode) => {
    themeController.setColorMode(mode);
  }, []);
  const setLightThemeName = useCallback((name: LightThemeName) => {
    themeController.setThemeNameForScheme('light', name);
  }, []);
  const setDarkThemeName = useCallback((name: DarkThemeName) => {
    themeController.setThemeNameForScheme('dark', name);
  }, []);
  const scrollRef = useRef<HTMLDivElement>(null);
  // The review grid, whose sidebar column SidebarResizeHandle resizes.
  const gridRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<CodeViewHandle<CommentMetadata, undefined> | null>(
    null
  );
  const stressTest = useStressTest({
    viewerRef,
    lightThemeName,
    darkThemeName,
    resolvedThemeMode: appResolvedTheme,
    setLightThemeName,
    setDarkThemeName,
    setColorMode,
  });

  const router = useRouter();
  // GitHub-instance sources (pull, commit, compare) drive review threads,
  // pinning, and the edit flows; arbitrary-domain patch URLs get none of
  // these.
  const githubSource = useMemo(
    () =>
      domain != null && domain !== '' ? undefined : parseGitHubDiffSource(path),
    [domain, path]
  );
  // Review threads and comment publishing only exist for pull requests.
  const pullRequest = useMemo<PullRequestRef | undefined>(
    () =>
      githubSource?.kind === 'pull'
        ? {
            number: githubSource.number,
            owner: githubSource.repo.owner,
            repo: githubSource.repo.repo,
          }
        : undefined,
    [githubSource]
  );
  // Any GitHub-instance view can be pinned to the /pulls dashboard.
  const pinnableRepo =
    githubSource == null
      ? undefined
      : `${githubSource.repo.owner}/${githubSource.repo.repo}`;
  // The diff→tree side of the browse/diff toggle: the repo file browser at
  // this diff's head ref, when the head has a client-resolvable name.
  const browseFilesPath =
    githubSource == null
      ? undefined
      : (buildDiffHeadTreePath(githubSource) ?? undefined);
  // Set when a ?comments=unresolved link opened the mobile overlay before the
  // first load, so that load's reset doesn't immediately close it again.
  const keepOverlayOnLoadRef = useRef(false);
  const handlePatchLoadStart = useCallback(() => {
    if (keepOverlayOnLoadRef.current) {
      keepOverlayOnLoadRef.current = false;
      return;
    }
    setFileTreeOverlayOpen(false);
  }, []);
  // On mobile the sidebar is an overlay, so opening its search tab also has
  // to show the overlay; on desktop the flag is ignored.
  const openSearchTabOverlay = useCallback(() => {
    if (window.matchMedia(MOBILE_MEDIA_QUERY).matches) {
      setFileTreeOverlayOpen(true);
    }
  }, []);
  // The overview's Comments cell, and links that open the diff with
  // ?comments=unresolved (the /pulls preview's), land on the sidebar's
  // Comments tab filtered to unresolved threads.
  const [unresolvedCommentsRequest, setUnresolvedCommentsRequest] = useState(0);
  const openUnresolvedComments = useCallback(() => {
    setUnresolvedCommentsRequest((request) => request + 1);
    openSearchTabOverlay();
  }, [openSearchTabOverlay]);
  useEffect(() => {
    // One-shot: the parameter is dropped as it's read, so a reload or a
    // shared link opens the diff normally.
    if (consumeSearchParam(UNRESOLVED_COMMENTS_PARAM) === 'unresolved') {
      keepOverlayOnLoadRef.current = true;
      openUnresolvedComments();
    }
  }, [openUnresolvedComments]);
  // The recents entry for this view: the path, with ?domain= for a patch
  // from another host.
  const recentPath =
    domain == null || domain === '' ? path : domainViewerHref(path, domain);
  // Read when the load finishes; set from the pull's details below, tagged
  // with the path it belongs to so a load finishing mid-navigation never
  // takes the previous view's title.
  const recentTitleRef = useRef<{ path: string; title?: string }>({ path });
  const {
    applyCollapseModeToLoaded,
    applyCollapsePatternsToLoaded,
    applyHiddenItemsToLoaded,
    applyMarkdownViewToLoaded,
    commentFileByItemId,
    commentSections,
    diffStats,
    errorMessage,
    filteredDiffStats,
    getLoadedItemIds,
    initialItems,
    isFileReviewed,
    loadState,
    onLineLinkChange,
    onViewerReady,
    recordViewTarget,
    retryLoad,
    scrollToItem,
    setCommentSections,
    setFileReviewed,
    treeSource,
    viewerKey,
  } = usePatchLoader({
    collapseMode,
    collapsePatterns,
    diffStatsExclusions,
    domain,
    getGitHubToken,
    githubTokenVersion,
    markdownView,
    onLoadStart: handlePatchLoadStart,
    // Recents list only views that loaded, so a path GitHub can't serve (a
    // typo, a deleted pull) never shows as recently viewed.
    onLoaded: () =>
      recordRecentDiff({
        path: recentPath,
        title:
          recentTitleRef.current.path === recentPath
            ? recentTitleRef.current.title
            : undefined,
      }),
    path,
    tokenHydrated: githubTokenHydrated,
    viewerRef,
  });
  const diffSearch = useDiffSearchController({
    getLoadedItemIds,
    itemsVersion: treeSource,
    loadDiffFiles,
    viewerRef,
  });
  const {
    findBarProps,
    handleSymbolHover,
    handleSymbolNavigate,
    renderSearchPanel,
    searchTabRequest,
    symbolPreview,
  } = useDiffSearchUI({
    controller: diffSearch,
    onOpenSearchTab: openSearchTabOverlay,
  });

  // What the diff compares, for the header's base/head display. Compare
  // ranges carry both refs in the URL; pulls need their metadata fetched.
  const { pullInfo, mergePullDetails, viewerHeadSha } = usePullInfo({
    getGitHubToken,
    githubTokenVersion,
    pullRequest,
    tokenHydrated: githubTokenHydrated,
    viewerKey,
  });
  // The head commit of the diff on screen, from pull info fetched for this
  // same diff load (undefined until that fetch lands). New review comments
  // anchor to it rather than to whatever the head is when they are
  // submitted; without it the route falls back to the current head.
  const pullHeadSha = viewerHeadSha;
  const diffRefs = useMemo(
    () =>
      githubSource == null ? null : describeDiffRefs(githubSource, pullInfo),
    [githubSource, pullInfo]
  );
  // The Conversation's description, reflecting edits from the header panel.
  // A pull's title, once its details load, goes into its recents entry: the
  // patch stream that records the visit carries none, so a pull opened by
  // URL would otherwise list as a bare path. Whichever lands second adds
  // it: the load records with the title already known, and a later title
  // fills in the entry the load made (never one for a load that failed).
  // The identity check (repository and number) skips a previous pull's
  // details still showing right after a navigation.
  const recentTitle =
    pullInfo != null &&
    pullRequest != null &&
    pullInfo.number === pullRequest.number &&
    pullInfo.baseRepo.owner.toLowerCase() === pullRequest.owner.toLowerCase() &&
    pullInfo.baseRepo.repo.toLowerCase() === pullRequest.repo.toLowerCase()
      ? pullInfo.details?.title
      : undefined;
  useEffect(() => {
    recentTitleRef.current = { path: recentPath, title: recentTitle };
  }, [recentPath, recentTitle]);
  useEffect(() => {
    if (recentTitle != null) {
      addRecentDiffTitle({ path: recentPath, title: recentTitle });
    }
  }, [recentPath, recentTitle]);
  const pullAuthorLogin = pullInfo?.details?.authorLogin;
  const pullBody = pullInfo?.details?.body;
  const pullDescription = useMemo(
    () =>
      pullBody == null
        ? null
        : { authorLogin: pullAuthorLogin, body: pullBody },
    [pullAuthorLogin, pullBody]
  );

  const editSession = usePullEditSession({
    getGitHubToken,
    githubTokenVersion,
    hasDiffFileLoader: loadDiffFiles != null,
    hasGitHubToken,
    pullRequest,
    retryLoad,
    viewerKey,
    viewerRef,
  });
  // Conflict detection is lazy: GitHub's `mergeable` flag from pull-info
  // decides whether the Conflicts button shows (when pull-info caught GitHub
  // mid-computation, usePullInfo re-asks with `waitMergeable=1` and folds the
  // answer in), and the merge itself, which fetches every both-changed file,
  // only runs once the viewer opens the resolver.
  const pullMergeable = pullInfo?.details?.mergeable;
  const pullIsOpen = pullInfo?.details?.state === 'open';
  const [conflicts, setConflicts] = useState<PullConflictsResult | null>(null);
  const [conflictResolverOpen, setConflictResolverOpen] = useState(false);
  useEffect(() => {
    setConflicts(null);
    setConflictResolverOpen(false);
  }, [githubTokenVersion, loadState, pullMergeable, pullRequest]);
  // Opening the resolver computes the merge on first open. A failure, or a
  // pull that no longer conflicts, closes it again with a toast; closing it
  // mid-request aborts the request.
  const conflictsLoading = conflictResolverOpen && conflicts == null;
  useEffect(() => {
    if (!conflictsLoading || pullRequest == null) {
      return;
    }
    const controller = new AbortController();
    fetchPullConflicts(pullRequest, getGitHubToken(), controller.signal)
      .then((result) => {
        setConflicts(result);
        if (!result.conflicted) {
          setConflictResolverOpen(false);
          toast.success('This pull request no longer has merge conflicts.');
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        setConflictResolverOpen(false);
        toast.error(
          error instanceof Error
            ? error.message
            : 'Checking for merge conflicts failed.',
          { id: 'pull-conflicts-error' }
        );
      });
    return () => controller.abort();
  }, [conflictsLoading, getGitHubToken, pullRequest]);
  const showConflicts =
    hasGitHubToken &&
    pullIsOpen &&
    pullMergeable === false &&
    conflicts?.conflicted !== false;
  const conflictedFileCount =
    conflicts?.conflicted === true
      ? conflicts.files.length + conflicts.unsupported.length
      : undefined;
  // Close and reload — used both when the merge commit lands and when a
  // branch tip moved mid-resolution: either way the loaded diff is stale, and
  // the next open recomputes the merge against fresh tips.
  const handleConflictsSettled = useCallback(() => {
    setConflictResolverOpen(false);
    setConflicts(null);
    retryLoad();
  }, [retryLoad]);

  // Restore persisted display settings after mount (the server render uses
  // the defaults, so hydrating in an effect keeps SSR markup deterministic —
  // same pattern as the theme controller). The apply* calls also rewrite any
  // items that may have loaded before this effect ran. Settings are saved only
  // by the user-action handlers, so restoring never writes defaults back.
  // The collapse mode and markdown view currently applied to loaded files.
  // A restore re-walks the files only when one of these actually changes,
  // since re-applying would also expand files collapsed by a reviewed mark or
  // a pattern and reset per-file markdown toggles.
  const collapseModeRef = useRef(collapseMode);
  const markdownViewRef = useRef(markdownView);
  useEffect(() => {
    collapseModeRef.current = collapseMode;
    markdownViewRef.current = markdownView;
  }, [collapseMode, markdownView]);
  // Applies the stored settings, with the defaults for any field the stored
  // object lacks (a restored server copy can carry fewer fields than this
  // browser had set).
  const restoreDisplaySettings = useCallback(() => {
    const stored = { ...DEFAULT_DISPLAY_SETTINGS, ...loadDisplaySettings() };
    const diffStylePick = stored.diffStyle ?? null;
    setDiffStylePreference(diffStylePick);
    if (!window.matchMedia(MOBILE_MEDIA_QUERY).matches) {
      setDiffStyle(diffStylePick ?? 'split');
    }
    setCollapseMode(stored.collapseMode);
    if (stored.collapseMode !== collapseModeRef.current) {
      collapseModeRef.current = stored.collapseMode;
      applyCollapseModeToLoaded(stored.collapseMode);
    }
    setMarkdownView(stored.markdownView);
    if (stored.markdownView !== markdownViewRef.current) {
      markdownViewRef.current = stored.markdownView;
      applyMarkdownViewToLoaded(stored.markdownView);
    }
    setDiffIndicators(stored.diffIndicators);
    setLineNumbers(stored.lineNumbers);
    setOverflow(stored.overflow);
    setShowBackgrounds(stored.showBackgrounds);
    setStepThroughDrafts(stored.stepThroughDrafts);
    setDiffStatsExclusions((current) =>
      current.autoCollapsed === stored.diffStatsExcludeAutoCollapsed &&
      current.reviewed === stored.diffStatsExcludeReviewed
        ? current
        : {
            autoCollapsed: stored.diffStatsExcludeAutoCollapsed,
            reviewed: stored.diffStatsExcludeReviewed,
          }
    );
  }, [applyCollapseModeToLoaded, applyMarkdownViewToLoaded]);
  useEffect(() => {
    restoreDisplaySettings();
  }, [restoreDisplaySettings]);
  const applyCollapsePatternsText = useCallback(
    (text: string) => {
      applyCollapsePatternsToLoaded(
        compileCollapsePatterns(parseCollapsePatterns(text))
      );
    },
    [applyCollapsePatternsToLoaded]
  );
  // Display settings and auto-collapse patterns restored from the server after
  // sign-in (lib/preferenceSync) land in localStorage after the mount-time
  // reads above, so re-read and re-apply them.
  useEffect(
    () => onPreferencesRestored(['displaySettings'], restoreDisplaySettings),
    [restoreDisplaySettings]
  );
  useEffect(
    () =>
      onPreferencesRestored(['collapsePatterns'], () => {
        const text = loadCollapsePatternsText();
        setCollapsePatternsText(text);
        applyCollapsePatternsText(text);
      }),
    [applyCollapsePatternsText]
  );
  // Re-runs when the preference changes; that just re-applies the style the
  // setter already set, and keeps the breakpoint restore reading one source
  // of truth.
  useEffect(() => {
    const mediaQuery = window.matchMedia(MOBILE_MEDIA_QUERY);
    const updateMobileState = (matches: boolean) => {
      setDiffStyle(matches ? 'unified' : (diffStylePreference ?? 'split'));
      if (!matches) setFileTreeOverlayOpen(false);
    };
    const handleChange = (event: MediaQueryListEvent) => {
      updateMobileState(event.matches);
    };

    updateMobileState(mediaQuery.matches);
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, [diffStylePreference]);
  // A file-header click behaves like selecting the file in the tree: scroll
  // the file to the top and record it as the URL hash target.
  const handleFileHeaderSelect = useCallback(
    (itemId: string) => {
      recordViewTarget(itemId);
      scrollToItem(itemId);
    },
    [recordViewTarget, scrollToItem]
  );
  // A rendered-document link naming a file that is part of this diff opens
  // it in the viewer, same as selecting it in the tree; anything else keeps
  // the link's own navigation to the GitHub instance.
  const handleOpenDocFile = useCallback(
    (path: string): boolean => {
      const itemId = treeSource?.pathToItemId.get(path);
      if (itemId == null) {
        return false;
      }
      handleFileHeaderSelect(itemId);
      return true;
    },
    [handleFileHeaderSelect, treeSource]
  );
  const handleSelectTreeItem = useCallback(
    (itemId: string) => {
      setFileTreeOverlayOpen(false);
      const viewer = viewerRef.current;
      if (viewer == null) {
        return;
      }
      const item = viewer.getItem(itemId);
      if (item != null && item.collapsed === true) {
        item.collapsed = false;
        incrementItemVersion(item);
        viewer.updateItem(item);
      }
      handleFileHeaderSelect(itemId);
    },
    [handleFileHeaderSelect]
  );
  // The go-to-file palette's view of the diff: the streamed path list is a
  // growing accumulator the source aliases, so copy only the settled prefix.
  const fileSearchPaths = useMemo(
    () =>
      treeSource == null
        ? null
        : treeSource.paths.slice(0, treeSource.pathCount),
    [treeSource]
  );
  const handleFileSearchSelect = useCallback(
    (path: string) => {
      const itemId = treeSource?.pathToItemId.get(path);
      if (itemId != null) {
        handleSelectTreeItem(itemId);
      }
    },
    [handleSelectTreeItem, treeSource]
  );
  const handleToggleCollapseMode = useCallback(() => {
    const next = collapseMode === 'expanded' ? 'collapsed' : 'expanded';
    setCollapseMode(next);
    applyCollapseModeToLoaded(next);
    updateDisplaySettings({ collapseMode: next });
  }, [applyCollapseModeToLoaded, collapseMode]);
  const handleToggleMarkdownView = useCallback(() => {
    const next = markdownView === 'rendered' ? 'raw' : 'rendered';
    setMarkdownView(next);
    applyMarkdownViewToLoaded(next);
    updateDisplaySettings({ markdownView: next });
  }, [applyMarkdownViewToLoaded, markdownView]);
  // The settings field's committed draft (Enter, blur, or the field going
  // away): saved, and applied to every loaded file. Applying while typing
  // would act on prefixes like "ven", which are valid patterns, and collapse
  // is one-directional, so a premature match isn't undone by finishing the
  // word.
  const collapsePatternsTextRef = useLatestValueRef(collapsePatternsText);
  const handleCollapsePatternsCommit = useCallback(
    (text: string) => {
      if (text === collapsePatternsTextRef.current) {
        return;
      }
      setCollapsePatternsText(text);
      saveCollapsePatternsText(text);
      applyCollapsePatternsText(text);
    },
    [applyCollapsePatternsText, collapsePatternsTextRef]
  );
  const handleCommentSaved = useCallback(
    (comment: DiffsHubSavedCommentEvent) => {
      setCommentSections((prev) =>
        upsertSavedCommentSidebarEntry(prev, commentFileByItemId, comment)
      );
    },
    [commentFileByItemId, setCommentSections]
  );
  // Re-runs thread application when the CodeView handle (re)mounts, which can
  // happen after the patch is already loaded (worker pool warm-up).
  const [viewerReadyTick, setViewerReadyTick] = useState(0);
  const { attachViewer } = diffSearch;
  const handleViewerReady = useCallback(() => {
    onViewerReady();
    attachViewer();
    setViewerReadyTick((tick) => tick + 1);
  }, [attachViewer, onViewerReady]);
  const [discussion, setDiscussion] = useState<PullDiscussionComment[]>([]);
  // Bumped after a review submission so the thread hook refetches and injects
  // the newly created GitHub threads (and the review summary in discussion).
  const [threadsRefreshTick, setThreadsRefreshTick] = useState(0);
  const refreshThreads = useCallback(
    () => setThreadsRefreshTick((tick) => tick + 1),
    []
  );
  const {
    detachedThreads,
    load: reviewThreadsLoad,
    resolveThread,
    states: threadStates,
  } = usePullReviewThreads({
    loadState,
    onDiscussionLoaded: setDiscussion,
    onThreadApplied: handleCommentSaved,
    pathToItemId: treeSource?.pathToItemId ?? null,
    pullRequest,
    refreshTick: threadsRefreshTick,
    token: githubToken,
    tokenHydrated: githubTokenHydrated,
    viewerKey,
    viewerReadyTick,
    viewerRef,
  });
  // The Comments list's sections: the sidebar's entries (threads with a card
  // in the diff, local drafts) plus the review threads without one, outdated
  // or on files the diff doesn't show, so the list, its filters, the stepper,
  // and the overview's count all see the same threads.
  const pathToItemId = treeSource?.pathToItemId ?? null;
  // Built apart from the merge so sidebar changes (threads landing, drafts)
  // only redo the cheap merge, not every detached row.
  const detachedCommentSections = useMemo(
    () =>
      buildDetachedCommentSections({
        commentFileByItemId,
        pathToItemId,
        states: threadStates,
        threads: detachedThreads,
      }),
    [commentFileByItemId, detachedThreads, pathToItemId, threadStates]
  );
  const listedCommentSections = useMemo(
    () => mergeCommentSections(commentSections, detachedCommentSections),
    [commentSections, detachedCommentSections]
  );
  // Resolved vs total GitHub review conversations, for the pull overview's
  // Comments bar, counted from the listed threads. Waits for the hook, since
  // before the threads are in the diff an empty sidebar means "not loaded",
  // not "no conversations".
  const conversationCounts = useMemo((): ConversationCounts | null => {
    if (reviewThreadsLoad.kind === 'loading') {
      return null;
    }
    if (reviewThreadsLoad.kind === 'unavailable') {
      return { kind: 'unavailable' };
    }
    const { resolved, total } = countSidebarConversations(
      listedCommentSections
    );
    return reviewThreadsLoad.resolvedKnown
      ? { kind: 'counted', resolved, total }
      : { kind: 'totalOnly', total };
  }, [listedCommentSections, reviewThreadsLoad]);
  // Shared by the header's PR chip and the sidebar's Overview tab.
  const pullDetailsModel = usePullDetailsModel({
    canWrite: hasGitHubToken,
    conversations: conversationCounts,
    getGitHubToken,
    githubTokenVersion,
    pullInfo,
    pullRequest,
  });
  // PR-level conversation writes (issue comments on the pull request). Each
  // handler posts through the API proxy, surfaces failures as a toast, and
  // rethrows so the composer keeps the draft; on success the discussion state
  // updates in place. New comments append — the list is sorted by creation
  // time, and a fresh comment is always newest.
  const requireDiscussionContext = useCallback(() => {
    const token = getGitHubToken();
    if (pullRequest == null || token === '') {
      throw new Error('Commenting requires signing in or saving a token.');
    }
    return { pullRequest, token };
  }, [getGitHubToken, pullRequest]);
  const handleDiscussionPost = useCallback(
    async (body: string) => {
      const context = requireDiscussionContext();
      const comment = await postPullDiscussionComment(
        context.pullRequest,
        context.token,
        body
      ).catch((error: unknown) =>
        toastRequestError(error, 'Posting the comment failed.')
      );
      setDiscussion((prev) => [...prev, comment]);
    },
    [requireDiscussionContext]
  );
  const handleDiscussionEdit = useCallback(
    async (commentId: number, body: string) => {
      const context = requireDiscussionContext();
      const edited = await editPullDiscussionComment(
        context.pullRequest,
        context.token,
        commentId,
        body
      ).catch((error: unknown) =>
        toastRequestError(error, 'Editing the comment failed.')
      );
      setDiscussion((prev) =>
        prev.map((comment) =>
          comment.kind === 'comment' && comment.id === commentId
            ? { ...comment, body: edited.body }
            : comment
        )
      );
    },
    [requireDiscussionContext]
  );
  const handleDiscussionDelete = useCallback(
    async (commentId: number) => {
      const context = requireDiscussionContext();
      await deletePullDiscussionComment(
        context.pullRequest,
        context.token,
        commentId
      ).catch((error: unknown) =>
        toastRequestError(error, 'Deleting the comment failed.')
      );
      setDiscussion((prev) =>
        prev.filter(
          (comment) => comment.kind !== 'comment' || comment.id !== commentId
        )
      );
    },
    [requireDiscussionContext]
  );
  // A Comments-list row's resolve toggle; rows only offer it for threads
  // with a state (see DiffsHubCommentsList).
  const handleResolveThread = useCallback(
    async (entry: DiffsHubSavedCommentEntry, resolved: boolean) => {
      const { itemId, key, threadRootId, threadState } = entry;
      if (threadRootId != null && threadState != null) {
        await resolveThread(
          { itemId, key, nodeId: threadState.nodeId, rootId: threadRootId },
          resolved
        );
      }
    },
    [resolveThread]
  );
  const discussionActions = useMemo<DiscussionActions | undefined>(
    () =>
      pullRequest == null
        ? undefined
        : {
            canWrite: hasGitHubToken,
            draftKey: `discussion-new:${pullRequest.owner}/${pullRequest.repo}#${pullRequest.number}`,
            onDelete: handleDiscussionDelete,
            onEdit: handleDiscussionEdit,
            onPost: handleDiscussionPost,
          },
    [
      handleDiscussionDelete,
      handleDiscussionEdit,
      handleDiscussionPost,
      hasGitHubToken,
      pullRequest,
    ]
  );
  const handleCommentDeleted = useCallback(
    (comment: DiffsHubDeletedCommentEvent) => {
      setCommentSections((prev) =>
        removeSavedCommentSidebarEntry(prev, comment)
      );
    },
    [setCommentSections]
  );
  // The in-progress batched review: the viewer keeps the map in sync as
  // pending cards are added/edited/deleted, the header control submits the
  // whole batch with a verdict, and the hook persists it per pull request so
  // a reload restores the cards instead of discarding them.
  const {
    handlePendingReviewCommentRemoved,
    handlePendingReviewCommentUpserted,
    pendingReviewComments,
    submitPendingReview,
  } = usePendingReviewComments({
    loadState,
    onCardRemoved: handleCommentDeleted,
    onRestored: handleCommentSaved,
    pathToItemId: treeSource?.pathToItemId ?? null,
    pullHeadSha,
    pullRequest,
    viewerKey,
    viewerReadyTick,
    viewerRef,
  });
  // Warn before navigating away while edits are uncommitted. The pending
  // review batch survives a reload via its per-PR persistence, but edit
  // sessions do not — and either way an accidental close mid-review deserves
  // a prompt.
  useEffect(() => {
    if (
      editSession.dirtyFiles.length === 0 &&
      pendingReviewComments.size === 0
    ) {
      return;
    }
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [editSession.dirtyFiles.length, pendingReviewComments.size]);
  // Submits the batch through the pending-review hook, which keeps every
  // draft when GitHub refuses; on success the refetch re-injects the
  // submitted comments as real threads and adds the summary to the feed.
  const handleSubmitReview = useCallback(
    async (event: PullReviewEvent, body: string) => {
      try {
        await submitPendingReview(event, body);
      } catch (error) {
        // Rethrows, so the submit dialog keeps the draft open.
        toastRequestError(error, 'Submitting the review failed.');
      }
      setThreadsRefreshTick((tick) => tick + 1);
      toast.success('Review submitted.');
    },
    [submitPendingReview]
  );
  const handleToggleFileTreeOverlay = useCallback(() => {
    setFileTreeOverlayOpen((open) => !open);
  }, []);
  const handleCloseFileTreeOverlay = useCallback(() => {
    setFileTreeOverlayOpen(false);
  }, []);
  const handleSelectComment = useCallback(
    (comment: DiffsHubSavedCommentEntry) => {
      setFileTreeOverlayOpen(false);
      const viewer = viewerRef.current;
      if (viewer == null) {
        return;
      }
      // A thread without a card in the diff can only go to its file, when
      // the diff has it; the list row links to GitHub for the rest.
      if (comment.detached != null) {
        if (comment.detached.fileInDiff) {
          handleFileHeaderSelect(comment.itemId);
        }
        return;
      }
      // A file-level comment sits above the file's lines: go to the file.
      if (comment.lineType === 'file') {
        handleFileHeaderSelect(comment.itemId);
        return;
      }
      viewer.setSelectedLines({
        id: comment.itemId,
        range: comment.range,
      });
      recordViewTarget(comment.itemId, comment.range);
      // When the item's rendered-document view is open, the diff lines the
      // comment anchors to are hidden, so a line-target scroll would land in
      // collapsed space. Center the comment's card in the document's comment
      // rail instead, bringing the item into view first if it is not mounted.
      if (getOpenDocDiff(viewer.getItem(comment.itemId)) != null) {
        scrollDocTargetIntoView(
          viewer,
          comment.itemId,
          docCommentTarget(comment.key)
        );
        return;
      }
      viewer.scrollTo({
        type: 'line',
        id: comment.itemId,
        lineNumber: comment.range.end,
        side: comment.range.endSide ?? comment.range.side,
        align: 'center',
        behavior: 'smooth-auto',
      });
    },
    [handleFileHeaderSelect, recordViewTarget]
  );
  // Previous/next through the unresolved comment threads: the header
  // stepper, n and p, and the palette. Sidebar clicks go through its
  // `select`, so they move the stepper's position too.
  const commentNavigation = useCommentNavigation(
    listedCommentSections,
    handleSelectComment,
    { includeDrafts: stepThroughDrafts }
  );
  const {
    goNext: goToNextComment,
    goPrevious: goToPreviousComment,
    select: selectComment,
  } = commentNavigation;
  const hasComments = commentNavigation.total > 0;
  const paletteCommands = useMemo((): PaletteRunnableEntry[] => {
    const commands: PaletteRunnableEntry[] = [
      {
        id: 'diff-style',
        label: diffStyle === 'split' ? 'Unified view' : 'Split view',
        keywords: 'diff layout split unified side by side',
        run: () =>
          handleSetDiffStyle(diffStyle === 'split' ? 'unified' : 'split'),
      },
      {
        id: 'collapse-files',
        label:
          collapseMode === 'expanded'
            ? 'Collapse all files'
            : 'Expand all files',
        keywords: 'collapse expand files',
        run: handleToggleCollapseMode,
      },
      {
        id: 'markdown-view',
        label:
          markdownView === 'rendered'
            ? 'Show raw markdown'
            : 'Show rendered markdown',
        keywords: 'markdown rendered raw preview',
        run: handleToggleMarkdownView,
      },
      {
        id: 'line-numbers',
        label: lineNumbers ? 'Hide line numbers' : 'Show line numbers',
        keywords: 'line numbers gutter',
        run: () => handleSetLineNumbers(!lineNumbers),
      },
      {
        id: 'line-wrap',
        label: overflow === 'wrap' ? 'Scroll long lines' : 'Wrap long lines',
        keywords: 'wrap overflow scroll lines',
        run: () => handleSetOverflow(overflow === 'wrap' ? 'scroll' : 'wrap'),
      },
    ];
    if (hasComments) {
      commands.push(
        {
          id: 'next-comment',
          label: 'Next unresolved comment',
          detail: 'n',
          keywords: 'comment thread jump navigate down',
          run: goToNextComment,
        },
        {
          id: 'previous-comment',
          label: 'Previous unresolved comment',
          detail: 'p',
          keywords: 'comment thread jump navigate up',
          run: goToPreviousComment,
        }
      );
    }
    if (pullRequest != null) {
      commands.push({
        id: 'toggle-step-through-drafts',
        label: stepThroughDrafts
          ? 'Skip drafts when stepping through comments'
          : 'Include drafts when stepping through comments',
        keywords: 'comment draft pending next previous navigate',
        run: () => handleSetStepThroughDrafts(!stepThroughDrafts),
      });
    }
    if (browseFilesPath != null) {
      commands.push({
        id: 'browse-head',
        label: 'Browse files at the head',
        icon: 'open',
        keywords: 'browse files tree',
        run: () => router.push(browseFilesPath),
      });
    }
    if (returnToPullPath != null) {
      commands.push({
        id: 'back-to-pull',
        label: 'Back to the pull request',
        icon: 'pull',
        keywords: 'return pull request',
        run: () => router.push(returnToPullPath),
      });
    }
    return commands;
  }, [
    browseFilesPath,
    goToNextComment,
    goToPreviousComment,
    handleSetStepThroughDrafts,
    hasComments,
    pullRequest,
    stepThroughDrafts,
    collapseMode,
    diffStyle,
    handleSetDiffStyle,
    handleSetLineNumbers,
    handleSetOverflow,
    handleToggleCollapseMode,
    handleToggleMarkdownView,
    lineNumbers,
    markdownView,
    overflow,
    returnToPullPath,
    router,
  ]);
  // cmd+K here opens inside this diff's repository (its open pull requests
  // first on a pull, its branches and tags first on a commit or compare),
  // with this view's display settings as commands.
  const paletteContext = useMemo(
    (): CommandPaletteContextValue =>
      githubSource == null
        ? { commands: paletteCommands }
        : {
            commands: paletteCommands,
            currentPull:
              githubSource.kind === 'pull'
                ? Number(githubSource.number)
                : undefined,
            prefer: githubSource.kind === 'pull' ? 'pulls' : 'refs',
            repo: pinnableRepo,
          },
    [githubSource, paletteCommands, pinnableRepo]
  );
  useCommandPaletteContext(paletteContext);

  // The pull's overview panel for each host: the header chip's popover and
  // the sidebar's Overview tab. Memoized on the (memoized) model so the
  // memoized sidebar only re-renders when the overview has changed.
  const renderPullPanel = useCallback(
    ({
      footerSurfaceClassName,
      onDismiss,
      onMerged,
    }: PullDetailsPanelHostOptions) =>
      pullDetailsModel == null || pullRequest == null ? null : (
        <PullDetailsPanel
          diffStats={diffStats}
          footerSurfaceClassName={footerSurfaceClassName}
          getGitHubToken={getGitHubToken}
          model={pullDetailsModel}
          pullInfo={pullInfo}
          pullRequest={pullRequest}
          onDetailsEdited={mergePullDetails}
          onMerged={() => {
            onMerged();
            retryLoad();
          }}
          onOpenComments={() => {
            onDismiss?.();
            openUnresolvedComments();
          }}
        />
      ),
    [
      diffStats,
      openUnresolvedComments,
      getGitHubToken,
      mergePullDetails,
      pullDetailsModel,
      pullInfo,
      pullRequest,
      retryLoad,
    ]
  );
  const overviewPanel = useMemo(
    () =>
      renderPullPanel({
        footerSurfaceClassName:
          'bg-[var(--diffshub-sidebar-surface,var(--diffshub-sidebar-bg))]',
        onMerged: () => {},
      }),
    [renderPullPanel]
  );

  // Withhold the viewer until the persisted themes have been read from
  // localStorage. Otherwise on client-side navigation back into a diff the
  // CodeView would mount during the brief render where lightThemeName/darkThemeName
  // are still at their `DEFAULT_*_THEME` initial values and tokenize the
  // first batch of files against the wrong palette.
  const viewerAvailable =
    themesHydrated &&
    (loadState === 'ready' ||
      (loadState === 'streaming' && initialItems.length > 0));

  return (
    <PullAuthorContext value={pullAuthorLogin ?? null}>
      <ReviewGrid ref={gridRef}>
        <DiffsHubHeader
          className="[grid-area:header]"
          collapseMode={collapseMode}
          collapsePatternsText={collapsePatternsText}
          colorMode={colorMode}
          darkThemeName={darkThemeName}
          diffIndicators={diffIndicators}
          // A pull's branches live in its overview panel; the bar keeps the
          // base/head pills for compares, where the refs are the subject.
          diffRefs={pullRequest != null ? null : diffRefs}
          diffStyle={diffStyle}
          initialUrl={
            githubSource == null
              ? initialUrl
              : formatDiffSourceShorthand(githubSource)
          }
          upstreamUrl={initialUrl}
          lightThemeName={lightThemeName}
          lineNumbers={lineNumbers}
          markdownView={markdownView}
          overflow={overflow}
          pinnableRepo={pinnableRepo}
          browseFilesPath={browseFilesPath}
          returnToPullPath={returnToPullPath}
          reviewControl={
            pullRequest != null ? (
              <>
                {/* The pull and its commit range share one outlined
                      segment, so at narrow widths (title gone, Commits
                      label gone) the two still read as "this pull
                      request" rather than loose icons. */}
                <span className={cn(CHROME_SEGMENT_CLASS, 'mr-1')}>
                  {pullDetailsModel != null && (
                    <PullDetailsControl
                      className={CHROME_SEGMENT_ITEM_CLASS}
                      model={pullDetailsModel}
                      pullRequest={pullRequest}
                      renderPanel={renderPullPanel}
                    />
                  )}
                  <span aria-hidden className={CHROME_SEGMENT_DIVIDER_CLASS} />
                  <PullCommitRangePicker
                    className={CHROME_SEGMENT_ITEM_CLASS}
                    getGitHubToken={getGitHubToken}
                    githubTokenVersion={githubTokenVersion}
                    pullRequest={pullRequest}
                  />
                  {pullInfo?.details != null && hasGitHubToken && (
                    <>
                      <span
                        aria-hidden
                        className={CHROME_SEGMENT_DIVIDER_CLASS}
                      />
                      <PullHeaderActions
                        className={cn(
                          CHROME_SEGMENT_ITEM_CLASS,
                          'h-full px-1.5'
                        )}
                        details={pullInfo.details}
                        headSha={pullHeadSha}
                        pullRequest={pullRequest}
                        onApproved={refreshThreads}
                        onHeadChanged={retryLoad}
                      />
                    </>
                  )}
                </span>
                {showConflicts && (
                  <PullConflictControl
                    blockedReason={editSession.commitBlockedReason}
                    conflictedFileCount={conflictedFileCount}
                    loading={conflictsLoading}
                    onOpen={() => setConflictResolverOpen(true)}
                  />
                )}
                <CommentStepper navigation={commentNavigation} />
                <PullCommitPanel
                  editSession={editSession}
                  pendingReviewCount={pendingReviewComments.size}
                  onSelectFile={recordViewTarget}
                />
                <ReviewSubmitControl
                  authorLogin={pullAuthorLogin}
                  canWrite={hasGitHubToken}
                  pendingCount={pendingReviewComments.size}
                  onSubmit={handleSubmitReview}
                />
              </>
            ) : undefined
          }
          fileTreeOverlayOpen={fileTreeOverlayOpen}
          fileTreeAvailable={treeSource != null}
          fileSearchAvailable={fileSearchPaths != null}
          githubTokenActive={hasGitHubToken}
          onClearGitHubToken={clearGitHubToken}
          onCollapsePatternsCommit={handleCollapsePatternsCommit}
          onSaveGitHubToken={setGitHubToken}
          onToggleCollapseMode={handleToggleCollapseMode}
          onToggleFileTreeOverlay={handleToggleFileTreeOverlay}
          onToggleMarkdownView={handleToggleMarkdownView}
          setColorMode={setColorMode}
          setDarkThemeName={setDarkThemeName}
          setDiffIndicators={handleSetDiffIndicators}
          setDiffStyle={handleSetDiffStyle}
          setLightThemeName={setLightThemeName}
          setLineNumbers={handleSetLineNumbers}
          setOverflow={handleSetOverflow}
          setShowBackgrounds={handleSetShowBackgrounds}
          showBackgrounds={showBackgrounds}
          // Comment stepping only exists on pull requests.
          stepThroughDrafts={
            pullRequest != null ? stepThroughDrafts : undefined
          }
          setStepThroughDrafts={handleSetStepThroughDrafts}
        />
        {viewerAvailable && treeSource != null ? (
          <>
            <DiffsHubSidebar
              className="[grid-area:viewer] md:[grid-area:tree]"
              commentSections={listedCommentSections}
              description={pullDescription}
              diffStats={diffStats}
              diffStatsExclusions={diffStatsExclusions}
              discussion={discussion}
              discussionActions={discussionActions}
              filteredDiffStats={filteredDiffStats}
              mobileOverlayOpen={fileTreeOverlayOpen}
              onDiffStatsExclusionsChange={handleSetDiffStatsExclusions}
              onHiddenItemsChange={applyHiddenItemsToLoaded}
              onMobileClose={handleCloseFileTreeOverlay}
              onResolveThread={hasGitHubToken ? handleResolveThread : undefined}
              onSelectComment={selectComment}
              overviewPanel={overviewPanel}
              renderSearchPanel={renderSearchPanel}
              searchTabRequest={searchTabRequest}
              unresolvedCommentsRequest={unresolvedCommentsRequest}
              scrollRef={scrollRef}
              source={treeSource}
              streaming={loadState === 'streaming'}
              stressTest={stressTest}
              onSelectItem={handleSelectTreeItem}
            />
            <SidebarResizeHandle gridRef={gridRef} />
            <DiffsHubViewer
              key={viewerKey}
              className="[grid-area:viewer]"
              diffStyle={diffStyle}
              overflow={overflow}
              showBackgrounds={showBackgrounds}
              diffIndicators={diffIndicators}
              lineNumbers={lineNumbers}
              scrollRef={scrollRef}
              themeType={colorMode}
              viewerRef={viewerRef}
              initialItems={initialItems}
              loadDiffFiles={loadDiffFiles}
              pullRequest={pullRequest}
              pullHeadSha={pullHeadSha}
              sourcePath={domain == null ? path : undefined}
              editSession={editSession}
              getGitHubToken={getGitHubToken}
              isFileReviewed={isFileReviewed}
              pendingReviewCount={pendingReviewComments.size}
              onCommentDeleted={handleCommentDeleted}
              onCommentSaved={handleCommentSaved}
              onResolveThread={resolveThread}
              onFileHeaderSelect={handleFileHeaderSelect}
              onOpenDocFile={handleOpenDocFile}
              onLineLinkChange={onLineLinkChange}
              onPendingReviewCommentRemoved={handlePendingReviewCommentRemoved}
              onPendingReviewCommentUpserted={
                handlePendingReviewCommentUpserted
              }
              onSetFileReviewed={setFileReviewed}
              onRowsRendered={diffSearch.refreshHighlights}
              onSymbolHover={handleSymbolHover}
              onSymbolNavigate={handleSymbolNavigate}
              onViewerReady={handleViewerReady}
            />
            {findBarProps != null && (
              <DiffFindBar
                {...findBarProps}
                className="z-20 mt-12 mr-4 self-start justify-self-end [grid-area:viewer]"
              />
            )}
            {symbolPreview}
          </>
        ) : (
          <DiffsHubStatusPanel
            errorMessage={errorMessage}
            onRetry={retryLoad}
            state={loadState}
          />
        )}
      </ReviewGrid>
      {fileSearchPaths != null && (
        <FileSearchPalette
          paths={fileSearchPaths}
          onSelectPath={handleFileSearchSelect}
        />
      )}
      {conflictResolverOpen &&
        conflicts?.conflicted === true &&
        pullRequest != null && (
          <PullConflictResolver
            conflicts={conflicts}
            pull={pullRequest}
            getGitHubToken={getGitHubToken}
            onClose={() => setConflictResolverOpen(false)}
            onMerged={handleConflictsSettled}
            onStale={handleConflictsSettled}
          />
        )}
    </PullAuthorContext>
  );
}

interface ReviewGridProps {
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

// GitHub review conversations among the sidebar's comment entries (local
// drafts and pending-review comments are not conversations yet), and how many
// of them are resolved.
function countSidebarConversations(
  sections: readonly DiffsHubSavedCommentItem[]
): { resolved: number; total: number } {
  let resolved = 0;
  let total = 0;
  for (const section of sections) {
    for (const comment of section.comments) {
      if (comment.reviewThread === true) {
        total += 1;
        if (comment.threadState?.isResolved === true) {
          resolved += 1;
        }
      }
    }
  }
  return { resolved, total };
}

// The sidebar column's width comes from --diffshub-sidebar-width (default
// 320px), which SidebarResizeHandle sets on this element.
function ReviewGrid({ children, ref }: ReviewGridProps) {
  return (
    <div
      ref={ref}
      className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden overscroll-contain contain-strict [grid-template-areas:'header''viewer'] md:grid-cols-[var(--diffshub-sidebar-width,320px)_minmax(0,1fr)] md:[grid-template-areas:'header_header''tree_viewer']"
    >
      {children}
    </div>
  );
}
