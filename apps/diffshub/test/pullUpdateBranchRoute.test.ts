import { describe, expect, test } from 'bun:test';
import { NextRequest } from 'next/server';

import { POST } from '../app/api/pull-update-branch/route';
import { useCleanPreferenceRouteEnvironment } from './helpers/preferenceRouteKit';
import {
  type GraphQLBody,
  isGraphQLMutation,
  type RecordedRequest,
  recordFetch,
} from './helpers/recordFetch';

// Answers the REST pull reads (its node id, then the route's polls for the
// new head, which report 'def' once the mutation has run) and the update
// mutation, with `mutationErrors` when given.
function stubGitHub(
  options: { mutationErrors?: unknown[] } = {}
): RecordedRequest[] {
  let mutated = false;
  return recordFetch((request) => {
    if (request.method === 'GET') {
      return Response.json({
        head: { sha: mutated ? 'def' : 'abc' },
        mergeable: true,
        node_id: 'PR_7',
      });
    }
    mutated = true;
    return Response.json(
      options.mutationErrors == null
        ? { data: { updatePullRequestBranch: { clientMutationId: null } } }
        : { data: null, errors: options.mutationErrors }
    );
  });
}

function updateRequest(
  body: Record<string, unknown>,
  headers: Record<string, string> = { Authorization: 'Bearer ghu_update' }
): NextRequest {
  return new NextRequest('https://diffshub.test/api/pull-update-branch', {
    body: JSON.stringify({
      owner: 'octolabs',
      repo: 'gadgets',
      pull: '7',
      ...body,
    }),
    headers: { ...headers, 'Content-Type': 'application/json' },
    method: 'POST',
  });
}

describe('pull-update-branch', () => {
  useCleanPreferenceRouteEnvironment();

  test.each([
    ['merge', 'MERGE'],
    ['rebase', 'REBASE'],
  ])(
    'updates by %s pinned to the reviewed head, then waits for the new head',
    async (method, updateMethod) => {
      const requests = stubGitHub();
      const response = await POST(
        updateRequest({ expectedHeadSha: 'abc', method })
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ updated: true });
      const mutations = requests.filter(isGraphQLMutation);
      expect(mutations).toHaveLength(1);
      const mutation = mutations[0]?.body as GraphQLBody;
      expect(mutation.query).toContain('updatePullRequestBranch');
      expect(mutation.variables).toEqual({
        expectedHeadOid: 'abc',
        pullId: 'PR_7',
        updateMethod,
      });
      // The pull is read back until it reports a head other than 'abc'.
      expect(requests.at(-1)?.method).toBe('GET');
    }
  );

  test('rejects an unknown method or a missing head before calling GitHub', async () => {
    const requests = stubGitHub();
    const squash = await POST(
      updateRequest({ expectedHeadSha: 'abc', method: 'squash' })
    );
    const unpinned = await POST(updateRequest({ method: 'merge' }));
    expect(squash.status).toBe(400);
    expect(unpinned.status).toBe(400);
    expect(requests).toHaveLength(0);
  });

  test("forwards GitHub's refusal", async () => {
    stubGitHub({
      mutationErrors: [{ message: 'Head branch was modified.' }],
    });
    const response = await POST(
      updateRequest({ expectedHeadSha: 'abc', method: 'merge' })
    );
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(await response.json())).toContain(
      'Head branch was modified.'
    );
  });

  test('requires a token', async () => {
    stubGitHub();
    const response = await POST(
      updateRequest({ expectedHeadSha: 'abc', method: 'merge' }, {})
    );
    expect(response.status).toBe(401);
  });
});
