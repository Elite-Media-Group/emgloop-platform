// The Search Console connection on the web tier: the routes guard themselves, take the organization, person and
// session from the signed session only, never build anything from the request Host, share GA4's build-stamped
// origin, and the copy covers every outcome. The Owned Media page shows the connection and binding checks.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { GOOGLE_SEARCH_CONSOLE_CALLBACK_PATH, GOOGLE_SEARCH_CONSOLE_OUTCOMES } from '@emgloop/shared';
import { GSC_FAILURE_MESSAGES, GSC_OUTCOME_MESSAGES, searchConsoleBindingText } from '../src/app/app/admin/owned-media/owned-media-copy';

const SRC = resolve(__dirname, '..', 'src');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
const API = 'app/api/integrations/google-search-console';

describe('the Search Console routes', () => {
  it('the callback is the one documented path and reads only state, code and error', () => {
    assert.equal(GOOGLE_SEARCH_CONSOLE_CALLBACK_PATH, `/${API.replace(/^app\//, '')}/callback`);
    const callback = code(read(`${API}/callback/route.ts`));
    assert.match(callback, /getSessionBinding\(\)/);
    assert.deepEqual([...callback.matchAll(/searchParams\.get\('([a-z_]+)'\)/g)].map((m) => m[1]).sort(), ['code', 'error', 'state']);
  });

  it('connect and disconnect are POST-only, session-bound and checked against the trusted origin', () => {
    for (const route of ['connect', 'disconnect']) {
      const src = code(read(`${API}/${route}/route.ts`));
      assert.match(src, /export async function POST/);
      assert.doesNotMatch(src, /export async function GET/);
      assert.match(src, /getSessionBinding\(\)/);
      assert.match(src, /sameTrustedSearchConsoleOrigin\(request, env\)/);
      assert.match(src, /organizationId: bound\.session\.organizationId/);
      assert.doesNotMatch(src, /formData\(\)\)\.get\('(org|organization)/i);
    }
    assert.match(code(read(`${API}/connect/route.ts`)), /authorizeDatabaseWrite/);
  });

  it('nothing reads the request Host, and the origin is GA4’s build stamp; nothing revokes at Google', () => {
    const files = [`${API}/connect/route.ts`, `${API}/callback/route.ts`, `${API}/disconnect/route.ts`, 'google-search-console/google-search-console-runtime.ts'];
    for (const f of files) {
      const src = code(read(f));
      assert.doesNotMatch(src, /headers\.get\('(host|x-forwarded-host|x-forwarded-proto)'\)/i, f);
      assert.doesNotMatch(src, /new URL\(request\.url\)\.(origin|host)/, f);
      assert.doesNotMatch(src, /revoke/i, f);
    }
    const runtime = code(read('google-search-console/google-search-console-runtime.ts'));
    assert.match(runtime, /import 'server-only'/);
    assert.match(runtime, /readGoogleSearchConsoleEnvironment\(process\.env, GOOGLE_ANALYTICS_DEPLOY_METADATA\)/);
    assert.match(runtime, /googleSearchConsoleKeys\(/, 'derived keys, never the GA4 key directly');
  });
});

describe('Owned Media', () => {
  it('the page reads Search Console only after its guards, and the review runtime passes the evidence reader', () => {
    const page = code(read('app/app/admin/owned-media/page.tsx'));
    const perm = page.indexOf("requirePermission('integrations', 'view')");
    assert.ok(perm > 0 && page.indexOf('gsc.status(') > perm && page.indexOf('gsc.bindings(') > page.indexOf('gsc.status('));
    assert.match(page, /\/api\/integrations\/google-search-console\/connect/);
    assert.doesNotMatch(page, /'use client'/);
    assert.match(code(read('owned-media/owned-media-runtime.ts')), /searchConsoleEvidence: gsc \? \(principal, propertyKey\) => gsc\.evidence\(principal, propertyKey\) : null/);
  });

  it('has words for every outcome, failure and binding state', () => {
    for (const o of GOOGLE_SEARCH_CONSOLE_OUTCOMES) assert.ok(GSC_OUTCOME_MESSAGES[o].title, o);
    assert.ok(Object.values(GSC_FAILURE_MESSAGES).every((m) => typeof m === 'string' && m.length > 0));
    for (const s of ['VERIFIED', 'NOT_BOUND', 'BINDING_INVALID', 'SITE_NOT_IN_ACCOUNT', 'SITE_PERMISSION_UNVERIFIED', 'SITES_TRUNCATED'] as const) assert.ok(searchConsoleBindingText(s, null));
  });
});
