// GoogleSearchConsoleRepository -- the organization's read-only Search Console connection (Owned Media,
// 2026-12-15). An instance of the ONE organization Google grant path (organization-google-grant.repository.ts):
//
//   google_oauth_states   attempts told apart by `GOOGLE_SEARCH_CONSOLE` / `google_search_console`, a pair the
//                         Postgres CHECK admits only since migration 20261215000000_google_search_console_oauth_states.
//                         A GA4 or Workspace consumer refuses it, and this consumer refuses theirs.
//   provider_connections  ONE row per organization: provider `google_search_console`, category ANALYTICS, the
//                         refresh token sealed under the Search Console key and bound to organization, provider and
//                         credential kind; `scopes` is exactly webmasters.readonly.
//
// Nothing Google returns about sites or search performance is stored here -- only connection health.

import type { PrismaClient } from '@prisma/client';
import { GOOGLE_SEARCH_CONSOLE_CONNECTION } from '@emgloop/shared';

import { OrganizationGoogleGrantRepository, organizationGoogleGrantHeld } from './organization-google-grant.repository';

export const GOOGLE_SEARCH_CONSOLE_STATE_RETURN_TO = 'GOOGLE_SEARCH_CONSOLE';
export const GOOGLE_SEARCH_CONSOLE_STATE_CAPABILITY = 'google_search_console';
export const GOOGLE_SEARCH_CONSOLE_STATE_LIFETIME_MS = 10 * 60 * 1000;
export const GOOGLE_SEARCH_CONSOLE_MAX_OPEN_STATES = 5;

export const GOOGLE_SEARCH_CONSOLE_AUDIT_ACTIONS = Object.freeze({
  connected: 'google_search_console.connected',
  disconnected: 'google_search_console.disconnected',
});

const KEY = { category: GOOGLE_SEARCH_CONSOLE_CONNECTION.category, provider: GOOGLE_SEARCH_CONSOLE_CONNECTION.provider } as const;

export class GoogleSearchConsoleRepository extends OrganizationGoogleGrantRepository {
  constructor(prisma: PrismaClient) {
    super(prisma, {
      ...KEY,
      credentialKind: GOOGLE_SEARCH_CONSOLE_CONNECTION.credentialKind,
      displayName: 'Google Search Console',
      returnTo: GOOGLE_SEARCH_CONSOLE_STATE_RETURN_TO,
      capability: GOOGLE_SEARCH_CONSOLE_STATE_CAPABILITY,
      audit: GOOGLE_SEARCH_CONSOLE_AUDIT_ACTIONS,
      maxOpenStates: GOOGLE_SEARCH_CONSOLE_MAX_OPEN_STATES,
      stateLifetimeMs: GOOGLE_SEARCH_CONSOLE_STATE_LIFETIME_MS,
    });
  }
}

/** Whether a live Search Console credential is held through this Google account (see organizationGoogleGrantHeld). */
export async function googleSearchConsoleGrantHeld(
  prisma: PrismaClient,
  holder: { readonly organizationId: string; readonly userId: string; readonly googleSubjectHash: string },
): Promise<boolean> {
  return organizationGoogleGrantHeld(prisma, KEY, holder);
}
