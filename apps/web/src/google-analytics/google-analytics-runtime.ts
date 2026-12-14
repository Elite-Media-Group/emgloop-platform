// The organization's GA4 connection, assembled for a web request. SERVER ONLY.
//
// The one place the web app binds this runtime's `process.env` and the deploy's build-stamped Netlify
// metadata to the shared GA4 reader. The callback origin is decided by `resolveGoogleAnalyticsOrigin`:
// production is always https://app.emgloop.com; a deploy preview uses the alias Netlify stamped into the
// build; nothing ever reads the request's Host. When the deployment is not fully configured, or the origin
// cannot be trusted, the service is built with `configured: null` and every connect is refused.

import 'server-only';

import { GoogleAnalyticsService, OrganizationCredentialSealer, createGoogleAnalyticsPort, prisma, repositories } from '@emgloop/database';
import { readGoogleAnalyticsEnvironment, type GoogleAnalyticsEnvironment, type GoogleAnalyticsOutcome } from '@emgloop/shared';

import { GOOGLE_ANALYTICS_DEPLOY_METADATA } from './deploy-metadata';

export const OWNED_MEDIA_PATH = '/app/admin/owned-media';

/** This deploy's GA4 configuration and callback origin. Values never leave the server. */
export function googleAnalyticsEnvironment(): GoogleAnalyticsEnvironment {
  return readGoogleAnalyticsEnvironment(process.env, GOOGLE_ANALYTICS_DEPLOY_METADATA);
}

/** The deploy facts the origin was decided from (non-secret), for the admin page to show. */
export function googleAnalyticsDeployFacts(): { readonly context: string; readonly deployId: string | null; readonly primeUrl: string | null; readonly branch: string | null } {
  const m = GOOGLE_ANALYTICS_DEPLOY_METADATA;
  return { context: m.context, deployId: m.deployId, primeUrl: m.primeUrl, branch: m.branch };
}

/**
 * Whether connecting needs an explicit, in-page authorization to write the credential. Every deploy but
 * production does: on 2026-12-14 the deploy-preview database was the production database (one value for all
 * contexts), so a preview connect stores an encrypted credential in production data.
 */
export function connectNeedsDatabaseAuthorization(): boolean {
  return GOOGLE_ANALYTICS_DEPLOY_METADATA.context !== 'production';
}

export function googleAnalytics(env: GoogleAnalyticsEnvironment = googleAnalyticsEnvironment()): GoogleAnalyticsService {
  const usable = env.state === 'CONFIGURED' && env.origin.ok ? env : null;
  return new GoogleAnalyticsService(prisma, {
    configured:
      usable && usable.state === 'CONFIGURED' && usable.origin.ok
        ? {
            port: createGoogleAnalyticsPort({ clientId: usable.clientId, clientSecret: usable.clientSecret, redirectUri: usable.origin.redirectUri }),
            sealer: new OrganizationCredentialSealer(usable.tokenKey),
            pkceKey: usable.tokenKey,
            clientId: usable.clientId,
            accountId: usable.accountId,
          }
        : null,
    authorize: (principal, action) => repositories.iam.can({ organizationId: principal.organizationId, userId: principal.userId, resource: 'integrations', action }),
  });
}

export function ownedMediaReturnPath(outcome: GoogleAnalyticsOutcome): string {
  return `${OWNED_MEDIA_PATH}?ga=${encodeURIComponent(outcome)}`;
}

/**
 * A same-origin POST from this deploy's own trusted origin. The Origin header is compared to the origin the
 * deploy resolved for itself -- it is checked, never used to build anything.
 */
export function sameTrustedOrigin(request: Request, env: GoogleAnalyticsEnvironment): boolean {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return false;
  const origin = request.headers.get('origin');
  return !!origin && env.origin.ok && origin === env.origin.origin;
}
