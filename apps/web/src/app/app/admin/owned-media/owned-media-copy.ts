// Owned Media's words for GA4 and Search Console outcomes and read failures. Codes in, plain sentences out; never Google's text.

import type { GoogleAnalyticsOriginBasis, GoogleAnalyticsOutcome, GoogleAnalyticsOverrideNote, GoogleSearchConsoleOutcome } from '@emgloop/shared';
import type { GoogleAnalyticsReadFailure, GoogleSearchConsoleBinding, GoogleSearchConsoleReadFailure } from '@emgloop/database';

export const GA_OUTCOME_MESSAGES: Readonly<Record<GoogleAnalyticsOutcome, { readonly title: string; readonly body: string }>> = {
  CONNECTED: { title: 'Google Analytics is connected.', body: 'Loop stored one encrypted, read-only credential for this organization.' },
  DISCONNECTED: { title: 'Google Analytics is disconnected.', body: 'Loop deleted its copy of the credential. The grant at Google was not revoked (shared Google client).' },
  NOT_CONNECTED: { title: 'There was nothing to disconnect.', body: 'This organization has no stored GA4 credential.' },
  NOT_PERMITTED: { title: 'You can’t change this connection.', body: 'Connecting or disconnecting Google Analytics needs Owner or Admin authority in this organization.' },
  NOT_CONFIGURED: { title: 'Google Analytics isn’t configured on this deploy.', body: 'A required setting is missing or invalid; nothing was sent to Google and nothing was stored.' },
  ORIGIN_UNAVAILABLE: { title: 'This deploy has no trusted callback address.', body: 'Connecting is refused rather than sending Google an unregistered or stale address.' },
  WRONG_ORIGIN: { title: 'Open Owned Media at this deploy’s own address to connect.', body: 'The request did not come from the address this deploy’s callback is registered at.' },
  DATABASE_AUTHORIZATION_REQUIRED: { title: 'Authorization needed before connecting.', body: 'Outside production, confirm that the encrypted credential may be stored in this deploy’s database.' },
  TOO_MANY_ATTEMPTS: { title: 'Too many unfinished attempts.', body: 'Wait ten minutes for earlier attempts to expire, then try again.' },
  STATE_INVALID: { title: 'That attempt can’t be completed.', body: 'It expired, was already used, or was started in a different sign-in. Start again from this page.' },
  DECLINED: { title: 'Access was not granted.', body: 'Google reported that consent was declined. Nothing was stored.' },
  INVALID_REQUEST: { title: 'Google’s answer was incomplete.', body: 'Nothing was stored. Try again.' },
  EXTRA_SCOPES: {
    title: 'Google returned more access than read-only Analytics.',
    body: 'Loop stores a GA4 credential only when it carries exactly analytics.readonly. Nothing was stored, and the grant was not revoked so your Google Workspace connection keeps working.',
  },
  GA_SCOPE_NOT_GRANTED: { title: 'Analytics read access was not granted.', body: 'Google did not grant analytics.readonly. Nothing was stored.' },
  NO_OFFLINE_ACCESS: { title: 'Google did not issue offline access.', body: 'Without it Loop cannot read later. Nothing was stored. Try again; Google shows the consent screen each time.' },
  WRONG_CLIENT: { title: 'Google issued the token to a different client.', body: 'Nothing was stored.' },
  FAILED: { title: 'Connecting failed.', body: 'Google or Loop did not complete the step. Nothing new was stored.' },
};

