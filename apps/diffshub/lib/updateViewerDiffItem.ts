import type { CodeViewDiffItem } from '@pierre/diffs';
import type { CodeViewHandle } from '@pierre/diffs/react';

import { incrementItemVersion } from './incrementItemVersion';
import { isDiffItem } from './isDiffItem';
import type { CommentMetadata } from './types';

// Runs `updateItem` on the viewer's diff item `itemId` and, when it reports a
// change, bumps the item's version and hands it back to the viewer. Returns
// the updated item, or undefined when there is no such diff item, nothing
// changed, or the viewer rejected the update.
export function updateViewerDiffItem(
  viewer: CodeViewHandle<CommentMetadata, undefined>,
  itemId: string,
  updateItem: (item: CodeViewDiffItem<CommentMetadata>) => boolean
): CodeViewDiffItem<CommentMetadata> | undefined {
  const item = viewer.getItem(itemId);
  if (item == null || !isDiffItem(item)) {
    return undefined;
  }

  if (!updateItem(item)) {
    return undefined;
  }

  incrementItemVersion(item);
  return viewer.updateItem(item) ? item : undefined;
}
