// Private fixed public OAuth client. No shared client secret; S256 PKCE is required.
export const CONNECT_SCOPE = 'loop:operate';
export const CONNECT_PATH = '/app/connections/chatgpt';
export const REDIRECT_URI = 'https://chatgpt.com/connector_platform_oauth_redirect';
export type ConnectConfig = { issuer: string; clientId: string; resource: string; allowedUsers: string[] };
export function connectConfig(env: Record<string, string | undefined> = process.env): ConnectConfig | null {
  if (env.LOOP_CONNECT_ENABLED !== 'true') return null;
  const clientId = env.LOOP_CONNECT_CLIENT_ID;
  const allowedUsers = (env.LOOP_CONNECT_ALLOWED_USER_IDS ?? '').split(',').map(x => x.trim()).filter(Boolean);
  try {
    const url = new URL(env.LOOP_CONNECT_ORIGIN ?? '');
    if (url.protocol !== 'https:' || url.href !== url.origin + '/' || !clientId || !/^[a-zA-Z0-9_-]{12,128}$/.test(clientId) || !allowedUsers.length) return null;
    return { issuer: url.origin, clientId, resource: url.origin + '/api/connector/mcp', allowedUsers };
  } catch { return null; }
}
export const PKCE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
export const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
type ParamSource = { get(name: string): string | null; getAll(name: string): string[] };
export function uniqueParam(p: ParamSource, key: string) {
  const list = p.getAll(key); return list.length === 1 ? list[0] ?? null : null;
}
export function parseAuthorization(p: ParamSource, config: ConnectConfig, expectedRedirect = REDIRECT_URI) {
  const clientId = uniqueParam(p, 'client_id'), redirectUri = uniqueParam(p, 'redirect_uri'),
    resource = uniqueParam(p, 'resource'), state = uniqueParam(p, 'state'),
    challenge = uniqueParam(p, 'code_challenge'), scope = uniqueParam(p, 'scope');
  if (clientId !== config.clientId || redirectUri !== expectedRedirect || resource !== config.resource ||
      uniqueParam(p, 'response_type') !== 'code' || uniqueParam(p, 'code_challenge_method') !== 'S256' ||
      !state || state.length > 512 || !challenge || !TOKEN_SHAPE.test(challenge) ||
      scope !== CONNECT_SCOPE) return null;
  return { clientId, redirectUri, resource, state, challenge };
}
export function authorizationMetadata(config: ConnectConfig) {
  return { issuer: config.issuer, authorization_endpoint: config.issuer + CONNECT_PATH + '/authorize',
    token_endpoint: config.issuer + '/api/connector/token', response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'], scopes_supported: [CONNECT_SCOPE], authorization_response_iss_parameter_supported: true };
}
export function resourceMetadata(config: ConnectConfig) {
  return { resource: config.resource, authorization_servers: [config.issuer], scopes_supported: [CONNECT_SCOPE], bearer_methods_supported: ['header'] };
}
export function protectedResourceMetadataUrl(config: ConnectConfig) {
  return config.issuer + '/.well-known/oauth-protected-resource/api/connector/mcp';
}
