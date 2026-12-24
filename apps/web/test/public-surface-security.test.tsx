// Unauthenticated surface — regression tests.
//
// /demo/timeline rendered the newest customer of the live organization (name,
// phone, email, message bodies) — or any organization's customer by id — to
// anyone on the internet, and /demo/intake let anyone create customers,
// interactions, AI assignments and bookings in that organization. Both routes,
// their modules and the unscoped repository reads they relied on are deleted.
//
// These tests pin that, and the wider property it exposed: a route reachable
// without a session must not read or write tenant data except for reviewed public flows. They inventory every
// public page, every server action and every API route, so a new unguarded
// entry point fails here rather than in production.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as database from '@emgloop/database';
import { CustomerRepository, InteractionRepository, createRepositories } from '@emgloop/database';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(WEB, 'src');
const REPOS = fileURLToPath(new URL('../../../packages/database/src/repositories', import.meta.url));

const code = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const SOURCES = walk(SRC).filter((p) => /\.(ts|tsx)$/.test(p)).map((p) => ({ rel: relative(SRC, p), src: readFileSync(p, 'utf8') }));

/** Parse real function bodies, including typed return signatures and nested actions. */
function bodyAt(src: string, from: number): string {
  const ast = ts.createSourceFile('security-scan.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let result = '';
  function visit(node: ts.Node): void {
    if (ts.isFunctionDeclaration(node) && node.body && node.name &&
        node.getStart(ast) <= from && from < node.name.getEnd()) {
      result = node.body.getText(ast);
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return result;
}
function source(rel: string) {
  return readFileSync(join(SRC, rel), 'utf8');
}
function namedBody(rel: string, name: string) {
  const src = source(rel);
  const decl = new RegExp('(?:export )?(?:default )?(?:async )?function ' + name + '\\s*\\(').exec(src);
  assert.ok(decl, rel + '::' + name);
  const body = bodyAt(src, decl.index);
  assert.ok(body, rel + '::' + name + ' body');
  return body;
}

// ---------------------------------------------------------------------------

describe('The /demo surface is gone', () => {
  it('has no routes', () => {
    assert.equal(existsSync(join(SRC, 'app', 'demo')), false, 'src/app/demo must not exist');
  });

  it('keeps only the shared load-failure helper in src/demo', () => {
    assert.deepEqual(readdirSync(join(SRC, 'demo')), ['db-health.tsx']);
  });

  it('nothing links to, redirects to or recreates a /demo route', () => {
    for (const { rel, src } of SOURCES) {
      assert.equal(/['"`(]\/demo(\/|['"`?)\s])/.test(code(src)), false, `${rel} references a /demo route`);
    }
    for (const cfg of ['next.config.mjs']) {
      assert.equal(/\/demo/.test(readFileSync(join(WEB, cfg), 'utf8')), false, cfg);
    }
    assert.equal(/\/demo/.test(readFileSync(join(WEB, '..', '..', 'netlify.toml'), 'utf8')), false, 'netlify.toml');
  });

  it('the public intake generator and live-org seeding cannot be re-wired', () => {
    for (const { rel, src } of SOURCES) {
      assert.equal(
        /function (submitQuoteRequest|runQuoteToBooking|ensureDemoOrganization|ensureSeeded|getLatestCustomer)\b/.test(src),
        false,
        rel,
      );
    }
  });

  it('the Intake Board does not send an empty state to a data generator', () => {
    const board = readFileSync(join(SRC, 'app', 'crm', 'pipeline', 'page.tsx'), 'utf8');
    assert.equal(/\/demo\/intake|Run an/.test(code(board)), false);
  });
});

describe('No unscoped customer-data read remains for a route to reach', () => {
  it('customers, interactions and bookings cannot be read by id alone', () => {
    const customer = CustomerRepository.prototype as unknown as Record<string, unknown>;
    for (const m of ['findById', 'findLatest', 'createFromName', 'listByOrganization']) assert.equal(customer[m], undefined, `CustomerRepository.${m}`);
    assert.equal((InteractionRepository.prototype as unknown as Record<string, unknown>).timelineFor, undefined);
    assert.equal('BookingRepository' in database, false, 'BookingRepository (id-only read and update) is deleted');
    const registry = createRepositories({} as never) as unknown as Record<string, unknown>;
    assert.equal('bookings' in registry, false);
  });

  it('those repositories issue no query keyed only by a record or customer id', () => {
    for (const file of ['customer.repository.ts', 'interaction.repository.ts']) {
      const src = code(readFileSync(join(REPOS, file), 'utf8'));
      assert.equal(/where:\s*\{\s*(id|customerId)\s*\}/.test(src), false, file);
    }
  });
});

// ---------------------------------------------------------------------------

describe('Public pages expose only the reviewed data', () => {
  // /crm is cookie-gated at the edge and every /crm page guards itself; /app
  // guards in its layouts. Everything else in src/app is public.
  // /terms and /privacy are the public legal documents (Terms of Service, Privacy Policy):
  // static server components in the (legal) route group, whose layout only loads the design
  // system's stylesheet. They must stay reachable without a session and must read nothing.
  // Product detail pages are static descriptions, never a public projection of creator records.
  const PUBLIC_PAGES = new Set(['page.tsx', 'login/page.tsx', 'status/page.tsx', 'dashboard/page.tsx', '(legal)/terms/page.tsx', '(legal)/privacy/page.tsx', '(public)/creator-hub/page.tsx', '(public)/integrations/tiktok/page.tsx']);
  const publicBookingPages = ['book/[host]/page.tsx', 'book/[host]/[event]/page.tsx'];
  PUBLIC_PAGES.add('book/page.tsx');
  PUBLIC_PAGES.add('book/preview/page.tsx');
  for (const page of publicBookingPages) PUBLIC_PAGES.add(page);
  const centerPages = ['contact-center/page.tsx', 'contact-center/admin/page.tsx',
    'contact-center/agent/page.tsx', 'contact-center/client/page.tsx',
    'contact-center/practice/page.tsx', 'contact-center/return-upload/page.tsx'];
  for (const page of centerPages) PUBLIC_PAGES.add(page);
  const DATA = /@emgloop\/database|crm\/crm-data|repositories|prisma|crmRepos/;

  const pages = walk(join(SRC, 'app'))
    .filter((p) => p.endsWith('page.tsx'))
    .map((p) => relative(join(SRC, 'app'), p).split('\\').join('/'))
    .filter((p) => !p.startsWith('crm/') && !p.startsWith('app/'));

  it('the public page inventory is exactly the reviewed set', () => {
    assert.deepEqual(pages.sort(), [...PUBLIC_PAGES].sort());
  });

  it('static public pages do not import a data layer', () => {
    for (const p of pages.filter((page) => !publicBookingPages.includes(page))) {
      assert.equal(DATA.test(readFileSync(join(SRC, 'app', p), 'utf8')), false, p);
    }
  });
  it('Contact Center pages are credential-gated or non-data shells', () => {
    for (const [page, mode] of [['page.tsx','home'], ['agent/page.tsx','agent'], ['client/page.tsx','client']]) {
      assert.match(source('app/contact-center/' + page), new RegExp('return entry\\("' + mode + '"\\)'));
    }
    const entry = namedBody('app/contact-center/portal-entry.tsx', 'entry');
    assert.match(entry, /const data = await portal\(\);[\s\S]*?if \(!data\) return <Login[\s\S]*?return <Workspace initial=\{data\}/);
    assert.match(namedBody('app/contact-center/server.ts', 'portal'), /const me = await identity\(prisma\);\s*return me \? readDesk\(prisma, me\) : null/);
    assert.match(source('app/contact-center/admin/page.tsx'), /redirect\("\/app\/admin\/contact-center"\)/);
    assert.match(namedBody('app/contact-center/practice/page.tsx', 'Page'), /await staff\(\);[\s\S]*?<Workspace initial=\{practice\(\)\}/);
    const upload = source('app/contact-center/return-upload/page.tsx');
    assert.match(upload, /"use client"/);
    assert.doesNotMatch(upload, DATA);
    const handler = source('app/contact-center/return-upload/api/route.ts');
    assert.match(handler, /digest=\$\{digest\}[\s\S]*?state='Requested' AND expires>now\(\)[\s\S]*?if\(!row\|\|row.attempts>=5\)return fail\(\);[\s\S]*?if\(!matchesPin\(digest,pin,row.pin_mac,key\)\)[\s\S]*?return fail\(\);[\s\S]*?sealDocument\(/);
  });
  it('booking pages select only published schedules for active hosts and expose no contact data', () => {
    const [hostPage, eventPage] = publicBookingPages.map((page) =>
      code(readFileSync(join(SRC, 'app', page), 'utf8')),
    );
    assert.match(hostPage!, /where: \{ slug: params.host, isPublished: true, user: \{ status: 'ACTIVE' \} \}/);
    assert.match(hostPage!, /eventTypes: \{\s*where: \{ isPublished: true \}/);
    assert.match(eventPage!, /where: \{\s*slug: eventSlug,\s*isPublished: true,\s*profile: \{ slug: host, isPublished: true, user: \{ status: 'ACTIVE' \} \}/);
    for (const page of [hostPage!, eventPage!]) {
      assert.doesNotMatch(page, /email: true|phone: true|calendarEventId: true|prisma\.booking\.find/);
    }
    const action = bodyAt(eventPage!, eventPage!.indexOf('async function requestBooking'));
    assert.match(action, /if \(!requestsEnabled\(\)\) notFound\(\)[\s\S]+await loadSchedule\(host, eventSlug, date\)[\s\S]+await prisma\.booking\.upsert/);
    assert.match(action, /organizationId: latest.user.organizationId/);
    assert.match(action, /status: 'REQUESTED'/);
  });

});

describe('Every server action authenticates, except the reviewed sign-in flows', () => {
  const BASE_GUARD = /\b(requirePermission|requireWorkspacePermission|requireWorkspace|requireWorkspaceSession|requireCrmContext|getSession|getSessionBinding)\(/;
  // Reachable before sign-in by design: each is token-, credential- or rate-limited.
  const PUBLIC_ACTIONS = new Set([
    'loginAction', 'logoutAction', 'loopLoginAction',
    'requestResetAction', 'resetPasswordAction', 'acceptInviteAction',
    'submitAccessRequest',
  ]);

  // An exported require* helper that itself calls a base guard counts as a guard.
  const helperGuards = new Set<string>();
  for (const { src } of SOURCES) {
    for (const m of src.matchAll(/export async function (require\w+|businessPrincipal)\s*\(/g)) {
      if (BASE_GUARD.test(bodyAt(src, m.index!))) helperGuards.add(m[1]!);
    }
  }

  // These two modules use separate, real credential boundaries. Keep recognition
  // specific to the importing file and pin the guards rather than exempting folders.
  const centerServer = 'app/contact-center/server.ts';
  function scopedLegacyGuard(rel: string, name: string, body: string): boolean {
    if (rel === 'app/app/admin/accounting/actions.ts' && ['bookAction','prepareCenterDraft'].includes(name)) {
      assert.match(source(rel), /import \{\s*access,[\s\S]*?\} from "\.\/server"/);
      assert.match(namedBody('app/app/admin/accounting/server.ts', 'access'), /await requireWorkspacePermission\([\s\S]*?if \(!\["OWNER", "ADMIN"\]\.includes\(s.systemRole\)\) notFound\(\);[\s\S]*?owner_id=\$\{s.userId\} AND org=\$\{s.organizationId\}[\s\S]*?if \(!a\) notFound\(\)/);
      return /const a = await access\(true\)/.test(body);
    }
    if (!rel.startsWith('app/contact-center/') || !rel.endsWith('actions.ts')) return false;
    const identity = namedBody(centerServer, 'identity');
    assert.match(identity, /if \(!token\) return null;[\s\S]*?s.digest=\$\{hashToken\(token\)\} AND s.expires>now\(\) AND m.active AND f.status='Active'/);
    const staff = namedBody(centerServer, 'staff');
    assert.match(staff, /await requireWorkspacePermission\([\s\S]*?if \(!allowed\(s\)\) notFound\(\)/);
    if (rel === 'app/contact-center/actions.ts' && name === 'signIn') {
      // Public credential exchange: invitation digest/expiry or password, failure
      // lockout and verified member before issuing a session.
      return /m.invite=\$\{hashToken\(code\)\} AND m.expires>now\(\)[\s\S]*?verifyPassword\(pass, row.secret\)[\s\S]*?if \(!matches.length\)[\s\S]*?return false;[\s\S]*?INSERT INTO loop_center.sessions/.test(body);
    }
    if (rel === 'app/contact-center/actions.ts' && name === 'signOut') {
      return /const t = cookies\(\).get\(cookie\)\?\.value;[\s\S]*?if \(t\)[\s\S]*?DELETE FROM loop_center.sessions WHERE digest=\$\{hashToken\(t\)\}/.test(body);
    }
    if (/await staff\((?:true|false)?\)/.test(body)) {
      assert.match(source(rel), /import \{[^}]*\bstaff\b[^}]*\} from "\.\/server"/);
      return true;
    }
    if (rel === 'app/contact-center/message-actions.ts') {
      assert.match(namedBody(rel,'access'), /await identity\(db\);[\s\S]*?guard\([\s\S]*?u && \["Manager", "Agent"\]\.includes\(u.role\)[\s\S]*?r.firm=\$\{u.firm\} AND r.id=\$\{item\}/);
      return /await access\((?:db|prisma), item/.test(body);
    }
    if (rel === 'app/contact-center/number-actions.ts') {
      assert.match(namedBody(rel,'manager'), /await identity\(db\);[\s\S]*?!u[\s\S]*?u.role !== "Manager"[\s\S]*?throw Error\(\)/);
      return /await manager\(prisma\)/.test(body);
    }
    if (name === 'registerTestPhone' && rel === 'app/contact-center/voice-actions.ts') {
      assert.match(namedBody('app/contact-center/voice-access.ts','voiceAccess'), /!user[\s\S]*?user.firm !== env.LOOP_CENTER_VOICE_PILOT_FIRM[\s\S]*?return null;/);
      return /const user = await identity\(prisma\);\s*return voiceAccess\(user,/.test(body);
    }
    assert.match(source(rel), /import \{[^}]*\bidentity\b[^}]*\} from "\.\/server"/);
    return /await identity\((?:prisma|db)\);[\s\S]*?(?:if \(!auth\) return null|check\(first, "Sign in again."\)|check\(a\?\.role === "Manager"|if \(\s*!u[\s\S]*?throw Error\(\)|if \(!user\) return null|if \(!u \|\| !voiceAccess\(u,)/.test(body);
  }

  const actions = SOURCES.filter(({ src }) => /^['"]use server['"]/m.test(src));

  it('finds the server action modules', () => {
    assert.ok(actions.length >= 15, `found ${actions.length}`);
  });

  it('each exported action calls a guard before it can read or write', () => {
    const unguarded: string[] = [];
    for (const { rel, src } of actions) {
      const localGuards = new Set<string>();
      for (const m of src.matchAll(/(?:^|\n)(?:export )?async function (\w+)\s*\(/g)) {
        const body = bodyAt(src, m.index! + m[0].indexOf('async'));
        const calls = [...body.matchAll(/\b(\w+)\(/g)].map(c => c[1]!);
        if (BASE_GUARD.test(body) || calls.some(c => helperGuards.has(c))) localGuards.add(m[1]!);
      }
      for (const m of src.matchAll(/export async function (\w+)\s*\(/g)) {
        const name = m[1]!;
        if (PUBLIC_ACTIONS.has(name)) continue;
        const body = code(bodyAt(src, m.index!));
        const calls = new Set([...body.matchAll(/\b(\w+)\(/g)].map((c) => c[1]!));
        const guarded = BASE_GUARD.test(body)
          || [...calls].some((c) => helperGuards.has(c) || (localGuards.has(c) && c !== name));
        if (!guarded && !scopedLegacyGuard(rel, name, body)) unguarded.push(`${rel}::${name}`);
      }
    }
    assert.deepEqual(unguarded, []);
  });
});

describe('Every API route authenticates, except static public endpoints', () => {
  // `authenticateBrainWorkerRequest` (B5) verifies a pinned-key worker token; brain-boundary.test.tsx
  // proves each internal Brain route calls it before anything else.
  // `getSessionBinding` resolves the same signed session as `getSession` and also returns its
  // row id (the Google connect routes bind their state to it).
  // `apiCaller` (creator API routes) resolves the same signed session through `getSession` and
  // answers 401/403 itself. `verifyLocalMediaToken` is the expiring per-request HMAC behind the
  // DEV-ONLY local media disk route (`@emgloop/providers`, timing-safe), which also answers 404 on
  // any production runtime before reading the token.
  // handleMetaDeletion verifies Meta HMAC before its only data-layer operation; meta-security tests pin forged/stale rejection.
  const AUTH = /handleMetaDeletion\(|verifyMetaDeletionReceipt\(|getSession\(|getSessionBinding\(|\bcan\(|requireCrmContext\(|requirePermission\(|authenticateService\(|verifyWebhook|verifyWorkerRequest|timingSafeEqual|LOOP_EVENT_SECRET|authenticateBrainWorkerRequest\(|apiCaller\(|verifyLocalMediaToken\(/;
  const PUBLIC_ROUTES = new Set(['health/route.ts', 'sdk/config/route.ts', 'sdk/emg-loop/route.ts', 'connector/metadata/authorization/route.ts', 'connector/metadata/resource/route.ts']);
  const DB_ACCESS = /repositories\.|prisma\.|crmRepos|\.findMany\(|\.findFirst\(|\.create\(/;

  const routes = walk(join(SRC, 'app', 'api')).filter((p) => p.endsWith('route.ts'));

  it('each route authenticates, inherits authentication, or is a reviewed public endpoint', () => {
    for (const p of routes) {
      const rel = relative(join(SRC, 'app', 'api'), p).split('\\').join('/');
      const src = readFileSync(p, 'utf8');
      if (PUBLIC_ROUTES.has(rel)) {
        assert.equal(DB_ACCESS.test(code(src)), false, `${rel} is public and must not touch the database`);
        continue;
      }
      const reexport = code(src).match(/export \{[^}]+\} from '(\.[^']+)'/);
      let effective = reexport ? readFileSync(join(p, '..', reexport[1]! + '.ts'), 'utf8') : src;
      if (['integrations/tiktok-business/callback/route.ts', 'integrations/tiktok-business/creator-callback/route.ts'].includes(rel)) {
        assert.match(src, /import \{ businessCallback \} from/);
        assert.match(src, /businessCallback\(request, '(TTO|CREATOR)'\)/);
        const callback = readFileSync(join(SRC, 'tiktok-business/callback.ts'), 'utf8');
        assert.match(callback, /await businessPrincipal\(\)/);
        assert.match(callback, /if \(p\) outcome = await businessService/);
        effective += readFileSync(join(SRC, 'tiktok-business/runtime.ts'), 'utf8');
      }
      // The connector uses an independent OAuth grant, not the browser session.
      // Pin the exact authentication order rather than exempting the connector prefix.
      if (rel === 'connector/mcp/route.ts') {
        const body = code(src);
        assert.match(body, /if\(!bearer\|\|!TOKEN_SHAPE\.test\(bearer\)\) return unauthorized\(\);[\s\S]*?await connectorAuth\.authenticate\(bearer,config,config\.allowedUsers\);[\s\S]*?if\(!principal\) return unauthorized\(\);[\s\S]*?createLoopMcp\(config,bearer\)/);
        continue;
      }
      if (rel === 'connector/personal/communications/route.ts') {
        // This single endpoint delegates to the audience-bound operations handler. Pin
        // the entire wrapper (no DB reads or alternate code paths), then authenticate
        // the shared implementation with the same assertions as the legacy endpoint.
        assert.match(code(src), /^\s*import \{ POST as personalOperations \} from '\.\.\/operations\/route';\s*export const runtime='nodejs';\s*export const dynamic='force-dynamic';\s*export async function POST\(request:Request\)\{\s*if\(new URL\(request.url\).pathname!=='\/api\/connector\/personal\/communications'\)return new Response\(null,\{status:404\}\);\s*return personalOperations\(request\);\s*\}\s*$/);
        const body = code(readFileSync(join(SRC, 'app/api/connector/personal/operations/route.ts'), 'utf8'));
        assert.match(body, /communications\?communicationsPersonalClients\(\):expandedPersonalClients\(\)/);
        assert.match(body, /await connectorAuth\.authenticate\(bearer,config,config\.allowedUsers\);[\s\S]*?if\(!principal\|\|principal\.systemRole!=='OWNER'\) return err\(401\);[\s\S]*?await repositories\.iam\.can\(/);
        assert.match(body, /\(a\.operation==='chat_connections'\|\|a\.operation==='telegram_followups'\)\&\&!config\.communications\)return err\(403\)/);
        continue;
      }
      if (rel === 'connector/personal/route.ts' || rel === 'connector/personal/operations/route.ts') {
        const body = code(src);
        assert.match(body, /await connectorAuth\.authenticate\(bearer,config,config\.allowedUsers\);[\s\S]*?if\(!principal\|\|principal\.systemRole!=='OWNER'\) return err\(401\);[\s\S]*?await repositories\.iam\.can\(/);
        continue;
      }
      if (rel === 'connector/token/route.ts') {
        const body = code(src);
        assert.match(body, /registeredResourceClient\(uniqueParam\(p, 'client_id'\), uniqueParam\(p, 'resource'\)\)[\s\S]*?return error\('invalid_client', 401\)/);
        assert.match(body, /!PKCE_VERIFIER\.test\(verifier\)[\s\S]*?return error\('invalid_grant'\);[\s\S]*?await connectorAuth\.exchange\(/);
        assert.match(body, /!TOKEN_SHAPE\.test\(token\)[\s\S]*?return error\('invalid_grant'\);[\s\S]*?await connectorAuth\.refresh\(/);
        assert.doesNotMatch(body, DB_ACCESS, 'token route must delegate to the scoped credential repository');
        continue;
      }
      assert.match(effective, AUTH, `${rel} has no authentication`);
    }
  });
});
