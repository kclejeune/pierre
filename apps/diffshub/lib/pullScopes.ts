// Which repositories the /pulls list searches, and how that choice and the
// rest of the page's filters round-trip through the URL. Pure apart from the
// small localStorage list of recently viewed repositories at the bottom.

import {
  isReviewRequestScope,
  parsePullInvolvements,
  type PullAudience,
  type PullInvolvement,
  type ReviewRequestScope,
} from './githubPullSummaries';
import { isValidRepoName } from './pinnedRepos';
import type { PullRequestRef } from './pullCommentsClient';
import { hasNarrowingQualifier, stripPullTypeTerms } from './pullSearchQuery';
import { pullsListPathname, readPullsPathRepo } from './pullsListPath';

export type PullScope =
  // Every repository the viewer's search can see.
  | { kind: 'all' }
  // Every pinned repository at once.
  | { kind: 'pinned' }
  // Every repository the viewer's own account owns, whoever opened or
  // reviews the pull (searched as user:@me, not a repository list).
  | { kind: 'owned' }
  | { kind: 'repo'; repo: string };

const ALL_SCOPE: PullScope = { kind: 'all' };

// The query bar's starting text, matching the open-pull list the page has
// always shown. Left out of the URL.
export const DEFAULT_QUERY_TEXT = 'is:open';

// The involvement chip a scope starts on: across every repository, pulls
// involving the viewer (anything wider is all of GitHub); inside a chosen set
// of repositories, everyone's, like a repository's own pull request tab.
export function defaultAudience(scope: PullScope): PullAudience {
  return scope.kind === 'all' ? [] : 'anyone';
}

export function scopeRepos(
  scope: PullScope,
  pinned: readonly string[]
): string[] {
  switch (scope.kind) {
    case 'all':
    case 'owned':
      return [];
    case 'pinned':
      return [...pinned];
    case 'repo':
      return [scope.repo];
  }
}

export function scopesEqual(a: PullScope, b: PullScope): boolean {
  if (a.kind === 'repo' && b.kind === 'repo') {
    return a.repo.toLowerCase() === b.repo.toLowerCase();
  }
  return a.kind === b.kind;
}

// Whether "anyone" makes sense: a set of repositories narrows it, as does a
// repo:/org:/user: qualifier typed into the bar. Across all of GitHub it
// would list every open pull request anywhere.
export function audienceAnyoneAllowed(scope: PullScope, text: string): boolean {
  return scope.kind !== 'all' || hasNarrowingQualifier(text);
}

export type MutedView = 'hide' | 'show' | 'only';

function parseMutedView(value: string | null): MutedView {
  return value === 'show' || value === 'only' ? value : 'hide';
}

export interface PullsPageState {
  involves: PullAudience;
  // Whether review requests to the viewer's teams count; only consulted
  // when the audience includes the review-request term.
  reviewRequests: ReviewRequestScope;
  scope: PullScope;
  // What the list does with muted pulls (muted authors and branches, and
  // stale pulls): leaves them out ('hide', the default), lists them too,
  // dimmed (?muted=show), or lists only them (?muted=only), e.g. to batch
  // approve the bots' pulls.
  mutedView: MutedView;
  text: string;
}

// The audience the list actually searches: "anyone" carried over from a
// repository scope narrows to "involves me" once nothing limits the search
// to some repositories (the URL keeps the choice for when it applies again).
export function resolveAudience(state: PullsPageState): PullAudience {
  return state.involves === 'anyone' &&
    !audienceAnyoneAllowed(state.scope, state.text)
    ? []
    : state.involves;
}

// The tabs this page used to have, mapped onto the involvement chips that
// replaced them so shared ?bucket= links keep landing on the same list.
// A Map rather than an object literal: ?bucket= is user input, and keys like
// "toString" or "__proto__" would resolve to inherited properties.
const LEGACY_BUCKET_INVOLVES = new Map<string, readonly PullInvolvement[]>([
  ['created', ['authored']],
  ['review-requested', ['review-requested']],
  ['active', ['review-requested', 'reviewed', 'commented']],
  ['assigned', ['assigned']],
]);

// The repository in an /owner/repo/pulls path wins; ?repo= is the older
// spelling of the same scope, still read so existing links keep working.
function parseScope(params: URLSearchParams, pathname: string): PullScope {
  for (const repo of [readPullsPathRepo(pathname), params.get('repo')]) {
    if (repo != null && isValidRepoName(repo)) {
      return { kind: 'repo', repo };
    }
  }
  switch (params.get('scope')) {
    case 'pinned':
      return { kind: 'pinned' };
    case 'owned':
      return { kind: 'owned' };
    default:
      return ALL_SCOPE;
  }
}

