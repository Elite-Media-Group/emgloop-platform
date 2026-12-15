// Owned Media reviews on the web tier: pages guard the workspace and the permission before any read, actions take
// the organization only from the session, report readers get no GA4 property browser or raw metrics, GitHub
// credentials are read in one server-only module, and pull requests are production-only.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SRC = resolve(__dirname, '..', 'src');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');

describe('Owned Media reviews', () => {
  it('the property page guards the workspace and integrations:view before the first read', () => {
    const page = code(read('app/app/admin/owned-media/[key]/page.tsx'));
    const ws = page.indexOf("requireWorkspace('ADMIN')");
    const perm = page.indexOf("requirePermission('integrations', 'view')");
    const firstRead = page.indexOf('.detail(');
    assert.ok(ws > 0 && perm > ws && firstRead > perm);
    assert.doesNotMatch(page, /'use client'/);
  });

  it('the Owned Media page no longer browses GA4 properties or shows raw GA4 metrics', () => {
    const page = code(read('app/app/admin/owned-media/page.tsx'));
    assert.doesNotMatch(page, /service\.(properties|report)\(/);
    assert.doesNotMatch(page, /Sessions|Page views|SummaryStrip|View report/);
    assert.match(page, /service\.status\(/);
    assert.match(page, /ReviewList/);
  });

  it('every action resolves the session first and never reads an organization from the form', () => {
    const actions = code(read('owned-media/actions.ts'));
    assert.match(actions, /^'use server'/m);
    assert.match(actions, /requireWorkspace\('ADMIN'\)/);
    assert.doesNotMatch(actions, /get\('(org|organization|organizationId|orgId)'\)/i);
    assert.doesNotMatch(actions, /field\(form, '(org|organization|organizationId|orgId)'\)/i);
    for (const fn of ['verifyRepositoryAction', 'runReviewAction', 'createProposalAction', 'editProposalAction', 'approveProposalAction', 'openPullRequestAction']) {
      const body = actions.slice(actions.indexOf(`export async function ${fn}`));
      assert.match(body.slice(0, 200), /await principal\(\)/, fn);
    }
  });

  it('GitHub credentials are read only in the server-only runtime, and writes are production-only', () => {
    const runtime = code(read('owned-media/owned-media-runtime.ts'));
    assert.match(runtime, /import 'server-only'/);
    assert.match(runtime, /GOOGLE_ANALYTICS_DEPLOY_METADATA\.context === 'production'/);
    for (const f of ['owned-media/actions.ts', 'app/app/admin/owned-media/[key]/page.tsx', 'app/app/admin/owned-media/review-list.tsx', 'app/app/admin/owned-media/page.tsx']) {
      assert.doesNotMatch(read(f), /LOOP_GITHUB_APP_PRIVATE_KEY|process\.env/, f);
    }
  });
});
