// GitHub, through a GitHub App. The only GitHub adapter in Loop (2026-12-14, Owned Media).
//
// HOW IT AUTHENTICATES. The App's private key signs a short-lived JWT (RS256, at most 9 minutes). That JWT can only
// ask GitHub about an installation and mint an INSTALLATION TOKEN. Every token Loop mints is narrowed at mint time to
// ONE repository (by its numeric id) and to the permissions the act needs:
//   read   { metadata: read, contents: read }            -- verification and pinned source review;
//   write  { metadata: read, contents: write, pull_requests: write } -- ONLY for opening an approved draft PR.
// A token is held in memory for one act and never stored, logged or returned.
//
// WHAT IT NEVER DOES. It never merges, never pushes to an existing branch, never deletes a ref, never touches
// workflows, and never deploys. A pull request is always opened as a DRAFT from a NEW branch.
//
// Failures are codes; no GitHub response text, no token and no header leaves this file. The fetch is injected.

import { createSign } from 'crypto';

export const GITHUB_API = 'https://api.github.com';
export const GITHUB_TIMEOUT_MS = 10_000;

export type GitHubFailure = 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT' | 'RATE_LIMITED' | 'REJECTED' | 'MALFORMED' | 'NETWORK' | 'TIMEOUT';
export type GitHubResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly failure: GitHubFailure };

export type GitHubFetch = (
  input: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal; redirect?: 'error'; cache?: 'no-store' },
) => Promise<{ status: number; headers?: { get(name: string): string | null }; json(): Promise<unknown> }>;

export interface GitHubAppCredentials {
  readonly appId: string;
  /** PKCS#1 or PKCS#8 PEM. */
  readonly privateKeyPem: string;
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString('base64url');

/** The App JWT: issued 60 s in the past (clock skew), valid 9 minutes. */
export function githubAppJwt(credentials: GitHubAppCredentials, now: Date): string {
  const iat = Math.floor(now.getTime() / 1000) - 60;
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ iat, exp: iat + 600 - 60, iss: credentials.appId }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  return `${header}.${payload}.${signer.sign(credentials.privateKeyPem).toString('base64url')}`;
}

function failureOf(status: number, retryAfter: string | null): GitHubFailure {
  if (status === 401) return 'UNAUTHENTICATED';
  if (status === 403 || status === 429) return retryAfter !== null || status === 429 ? 'RATE_LIMITED' : 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409 || status === 422) return 'CONFLICT';
  return 'REJECTED';
}

