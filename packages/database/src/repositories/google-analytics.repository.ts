// GoogleAnalyticsRepository -- the organization's read-only GA4 connection (Owned Media, 2026-12-14).
//
// An instance of the ONE organization Google grant path (organization-google-grant.repository.ts): attempts in
// google_oauth_states told apart by `GOOGLE_ANALYTICS` / `google_analytics`, the credential in provider_connections
// (`ga4`/ANALYTICS, exactly analytics.readonly). What is GA4's own: the Analytics account the grant was given for,
// kept in the merged metadata bag. Everything else -- single-use session-bound state, sealing, health, deletion
// without a Google revoke, the audit rows -- is the shared implementation.

import type { PrismaClient } from '@prisma/client';
import { GOOGLE_ANALYTICS_CONNECTION } from '@emgloop/shared';

import type { SealedOrganizationCredential } from '../services/connections/organization-credential-sealer';
import {
  OrganizationGoogleGrantRepository,
  organizationGoogleGrantHeld,
  type OrganizationGoogleGrantActor,
  type OrganizationGoogleGrantFacts,
} from './organization-google-grant.repository';

export const GOOGLE_ANALYTICS_STATE_RETURN_TO = 'GOOGLE_ANALYTICS';
export const GOOGLE_ANALYTICS_STATE_CAPABILITY = 'google_analytics';
export const GOOGLE_ANALYTICS_STATE_LIFETIME_MS = 10 * 60 * 1000;
export const GOOGLE_ANALYTICS_MAX_OPEN_STATES = 5;

export const GOOGLE_ANALYTICS_AUDIT_ACTIONS = Object.freeze({
  connected: 'google_analytics.connected',
  disconnected: 'google_analytics.disconnected',
});

const KEY = { category: GOOGLE_ANALYTICS_CONNECTION.category, provider: GOOGLE_ANALYTICS_CONNECTION.provider } as const;

export type GoogleAnalyticsActor = OrganizationGoogleGrantActor;

export interface GoogleAnalyticsConnectionFacts extends Omit<OrganizationGoogleGrantFacts, 'metadata'> {
  /** The Analytics account the credential was granted for. */
  readonly accountId: string | null;
}

export interface GoogleAnalyticsGrantToStore {
  readonly sealed: SealedOrganizationCredential;
  readonly scopes: readonly string[];
  readonly accountId: string;
  /** SHA-256 (hex) of the Google account's `sub`, when tokeninfo reported it. Never the raw id. */
  readonly googleSubjectHash: string | null;
  readonly now: Date;
}

export class GoogleAnalyticsRepository extends OrganizationGoogleGrantRepository {
  constructor(prisma: PrismaClient) {
    super(prisma, {
      ...KEY,
      credentialKind: GOOGLE_ANALYTICS_CONNECTION.credentialKind,
      displayName: 'Google Analytics 4',
      returnTo: GOOGLE_ANALYTICS_STATE_RETURN_TO,
      capability: GOOGLE_ANALYTICS_STATE_CAPABILITY,
      audit: GOOGLE_ANALYTICS_AUDIT_ACTIONS,
      maxOpenStates: GOOGLE_ANALYTICS_MAX_OPEN_STATES,
      stateLifetimeMs: GOOGLE_ANALYTICS_STATE_LIFETIME_MS,
    });
  }

  async facts(organizationId: string): Promise<GoogleAnalyticsConnectionFacts | null> {
    const facts = await this.grantFacts(organizationId);
    if (!facts) return null;
    const { metadata, ...rest } = facts;
    return { ...rest, accountId: typeof metadata.googleAnalyticsAccountId === 'string' ? metadata.googleAnalyticsAccountId : null };
  }

  /** Store (or replace) the organization's GA4 credential, recording the Analytics account it was granted for. */
  async storeGrant(organizationId: string, grant: GoogleAnalyticsGrantToStore, actor: GoogleAnalyticsActor): Promise<{ readonly id: string }> {
    return this.storeOrganizationGrant(
      organizationId,
      { sealed: grant.sealed, scopes: grant.scopes, googleSubjectHash: grant.googleSubjectHash, now: grant.now, metadata: { googleAnalyticsAccountId: grant.accountId }, auditMetadata: { accountId: grant.accountId } },
      actor,
    );
  }
}

/** Whether a live GA4 credential is held through this Google account (see organizationGoogleGrantHeld). */
export async function googleAnalyticsGrantHeld(
  prisma: PrismaClient,
  holder: { readonly organizationId: string; readonly userId: string; readonly googleSubjectHash: string },
): Promise<boolean> {
  return organizationGoogleGrantHeld(prisma, KEY, holder);
}
