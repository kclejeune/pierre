'use client';

import { useState } from 'react';

import { Button, type ButtonProps } from './Button';
import type { PullReviewThreadState } from '@/lib/types';

// Whether GitHub lets the viewer flip a thread's resolution: resolve it while
// open, reopen it once resolved.
export function canToggleThreadResolved(
  state: PullReviewThreadState | undefined
): state is PullReviewThreadState {
  return (
    state != null &&
    (state.isResolved ? state.viewerCanUnresolve : state.viewerCanResolve)
  );
}

// A thread's resolve/unresolve button, shared by its card in the diff
// (ThreadAnnotation) and its Comments-list row so both read and behave the
// same. The label names the request while it runs, and the button stays
// disabled until `onResolve` settles. `onResolve` surfaces its own errors.
export function ResolveThreadButton({
  blockedReason,
  className,
  isResolved,
  onResolve,
  size,
  variant,
}: {
  blockedReason: string | null;
  className?: string;
  isResolved: boolean;
  onResolve(resolved: boolean): Promise<void>;
  size: ButtonProps['size'];
  variant: ButtonProps['variant'];
}) {
  const [isResolving, setIsResolving] = useState(false);
  const [label, resolvingLabel] = isResolved
    ? ['Unresolve conversation', 'Unresolving…']
    : ['Resolve conversation', 'Resolving…'];
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={className}
      blockedReason={blockedReason}
      disabled={isResolving}
      onClick={() => {
        setIsResolving(true);
        onResolve(!isResolved)
          .catch(() => undefined)
          .finally(() => setIsResolving(false));
      }}
    >
      {isResolving ? resolvingLabel : label}
    </Button>
  );
}