async function call<T>(fetchImpl: GitHubFetch, method: string, path: string, auth: string, parse: (body: unknown) => T | null, body?: unknown): Promise<GitHubResult<T>> {
  let response: Awaited<ReturnType<GitHubFetch>>;
  try {
    response = await fetchImpl(`${GITHUB_API}${path}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: auth,
        'x-github-api-version': '2022-11-28',
        'user-agent': 'emg-loop-owned-media',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
      redirect: 'error',
      cache: 'no-store',
    });
  } catch (err) {
    return { ok: false, failure: err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError') ? 'TIMEOUT' : 'NETWORK' };
  }
  if (response.status < 200 || response.status >= 300) return { ok: false, failure: failureOf(response.status, response.headers?.get('retry-after') ?? null) };
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return { ok: false, failure: 'MALFORMED' };
  }
  const value = parse(json);
  return value === null ? { ok: false, failure: 'MALFORMED' } : { ok: true, value };
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const SHA = /^[0-9a-f]{40}$/;
const ENC = (s: string) => s.split('/').map(encodeURIComponent).join('/');

export interface GitHubInstallation {
  readonly id: string;
  readonly accountLogin: string;
  readonly accountType: string;
  readonly suspended: boolean;
}

export function getGitHubInstallation(fetchImpl: GitHubFetch, jwt: string, installationId: string): Promise<GitHubResult<GitHubInstallation>> {
  return call(fetchImpl, 'GET', `/app/installations/${encodeURIComponent(installationId)}`, `Bearer ${jwt}`, (b) => {
    const o = obj(b);
    const account = obj(o?.account);
    if (!o || typeof o.id !== 'number' || !account || typeof account.login !== 'string') return null;
    return { id: String(o.id), accountLogin: account.login, accountType: typeof account.type === 'string' ? account.type : 'Unknown', suspended: o.suspended_at != null };
  });
}

export type GitHubTokenScope = 'read' | 'write';

/** A token for ONE repository (numeric id), with read or PR-write permissions. In memory only. */
export function mintGitHubInstallationToken(fetchImpl: GitHubFetch, jwt: string, installationId: string, repositoryId: string, scope: GitHubTokenScope): Promise<GitHubResult<string>> {
  const permissions = scope === 'read' ? { metadata: 'read', contents: 'read' } : { metadata: 'read', contents: 'write', pull_requests: 'write' };
  return call(
    fetchImpl,
    'POST',
    `/app/installations/${encodeURIComponent(installationId)}/access_tokens`,
    `Bearer ${jwt}`,
    (b) => {
      const o = obj(b);
      return o && typeof o.token === 'string' && o.token.length > 10 ? o.token : null;
    },
    { repository_ids: [Number(repositoryId)], permissions },
  );
}

/** Before a repository id is known (verification): a read token for the installation's repositories, by name. */
export function mintGitHubInstallationReadTokenByName(fetchImpl: GitHubFetch, jwt: string, installationId: string, repositoryName: string): Promise<GitHubResult<string>> {
  return call(
    fetchImpl,
    'POST',
    `/app/installations/${encodeURIComponent(installationId)}/access_tokens`,
    `Bearer ${jwt}`,
    (b) => {
      const o = obj(b);
      return o && typeof o.token === 'string' && o.token.length > 10 ? o.token : null;
    },
    { repositories: [repositoryName], permissions: { metadata: 'read' } },
  );
}

export interface GitHubRepository {
  readonly id: string;
  readonly ownerLogin: string;
  readonly name: string;
  readonly defaultBranch: string;
  readonly archived: boolean;
  readonly disabled: boolean;
  readonly private: boolean;
}

export function getGitHubRepository(fetchImpl: GitHubFetch, token: string, owner: string, name: string): Promise<GitHubResult<GitHubRepository>> {
  return call(fetchImpl, 'GET', `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, `token ${token}`, (b) => {
    const o = obj(b);
    const ownerObj = obj(o?.owner);
    if (!o || typeof o.id !== 'number' || typeof o.name !== 'string' || !ownerObj || typeof ownerObj.login !== 'string' || typeof o.default_branch !== 'string') return null;
    return { id: String(o.id), ownerLogin: ownerObj.login, name: o.name, defaultBranch: o.default_branch, archived: o.archived === true, disabled: o.disabled === true, private: o.private === true };
  });
}

/** The commit a branch points at now, and that commit's tree. */
export function getGitHubBranchHead(fetchImpl: GitHubFetch, token: string, owner: string, name: string, branch: string): Promise<GitHubResult<{ readonly sha: string; readonly treeSha: string }>> {
  return call(fetchImpl, 'GET', `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/commits/${ENC(branch)}`, `token ${token}`, (b) => {
    const o = obj(b);
    const tree = obj(obj(o?.commit)?.tree);
    return o && typeof o.sha === 'string' && SHA.test(o.sha) && tree && typeof tree.sha === 'string' && SHA.test(tree.sha) ? { sha: o.sha, treeSha: tree.sha } : null;
  });
}

export interface GitHubTreeEntry {
  readonly path: string;
  readonly size: number | null;
  readonly sha: string;
}

/** Every blob of a tree (recursive). GitHub truncates very large trees; that is reported, never hidden. */
export function getGitHubTree(fetchImpl: GitHubFetch, token: string, owner: string, name: string, treeSha: string): Promise<GitHubResult<{ readonly entries: readonly GitHubTreeEntry[]; readonly truncated: boolean }>> {
  return call(fetchImpl, 'GET', `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/git/trees/${treeSha}?recursive=1`, `token ${token}`, (b) => {
    const o = obj(b);
    if (!o || !Array.isArray(o.tree)) return null;
    const entries: GitHubTreeEntry[] = [];
    for (const raw of o.tree) {
      const e = obj(raw);
      if (!e || e.type !== 'blob' || typeof e.path !== 'string' || typeof e.sha !== 'string') continue;
      entries.push({ path: e.path, size: typeof e.size === 'number' ? e.size : null, sha: e.sha });
    }
    return { entries, truncated: o.truncated === true };
  });
}

/** One file's text at a commit, or null when the path does not exist there. Non-UTF-8 content is MALFORMED. */
export async function getGitHubFileAt(fetchImpl: GitHubFetch, token: string, owner: string, name: string, path: string, sha: string): Promise<GitHubResult<string | null>> {
  const result = await call(fetchImpl, 'GET', `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contents/${ENC(path)}?ref=${sha}`, `token ${token}`, (b) => {
    const o = obj(b);
    if (!o || o.type !== 'file' || o.encoding !== 'base64' || typeof o.content !== 'string') return null;
    const text = Buffer.from(o.content, 'base64').toString('utf8');
    return text.includes('�') ? null : text;
  });
  if (!result.ok && result.failure === 'NOT_FOUND') return { ok: true, value: null };
  return result;
}

export interface GitHubDraftPullRequest {
  readonly owner: string;
  readonly name: string;
  readonly baseBranch: string;
  readonly baseSha: string;
  readonly baseTreeSha: string;
  readonly branch: string;
  readonly title: string;
  readonly body: string;
  readonly commitMessage: string;
  /** Full new content per path. */
  readonly files: ReadonlyMap<string, string>;
}

/**
 * One commit on a NEW branch whose parent is exactly the approved base commit, then a DRAFT pull request into the
 * base branch. Creating the ref fails if the branch already exists (CONFLICT): Loop never moves an existing branch.
 */
export async function openGitHubDraftPullRequest(fetchImpl: GitHubFetch, token: string, pr: GitHubDraftPullRequest): Promise<GitHubResult<{ readonly number: number; readonly url: string; readonly commitSha: string }>> {
  const repo = `/repos/${encodeURIComponent(pr.owner)}/${encodeURIComponent(pr.name)}`;
  const auth = `token ${token}`;
  const tree = await call(fetchImpl, 'POST', `${repo}/git/trees`, auth, (b) => { const o = obj(b); return o && typeof o.sha === 'string' ? o.sha : null; }, {
    base_tree: pr.baseTreeSha,
    tree: [...pr.files].map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })),
  });
  if (!tree.ok) return tree;
  const commit = await call(fetchImpl, 'POST', `${repo}/git/commits`, auth, (b) => { const o = obj(b); return o && typeof o.sha === 'string' && SHA.test(o.sha) ? o.sha : null; }, {
    message: pr.commitMessage,
    tree: tree.value,
    parents: [pr.baseSha],
  });
  if (!commit.ok) return commit;
  const ref = await call(fetchImpl, 'POST', `${repo}/git/refs`, auth, (b) => (obj(b) ? true : null), { ref: `refs/heads/${pr.branch}`, sha: commit.value });
  if (!ref.ok) return ref;
  const pull = await call(fetchImpl, 'POST', `${repo}/pulls`, auth, (b) => {
    const o = obj(b);
    return o && typeof o.number === 'number' && typeof o.html_url === 'string' && o.html_url.startsWith('https://github.com/') ? { number: o.number, url: o.html_url } : null;
  }, { title: pr.title, head: pr.branch, base: pr.baseBranch, body: pr.body, draft: true, maintainer_can_modify: false });
  if (!pull.ok) return pull;
  return { ok: true, value: { ...pull.value, commitSha: commit.value } };
}
