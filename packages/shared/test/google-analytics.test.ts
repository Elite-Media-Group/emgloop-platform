// The GA4 connection's pure contract: the callback origin rule, the configuration reader and the scope gate.
// NO VALUE HERE IS A REAL CREDENTIAL.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import {
  GOOGLE_ANALYTICS_CALLBACK_PATH,
  GOOGLE_ANALYTICS_ENVIRONMENT,
  GOOGLE_ANALYTICS_SCOPE,
  GOOGLE_ENVIRONMENT,
  netlifyBranchAlias,
  netlifyPreviewOrigin,
  parseGoogleAnalyticsGrantedScope,
  parseGoogleAnalyticsPropertyName,
  parseGoogleAnalyticsWindow,
  parseGoogleGrantedScopes,
  readGoogleAnalyticsEnvironment,
  resolveGoogleAnalyticsOrigin,
  type GoogleAnalyticsDeployMetadata,
} from '../src';

const NEW_ALIAS = 'https://agent-6b203bcd79ce4ca39b943f6b--emgloop2.netlify.app';
const OLD_ALIAS = 'https://agent-6b201ec138ca65db1d6d4ba7--emgloop2.netlify.app';
const preview = (over: Partial<GoogleAnalyticsDeployMetadata> = {}): GoogleAnalyticsDeployMetadata => ({
  context: 'deploy-preview',
  primeUrl: NEW_ALIAS,
  deployId: '6b203bcd79ce4ca39b943f6c',
  branch: 'agent-6b203bcd79ce4ca39b943f6b',
  siteName: 'emgloop2',
  ...over,
});
const production: GoogleAnalyticsDeployMetadata = { context: 'production', primeUrl: 'https://main--emgloop2.netlify.app', deployId: null, branch: 'main', siteName: 'emgloop2' };

describe('the GA4 callback origin', () => {
  it('production always uses the canonical origin and ignores any override', () => {
    for (const override of [undefined, '', OLD_ALIAS, 'https://evil.example', NEW_ALIAS]) {
      const r = resolveGoogleAnalyticsOrigin(production, override);
      assert.ok(r.ok);
      if (!r.ok) continue;
      assert.equal(r.redirectUri, 'https://app.emgloop.com/api/integrations/google-analytics/callback');
      assert.equal(r.basis, 'PRODUCTION_CANONICAL');
      assert.equal(r.override, override ? 'IGNORED_IN_PRODUCTION' : 'NONE');
    }
  });

  it('a deploy preview uses the trusted Netlify alias, and ignores a stale override for an old alias', () => {
    const stale = resolveGoogleAnalyticsOrigin(preview(), OLD_ALIAS);
    assert.ok(stale.ok);
    if (stale.ok) {
      assert.equal(stale.redirectUri, `${NEW_ALIAS}${GOOGLE_ANALYTICS_CALLBACK_PATH}`);
      assert.equal(stale.basis, 'PREVIEW_DEPLOY_METADATA');
      assert.equal(stale.override, 'IGNORED_STALE');
    }
    const matching = resolveGoogleAnalyticsOrigin(preview(), `${NEW_ALIAS}/`);
    assert.ok(matching.ok && matching.override === 'NONE');
    const foreign = resolveGoogleAnalyticsOrigin(preview(), 'https://evil.example');
    assert.ok(foreign.ok && foreign.origin === NEW_ALIAS && foreign.override === 'IGNORED_INVALID');
  });

  it('without trusted preview metadata, fails closed and names the exact branch-scoped setting', () => {
    const r = resolveGoogleAnalyticsOrigin(preview({ primeUrl: null }), OLD_ALIAS);
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.override, 'IGNORED_STALE');
    assert.deepEqual(r.requiredSetting, {
      key: GOOGLE_ANALYTICS_ENVIRONMENT.redirectOrigin,
      context: 'deploy-preview',
      branch: 'agent-6b203bcd79ce4ca39b943f6b',
      value: NEW_ALIAS,
    });
    // ...and a branch-scoped override that names exactly this branch's alias is then accepted.
    const scoped = resolveGoogleAnalyticsOrigin(preview({ primeUrl: null }), NEW_ALIAS);
    assert.ok(scoped.ok && scoped.basis === 'PREVIEW_OVERRIDE_MATCHING_BRANCH');
  });

  it('never trusts a prime URL outside this site, and refuses other contexts', () => {
    for (const primeUrl of ['https://agent-x--othersite.netlify.app', 'http://agent-x--emgloop2.netlify.app', 'https://emgloop2.netlify.app', 'https://a--emgloop2.netlify.app/path', 'https://a--emgloop2.netlify.app.evil.com']) {
      assert.equal(netlifyPreviewOrigin(primeUrl, 'emgloop2'), null, primeUrl);
      assert.equal(resolveGoogleAnalyticsOrigin(preview({ primeUrl, branch: null }), undefined).ok, false, primeUrl);
    }
    assert.equal(resolveGoogleAnalyticsOrigin(preview({ context: 'branch-deploy' }), NEW_ALIAS).ok, false);
    assert.equal(resolveGoogleAnalyticsOrigin(preview({ context: 'local' }), NEW_ALIAS).ok, false);
    const local = resolveGoogleAnalyticsOrigin(preview({ context: 'local' }), 'http://localhost:3000');
    assert.ok(local.ok && local.redirectUri === 'http://localhost:3000/api/integrations/google-analytics/callback');
    assert.equal(netlifyBranchAlias('feat/GA4 Owned_Media'), 'feat-ga4-owned-media');
  });
});

