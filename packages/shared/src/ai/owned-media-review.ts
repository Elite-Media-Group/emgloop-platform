// Owned Media website review: the AI answer contract, and the deterministic rules around it. PURE.
//
// WHAT THE REVIEW IS. One governed model call per request, over one registered website property: the
// property's registry facts, scoped aggregate GA4 evidence for that property's own bound GA4 property, Google
// Search Console Search Analytics for that property's own VERIFIED site binding (`search:` refs: totals per
// window, top pages and top queries), and a bounded, secret-filtered selection of the property's verified
// repository pinned to one commit. Repository content and search query text are UNTRUSTED input.
//
// WHAT THE ANSWER MAY SAY, CHECKED HERE -- an answer that breaks any rule is refused whole:
//   - every finding and recommendation cites at least one supplied source ref, and only supplied refs;
//   - a finding or recommendation about SEO or AEO never rests on GA4 alone: GA4 counts visits, it cannot show
//     a ranking, an impression, a citation or answer-engine visibility;
//   - Google Search language (rankings, positions, impressions, CTR, indexing) needs a cited `search:` ref --
//     Search Console data -- on that very item;
//   - ANSWER-ENGINE visibility (cited by / appears in ChatGPT, Perplexity, Gemini, AI Overviews, AI answers) is
//     never claimable: Search Console is Google Search, not answer-engine citation measurement, and no `aeo:`
//     source exists. An AEO item must rest on repository evidence (it may also cite search evidence);
//   - a number stated next to a GA4 metric word is one GA4 actually reported; a number next to clicks,
//     impressions, CTR or position is one Search Console actually reported (as supplied, or rounded as Loop lists);
//   - a proposed edit names a supplied file (or creates a new, non-secret path) and never touches a secret.
//
// WHAT IS NOT THE MODEL'S. Evidence gaps are computed by Loop, not the model. Edits are proposals: a person
// edits and approves them before anything is written anywhere (services/owned-media).

import type { AiOutputRejection, AiSupportedEvidence, AiTaskOutput } from './task';

export const OWNED_MEDIA_REVIEW_SCHEMA_ID = 'owned-media-review.v1';

export const OWNED_MEDIA_REVIEW_AREAS = ['SEO', 'AEO', 'TECHNICAL', 'CONTENT'] as const;
export type OwnedMediaReviewArea = (typeof OWNED_MEDIA_REVIEW_AREAS)[number];
export const OWNED_MEDIA_REVIEW_SEVERITIES = ['HIGH', 'MEDIUM', 'LOW'] as const;
export type OwnedMediaReviewSeverity = (typeof OWNED_MEDIA_REVIEW_SEVERITIES)[number];

export interface OwnedMediaEdit {
  /** Repository-relative path. */
  readonly path: string;
  /** Exact text to replace, occurring exactly once in the file at the pinned commit. Empty creates a new file. */
  readonly find: string;
  readonly replace: string;
}

export interface OwnedMediaFinding {
  readonly id: string;
  readonly area: OwnedMediaReviewArea;
  readonly severity: OwnedMediaReviewSeverity;
  readonly title: string;
  readonly detail: string;
  readonly evidenceRefs: readonly string[];
}

export interface OwnedMediaRecommendation {
  readonly id: string;
  readonly area: OwnedMediaReviewArea;
  readonly title: string;
  readonly rationale: string;
  readonly findingIds: readonly string[];
  readonly evidenceRefs: readonly string[];
  readonly edits: readonly OwnedMediaEdit[];
}

export interface OwnedMediaReviewAnswer {
  readonly summary: string;
  readonly findings: readonly OwnedMediaFinding[];
  readonly recommendations: readonly OwnedMediaRecommendation[];
  readonly limitations: readonly string[];
}

export const OWNED_MEDIA_REVIEW_LIMITS = Object.freeze({
  maxFindings: 12,
  maxRecommendations: 8,
  maxEditsPerRecommendation: 6,
  maxTextChars: 1500,
  maxTitleChars: 200,
  maxEditChars: 8000,
  maxLimitations: 8,
  maxRefsPerItem: 8,
});

