// Owned Media website review contract and change rules. The defects these guard against: a review that claims SEO
// rankings or AEO visibility from GA4 alone, cites evidence that was never supplied, states an invented GA4 figure,
// reads or changes a secret, or an approval that survives an edit.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  AI_TASK_OWNED_MEDIA_REVIEW,
  OWNED_MEDIA_REVIEW_SCHEMA_ID,
  aiOutputContract,
  applyOwnedMediaEdits,
  ownedMediaChangeCanonical,
  ownedMediaChangeProblems,
  ownedMediaContentLooksSecret,
  parseOwnedMediaReview,
  selectOwnedMediaReviewFiles,
  validateOwnedMediaReview,
} from '../src';

const GA4 = 'ga4:123:28d:2026-11-16..2026-12-13';
const FILE = 'file:src/app/layout.tsx';
const SUPPLIED = new Set(['registry:web-property:consumersupporthelp', GA4, FILE, 'repo:tree@abc']);
const EVIDENCE = { figures: new Map([[GA4, new Set([4210, 3100, 9800])]]), dates: new Set<string>() };

function answer(over: { findings?: unknown[]; recommendations?: unknown[]; summary?: string } = {}) {
  return {
    schemaId: OWNED_MEDIA_REVIEW_SCHEMA_ID,
    summary: over.summary ?? 'The home layout has no meta description.',
    findings: over.findings ?? [{ id: 'f1', area: 'SEO', severity: 'MEDIUM', title: 'No meta description', detail: 'layout.tsx exports no description.', evidenceRefs: [FILE] }],
    recommendations: over.recommendations ?? [],
    limitations: [],
  };
}

function check(value: unknown) {
  const parsed = parseOwnedMediaReview(value);
  assert.ok(parsed, 'parses');
  return validateOwnedMediaReview(parsed, SUPPLIED, EVIDENCE);
}

test('the task is registered, read-only, tool-free and invoked only by Owner or Admin', () => {
  assert.equal(AI_TASK_OWNED_MEDIA_REVIEW.consequence, 'READ_ONLY');
  assert.deepEqual([...AI_TASK_OWNED_MEDIA_REVIEW.tools], []);
  assert.deepEqual([...AI_TASK_OWNED_MEDIA_REVIEW.invokerRoles], ['OWNER', 'ADMIN']);
  assert.equal(AI_TASK_OWNED_MEDIA_REVIEW.sensitivityCeiling, 'OPERATIONAL');
  assert.ok(aiOutputContract(AI_TASK_OWNED_MEDIA_REVIEW.outputSchemaId));
});

test('a grounded source finding is accepted', () => {
  assert.deepEqual(check(answer()), []);
});

test('an SEO finding resting on GA4 alone, or claiming rankings without search evidence, is refused', () => {
  assert.ok(check(answer({ findings: [{ id: 'f1', area: 'SEO', severity: 'HIGH', title: 'Traffic fell', detail: 'Sessions were 4210.', evidenceRefs: [GA4] }] })).includes('CAUSAL_OVERREACH'));
  assert.ok(check(answer({ findings: [{ id: 'f1', area: 'TECHNICAL', severity: 'HIGH', title: 'Rankings dropped', detail: 'The site ranks lower on Google.', evidenceRefs: [GA4, FILE] }] })).includes('CAUSAL_OVERREACH'));
  assert.ok(check(answer({ findings: [{ id: 'f1', area: 'AEO', severity: 'LOW', title: 'Not cited by ChatGPT', detail: 'The site is not cited by answer engines.', evidenceRefs: [FILE] }] })).includes('CAUSAL_OVERREACH'));
  assert.ok(check(answer({ summary: 'Search impressions fell.' })).includes('CAUSAL_OVERREACH'));
});

test('uncited, unsupplied and invented-figure answers are refused', () => {
  assert.ok(check(answer({ findings: [{ id: 'f1', area: 'CONTENT', severity: 'LOW', title: 't', detail: 'd', evidenceRefs: [] }] })).includes('UNCITED_CLAIM'));
  assert.ok(check(answer({ findings: [{ id: 'f1', area: 'CONTENT', severity: 'LOW', title: 't', detail: 'd', evidenceRefs: ['file:src/secret.ts'] }] })).includes('CITATION_NOT_SUPPLIED'));
  assert.ok(check(answer({ findings: [{ id: 'f1', area: 'TECHNICAL', severity: 'LOW', title: 't', detail: 'GA4 shows 5000 sessions over 28 days.', evidenceRefs: [GA4, FILE] }] })).includes('FIGURE_NOT_SUPPORTED'));
  assert.deepEqual(check(answer({ findings: [{ id: 'f1', area: 'TECHNICAL', severity: 'LOW', title: 't', detail: 'GA4 reported 4,210 sessions in the window.', evidenceRefs: [GA4, FILE] }] })), []);
});

