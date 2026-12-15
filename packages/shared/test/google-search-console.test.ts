// The Search Console connection's pure contract, and what the Owned Media review may claim from it.
// NO VALUE HERE IS A REAL CREDENTIAL.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import {
  GOOGLE_ANALYTICS_ENVIRONMENT,
  GOOGLE_ANALYTICS_SCOPE,
  GOOGLE_ENVIRONMENT,
  GOOGLE_SEARCH_CONSOLE_CALLBACK_PATH,
  GOOGLE_SEARCH_CONSOLE_CONNECTION,
  GOOGLE_SEARCH_CONSOLE_SCOPE,
  OWNED_MEDIA_REVIEW_SCHEMA_ID,
  WEBSITE_SOURCE_CONNECTIONS,
  minimizeSearchQuery,
  ownedMediaSearchFigures,
  parseGoogleSearchConsoleGrantedScope,
  parseOwnedMediaReview,
  parseSearchConsoleSiteUrl,
  readGoogleSearchConsoleEnvironment,
  resolveGoogleAnalyticsOrigin,
  resolveGoogleSearchConsoleOrigin,
  searchConsolePageWithinSite,
  searchConsolePermissionReadable,
  searchConsoleWindowDates,
  validateOwnedMediaReview,
  type GoogleAnalyticsDeployMetadata,
} from '../src';

const NEW_ALIAS = 'https://agent-000000000000000000000002--emgloop2.netlify.app';
const OLD_ALIAS = 'https://agent-000000000000000000000001--emgloop2.netlify.app';
const preview = (over: Partial<GoogleAnalyticsDeployMetadata> = {}): GoogleAnalyticsDeployMetadata => ({ context: 'deploy-preview', primeUrl: NEW_ALIAS, deployId: 'd1', branch: 'agent-000000000000000000000002', siteName: 'emgloop2', ...over });
const production: GoogleAnalyticsDeployMetadata = { context: 'production', primeUrl: 'https://main--emgloop2.netlify.app', deployId: null, branch: 'main', siteName: 'emgloop2' };

describe('the Search Console callback', () => {
  it('production is exactly the canonical callback, whatever override is set', () => {
    for (const override of [undefined, OLD_ALIAS, 'https://evil.example']) {
      const r = resolveGoogleSearchConsoleOrigin(production, override);
      assert.ok(r.ok);
      assert.equal(r.redirectUri, 'https://app.emgloop.com/api/integrations/google-search-console/callback');
      assert.equal(r.basis, 'PRODUCTION_CANONICAL');
    }
  });

  it('a trusted preview uses its own stamped alias; a stale override is ignored; no alias fails closed', () => {
    const r = resolveGoogleSearchConsoleOrigin(preview(), OLD_ALIAS);
    assert.ok(r.ok);
    assert.equal(r.redirectUri, `${NEW_ALIAS}${GOOGLE_SEARCH_CONSOLE_CALLBACK_PATH}`);
    assert.equal(r.override, 'IGNORED_STALE');
    assert.equal(resolveGoogleSearchConsoleOrigin(preview({ primeUrl: 'https://evil.example' }), undefined).ok, false);
    assert.equal(resolveGoogleSearchConsoleOrigin({ ...production, context: 'branch-deploy' }, NEW_ALIAS).ok, false);
  });

  it('shares GA4’s origin rule exactly and leaves GA4’s path unchanged', () => {
    for (const m of [production, preview()]) {
      const ga = resolveGoogleAnalyticsOrigin(m, undefined);
      const gsc = resolveGoogleSearchConsoleOrigin(m, undefined);
      assert.ok(ga.ok && gsc.ok);
      assert.equal(ga.origin, gsc.origin);
      assert.match(ga.redirectUri, /\/api\/integrations\/google-analytics\/callback$/);
    }
  });
});