/** Source-ref prefixes. A ref is `<prefix><rest>`; refs are minted by Loop, never by the model. */
export const OWNED_MEDIA_REF = Object.freeze({
  registry: 'registry:web-property:',
  ga4: 'ga4:',
  search: 'search:',
  /** Answer-engine citation measurement. Loop has no such source: no `aeo:` ref is ever minted. */
  aeo: 'aeo:',
  tree: 'repo:tree@',
  file: 'file:',
});

const text = { type: 'string' };
const refs = { type: 'array', items: text };
const area = { type: 'string', enum: [...OWNED_MEDIA_REVIEW_AREAS] };

/** Portable structured-output schema: no keywords a provider rejects; bounds are enforced in `parse`. */
export const OWNED_MEDIA_REVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['schemaId', 'summary', 'findings', 'recommendations', 'limitations'],
  properties: {
    schemaId: { type: 'string', enum: [OWNED_MEDIA_REVIEW_SCHEMA_ID] },
    summary: text,
    findings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'area', 'severity', 'title', 'detail', 'evidenceRefs'],
        properties: { id: text, area, severity: { type: 'string', enum: [...OWNED_MEDIA_REVIEW_SEVERITIES] }, title: text, detail: text, evidenceRefs: refs },
      },
    },
    recommendations: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'area', 'title', 'rationale', 'findingIds', 'evidenceRefs', 'edits'],
        properties: {
          id: text,
          area,
          title: text,
          rationale: text,
          findingIds: refs,
          evidenceRefs: refs,
          edits: {
            type: 'array',
            items: { type: 'object', additionalProperties: false, required: ['path', 'find', 'replace'], properties: { path: text, find: text, replace: text } },
          },
        },
      },
    },
    limitations: refs,
  },
} as const;

const ID = /^[A-Za-z0-9_.-]{1,40}$/;
const L = OWNED_MEDIA_REVIEW_LIMITS;

function str(v: unknown, max: number, allowEmpty = false): v is string {
  return typeof v === 'string' && (allowEmpty || v.trim() !== '') && v.length <= max;
}

function strings(v: unknown, max: number, maxEach: number): v is string[] {
  return Array.isArray(v) && v.length <= max && v.every((s) => str(s, maxEach));
}

/** Shape and bounds only. Null when the answer is not the answer that was asked for. */
export function parseOwnedMediaReview(value: unknown): AiTaskOutput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (v.schemaId !== OWNED_MEDIA_REVIEW_SCHEMA_ID || !str(v.summary, L.maxTextChars)) return null;
  if (!Array.isArray(v.findings) || v.findings.length > L.maxFindings) return null;
  if (!Array.isArray(v.recommendations) || v.recommendations.length > L.maxRecommendations) return null;
  if (!strings(v.limitations, L.maxLimitations, L.maxTextChars)) return null;
  const findings: OwnedMediaFinding[] = [];
  for (const item of v.findings) {
    if (!item || typeof item !== 'object') return null;
    const f = item as Record<string, unknown>;
    if (!str(f.id, 40) || !ID.test(f.id) || findings.some((x) => x.id === f.id)) return null;
    if (!(OWNED_MEDIA_REVIEW_AREAS as readonly unknown[]).includes(f.area) || !(OWNED_MEDIA_REVIEW_SEVERITIES as readonly unknown[]).includes(f.severity)) return null;
    if (!str(f.title, L.maxTitleChars) || !str(f.detail, L.maxTextChars) || !strings(f.evidenceRefs, L.maxRefsPerItem, 600)) return null;
    findings.push({ id: f.id, area: f.area as OwnedMediaReviewArea, severity: f.severity as OwnedMediaReviewSeverity, title: f.title, detail: f.detail, evidenceRefs: f.evidenceRefs });
  }
  const recommendations: OwnedMediaRecommendation[] = [];
  for (const item of v.recommendations) {
    if (!item || typeof item !== 'object') return null;
    const r = item as Record<string, unknown>;
    if (!str(r.id, 40) || !ID.test(r.id) || recommendations.some((x) => x.id === r.id)) return null;
    if (!(OWNED_MEDIA_REVIEW_AREAS as readonly unknown[]).includes(r.area)) return null;
    if (!str(r.title, L.maxTitleChars) || !str(r.rationale, L.maxTextChars)) return null;
    if (!strings(r.findingIds, L.maxFindings, 40) || !strings(r.evidenceRefs, L.maxRefsPerItem, 600)) return null;
    if (!Array.isArray(r.edits) || r.edits.length > L.maxEditsPerRecommendation) return null;
    const edits: OwnedMediaEdit[] = [];
    for (const e of r.edits) {
      if (!e || typeof e !== 'object') return null;
      const ed = e as Record<string, unknown>;
      if (!str(ed.path, 300) || !str(ed.find, L.maxEditChars, true) || !str(ed.replace, L.maxEditChars, true)) return null;
      edits.push({ path: ed.path, find: ed.find, replace: ed.replace });
    }
    recommendations.push({ id: r.id, area: r.area as OwnedMediaReviewArea, title: r.title, rationale: r.rationale, findingIds: r.findingIds, evidenceRefs: r.evidenceRefs, edits });
  }
  return {
    schemaId: OWNED_MEDIA_REVIEW_SCHEMA_ID,
    summary: v.summary,
    claims: [],
    limitations: v.limitations,
    ownedMediaReview: { summary: v.summary, findings, recommendations, limitations: v.limitations },
  };
}

