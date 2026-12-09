import type { CodeViewDiffItem, FileDiffMetadata } from '@pierre/diffs';
import type { CodeViewHandle } from '@pierre/diffs/react';
import { describe, expect, test } from 'bun:test';

import type {
  CommentMetadata,
  PullReviewThread,
  PullReviewThreadState,
} from '../lib/types';
import { setThreadAnnotationState } from '../lib/viewerThreadAnnotations';

const open: PullReviewThreadState = {
  isResolved: false,
  nodeId: 'T_1',
  resolvedBy: null,
  viewerCanResolve: true,
  viewerCanUnresolve: false,
};
const resolved: PullReviewThreadState = {
  ...open,
  isResolved: true,
  resolvedBy: 'octocat',
  viewerCanUnresolve: true,
};

function createThread(state?: PullReviewThreadState): PullReviewThread {
  return {
    comments: [],
    key: 'thread-1',
    lineNumber: 3,
    path: 'src/index.ts',
    range: { end: 3, side: 'additions', start: 3 },
    rootId: 1,
    side: 'additions',
    ...(state != null ? { state } : {}),
  };
}

// A viewer holding one diff item with the given annotations, recording the
// items it was asked to update.
function createViewer(item: CodeViewDiffItem<CommentMetadata>) {
  const updated: CodeViewDiffItem<CommentMetadata>[] = [];
  const viewer = {
    getItem: (id: string) => (id === item.id ? item : undefined),
    updateItem: (next: CodeViewDiffItem<CommentMetadata>) => {
      updated.push(next);
      return true;
    },
  } as unknown as CodeViewHandle<CommentMetadata, undefined>;
  return { updated, viewer };
}

function createItem(
  thread: PullReviewThread
): CodeViewDiffItem<CommentMetadata> {
  return {
    annotations: [
      {
        lineNumber: thread.lineNumber,
        metadata: { key: thread.key, kind: 'thread', thread },
        side: 'additions',
      },
    ],
    fileDiff: { name: 'src/index.ts' } as FileDiffMetadata,
    id: 'item-0',
    type: 'diff',
  };
}

describe('setThreadAnnotationState', () => {
  test("puts a new state on the thread's card", () => {
    const item = createItem(createThread(open));
    const { updated, viewer } = createViewer(item);
    const result = setThreadAnnotationState(
      viewer,
      'item-0',
      'thread-1',
      resolved
    );
    expect(result?.thread.state).toEqual(resolved);
    expect(updated).toHaveLength(1);
    const [annotation] = item.annotations ?? [];
    expect(
      annotation?.metadata.kind === 'thread'
        ? annotation.metadata.thread.state
        : null
    ).toEqual(resolved);
  });

  test('leaves a card that already shows the state alone', () => {
    const item = createItem(createThread(resolved));
    const { updated, viewer } = createViewer(item);
    expect(
      setThreadAnnotationState(viewer, 'item-0', 'thread-1', resolved)
    ).toBeNull();
    expect(updated).toHaveLength(0);
  });

  test('does nothing for a thread without a card', () => {
    const item = createItem(createThread(open));
    const { updated, viewer } = createViewer(item);
    expect(
      setThreadAnnotationState(viewer, 'item-0', 'thread-9', resolved)
    ).toBeNull();
    expect(
      setThreadAnnotationState(
        viewer,
        'github-thread-file:src/gone.ts',
        'thread-1',
        resolved
      )
    ).toBeNull();
    expect(updated).toHaveLength(0);
  });
});
