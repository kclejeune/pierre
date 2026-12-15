'use client';

import { type RefObject, useEffect, useMemo } from 'react';

import { usePullBatch } from './PullBatchBar';
import {
  muteWithUndo,
  type PullRowAction,
  PullRowActions,
} from './PullRowActions';
import { useLatestValueRef } from './useLatestValueRef';
import { useMutedAuthors } from './useMutedAuthors';
import { pullSummaryFromDetails } from '@/lib/githubPullSummaries';
import {
  authorSearchName,
  isAuthorMuted,
  MAX_MUTED_AUTHORS,
} from '@/lib/mutedAuthors';
import { isPullBatchAction } from '@/lib/pullBatchActions';
import type { PullRequestRef } from '@/lib/pullCommentsClient';
import type { PullDetails } from '@/lib/pullInfoClient';

// The /pulls row actions (components/PullRowActions) for a header showing
// one pull: the review page's PR segment and the /pulls preview pane. Quick
// approve, merge when ready, and update branch (one-pull batches, as on the
// list), copying the pull's links, and muting its author. The batch actions
// are pinned to `headSha`, the commit the header's page shows, so a push
// after it loaded fails them rather than approving, merging, or rebasing
// commits the viewer hasn't seen; until that head is known they stay
// disabled. After a merge or branch update `onHeadChanged` reloads the
// page's view of the pull (its diff or overview), and after an approval
// `onApproved` refreshes what shows the reviews. `actionRef`, when given,
// is set to this menu's action handler while mounted, so another surface
// (the /pulls command palette) can run the same head-pinned actions.
export function PullHeaderActions({
  actionRef,
  className,
  details,
  headSha,
  onApproved,
  onHeadChanged,
  pullRequest,
}: {
  actionRef?: RefObject<((action: PullRowAction) => void) | null>;
  className?: string;
  details: PullDetails;
  headSha: string | undefined;
  onApproved(): void;
  onHeadChanged(): void;
  pullRequest: PullRequestRef;
}) {
  const { mute, muted, unmute } = useMutedAuthors();
  const batch = usePullBatch(({ action, changed }) => {
    if (!changed) {
      return;
    }
    if (action === 'approve') {
      onApproved();
    } else {
      onHeadChanged();
    }
  });
  const pull = useMemo(
    () => pullSummaryFromDetails(pullRequest, details),
    [details, pullRequest]
  );
  const author = authorSearchName(pull);
  const authorMuted = author != null && isAuthorMuted(muted, author);
  const onAction = (target: typeof pull, action: PullRowAction) => {
    if (isPullBatchAction(action)) {
      if (headSha != null) {
        batch.run(action, [target], 'row', headSha);
      }
    } else if (author != null && action === 'unmute') {
      unmute(author);
    } else if (author != null && action === 'mute') {
      muteWithUndo(author, mute, unmute);
    }
  };
  const latestAction = useLatestValueRef(onAction);
  useEffect(() => {
    if (actionRef == null) {
      return undefined;
    }
    actionRef.current = (action) => latestAction.current(pull, action);
    return () => {
      actionRef.current = null;
    };
  }, [actionRef, latestAction, pull]);
  return (
    <PullRowActions
      authorMuted={authorMuted}
      busy={batch.running != null || headSha == null}
      className={className}
      muteFull={muted.length >= MAX_MUTED_AUTHORS}
      pull={pull}
      variant="header"
      onAction={onAction}
    />
  );
}