/** Wording that asserts Google/Bing search ranking, impressions or indexing. Needs Search Console evidence. */
const SEARCH_VISIBILITY_CLAIM =
  /\b(rank(?:s|ed|ing|ings)?|search (?:position|positions|visibility)|average position|impressions?|click-?through rate|ctr|serp|indexed|indexation|appears? in (?:google|bing))\b/i;

/** Wording that asserts visibility in answer engines. No connected source can show it -- Search Console included. */
const ANSWER_ENGINE_CLAIM =
  /\b(cited by|citations? (?:in|by|from)|ai (?:visibility|overviews?|mode)|ai answers? (?:show|shows|cite|cites|include|includes|mention|mentions)|answer[- ]engine (?:visibility|citations?|rankings?)|(?:appears?|featured|mentioned|surfaced?) in (?:ai|chatgpt|perplexity|gemini|copilot|claude|answer engines?|ai overviews?))\b/i;

/** `<number> clicks|impressions`, `CTR of 3.4%`, `average position 8.2` (or the reverse). Each must be a reported Search Console figure. */
const SEARCH_NUMBER =
  /(\d[\d,]*(?:\.\d+)?)\s*%?\s*(?:total\s+)?(?:clicks|impressions|ctr|click-?through rate)\b|\b(?:clicks|impressions|ctr|click-?through rate|(?:average\s+)?position)\s*(?:of|:|=|were|was|at|is|around|about)?\s*(\d[\d,]*(?:\.\d+)?)/gi;

function searchNumbers(s: string): number[] {
  const out: number[] = [];
  for (const m of s.matchAll(SEARCH_NUMBER)) {
    const raw = (m[1] ?? m[2] ?? '').replace(/,/g, '');
    const n = Number(raw);
    if (raw !== '' && Number.isFinite(n)) out.push(n);
  }
  return out;
}

/** `<number> sessions|users|page views|visits` (or the reverse). Each such number must be a reported GA4 figure. */
const METRIC_NUMBER = /(\d[\d,]*(?:\.\d+)?)\s*(?:total\s+)?(?:sessions|users|page ?views|visits|visitors)\b|\b(?:sessions|users|page ?views|visits|visitors)\s*(?:of|:|=|were|was|at)?\s*(\d[\d,]*(?:\.\d+)?)/gi;

function metricNumbers(s: string): number[] {
  const out: number[] = [];
  for (const m of s.matchAll(METRIC_NUMBER)) {
    const raw = (m[1] ?? m[2] ?? '').replace(/,/g, '');
    const n = Number(raw);
    if (raw !== '' && Number.isFinite(n)) out.push(n);
  }
  return out;
}