export const GA_FAILURE_MESSAGES: Readonly<Record<GoogleAnalyticsReadFailure, string>> = {
  NOT_PERMITTED: 'You do not have permission to read this connection.',
  NOT_CONFIGURED: 'Google Analytics is not configured on this deploy.',
  NOT_CONNECTED: 'This organization has no GA4 credential.',
  CREDENTIAL_UNOPENABLE: 'The stored credential cannot be opened with this deploy’s key (the key changed). Reconnect.',
  REFRESH_REFUSED: 'Google refused the stored grant — it was revoked or expired at Google. Reconnect.',
  SCOPE_MISSING: 'Google no longer reports analytics.readonly on this grant. Reconnect.',
  PROPERTY_NOT_IN_ACCOUNT: 'That property is not in the configured Analytics account, so Loop will not read it.',
  UNAUTHENTICATED: 'Google refused the access token.',
  PERMISSION_DENIED: 'The connected Google account cannot read this Analytics account or property.',
  NOT_FOUND: 'Google could not find that property.',
  QUOTA: 'The Google Analytics quota is exhausted. Try again later.',
  API_DISABLED: 'The Google Analytics Admin or Data API is not enabled on the Google Cloud project.',
  REJECTED: 'Google rejected the request.',
  MALFORMED: 'Google answered in an unexpected shape.',
  NETWORK: 'Loop could not reach Google.',
  TIMEOUT: 'Google did not answer in time.',
};

export function originBasisText(basis: GoogleAnalyticsOriginBasis): string {
  switch (basis) {
    case 'PRODUCTION_CANONICAL':
      return 'Production — always the canonical app address';
    case 'PREVIEW_DEPLOY_METADATA':
      return 'Deploy preview — the alias in Netlify’s build metadata';
    case 'PREVIEW_OVERRIDE_MATCHING_BRANCH':
      return 'Deploy preview — the redirect override, matching this branch’s alias';
    case 'LOCAL_OVERRIDE':
      return 'Local development override';
  }
}

export function overrideText(note: GoogleAnalyticsOverrideNote): string {
  switch (note) {
    case 'NONE':
      return 'Not set, or matches';
    case 'IGNORED_IN_PRODUCTION':
      return 'Set, and ignored: production always uses the canonical address';
    case 'IGNORED_STALE':
      return 'Set, and ignored: it names a different (stale) preview address';
    case 'IGNORED_INVALID':
      return 'Set, and ignored: not a valid address for this deploy';
  }
}

// --- Google Search Console -------------------------------------------------------------------------------------

export const GSC_OUTCOME_MESSAGES: Readonly<Record<GoogleSearchConsoleOutcome, { readonly title: string; readonly body: string }>> = {
  CONNECTED: { title: 'Google Search Console is connected.', body: 'Loop stored one encrypted, read-only credential (webmasters.readonly) for this organization, separate from GA4.' },
  DISCONNECTED: { title: 'Google Search Console is disconnected.', body: 'Loop deleted its copy of the credential. The grant at Google was not revoked (shared Google client). GA4 is unaffected.' },
  NOT_CONNECTED: { title: 'There was nothing to disconnect.', body: 'This organization has no stored Search Console credential.' },
  NOT_PERMITTED: { title: 'You can’t change this connection.', body: 'Connecting or disconnecting Search Console needs Owner or Admin authority in this organization.' },
  NOT_CONFIGURED: { title: 'Search Console isn’t configured on this deploy.', body: 'A required setting is missing or invalid; nothing was sent to Google and nothing was stored.' },
  ORIGIN_UNAVAILABLE: { title: 'This deploy has no trusted callback address.', body: 'Connecting is refused rather than sending Google an unregistered or stale address.' },
  WRONG_ORIGIN: { title: 'Open Owned Media at this deploy’s own address to connect.', body: 'The request did not come from the address this deploy’s callback is registered at.' },
  DATABASE_AUTHORIZATION_REQUIRED: { title: 'Authorization needed before connecting.', body: 'Outside production, confirm that the encrypted credential may be stored in this deploy’s database.' },
  TOO_MANY_ATTEMPTS: { title: 'Too many unfinished attempts.', body: 'Wait ten minutes for earlier attempts to expire, then try again.' },
  STATE_INVALID: { title: 'That attempt can’t be completed.', body: 'It expired, was already used, or was started in a different sign-in. Start again from this page.' },
  DECLINED: { title: 'Access was not granted.', body: 'Google reported that consent was declined. Nothing was stored.' },
  INVALID_REQUEST: { title: 'Google’s answer was incomplete.', body: 'Nothing was stored. Try again.' },
  EXTRA_SCOPES: {
    title: 'Google returned more access than read-only Search Console.',
    body: 'Loop stores a Search Console credential only when it carries exactly webmasters.readonly. Nothing was stored, and the grant was not revoked so your Workspace and GA4 connections keep working.',
  },
  GSC_SCOPE_NOT_GRANTED: { title: 'Search Console read access was not granted.', body: 'Google did not grant webmasters.readonly. Nothing was stored.' },
  NO_OFFLINE_ACCESS: { title: 'Google did not issue offline access.', body: 'Without it Loop cannot read later. Nothing was stored. Try again; Google shows the consent screen each time.' },
  WRONG_CLIENT: { title: 'Google issued the token to a different client.', body: 'Nothing was stored.' },
  FAILED: { title: 'Connecting failed.', body: 'Google or Loop did not complete the step. Nothing new was stored.' },
};

