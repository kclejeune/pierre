import { mock } from 'bun:test';

// A fetch stand-in for browser-client tests: records each request's method,
// parsed JSON body, and keepalive flag, and answers with whatever `respond`
// returns for it. Returning a promise lets a test hold a reply back to
// reproduce slow or out-of-order responses.

export interface RecordedRequest {
  body: unknown;
  keepalive: boolean;
  method: string;
}

export function recordFetch(
  respond: (request: RecordedRequest) => Response | Promise<Response>
): RecordedRequest[] {
  const requests: RecordedRequest[] = [];
  globalThis.fetch = mock((_input: unknown, init?: RequestInit) => {
    const request: RecordedRequest = {
      body:
        typeof init?.body === 'string'
          ? (JSON.parse(init.body) as unknown)
          : null,
      keepalive: init?.keepalive === true,
      method: init?.method ?? 'GET',
    };
    requests.push(request);
    return Promise.resolve(respond(request));
  }) as unknown as typeof fetch;
  return requests;
}

// Lets pending fetch promise chains (several awaits deep) settle.
export async function settle(): Promise<void> {
  for (let index = 0; index < 5; index++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

// A GraphQL request's parsed body, for route tests that stub GitHub's API.
export interface GraphQLBody {
  query: string;
  variables: Record<string, unknown>;
}

// Whether `request` is a GraphQL mutation (rather than a query or a REST
// call, whose body isn't a GraphQL document).
export function isGraphQLMutation(request: RecordedRequest): boolean {
  const query = (request.body as Partial<GraphQLBody> | null)?.query;
  return typeof query === 'string' && query.trimStart().startsWith('mutation');
}