// ?involves= is "anyone", "me" (every involvement, spelled out because a
// repo scope defaults to anyone), or a chip list. Missing or unreadable
// values fall back to the scope's default.
function parseAudience(
  params: URLSearchParams,
  scope: PullScope
): PullAudience {
  const raw = params.get('involves');
  if (raw == null) {
    const legacy = LEGACY_BUCKET_INVOLVES.get(params.get('bucket') ?? '');
    return legacy != null ? [...legacy] : defaultAudience(scope);
  }
  if (raw === 'anyone') {
    return 'anyone';
  }
  if (raw === 'me') {
    return [];
  }
  return parsePullInvolvements(raw) ?? defaultAudience(scope);
}

const DEFAULT_REVIEW_REQUESTS: ReviewRequestScope = 'direct';

// The query text from ?q=, minus GitHub's redundant is:pr (see
// stripPullTypeTerms), so a GitHub `?q=is:pr is:open` reads as the default
// text and drops out of the URL.
function parseQueryText(raw: string | null): string {
  return raw == null ? DEFAULT_QUERY_TEXT : stripPullTypeTerms(raw);
}

// Reads the dashboard state from its URL. `pathname` defaults to plain
// /pulls for callers that only have a query string.
export function readPullsPageState(
  search: string,
  pathname = '/pulls'
): PullsPageState {
  const params = new URLSearchParams(search);
  const scope = parseScope(params, pathname);
  const requests = params.get('requests');
  return {
    involves: parseAudience(params, scope),
    reviewRequests:
      requests != null && isReviewRequestScope(requests)
        ? requests
        : DEFAULT_REVIEW_REQUESTS,
    scope,
    mutedView: parseMutedView(params.get('muted')),
    text: parseQueryText(params.get('q')),
  };
}

function audiencesEqual(a: PullAudience, b: PullAudience): boolean {
  if (a === 'anyone' || b === 'anyone') {
    return a === b;
  }
  return a.length === b.length && a.every((entry, index) => entry === b[index]);
}

function serializeAudience(involves: PullAudience): string {
  if (involves === 'anyone') {
    return 'anyone';
  }
  return involves.length === 0 ? 'me' : involves.join(',');
}

// Writes the page state onto `url`, leaving defaults out so a plain /pulls
// stays plain. A repository scope moves into the path (/owner/repo/pulls);
// the legacy ?repo= and ?bucket= are dropped once their meaning has moved
// into the path and ?involves=.
export function writePullsPageState(url: URL, state: PullsPageState): URL {
  const next = new URL(url);
  next.pathname = pullsListPathname(
    state.scope.kind === 'repo' ? state.scope.repo : null
  );
  const params = next.searchParams;
  params.delete('bucket');
  params.delete('repo');
  params.delete('scope');
  if (state.scope.kind === 'pinned' || state.scope.kind === 'owned') {
    params.set('scope', state.scope.kind);
  }
  if (audiencesEqual(state.involves, defaultAudience(state.scope))) {
    params.delete('involves');
  } else {
    params.set('involves', serializeAudience(state.involves));
  }
  if (state.text.trim() === DEFAULT_QUERY_TEXT) {
    params.delete('q');
  } else {
    params.set('q', state.text.trim());
  }
  if (state.reviewRequests === DEFAULT_REVIEW_REQUESTS) {
    params.delete('requests');
  } else {
    params.set('requests', state.reviewRequests);
  }
  if (state.mutedView !== 'hide') {
    params.set('muted', state.mutedView);
  } else {
    params.delete('muted');
  }
  return next;
}

// The dashboard URL (path and query) scoped to one repository, with every
// other filter at its default, as the dashboard itself would write it.
export function buildPullsRepoPath(repo: string): string {
  const scope: PullScope = { kind: 'repo', repo };
  const url = writePullsPageState(
    new URL('/pulls', 'https://diffshub.invalid'),
    {
      involves: defaultAudience(scope),
      reviewRequests: DEFAULT_REVIEW_REQUESTS,
      scope,
      mutedView: 'hide',
      text: DEFAULT_QUERY_TEXT,
    }
  );
  return `${url.pathname}${url.search}`;
}

// The pull previewed beside the list, as ?pull=owner/repo/123, so a refresh
// (or a shared link) reopens the same preview. Kept out of PullsPageState:
// selecting a row must not refetch the list or add a history entry.
const PREVIEW_PARAM = 'pull';

// The previewed pull (?pull=owner/repo/number) from a /pulls search string,
// or null when absent or malformed.
export function readPreviewPullRef(search: string): PullRequestRef | null {
  const value = new URLSearchParams(search).get(PREVIEW_PARAM);
  const match = value?.match(/^(([^/]+)\/([^/]+))\/(\d+)$/);
  if (match == null || !isValidRepoName(match[1])) {
    return null;
  }
  return { number: match[4], owner: match[2], repo: match[3] };
}

// Writes (or, for null, removes) the previewed pull on `url`'s params.
export function writePreviewPull(
  url: URL,
  pull: { number: number; owner: string; repo: string } | null
): URL {
  const next = new URL(url);
  if (pull == null) {
    next.searchParams.delete(PREVIEW_PARAM);
  } else {
    next.searchParams.set(
      PREVIEW_PARAM,
      `${pull.owner}/${pull.repo}/${pull.number}`
    );
  }
  return next;
}
