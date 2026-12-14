// The GA4 port, assembled over the same hardened fetch as every other Google call (no-store, redirect:
// 'error'). It holds nothing: the caller passes a validated configuration (@emgloop/shared
// `readGoogleAnalyticsEnvironment`) whose redirect URI came from trusted deploy metadata, never a request.

import {
  exchangeGoogleAuthorizationCode,
  googleAnalyticsAuthorizationUrl,
  listGoogleAnalyticsProperties,
  readGoogleTokenInfo,
  refreshGoogleAccessToken,
  runGoogleAnalyticsSummary,
} from '@emgloop/providers';
import { GOOGLE_ANALYTICS_SCOPE } from '@emgloop/shared';

import { googleFetch, type GoogleClientConfig, type GoogleFetch } from './google-oauth-port';
import type { GoogleAnalyticsPort } from './google-analytics.service';

export function createGoogleAnalyticsPort(config: GoogleClientConfig, deps: { readonly fetchImpl?: GoogleFetch } = {}): GoogleAnalyticsPort {
  const fetchImpl = deps.fetchImpl ?? googleFetch;
  const client = { clientId: config.clientId, clientSecret: config.clientSecret };
  return {
    authorizationUrl: ({ state, codeChallenge }) =>
      googleAnalyticsAuthorizationUrl({ clientId: config.clientId, redirectUri: config.redirectUri, scope: GOOGLE_ANALYTICS_SCOPE, state, codeChallenge }),
    exchangeCode: (code, codeVerifier) => exchangeGoogleAuthorizationCode({ fetchImpl, client, redirectUri: config.redirectUri, code, codeVerifier }),
    refresh: (refreshToken) => refreshGoogleAccessToken({ fetchImpl, client, refreshToken }),
    tokenInfo: (accessToken) => readGoogleTokenInfo({ fetchImpl, accessToken }),
    listProperties: (accessToken, accountId) => listGoogleAnalyticsProperties({ fetchImpl, accessToken, accountId }),
    runSummary: (accessToken, property, startDate, endDate) => runGoogleAnalyticsSummary({ fetchImpl, accessToken, property, startDate, endDate }),
  };
}