export const GSC_FAILURE_MESSAGES: Readonly<Record<GoogleSearchConsoleReadFailure, string>> = {
  NOT_PERMITTED: 'You do not have permission to read this connection.',
  NOT_CONFIGURED: 'Search Console is not configured on this deploy.',
  NOT_CONNECTED: 'This organization has no Search Console credential.',
  CREDENTIAL_UNOPENABLE: 'The stored credential cannot be opened with this deploy’s key (the key changed). Reconnect.',
  REFRESH_REFUSED: 'Google refused the stored grant — it was revoked or expired at Google. Reconnect.',
  SCOPE_MISSING: 'Google no longer reports webmasters.readonly on this grant. Reconnect.',
  NOT_FOUND: 'Not found — the property is not registered in this organization, or Google could not find the site.',
  NOT_BOUND: 'No Search Console site is recorded on this property in the registry.',
  BINDING_INVALID: 'The recorded site is not a valid sc-domain: or URL-prefix site.',
  SITE_NOT_IN_ACCOUNT: 'The connected Google account cannot see this exact site.',
  SITE_PERMISSION_UNVERIFIED: 'The connected Google account is only an unverified user of this site and cannot read its data.',
  SITES_TRUNCATED: 'The connected account sees more sites than Loop reads, and this one was not among them.',
  BUDGET_EXHAUSTED: 'The read stopped at Loop’s per-review request or time limit.',
  UNAUTHENTICATED: 'Google refused the access token.',
  PERMISSION_DENIED: 'The connected Google account cannot read this site.',
  QUOTA: 'The Search Console quota is exhausted. Try again later.',
  API_DISABLED: 'The Search Console API is not enabled on the Google Cloud project.',
  REJECTED: 'Google rejected the request.',
  MALFORMED: 'Google answered in an unexpected shape.',
  NETWORK: 'Loop could not reach Google.',
  TIMEOUT: 'Google did not answer in time.',
};

export function searchConsoleBindingText(state: GoogleSearchConsoleBinding['state'], permission: string | null): string {
  switch (state) {
    case 'VERIFIED':
      return `Verified — the connected account can read this exact site (${permission ?? 'permission unknown'})`;
    case 'NOT_BOUND':
      return 'No site recorded in the registry — register one with the Register Web Property workflow';
    case 'BINDING_INVALID':
      return 'Recorded site is not a valid sc-domain: or URL-prefix site';
    case 'SITE_NOT_IN_ACCOUNT':
      return 'Not readable — the connected account’s Sites list does not hold this exact site';
    case 'SITE_PERMISSION_UNVERIFIED':
      return 'Not readable — the connected account is an unverified user of this site';
    case 'SITES_TRUNCATED':
      return 'Not found within the Sites Loop reads (the account sees more than 1,000 sites)';
  }
}