test('edits must target a supplied file, a new safe path, never a secret or workflow', () => {
  const rec = (edits: unknown[]) => answer({ recommendations: [{ id: 'r1', area: 'SEO', title: 'Add description', rationale: 'Missing.', findingIds: ['f1'], evidenceRefs: [FILE], edits }] });
  assert.deepEqual(check(rec([{ path: 'src/app/layout.tsx', find: 'a', replace: 'b' }, { path: 'tests/seo.test.ts', find: '', replace: 'test' }])), []);
  assert.ok(check(rec([{ path: 'src/other.tsx', find: 'a', replace: 'b' }])).includes('ENTITY_NOT_SUPPLIED'));
  assert.ok(check(rec([{ path: '.env.production', find: '', replace: 'x' }])).includes('ENTITY_NOT_SUPPLIED'));
  assert.ok(check(rec([{ path: '.github/workflows/deploy.yml', find: '', replace: 'x' }])).includes('ENTITY_NOT_SUPPLIED'));
  assert.ok(check(rec([{ path: '../outside', find: '', replace: 'x' }])).includes('ENTITY_NOT_SUPPLIED'));
});

test('file selection reads SEO/AEO-relevant source and never a secret-like path', () => {
  const s = selectOwnedMediaReviewFiles([
    { path: '.env', size: 10 },
    { path: 'config/service-account.json', size: 10 },
    { path: 'certs/site.pem', size: 10 },
    { path: 'public/robots.txt', size: 10 },
    { path: 'src/app/layout.tsx', size: 10 },
    { path: 'node_modules/x/index.js', size: 10 },
    { path: 'public/hero.png', size: 10 },
    { path: 'src/app/page.tsx', size: 10 },
  ]);
  assert.deepEqual([...s.selected], ['public/robots.txt', 'src/app/layout.tsx', 'src/app/page.tsx']);
  assert.equal(s.excludedSecret, 3);
  assert.ok(ownedMediaContentLooksSecret('const k = "-----BEGIN RSA PRIVATE KEY-----"'));
  assert.ok(!ownedMediaContentLooksSecret('export const metadata = { title: "Help" }'));
});

test('edits apply exactly once at the base, and a change needs a test edit', () => {
  const base = new Map<string, string | null>([['src/layout.tsx', 'title: "A"'], ['tests/seo.test.ts', null]]);
  const ok = applyOwnedMediaEdits(base, [{ path: 'src/layout.tsx', find: 'title: "A"', replace: 'title: "B"' }, { path: 'tests/seo.test.ts', find: '', replace: 'it()' }]);
  assert.ok(ok.ok && ok.files.get('src/layout.tsx') === 'title: "B"' && ok.files.get('tests/seo.test.ts') === 'it()');
  const dup = applyOwnedMediaEdits(new Map([['a.html', 'x x']]), [{ path: 'a.html', find: 'x', replace: 'y' }]);
  assert.ok(!dup.ok && dup.problems[0]!.problem === 'FIND_NOT_UNIQUE');
  const exists = applyOwnedMediaEdits(new Map([['a.html', 'x']]), [{ path: 'a.html', find: '', replace: 'y' }]);
  assert.ok(!exists.ok && exists.problems[0]!.problem === 'FILE_EXISTS');
  assert.ok(ownedMediaChangeProblems({ title: 't', body: '', edits: [{ path: 'src/a.ts', find: 'a', replace: 'b' }] }).includes('NO_TEST_EDIT'));
  assert.deepEqual(ownedMediaChangeProblems({ title: 't', body: '', edits: [{ path: 'src/a.ts', find: 'a', replace: 'b' }, { path: 'src/a.test.ts', find: '', replace: 'c' }] }), []);
});

test('the approved canonical form changes with any edit, the repository or the base commit', () => {
  const c = { repository: 'Org/Site', repositoryId: '1', baseRef: 'main', baseSha: 'a'.repeat(40), title: 't', body: 'b', edits: [{ path: 'p', find: 'f', replace: 'r' }] };
  const base = ownedMediaChangeCanonical(c);
  assert.notEqual(ownedMediaChangeCanonical({ ...c, edits: [{ path: 'p', find: 'f', replace: 'r2' }] }), base);
  assert.notEqual(ownedMediaChangeCanonical({ ...c, baseSha: 'b'.repeat(40) }), base);
  assert.notEqual(ownedMediaChangeCanonical({ ...c, repositoryId: '2' }), base);
  assert.equal(ownedMediaChangeCanonical({ ...c, repository: 'org/site' }), base);
});
