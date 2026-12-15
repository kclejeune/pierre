import { type NextRequest } from 'next/server';

import {
  commitErrorResponse,
  fetchPullData,
  readStringPath,
  sendGitHubGraphQL,
  waitForPullHeadChange,
} from '@/lib/githubCommitServer';
import { readPullBodyRef } from '@/lib/githubPullDetailsServer';
import { createJSONResponse } from '@/lib/jsonResponse';
import { parseJSONBody } from '@/lib/parseJSONBody';
import type { PullBranchUpdateMethod } from '@/lib/pullMergeClient';
import { withRequestLog } from '@/lib/requestLog';
import { resolveBearerToken } from '@/lib/resolveBearerToken';

// GitHub's names for the two ways its "Update branch" button brings the base
// branch into the pull: a merge commit, or rebasing the pull's commits.
const UPDATE_METHODS: Readonly<Record<PullBranchUpdateMethod, string>> = {
  merge: 'MERGE',
  rebase: 'REBASE',
};

function isUpdateMethod(value: unknown): value is PullBranchUpdateMethod {
  return typeof value === 'string' && Object.hasOwn(UPDATE_METHODS, value);
}

const UPDATE_BRANCH_MUTATION = `mutation ($pullId: ID!, $expectedHeadOid: GitObjectID, $updateMethod: PullRequestBranchUpdateMethod) {
  updatePullRequestBranch(input: { pullRequestId: $pullId, expectedHeadOid: $expectedHeadOid, updateMethod: $updateMethod }) { clientMutationId }
}`;

// Brings the base branch's new commits into the pull's head branch on the
// viewer's behalf: GitHub's "Update branch" button, with its merge or rebase
// choice. GraphQL rather than REST: REST's update-branch only merges.
// `expectedHeadSha` pins the update to the head the viewer looked at, so a
// push since then fails it instead of rebasing commits they haven't seen.
// GitHub writes the new head in the background, so the response waits
// (briefly, best-effort) for the pull to report a new one, and the client's
// reload shows the updated branch.
async function handlePOST(request: NextRequest) {
  const token = await resolveBearerToken(request);
  if (token == null) {
    return createJSONResponse(
      { error: 'Updating a branch requires signing in or saving a token.' },
      { status: 401 }
    );
  }
  const body = await parseJSONBody(request);
  const ref = readPullBodyRef(body);
  const method = body?.method;
  const expectedHeadSha = body?.expectedHeadSha;
  if (
    ref == null ||
    !isUpdateMethod(method) ||
    typeof expectedHeadSha !== 'string'
  ) {
    return createJSONResponse(
      {
        error:
          'owner, repo, pull, expectedHeadSha, and a valid update method are required.',
      },
      { status: 400 }
    );
  }

  try {
    const pullId = readStringPath(await fetchPullData(ref, ref.pull, token), [
      'node_id',
    ]);
    if (pullId == null) {
      return createJSONResponse(
        { error: 'That pull request could not be found.' },
        { status: 404 }
      );
    }
    await sendGitHubGraphQL(
      UPDATE_BRANCH_MUTATION,
      {
        expectedHeadOid: expectedHeadSha,
        pullId,
        updateMethod: UPDATE_METHODS[method],
      },
      token
    );
    await waitForPullHeadChange(ref, ref.pull, expectedHeadSha, token);
    return createJSONResponse({ updated: true });
  } catch (error) {
    return commitErrorResponse(error);
  }
}

export const POST = withRequestLog(handlePOST);
