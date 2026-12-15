// The organization's Search Console connection, assembled for a web request. SERVER ONLY.
//
// The one place the web app binds this runtime's `process.env` and the deploy's build-stamped Netlify metadata
// (the SAME stamp GA4 uses: one origin rule per deploy) to the shared Search Console reader. Production is always
// https://app.emgloop.com/api/integrations/google-search-console/callback; a deploy preview uses the alias Netlify
// stamped into the build; nothing reads the request's Host. The OAuth client is the shared Workspace one ("EMG Loop
// Web"); the sealing and PKCE keys are derived from the GA4 key material under Search-Console-only labels, so no
// new secret exists. Not fully configured, or no trusted origin: `configured: null`, and every connect is refused.

import 'server-only';

import {
  GoogleSearchConsoleService,
  OrganizationCredentialSealer,
  createGoogleSearchConsolePort,
  googleSearchConsoleKeys,
  prisma,
  repositories,
} from '@emgloop/database';
import { readGoogleSearchConsoleEnvironment, type GoogleSearchConsoleEnvironment, type GoogleSearchConsoleOutcome } from '@emgloop/shared';

import { GOOGLE_ANALYTICS_DEPLOY_METADATA } from '../google-analytics/deploy-metadata';
import { OWNED_MEDIA_PATH } from '../google-analytics/google-analytics-runtime';

/** This deploy's Search Console configuration and callback origin. Values never leave the server. */
export function googleSearchConsoleEnvironment(): GoogleSearchConsoleEnvironment {
  return readGoogleSearchConsoleEnvironment(process.env, GOOGLE_ANALYTICS_DEPLOY_METADATA);
}

export function googleSearchConsole(env: GoogleSearchConsoleEnvironment = googleSearchConsoleEnvironment()): GoogleSearchConsoleService {
  const usable = env.state === 'CONFIGURED' && env.origin.ok ? env : null;
  const keys = usable && usable.state === 'CONFIGURED' ? googleSearchConsoleKeys(usable.keyMaterial) : null;
  return new GoogleSearchConsoleService(prisma, {
    configured:
      usable && usable.state === 'CONFIGURED' && usable.origin.ok && keys
        ? {
            port: createGoogleSearchConsolePort({ clientId: usable.clientId, clientSecret: usable.clientSecret, redirectUri: usable.origin.redirectUri }),
            sealer: new OrganizationCredentialSealer(keys.sealingKey),
            pkceKey: keys.pkceKey,
            clientId: usable.clientId,
          }
        : null,
    authorize: (principal, action) => repositories.iam.can({ organizationId: principal.organizationId, userId: principal.userId, resource: 'integrations', action }),
  });
}

export function searchConsoleReturnPath(outcome: GoogleSearchConsoleOutcome): string {
  return `${OWNED_MEDIA_PATH}?gsc=${encodeURIComponent(outcome)}#search-console`;
}

/** A same-origin POST from this deploy's own trusted origin (checked, never used to build anything). */
export function sameTrustedSearchConsoleOrigin(request: Request, env: GoogleSearchConsoleEnvironment): boolean {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return false;
  const origin = request.headers.get('origin');
  return !!origin && env.origin.ok && origin === env.origin.origin;
}