describe('the GA4 configuration', () => {
  const KEY = randomBytes(32).toString('base64');
  const full = (over: Record<string, string | undefined> = {}) => ({
    [GOOGLE_ENVIRONMENT.clientId]: '123456789012-abcdef.apps.googleusercontent.com',
    [GOOGLE_ENVIRONMENT.clientSecret]: 'GOCSPX-not-a-real-secret',
    [GOOGLE_ANALYTICS_ENVIRONMENT.tokenKey]: KEY,
    [GOOGLE_ANALYTICS_ENVIRONMENT.accountId]: '394139105',
    ...over,
  });

  it('reuses the Workspace client by reference and has its own key and account', () => {
    assert.deepEqual({ ...GOOGLE_ANALYTICS_ENVIRONMENT }, {
      tokenKey: 'LOOP_GOOGLE_ANALYTICS_TOKEN_KEY',
      accountId: 'GOOGLE_ANALYTICS_ACCOUNT_ID',
      redirectOrigin: 'GOOGLE_ANALYTICS_OAUTH_REDIRECT_ORIGIN',
    });
    const env = readGoogleAnalyticsEnvironment(full(), production);
    assert.equal(env.state, 'CONFIGURED');
    if (env.state === 'CONFIGURED') assert.equal(env.accountId, '394139105');
  });

  it('names (never shows) what is missing or invalid, and an empty key is NOT_CONFIGURED', () => {
    const empty = readGoogleAnalyticsEnvironment(full({ [GOOGLE_ANALYTICS_ENVIRONMENT.tokenKey]: '' }), production);
    assert.deepEqual([empty.state, (empty as { problems: string[] }).problems], ['NOT_CONFIGURED', ['LOOP_GOOGLE_ANALYTICS_TOKEN_KEY']]);
    const bad = readGoogleAnalyticsEnvironment(full({ [GOOGLE_ANALYTICS_ENVIRONMENT.tokenKey]: randomBytes(31).toString('base64'), [GOOGLE_ANALYTICS_ENVIRONMENT.accountId]: 'accounts/1' }), production);
    assert.deepEqual([bad.state, (bad as { problems: string[] }).problems], ['INVALID', ['LOOP_GOOGLE_ANALYTICS_TOKEN_KEY', 'GOOGLE_ANALYTICS_ACCOUNT_ID']]);
    assert.doesNotMatch(JSON.stringify(bad), /GOCSPX/);
  });
});

describe('scopes', () => {
  it('a GA4 grant must be exactly analytics.readonly', () => {
    assert.deepEqual(parseGoogleAnalyticsGrantedScope(GOOGLE_ANALYTICS_SCOPE), { ok: true });
    assert.deepEqual(parseGoogleAnalyticsGrantedScope(`${GOOGLE_ANALYTICS_SCOPE} openid email`), { ok: false, reason: 'EXTRA_SCOPES' });
    assert.deepEqual(parseGoogleAnalyticsGrantedScope(`${GOOGLE_ANALYTICS_SCOPE} https://www.googleapis.com/auth/gmail.readonly`), { ok: false, reason: 'EXTRA_SCOPES' });
    assert.deepEqual(parseGoogleAnalyticsGrantedScope('https://www.googleapis.com/auth/analytics'), { ok: false, reason: 'GA_SCOPE_NOT_GRANTED' });
    assert.deepEqual(parseGoogleAnalyticsGrantedScope(''), { ok: false, reason: 'MISSING' });
  });

  it('Workspace incremental auth that reports the GA scope is accepted, without storing or using it', () => {
    const r = parseGoogleGrantedScopes(`openid email https://www.googleapis.com/auth/calendar.events.readonly ${GOOGLE_ANALYTICS_SCOPE}`);
    assert.ok(r.ok);
    if (r.ok) {
      assert.ok(!r.capabilityScopes.includes(GOOGLE_ANALYTICS_SCOPE));
      assert.ok(r.capabilities.every((c) => c !== ('analytics' as never)));
    }
    // Anything else foreign is still refused whole.
    assert.deepEqual(parseGoogleGrantedScopes('openid https://www.googleapis.com/auth/analytics.edit'), { ok: false, reason: 'UNEXPECTED_SCOPE' });
  });

  it('parses windows and property names strictly', () => {
    assert.equal(parseGoogleAnalyticsWindow('7d'), '7d');
    assert.equal(parseGoogleAnalyticsWindow('365d'), '28d');
    assert.equal(parseGoogleAnalyticsPropertyName('properties/123'), 'properties/123');
    assert.equal(parseGoogleAnalyticsPropertyName('properties/123/../x'), null);
  });
});