/** Every rule the parsed answer breaks. Empty means Loop may store and show it. */
export function validateOwnedMediaReview(output: AiTaskOutput, suppliedRefs: ReadonlySet<string>, evidence: AiSupportedEvidence): AiOutputRejection[] {
  const review = output.ownedMediaReview;
  if (!review) return ['EMPTY_ANSWER'];
  if (review.findings.length === 0 && review.recommendations.length === 0) return ['EMPTY_ANSWER'];
  const out = new Set<AiOutputRejection>();
  const ga4Figures = new Set<number>();
  const searchFigures = new Set<number>();
  for (const [ref, figures] of evidence.figures) {
    if (ref.startsWith(OWNED_MEDIA_REF.ga4)) for (const f of figures) ga4Figures.add(f);
    if (ref.startsWith(OWNED_MEDIA_REF.search)) for (const f of figures) searchFigures.add(f);
  }
  const isRepo = (r: string) => r.startsWith(OWNED_MEDIA_REF.file) || r.startsWith(OWNED_MEDIA_REF.tree);
  const items: { area: OwnedMediaReviewArea; refs: readonly string[]; prose: string }[] = [
    ...review.findings.map((f) => ({ area: f.area, refs: f.evidenceRefs, prose: `${f.title} ${f.detail}` })),
    ...review.recommendations.map((r) => ({ area: r.area, refs: r.evidenceRefs, prose: `${r.title} ${r.rationale}` })),
  ];
  for (const item of items) {
    if (item.refs.length === 0) out.add('UNCITED_CLAIM');
    if (item.refs.some((r) => !suppliedRefs.has(r))) out.add('CITATION_NOT_SUPPLIED');
    const hasSearch = item.refs.some((r) => r.startsWith(OWNED_MEDIA_REF.search));
    const hasAeo = item.refs.some((r) => r.startsWith(OWNED_MEDIA_REF.aeo) && suppliedRefs.has(r));
    if (SEARCH_VISIBILITY_CLAIM.test(item.prose) && !hasSearch) out.add('CAUSAL_OVERREACH');
    if (ANSWER_ENGINE_CLAIM.test(item.prose) && !hasAeo) out.add('CAUSAL_OVERREACH');
    if ((item.area === 'SEO' || item.area === 'AEO') && item.refs.length > 0 && item.refs.every((r) => r.startsWith(OWNED_MEDIA_REF.ga4))) out.add('CAUSAL_OVERREACH');
    // Search Console is Google Search, not answer-engine measurement: an AEO item rests on the site's own source.
    if (item.area === 'AEO' && item.refs.length > 0 && !item.refs.some(isRepo) && !hasAeo) out.add('CAUSAL_OVERREACH');
    if (metricNumbers(item.prose).some((n) => !ga4Figures.has(n))) out.add('FIGURE_NOT_SUPPORTED');
    if (searchNumbers(item.prose).some((n) => !searchFigures.has(n))) out.add('FIGURE_NOT_SUPPORTED');
  }
  if (metricNumbers(review.summary).some((n) => !ga4Figures.has(n))) out.add('FIGURE_NOT_SUPPORTED');
  if (searchNumbers(review.summary).some((n) => !searchFigures.has(n))) out.add('FIGURE_NOT_SUPPORTED');
  if (SEARCH_VISIBILITY_CLAIM.test(review.summary) && ![...suppliedRefs].some((r) => r.startsWith(OWNED_MEDIA_REF.search))) out.add('CAUSAL_OVERREACH');
  if (ANSWER_ENGINE_CLAIM.test(review.summary) && ![...suppliedRefs].some((r) => r.startsWith(OWNED_MEDIA_REF.aeo))) out.add('CAUSAL_OVERREACH');
  const findingIds = new Set(review.findings.map((f) => f.id));
  for (const r of review.recommendations) {
    if (r.findingIds.some((id) => !findingIds.has(id))) out.add('ENTITY_NOT_SUPPLIED');
    for (const e of r.edits) {
      if (ownedMediaPathProblem(e.path)) out.add('ENTITY_NOT_SUPPLIED');
      // Changing an existing file needs that file's pinned content in the context; creating one does not.
      else if (e.find !== '' && !suppliedRefs.has(`${OWNED_MEDIA_REF.file}${e.path}`)) out.add('ENTITY_NOT_SUPPLIED');
    }
  }
  return [...out];
}

