import type {
  CodeViewDiffItem,
  DiffLineAnnotation,
  FileDiffMetadata,
} from '@pierre/diffs';
import type { CodeViewHandle } from '@pierre/diffs/react';

import { isDiffItem } from './isDiffItem';
import { isThreadAnnotation } from './isThreadAnnotation';
import { isSameReviewThreadState } from './reviewThreadState';
import type {
  CommentMetadata,
  PullReviewThread,
  PullReviewThreadState,
} from './types';
import { updateViewerDiffItem } from './updateViewerDiffItem';

type Viewer = CodeViewHandle<CommentMetadata, undefined>;

// Swaps the annotation with the given key in the viewer's item `itemId` for
// `nextAnnotation` (or removes it when null) and returns the updated item,
// or undefined when nothing changed.
export function replaceViewerAnnotation(
  viewer: Viewer,
  itemId: string,
  key: string,
  nextAnnotation: DiffLineAnnotation<CommentMetadata> | null
): CodeViewDiffItem<CommentMetadata> | undefined {
  return updateViewerDiffItem(viewer, itemId, (item) => {
    if (item.annotations == null) {
      return false;
    }
    const nextAnnotations =
      nextAnnotation == null
        ? item.annotations.filter(
            (annotation) => annotation.metadata.key !== key
          )
        : item.annotations.map((annotation) =>
            annotation.metadata.key === key ? nextAnnotation : annotation
          );
    const didChange =
      nextAnnotations.length !== item.annotations.length ||
      nextAnnotations.some(
        (annotation, index) => annotation !== item.annotations?.[index]
      );
    if (!didChange) {
      return false;
    }
    item.annotations = nextAnnotations;
    return true;
  });
}

// A thread card (annotation) in the viewer's item `itemId`, by card key, with
// its item; null when the item or the card is gone.
export function findViewerThreadAnnotation(
  viewer: Viewer,
  itemId: string,
  key: string
) {
  const item = viewer.getItem(itemId);
  if (item == null || !isDiffItem(item)) {
    return null;
  }
  const annotation = item.annotations?.find(
    (candidate) => candidate.metadata.key === key
  );
  return annotation != null && isThreadAnnotation(annotation)
    ? { annotation, item }
    : null;
}

// Applies `update` to a thread card's current thread, read at apply time
// rather than captured before a request, so a write that finishes late (a
// reply landing after a resolve) can't put back a stale copy over changes
// made meanwhile. `update` returning null removes the card. Returns the
// updated thread (null when removed) and its item, or null when the card is
// gone.
export function updateViewerThread(
  viewer: Viewer,
  itemId: string,
  key: string,
  update: (thread: PullReviewThread) => PullReviewThread | null
): {
  item: CodeViewDiffItem<CommentMetadata>;
  thread: PullReviewThread | null;
} | null {
  const found = findViewerThreadAnnotation(viewer, itemId, key);
  if (found == null) {
    return null;
  }
  const { annotation, item } = found;
  const thread = update(annotation.metadata.thread);
  replaceViewerAnnotation(
    viewer,
    itemId,
    key,
    thread == null
      ? null
      : { ...annotation, metadata: { ...annotation.metadata, thread } }
  );
  return { item, thread };
}

// Writes a review thread's resolution state onto its card in the diff.
// Returns the updated thread and its file so the caller can refresh the
// sidebar row, or null when the thread has no card in `itemId` or the card
// already shows `state`.
export function setThreadAnnotationState(
  viewer: Viewer,
  itemId: string,
  key: string,
  state: PullReviewThreadState
): { fileDiff: FileDiffMetadata; thread: PullReviewThread } | null {
  const current = findViewerThreadAnnotation(viewer, itemId, key);
  if (
    current == null ||
    isSameReviewThreadState(current.annotation.metadata.thread.state, state)
  ) {
    return null;
  }
  const updated = updateViewerThread(viewer, itemId, key, (thread) => ({
    ...thread,
    state,
  }));
  return updated?.thread == null
    ? null
    : { fileDiff: updated.item.fileDiff, thread: updated.thread };
}