describe('configuration and scope', () => {
  const key = randomBytes(32).toString('base64');
  const env = { [GOOGLE_ENVIRONMENT.clientId]: '123456789012-abcdef.apps.googleusercontent.com', [GOOGLE_ENVIRONMENT.clientSecret]: 'GOCSPX-fake-secret', [GOOGLE_ANALYTICS_ENVIRONMENT.tokenKey]: key };

  it('needs only the shared client and the GA4 key material; names missing settings, never values', () => {
    const ok = readGoogleSearchConsoleEnvironment(env, production);
    assert.equal(ok.state, 'CONFIGURED');
    const missing = readGoogleSearchConsoleEnvironment({ ...env, [GOOGLE_ANALYTICS_ENVIRONMENT.tokenKey]: '' }, production);
    assert.ok(missing.state === 'NOT_CONFIGURED' && missing.problems.includes(GOOGLE_ANALYTICS_ENVIRONMENT.tokenKey));
    const bad = readGoogleSearchConsoleEnvironment({ ...env, [GOOGLE_ENVIRONMENT.clientId]: 'nope' }, production);
    assert.ok(bad.state === 'INVALID' && !JSON.stringify(bad).includes('GOCSPX'));
  });

  it('stores a grant only of exactly webmasters.readonly', () => {
    assert.deepEqual(parseGoogleSearchConsoleGrantedScope(GOOGLE_SEARCH_CONSOLE_SCOPE), { ok: true });
    assert.deepEqual(parseGoogleSearchConsoleGrantedScope(`${GOOGLE_SEARCH_CONSOLE_SCOPE} ${GOOGLE_ANALYTICS_SCOPE}`), { ok: false, reason: 'EXTRA_SCOPES' });
    assert.deepEqual(parseGoogleSearchConsoleGrantedScope('https://www.googleapis.com/auth/webmasters'), { ok: false, reason: 'GSC_SCOPE_NOT_GRANTED' });
    assert.deepEqual(parseGoogleSearchConsoleGrantedScope(''), { ok: false, reason: 'MISSING' });
  });

  it('lives in the provider_connections row website evidence already declares, separate from GA4', () => {
    assert.equal(GOOGLE_SEARCH_CONSOLE_CONNECTION.provider, WEBSITE_SOURCE_CONNECTIONS.GOOGLE_SEARCH_CONSOLE!.provider);
    assert.notEqual(GOOGLE_SEARCH_CONSOLE_CONNECTION.provider, WEBSITE_SOURCE_CONNECTIONS.GOOGLE_ANALYTICS!.provider);
  });
});

describe('sites', () => {
  it('accepts sc-domain and URL-prefix sites exactly as written, nothing else', () => {
    assert.deepEqual(parseSearchConsoleSiteUrl('sc-domain:consumersupporthelp.com'), { kind: 'DOMAIN', siteUrl: 'sc-domain:consumersupporthelp.com', domain: 'consumersupporthelp.com' });
    assert.deepEqual(parseSearchConsoleSiteUrl('https://www.consumersupporthelp.com/'), { kind: 'URL_PREFIX', siteUrl: 'https://www.consumersupporthelp.com/', host: 'www.consumersupporthelp.com' });
    for (const bad of ['consumersupporthelp.com', 'sc-domain:', 'sc-domain:Consumer.com', 'https://x.com', 'https://x.com/?a=1', 'https://u:p@x.com/', 'ftp://x.com/', ' sc-domain:x.com', 'https://X.com/', 'https://x.com:8443/']) {
      assert.equal(parseSearchConsoleSiteUrl(bad), null, bad);
    }
  });

  it('keeps only pages inside the site', () => {
    const domain = parseSearchConsoleSiteUrl('sc-domain:consumersupporthelp.com')!;
    const prefix = parseSearchConsoleSiteUrl('https://www.consumersupporthelp.com/help/')!;
    assert.ok(searchConsolePageWithinSite('https://consumersupporthelp.com/a', domain));
    assert.ok(searchConsolePageWithinSite('http://m.consumersupporthelp.com/a', domain));
    assert.ok(!searchConsolePageWithinSite('https://notconsumersupporthelp.com/a', domain));
    assert.ok(!searchConsolePageWithinSite('https://evil.example/consumersupporthelp.com', domain));
    assert.ok(searchConsolePageWithinSite('https://www.consumersupporthelp.com/help/faq', prefix));
    assert.ok(!searchConsolePageWithinSite('https://www.consumersupporthelp.com/other', prefix));
  });

  it('an unverified user cannot read', () => {
    assert.ok(searchConsolePermissionReadable('siteRestrictedUser'));
    assert.ok(!searchConsolePermissionReadable('siteUnverifiedUser'));
    assert.ok(!searchConsolePermissionReadable('owner'));
  });
});