/**
 * The figures a review may state for one Search Console row: clicks and impressions exactly; CTR as Google's
 * fraction or as a percentage (to 0, 1 or 2 decimals); position as reported or to 0 or 1 decimal.
 */
export function ownedMediaSearchFigures(row: { readonly clicks: number; readonly impressions: number; readonly ctr: number; readonly position: number }): number[] {
  const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
  const pct = row.ctr * 100;
  return [row.clicks, row.impressions, row.ctr, round(row.ctr, 4), round(pct, 0), round(pct, 1), round(pct, 2), row.position, round(row.position, 0), round(row.position, 1), round(row.position, 2)];
}

// --- Repository source: what may be read, and what may be changed -------------------------------------------

const SECRET_PATH =
  /(^|\/)(\.env(\..*)?|\.npmrc|\.pypirc|\.netrc|\.git-credentials|id_rsa[^/]*|id_ed25519[^/]*|credentials?(\.[a-z]+)?|secrets?(\.[a-z]+)?|service[-_]?account[^/]*\.json)$|\.(pem|key|p12|pfx|jks|keystore|crt|cer|asc|gpg)$|(^|\/)(secrets?|\.ssh|\.aws|\.gnupg)\//i;
const EXCLUDED_DIR = /(^|\/)(node_modules|\.git|\.next|\.netlify|dist|build|out|coverage|vendor|\.turbo|\.cache)\//;
const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|svg|bmp|tiff?|mp4|mov|webm|mp3|wav|ogg|woff2?|ttf|otf|eot|pdf|zip|gz|tgz|tar|7z|wasm|map|lock)$|(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb)$/i;
const SAFE_PATH = /^(?!\/)(?!.*\/\/)(?!.*(^|\/)\.\.?(\/|$))[A-Za-z0-9._@()[\]+-][A-Za-z0-9._@()[\]+\/-]{0,299}$/;

/** Why a path may not be read or changed, or null when it may. */
export function ownedMediaPathProblem(path: string): 'PATH_SHAPE' | 'SECRET_PATH' | 'EXCLUDED_PATH' | null {
  if (!SAFE_PATH.test(path) || path.endsWith('/')) return 'PATH_SHAPE';
  if (SECRET_PATH.test(path)) return 'SECRET_PATH';
  if (EXCLUDED_DIR.test(path) || path.startsWith('.github/')) return 'EXCLUDED_PATH';
  return null;
}

/** Content that looks like a credential. A file containing any of it is never sent anywhere. */
const SECRET_CONTENT = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/,
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}\b/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}\b/,
  /\bpostgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@/i,
  /\b(?:api[_-]?key|secret|password|passwd|token)\s*[:=]\s*['"][^'"\s]{12,}['"]/i,
];

export function ownedMediaContentLooksSecret(content: string): boolean {
  return SECRET_CONTENT.some((re) => re.test(content));
}

export function isOwnedMediaTestPath(path: string): boolean {
  return /(^|\/)(__tests__|tests?|e2e|spec)\/|\.(test|spec)\.[a-z0-9]+$/i.test(path);
}

// The review's input estimate uses roughly two characters per token. Leave room within
// the 48,000-token policy for search evidence, prompt overhead and the repository listing.
export const OWNED_MEDIA_SOURCE_LIMITS = Object.freeze({ maxFiles: 16, maxFileChars: 8_000, maxTotalChars: 48_000, maxBlobBytes: 200_000, maxTreeListed: 100 });

export interface OwnedMediaTreeEntry {
  readonly path: string;
  readonly size: number | null;
}

