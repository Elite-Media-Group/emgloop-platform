// Owned Media website reviews, assembled for a web request. SERVER ONLY.
//
// Binds the OwnedMediaService to: IAM (`integrations:view` / `integrations:update`), the organization's EXISTING
// read-only GA4 connection (unchanged: the same service, credential and account restriction the connection panel
// uses), its SEPARATE read-only Search Console connection (exact registered-site reads only), the governed AI
// gateway, and the GitHub App credentials -- a deployment secret, read here and nowhere else:
//
//   LOOP_GITHUB_APP_ID           the GitHub App's numeric id.
//   LOOP_GITHUB_APP_PRIVATE_KEY  SECRET: the App's private key, PEM (newlines may be written as \n) or base64 of it.
//
// Missing or malformed, GitHub is NOT_CONFIGURED and nothing reads or writes a repository. The values never leave
// the server and are never shown; the page reports only which names are missing.
//
// EXTERNAL WRITES (opening a draft pull request) are permitted only on a production deploy: a preview shares the
// production database and the same GitHub App, so testing a preview can never open a pull request.

import 'server-only';

import { createPrivateKey } from 'crypto';
import { OwnedMediaService, prisma, repositories } from '@emgloop/database';
import { AI_TASK_OWNED_MEDIA_REVIEW } from '@emgloop/shared';

import { governedGateway } from '../ai/governed-gateway';
import { GOOGLE_ANALYTICS_DEPLOY_METADATA } from '../google-analytics/deploy-metadata';
import { googleAnalytics, googleAnalyticsEnvironment } from '../google-analytics/google-analytics-runtime';
import { googleSearchConsole, googleSearchConsoleEnvironment } from '../google-search-console/google-search-console-runtime';

export const OWNED_MEDIA_REVIEWS_PATH = '/app/admin/owned-media';
export const GITHUB_APP_ENVIRONMENT = Object.freeze({ appId: 'LOOP_GITHUB_APP_ID', privateKey: 'LOOP_GITHUB_APP_PRIVATE_KEY' } as const);

export type GitHubAppEnvironment = { readonly state: 'CONFIGURED'; readonly appId: string; readonly privateKeyPem: string } | { readonly state: 'NOT_CONFIGURED' | 'INVALID'; readonly problems: readonly string[] };

export function readGitHubAppEnvironment(source: Readonly<Record<string, string | undefined>>): GitHubAppEnvironment {
  const appId = (source[GITHUB_APP_ENVIRONMENT.appId] ?? '').trim();
  const raw = (source[GITHUB_APP_ENVIRONMENT.privateKey] ?? '').trim();
  const missing = [[GITHUB_APP_ENVIRONMENT.appId, appId], [GITHUB_APP_ENVIRONMENT.privateKey, raw]].filter(([, v]) => v === '').map(([n]) => n as string);
  if (missing.length) return { state: 'NOT_CONFIGURED', problems: missing };
  const pem = raw.includes('-----BEGIN') ? raw.replace(/\\n/g, '\n') : Buffer.from(raw, 'base64').toString('utf8');
  const problems: string[] = [];
  if (!/^[0-9]{1,12}$/.test(appId)) problems.push(GITHUB_APP_ENVIRONMENT.appId);
  try {
    if (createPrivateKey(pem).asymmetricKeyType !== 'rsa') problems.push(GITHUB_APP_ENVIRONMENT.privateKey);
  } catch {
    problems.push(GITHUB_APP_ENVIRONMENT.privateKey);
  }
  return problems.length ? { state: 'INVALID', problems } : { state: 'CONFIGURED', appId, privateKeyPem: pem };
}

const githubFetch = (input: string, init: Parameters<typeof fetch>[1]) => fetch(input, { ...init, cache: 'no-store', redirect: 'error' });

export function ownedMediaExternalWritesPermitted(): boolean {
  return GOOGLE_ANALYTICS_DEPLOY_METADATA.context === 'production';
}

/** Outside production a review writes to the shared database; the page asks for explicit authorization first. */
export function ownedMediaNeedsDatabaseAuthorization(): boolean {
  return GOOGLE_ANALYTICS_DEPLOY_METADATA.context !== 'production';
}

export function ownedMediaSetup() {
  const { env } = governedGateway();
  const a = env.activation;
  const task = AI_TASK_OWNED_MEDIA_REVIEW.taskId;
  const github = readGitHubAppEnvironment(process.env);
  return {
    github,
    ga4Configured: googleAnalyticsEnvironment().state === 'CONFIGURED',
    searchConsoleConfigured: googleSearchConsoleEnvironment().state === 'CONFIGURED',
    ai: { enabled: a.enabled, taskListed: a.tasks.includes(task), taskId: task },
    aiActivatedFor: (organizationId: string) => a.enabled && a.tasks.includes(task) && a.organizations.includes(organizationId),
    externalWrites: ownedMediaExternalWritesPermitted(),
    deployContext: GOOGLE_ANALYTICS_DEPLOY_METADATA.context,
  };
}

export function ownedMedia(organizationId: string): OwnedMediaService {
  const setup = ownedMediaSetup();
  const ga4Env = googleAnalyticsEnvironment();
  const ga4 = ga4Env.state === 'CONFIGURED' ? googleAnalytics(ga4Env) : null;
  const gscEnv = googleSearchConsoleEnvironment();
  const gsc = gscEnv.state === 'CONFIGURED' ? googleSearchConsole(gscEnv) : null;
  const { gateway } = governedGateway();
  return new OwnedMediaService(prisma, {
    authorize: (principal, action) => repositories.iam.can({ organizationId: principal.organizationId, userId: principal.userId, resource: 'integrations', action }),
    ga4Report: ga4 ? (principal, property, window) => ga4.report(principal, property, window) : null,
    searchConsoleEvidence: gsc ? (principal, propertyKey) => gsc.evidence(principal, propertyKey) : null,
    github: setup.github.state === 'CONFIGURED' ? { credentials: { appId: setup.github.appId, privateKeyPem: setup.github.privateKeyPem }, fetch: githubFetch as never } : null,
    ai: { run: (principal, request) => gateway.run(principal, request), taskActivated: setup.aiActivatedFor(organizationId) },
    externalWritesPermitted: setup.externalWrites,
  });
}
