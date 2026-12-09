'use client';

import type { CodeViewHandle } from '@pierre/diffs/react';
import {
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  fetchReviewThreadStates,
  setReviewThreadResolved,
} from './reviewThreadsClient';
import { applyViewerAnnotations } from '@/lib/applyViewerAnnotations';
import { isThreadAnnotation } from '@/lib/isThreadAnnotation';
import {
  fetchPullComments,
  type PullRequestRef,
} from '@/lib/pullCommentsClient';
import {
  anchorReviewThreads,
  createThreadAnnotation,
  groupReviewCommentsByRoot,
} from '@/lib/pullReviewThreads';
import {
  describeReviewThreadsLoad,
  type PullReviewThreadsLoad,
} from '@/lib/reviewThreadsLoad';
import {
  applyReviewThreadStates,
  isSameReviewThreadState,
} from '@/lib/reviewThreadState';
import { createThreadSavedCommentEvent } from '@/lib/savedCommentEvent';
import { toastRequestError } from '@/lib/toastRequestError';
import type {
  CommentMetadata,
  DiffsHubSavedCommentEvent,
  PullDiscussionComment,
  PullReviewComment,
  PullReviewThread,
  PullReviewThreadState,
  ViewerLoadState,
} from '@/lib/types';
import { setThreadAnnotationState } from '@/lib/viewerThreadAnnotations';

// A review thread to resolve or reopen: where its card would be (`itemId`,
// `key`), its GraphQL node id, and the REST id of its first comment, which
// the fetched states are keyed by.
export interface ResolvableThread {
  itemId: string;
  key: string;
  nodeId: string;
  rootId: number;
}

const NO_STATES: ReadonlyMap<number, PullReviewThreadState> = new Map();

interface UsePullReviewThreadsOptions {
  loadState: ViewerLoadState;
  // Receives the PR-level conversation (issue comments, review summaries)
  // whenever the comment fetch resolves, for the sidebar's discussion section.
  onDiscussionLoaded(discussion: PullDiscussionComment[]): void;
  onThreadApplied(event: DiffsHubSavedCommentEvent): void;
  pathToItemId: ReadonlyMap<string, string> | null;
  pullRequest: PullRequestRef | undefined;
  // Bumped after writes that create comments outside the annotation flow
  // (review submission), to refetch and inject the fresh threads.
  refreshTick?: number;
  token: string;
  // False until the stored token has been read after mount. Gating the fetch
  // on it avoids issuing (and aborting) an anonymous request that the token
  // hydration would immediately supersede.
  tokenHydrated: boolean;
  viewerKey: number;
  // Bumped by the parent whenever the CodeView handle mounts, so application
  // can retry once the viewer exists.
  viewerReadyTick: number;
  viewerRef: RefObject<CodeViewHandle<CommentMetadata, undefined> | null>;
}