/** Lower is read first. Null: not relevant to a website SEO/AEO review. */
function relevance(path: string): number | null {
  const p = path.toLowerCase();
  const base = p.split('/').at(-1) ?? p;
  if (/^(robots\.txt|llms(-full)?\.txt|netlify\.toml|_headers|_redirects|manifest\.(json|webmanifest)|site\.webmanifest)$/.test(base)) return 0;
  if (/^(next|astro|nuxt|svelte|gatsby|vite|remix|eleventy|\.eleventy)\.config\.[a-z]+$/.test(base) || p === 'package.json') return 0;
  if (!/\.(tsx?|jsx?|mjs|astro|vue|svelte|html?|md|mdx|json|njk|liquid|hbs)$/.test(base)) return null;
  if (/(^|\/)(layout|_app|_document|root|document)\.[a-z]+$/.test(p)) return 1;
  if (/(^|\/)(src\/)?(app|pages|routes)\/(page|index|\+page)\.[a-z]+$/.test(p) || /^(public\/|src\/)?index\.html?$/.test(p)) return 1;
  if (isOwnedMediaTestPath(p)) return 4;
  if (!/^(docs|research|content\/geography)\//.test(p) && /(seo|meta|head|schema|json-?ld|structured|sitemap|robots|canonical|opengraph|og-image)/.test(p) && !/\.xml$/.test(base)) return 2;
  if (/(^|\/)(src\/)?(app|pages|routes|content)\/[^/]+(\/[^/]+)?\.[a-z]+$/.test(p) && !/^content\/geography\//.test(p)) return 3;
  if (/^sitemap[^/]*\.xml$/.test(base)) return 5;
  return null;
}

/** Which files of a pinned tree a review reads, in order, and how many were excluded for safety. */
export function selectOwnedMediaReviewFiles(tree: readonly OwnedMediaTreeEntry[]): { readonly selected: readonly string[]; readonly excludedSecret: number; readonly excludedOther: number } {
  let excludedSecret = 0;
  let excludedOther = 0;
  const ranked: { path: string; rank: number }[] = [];
  let tests = 0;
  for (const entry of tree) {
    const problem = ownedMediaPathProblem(entry.path);
    if (problem === 'SECRET_PATH') { excludedSecret++; continue; }
    if (problem || BINARY.test(entry.path) || (entry.size !== null && entry.size > OWNED_MEDIA_SOURCE_LIMITS.maxBlobBytes)) { excludedOther++; continue; }
    const rank = relevance(entry.path);
    if (rank === null) continue;
    // One existing test shows the repository's test conventions; more would crowd out the site itself.
    if (rank === 4 && tests++ >= 1) continue;
    ranked.push({ path: entry.path, rank });
  }
  ranked.sort((a, b) => a.rank - b.rank || a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path));
  return { selected: ranked.slice(0, OWNED_MEDIA_SOURCE_LIMITS.maxFiles).map((r) => r.path), excludedSecret, excludedOther };
}

// --- Applying an approved change ----------------------------------------------------------------------------

export type OwnedMediaEditProblem = 'PATH_SHAPE' | 'SECRET_PATH' | 'EXCLUDED_PATH' | 'FILE_MISSING' | 'FILE_EXISTS' | 'FIND_NOT_FOUND' | 'FIND_NOT_UNIQUE' | 'NO_CHANGE' | 'SECRET_CONTENT' | 'TOO_LARGE';

export const OWNED_MEDIA_CHANGE_LIMITS = Object.freeze({ maxEdits: 12, maxFiles: 8, maxEditChars: 8000, maxTitleChars: 200, maxBodyChars: 6000 });

/**
 * Apply edits to the files as they are at the pinned base commit (`base`: path -> content, or null when the path
 * does not exist there). Edits to one path apply in order. Every problem is returned; any problem means nothing
 * may be written.
 */
export function applyOwnedMediaEdits(
  base: ReadonlyMap<string, string | null>,
  edits: readonly OwnedMediaEdit[],
): { readonly ok: true; readonly files: ReadonlyMap<string, string> } | { readonly ok: false; readonly problems: readonly { readonly index: number; readonly problem: OwnedMediaEditProblem }[] } {
  const problems: { index: number; problem: OwnedMediaEditProblem }[] = [];
  const working = new Map<string, string | null>();
  edits.forEach((edit, index) => {
    const pathProblem = ownedMediaPathProblem(edit.path);
    if (pathProblem) return void problems.push({ index, problem: pathProblem });
    if (edit.find.length > OWNED_MEDIA_CHANGE_LIMITS.maxEditChars || edit.replace.length > OWNED_MEDIA_CHANGE_LIMITS.maxEditChars) return void problems.push({ index, problem: 'TOO_LARGE' });
    if (ownedMediaContentLooksSecret(edit.replace)) return void problems.push({ index, problem: 'SECRET_CONTENT' });
    const current = working.has(edit.path) ? working.get(edit.path)! : base.has(edit.path) ? base.get(edit.path)! : undefined;
    if (current === undefined) return void problems.push({ index, problem: 'FILE_MISSING' });
    if (edit.find === '') {
      if (current !== null) return void problems.push({ index, problem: 'FILE_EXISTS' });
      if (edit.replace === '') return void problems.push({ index, problem: 'NO_CHANGE' });
      working.set(edit.path, edit.replace);
      return;
    }
    if (current === null) return void problems.push({ index, problem: 'FILE_MISSING' });
    const first = current.indexOf(edit.find);
    if (first < 0) return void problems.push({ index, problem: 'FIND_NOT_FOUND' });
    if (current.indexOf(edit.find, first + 1) >= 0) return void problems.push({ index, problem: 'FIND_NOT_UNIQUE' });
    if (edit.find === edit.replace) return void problems.push({ index, problem: 'NO_CHANGE' });
    working.set(edit.path, current.slice(0, first) + edit.replace + current.slice(first + edit.find.length));
  });
  if (problems.length) return { ok: false, problems };
  const files = new Map<string, string>();
  for (const [path, content] of working) if (content !== null) files.set(path, content);
  return { ok: true, files };
}

/** Why a change set cannot be approved as it stands, before any repository read. Codes only. */
export function ownedMediaChangeProblems(change: { readonly title: string; readonly body: string; readonly edits: readonly OwnedMediaEdit[] }): string[] {
  const out: string[] = [];
  const C = OWNED_MEDIA_CHANGE_LIMITS;
  if (change.title.trim() === '' || change.title.length > C.maxTitleChars) out.push('TITLE_SHAPE');
  if (change.body.length > C.maxBodyChars) out.push('BODY_TOO_LONG');
  if (change.edits.length === 0) out.push('NO_EDITS');
  if (change.edits.length > C.maxEdits) out.push('TOO_MANY_EDITS');
  if (new Set(change.edits.map((e) => e.path)).size > C.maxFiles) out.push('TOO_MANY_FILES');
  if (change.edits.some((e) => ownedMediaPathProblem(e.path) !== null)) out.push('PATH_REFUSED');
  if (change.edits.some((e) => ownedMediaContentLooksSecret(e.replace))) out.push('SECRET_CONTENT');
  if (!change.edits.some((e) => isOwnedMediaTestPath(e.path))) out.push('NO_TEST_EDIT');
  if (!change.edits.some((e) => !isOwnedMediaTestPath(e.path))) out.push('NO_SOURCE_EDIT');
  return out;
}

/** A canonical serialization of exactly what a person approves. The service hashes it. */
export function ownedMediaChangeCanonical(change: {
  readonly repository: string;
  readonly repositoryId: string;
  readonly baseRef: string;
  readonly baseSha: string;
  readonly title: string;
  readonly body: string;
  readonly edits: readonly OwnedMediaEdit[];
}): string {
  return JSON.stringify([
    'owned-media-change.v1',
    change.repository.toLowerCase(),
    change.repositoryId,
    change.baseRef,
    change.baseSha,
    change.title,
    change.body,
    change.edits.map((e) => [e.path, e.find, e.replace]),
  ]);
}

/** The branch a change is written to. Always new, always under Loop's prefix, never the base. */
export function ownedMediaChangeBranch(proposalId: string, revision: number): string {
  return `loop/owned-media/${proposalId.replace(/[^A-Za-z0-9-]/g, '').slice(0, 40)}-r${revision}`;
}
