// The Search Console port, assembled over the same hardened fetch as every other Google call (no-store,
// redirect: 'error'). It holds nothing: the caller passes a validated configuration (@emgloop/shared
// `readGoogleSearchConsoleEnvironment`) whose redirect URI came from trusted deploy metadata, never a request.

import {
  exchangeGoogleAuthorizationCode,
  googleSearchConsoleAuthorizationUrl,
  listGoogleSearchConsoleSites,
  queryGoogleSearchConsole,
  readGoogleTokenInfo,
  refreshGoogleAccessToken,
} from '@emgloop/providers';
import { GOOGLE_SEARCH_CONSOLE_SCOPE, SEARCH_CONSOLE_LIMITS } from '@emgloop/shared';

import { googleFetch, type GoogleClientConfig, type GoogleFetch } from './google-oauth-port';
import type { GoogleSearchConsolePort } from './google-search-console.service';

export function createGoogleSearchConsolePort(config: GoogleClientConfig, deps: { readonly fetchImpl?: GoogleFetch } = {}): GoogleSearchConsolePort {
  const fetchImpl = deps.fetchImpl ?? googleFetch;
  const client = { clientId: config.clientId, clientSecret: config.clientSecret };
  return {
    authorizationUrl: ({ state, codeChallenge }) =>
      googleSearchConsoleAuthorizationUrl({ clientId: config.clientId, redirectUri: config.redirectUri, scope: GOOGLE_SEARCH_CONSOLE_SCOPE, state, codeChallenge }),
    exchangeCode: (code, codeVerifier) => exchangeGoogleAuthorizationCode({ fetchImpl, client, redirectUri: config.redirectUri, code, codeVerifier }),
    refresh: (refreshToken) => refreshGoogleAccessToken({ fetchImpl, client, refreshToken }),
    tokenInfo: (accessToken) => readGoogleTokenInfo({ fetchImpl, accessToken }),
    listSites: (accessToken) => listGoogleSearchConsoleSites({ fetchImpl, accessToken, maxSites: SEARCH_CONSOLE_LIMITS.maxSites }),
    query: (accessToken, request) => queryGoogleSearchConsole({ fetchImpl, accessToken, ...request }),
  };
}