// Loads the pull request's review comments, groups them into threads, and
// injects each thread as an annotation on the matching file item once the
// viewer has finished loading. Threads' resolution status loads separately
// (GraphQL, token only) so the comments don't wait on it; when it arrives,
// or changes on a refetch, it is merged into cards already in the diff.
// Re-applies after every fetch: already-injected threads are deduped by key,
// so only new threads and changed states land. Returns how far loading has
// got, with counts for threads that can't be shown (see
// PullReviewThreadsLoad), and those threads themselves (`detachedThreads`,
// each its root comment then replies) with the fetched resolution states,
// so the Comments list can show them without a card in the diff, and
// `resolveThread`, the one place threads are resolved or reopened.
export function usePullReviewThreads({
  loadState,
  onDiscussionLoaded,
  onThreadApplied,
  pathToItemId,
  pullRequest,
  refreshTick = 0,
  token,
  tokenHydrated,
  viewerKey,
  viewerReadyTick,
  viewerRef,
}: UsePullReviewThreadsOptions): {
  detachedThreads: readonly (readonly PullReviewComment[])[];
  load: PullReviewThreadsLoad;
  resolveThread(thread: ResolvableThread, resolved: boolean): Promise<void>;
  states: ReadonlyMap<number, PullReviewThreadState> | null;
} {
  // The comment fetch's outcome: null while in flight. `byRoot` holds every
  // thread's comments by root comment id, including outdated threads, which
  // `threads` leaves out because they have no current line to anchor to.
  const [fetched, setFetched] = useState<
    | {
        byRoot: ReadonlyMap<number, PullReviewComment[]>;
        threads: PullReviewThread[];
      }
    | 'failed'
    | null
  >(null);
  // The resolution request's outcome: null while in flight (or never sent,
  // without a token).
  const [fetchedStates, setFetchedStates] = useState<
    ReadonlyMap<number, PullReviewThreadState> | 'failed' | null
  >(null);
  // States from resolves and reopens made since the fetch, by root comment
  // id. Kept apart from `fetchedStates` so a resolve doesn't re-run the
  // apply effect, which would re-insert threads deleted since the fetch;
  // the effect reads them through the ref whenever it runs for its own
  // reasons, so it never puts a pre-resolve state back on a card. The ref is
  // written alongside every state update, so the two always match.
  const [resolvedSinceFetch, setResolvedSinceFetch] =
    useState<ReadonlyMap<number, PullReviewThreadState>>(NO_STATES);
  const resolvedSinceFetchRef = useRef(resolvedSinceFetch);
  // Each thread's latest resolve or reopen request (by root comment id).
  // resolveThread chains a thread's requests through it, so they reach
  // GitHub and come back in the order they were made.
  const resolveQueueRef = useRef(new Map<number, Promise<unknown>>());
  // Bumped when the session changes (another pull, a sign-in or sign-out, a
  // reload), so answers to resolves sent before it are ignored instead of
  // landing in the new session's states. A same-session refetch (after a
  // review submission) leaves it alone: an answer landing after that
  // refetch began is recorded in `resolvedSinceFetch`, which overrides the
  // refetch's possibly older read.
  const sessionRef = useRef(0);
  // Set once a fetched, non-empty thread list has been injected into the
  // viewer (and so reported to the sidebar).
  const [threadsApplied, setThreadsApplied] = useState(false);
  // The thread list last injected, so the apply effect runs once per change
  // to it rather than on every viewer tick.
  const appliedThreadsRef = useRef<PullReviewThread[] | null>(null);
  const onThreadAppliedRef = useRef(onThreadApplied);
  onThreadAppliedRef.current = onThreadApplied;
  const onDiscussionLoadedRef = useRef(onDiscussionLoaded);
  onDiscussionLoadedRef.current = onDiscussionLoaded;

  useEffect(() => {
    sessionRef.current++;
    resolveQueueRef.current = new Map();
  }, [pullRequest, token, tokenHydrated, viewerKey]);

  useEffect(() => {
    setFetched(null);
    setFetchedStates(null);
    resolvedSinceFetchRef.current = NO_STATES;
    setResolvedSinceFetch(NO_STATES);
    setThreadsApplied(false);
    appliedThreadsRef.current = null;
    if (pullRequest == null || !tokenHydrated) {
      return;
    }

    const controller = new AbortController();
    void fetchPullComments(pullRequest, token, controller.signal).then(
      ({ comments, discussion }) => {
        if (!controller.signal.aborted) {
          const byRoot = groupReviewCommentsByRoot(comments);
          setFetched({ byRoot, threads: anchorReviewThreads(byRoot) });
          onDiscussionLoadedRef.current(discussion);
        }
      },
      () => {
        // Thread loading is best-effort: the diff is fully usable without
        // review comments (e.g. anonymous rate-limited requests).
        if (!controller.signal.aborted) {
          setFetched('failed');
        }
      }
    );
    if (token !== '') {
      void fetchReviewThreadStates(pullRequest, token, controller.signal).then(
        (states) => {
          if (!controller.signal.aborted) {
            setFetchedStates(states);
          }
        },
        () => {
          // Best-effort too: without states threads render open and
          // unresolvable.
          if (!controller.signal.aborted) {
            setFetchedStates('failed');
          }
        }
      );
    }
    return () => {
      controller.abort();
    };
    // token re-runs the fetch when the user signs in/out; viewerKey re-runs
    // it on reload so re-applied annotations are fresh; refreshTick re-runs
    // it after a review submission.
  }, [pullRequest, refreshTick, token, tokenHydrated, viewerKey]);

  const threads =
    typeof fetched === 'object' ? (fetched?.threads ?? null) : null;
  const fetchedStateMap =
    typeof fetchedStates === 'object' ? fetchedStates : null;
  const statefulThreads = useMemo(
    () =>
      threads == null || fetchedStateMap == null
        ? threads
        : applyReviewThreadStates(threads, fetchedStateMap),
    [fetchedStateMap, threads]
  );
  // Every known state: fetched, then any resolve or reopen since.
  const threadStates = useMemo(
    () =>
      resolvedSinceFetch.size === 0
        ? fetchedStateMap
        : new Map([...(fetchedStateMap ?? []), ...resolvedSinceFetch]),
    [fetchedStateMap, resolvedSinceFetch]
  );

  useEffect(() => {
    const viewer = viewerRef.current;
    if (
      statefulThreads == null ||
      statefulThreads.length === 0 ||
      pathToItemId == null ||
      viewer == null ||
      loadState !== 'ready' ||
      appliedThreadsRef.current === statefulThreads
    ) {
      return;
    }
    appliedThreadsRef.current = statefulThreads;
    const resolvedSince = resolvedSinceFetchRef.current;
    const entries =
      resolvedSince.size === 0
        ? statefulThreads
        : applyReviewThreadStates(statefulThreads, resolvedSince);

    applyViewerAnnotations(viewer, pathToItemId, entries, {
      // A card already in the diff keeps its comments (it may hold replies
      // posted since this fetch) and takes the fetched state.
      createAnnotation: (thread, fileDiff, existing) =>
        existing != null && isThreadAnnotation(existing)
          ? {
              ...existing,
              metadata: {
                ...existing.metadata,
                thread: { ...existing.metadata.thread, state: thread.state },
              },
            }
          : createThreadAnnotation(thread, fileDiff),
      getKey: (thread) => thread.key,
      getPath: (thread) => thread.path,
      // Only a fetched state replaces a card's; a refetch that couldn't read
      // states leaves the ones cards already show.
      isStale: (thread, annotation) =>
        isThreadAnnotation(annotation) &&
        thread.state != null &&
        !isSameReviewThreadState(
          thread.state,
          annotation.metadata.thread.state
        ),
      onApplied: (fileDiff, itemId, _thread, annotation) =>
        onThreadAppliedRef.current(
          createThreadSavedCommentEvent(
            fileDiff,
            itemId,
            annotation.metadata.thread
          )
        ),
    });
    setThreadsApplied(true);
  }, [
    loadState,
    pathToItemId,
    statefulThreads,
    viewerKey,
    viewerReadyTick,
    viewerRef,
  ]);

  // Threads the diff can show: grouped (so anchored to a current line or the
  // whole file) and in a file the diff contains. Derived from paths rather
  // than from onApplied, which skips threads a refetch finds already present.
  // Only read once the diff is ready: while it streams, the tree source keeps
  // adding files to this same Map in place, so its identity can't signal that
  // a thread's file has arrived (counting waits for ready anyway).
  const attachableRootIds = useMemo(
    () =>
      new Set(
        loadState !== 'ready'
          ? []
          : (threads ?? [])
              .filter((thread) => pathToItemId?.has(thread.path) === true)
              .map((thread) => thread.rootId)
      ),
    [loadState, pathToItemId, threads]
  );
  const byRoot = typeof fetched === 'object' ? (fetched?.byRoot ?? null) : null;
  const rootIds = useMemo(
    () => (byRoot == null ? null : [...byRoot.keys()]),
    [byRoot]
  );
  const threadsFailed = fetched === 'failed';
  const statesSettled = token === '' || fetchedStates != null;
  // Every input is state or memoized, so the result keeps its identity until
  // something it reports from changes.
  const load = useMemo(
    () =>
      describeReviewThreadsLoad({
        attachableRootIds,
        loadState,
        rootIds,
        // Only which threads have a state matters here, and a resolve never
        // changes that, so the fetched map keeps resolves from rebuilding it.
        states: fetchedStateMap,
        statesSettled,
        threadsApplied,
        threadsFailed,
      }),
    [
      attachableRootIds,
      fetchedStateMap,
      loadState,
      rootIds,
      statesSettled,
      threadsApplied,
      threadsFailed,
    ]
  );
  // The detached threads' comments and resolution, for the Comments list.
  const detachedThreads = useMemo(
    () =>
      load.kind !== 'ready' || byRoot == null
        ? []
        : load.detachedRootIds.flatMap((rootId) => {
            const comments = byRoot.get(rootId);
            return comments == null ? [] : [comments];
          }),
    [byRoot, load]
  );
  // Resolves (or reopens) a thread on GitHub, for its card and its Comments
  // row alike. GitHub's new state is recorded in `resolvedSinceFetch`, which
  // detached rows read, and put onto the thread's card when the diff has
  // one, refreshing its sidebar row. The card is patched
  // directly because threads posted this session aren't in the fetched list
  // that re-application walks. Rejects after toasting, so the caller's
  // button can re-enable. The card and the row are separate buttons, so one
  // thread can have overlapping requests; they run one after another, so
  // the last answer applied is the latest request's.
  const resolveThread = useCallback(
    async (thread: ResolvableThread, resolved: boolean) => {
      const session = sessionRef.current;
      const queue = resolveQueueRef.current;
      const request = (queue.get(thread.rootId) ?? Promise.resolve())
        .catch(() => undefined)
        .then(() => setReviewThreadResolved(thread.nodeId, resolved));
      queue.set(thread.rootId, request);
      const state = await request.catch((error: unknown) =>
        toastRequestError(
          error,
          resolved
            ? 'Resolving the conversation failed.'
            : 'Reopening the conversation failed.'
        )
      );
      if (sessionRef.current !== session) {
        return;
      }
      const resolvedSince = new Map(resolvedSinceFetchRef.current).set(
        thread.rootId,
        state
      );
      resolvedSinceFetchRef.current = resolvedSince;
      setResolvedSinceFetch(resolvedSince);
      const viewer = viewerRef.current;
      const updated =
        viewer == null
          ? null
          : setThreadAnnotationState(viewer, thread.itemId, thread.key, state);
      if (updated != null) {
        onThreadAppliedRef.current(
          createThreadSavedCommentEvent(
            updated.fileDiff,
            thread.itemId,
            updated.thread
          )
        );
      }
    },
    [viewerRef]
  );
  return useMemo(
    () => ({ detachedThreads, load, resolveThread, states: threadStates }),
    [detachedThreads, load, resolveThread, threadStates]
  );
}