describe('windows and minimization', () => {
  it('windows end three days before today in Pacific Time, whole days, non-overlapping', () => {
    // 2026-12-15T05:00Z is still 2026-12-14 in Los Angeles.
    const now = new Date('2026-12-15T05:00:00Z');
    assert.deepEqual(searchConsoleWindowDates(now, '28d'), { startDate: '2026-11-14', endDate: '2026-12-11' });
    assert.deepEqual(searchConsoleWindowDates(now, '28d', 1), { startDate: '2026-10-17', endDate: '2026-11-13' });
    assert.deepEqual(searchConsoleWindowDates(now, '7d'), { startDate: '2026-12-05', endDate: '2026-12-11' });
  });

  it('drops queries that could identify a person', () => {
    assert.equal(minimizeSearchQuery('  how to   contact  support '), 'how to contact support');
    for (const q of ['jane@example.com', 'call 555-123-4567', '(212) 555 0100 refund', 'order 12345678', 'https://example.com/x', 'www.example.com', '123456', 'x'.repeat(101), '   ', 42]) {
      assert.equal(minimizeSearchQuery(q), null, String(q));
    }
    assert.equal(minimizeSearchQuery('2025 tax deadline'), '2025 tax deadline');
  });
});

describe('what a review may claim from Search Console', () => {
  const FILE = 'file:src/app/layout.tsx';
  const TOTALS = 'search:gsc:sc-domain:consumersupporthelp.com:totals:28d:2026-11-15..2026-12-12';
  const QUERIES = 'search:gsc:sc-domain:consumersupporthelp.com:queries:2026-11-15..2026-12-12';
  const row = { clicks: 120, impressions: 4800, ctr: 0.025, position: 7.4321 };
  const supplied = new Set([FILE, TOTALS, QUERIES, 'repo:tree@abc']);
  const evidence = { figures: new Map([[TOTALS, new Set(ownedMediaSearchFigures(row))], [QUERIES, new Set<number>()]]), dates: new Set<string>() };
  const check = (findings: unknown[], summary = 'Review of the site.', refs = supplied) => {
    const parsed = parseOwnedMediaReview({ schemaId: OWNED_MEDIA_REVIEW_SCHEMA_ID, summary, findings, recommendations: [], limitations: [] });
    assert.ok(parsed);
    return validateOwnedMediaReview(parsed, refs, evidence);
  };
  const f = (area: string, detail: string, evidenceRefs: string[]) => [{ id: 'f1', area, severity: 'MEDIUM', title: 'Search', detail, evidenceRefs }];

  it('accepts Google Search claims cited to Search Console with reported figures', () => {
    assert.deepEqual(check(f('SEO', 'Google Search shows 4,800 impressions and 120 clicks, a CTR of 2.5% at average position 7.4.', [TOTALS, FILE])), []);
    assert.deepEqual(check(f('SEO', 'The page ranks with a CTR of 2.5%.', [TOTALS])), []);
  });

  it('refuses search claims without a search ref, and invented search figures', () => {
    assert.ok(check(f('SEO', 'Impressions are low.', [FILE])).includes('CAUSAL_OVERREACH'));
    assert.ok(check(f('SEO', 'Google Search shows 9,000 impressions.', [TOTALS])).includes('FIGURE_NOT_SUPPORTED'));
    assert.ok(check(f('SEO', 'Average position 3.1 on Google.', [TOTALS])).includes('FIGURE_NOT_SUPPORTED'));
    const grounded = f('TECHNICAL', 'layout.tsx exports no description.', [FILE]);
    assert.ok(check(grounded, 'Search impressions fell.', new Set([FILE])).includes('CAUSAL_OVERREACH'));
    assert.ok(check(grounded, 'Google Search earned 100 clicks.').includes('FIGURE_NOT_SUPPORTED'));
    assert.deepEqual(check(grounded, 'Google Search earned 120 clicks.'), []);
  });

  it('never accepts answer-engine visibility, even with Search Console evidence', () => {
    assert.ok(check(f('SEO', 'The site is cited by ChatGPT for support queries.', [TOTALS, FILE])).includes('CAUSAL_OVERREACH'));
    assert.ok(check(f('AEO', 'Pages appear in AI Overviews.', [TOTALS, FILE])).includes('CAUSAL_OVERREACH'));
    assert.ok(check(f('TECHNICAL', 'layout.tsx exports no description.', [FILE]), 'Strong answer engine visibility.').includes('CAUSAL_OVERREACH'));
  });

  it('an AEO item must rest on the site’s source, not on search data alone', () => {
    assert.ok(check(f('AEO', 'People ask how-to questions; add FAQ answers.', [QUERIES])).includes('CAUSAL_OVERREACH'));
    assert.deepEqual(check(f('AEO', 'People ask how-to questions and layout.tsx has no FAQ structured data.', [QUERIES, FILE])), []);
  });
});
