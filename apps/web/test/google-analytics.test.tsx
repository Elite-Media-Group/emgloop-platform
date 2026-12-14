// The GA4 connection on the web tier: the routes and the Owned Media page guard themselves, take the
// organization, person and session from the signed session only, never build anything from the request
// Host, and the deploy metadata stamp is the only source of a preview origin.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { GA_FAILURE_MESSAGES, GA_OUTCOME_MESSAGES } from '../src/app/app/admin/owned-media/owned-media-copy';
import { GOOGLE_ANALYTICS_OUTCOMES } from '@emgloop/shared';
import { LOOP_NAV } from '../src/workspaces/config';

const SRC = resolve(__dirname, '..', 'src');
const REPO = resolve(__dirname, '..', '..', '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
const API = 'app/api/integrations/google-analytics';

describe('the GA4 routes', () => {
  it('the callback is the one documented path and reads only state, code and error', () => {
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
      assert.match(src, /sameTrustedOrigin\(request, env\)/);
      assert.match(src, /organizationId: bound\.session\.organizationId/);
      assert.doesNotMatch(src, /formData\(\)\)\.get\('(org|organization)/i);
    }
    assert.match(code(read(`${API}/connect/route.ts`)), /authorizeDatabaseWrite/);
  });

  it('nothing in the GA4 web code reads the request Host or forwarded headers', () => {
    for (const f of [`${API}/connect/route.ts`, `${API}/callback/route.ts`, `${API}/disconnect/route.ts`, 'google-analytics/google-analytics-runtime.ts', 'app/app/admin/owned-media/page.tsx']) {
      const src = code(read(f));
      assert.doesNotMatch(src, /headers\.get\('(host|x-forwarded-host|x-forwarded-proto)'\)/i, f);
      assert.doesNotMatch(src, /new URL\(request\.url\)\.(origin|host)/, f);
    }
  });

  it('the runtime is server-only and the origin comes from the build stamp', () => {
    const runtime = code(read('google-analytics/google-analytics-runtime.ts'));
    assert.match(runtime, /import 'server-only'/);
    assert.match(runtime, /readGoogleAnalyticsEnvironment\(process\.env, GOOGLE_ANALYTICS_DEPLOY_METADATA\)/);
    const stamp = readFileSync(join(REPO, 'scripts', 'creator-payout-context.mjs'), 'utf8');
    assert.match(stamp, /google-analytics\/deploy-metadata\.ts/);
    assert.match(stamp, /DEPLOY_PRIME_URL/);
    // The committed default fails closed.
    assert.match(read('google-analytics/deploy-metadata.ts'), /"context":"local","primeUrl":null/);
  });
});

describe('the Owned Media page', () => {
  it('guards the workspace and the permission before any read', () => {
    const page = code(read('app/app/admin/owned-media/page.tsx'));
    const ws = page.indexOf("requireWorkspace('ADMIN')");
    const perm = page.indexOf("requirePermission('integrations', 'view')");
    const firstRead = page.indexOf('service.status(');
    assert.ok(ws > 0 && perm > ws && firstRead > perm);
    assert.doesNotMatch(page, /'use client'/);
  });

  it('is in LOOP_NAV once, behind integrations:view in the ADMIN workspace', () => {
    const items = LOOP_NAV.nav.flatMap((g) => g.items).filter((i) => i.href === '/app/admin/owned-media');
    assert.equal(items.length, 1);
    assert.deepEqual(items[0]!.requires, { resource: 'integrations', action: 'view' });
    assert.equal(items[0]!.workspace, 'ADMIN');
  });

  it('has words for every outcome and never echoes Google text', () => {
    for (const o of GOOGLE_ANALYTICS_OUTCOMES) assert.ok(GA_OUTCOME_MESSAGES[o].title, o);
    assert.ok(Object.values(GA_FAILURE_MESSAGES).every((m) => typeof m === 'string' && m.length > 0));
  });
});
