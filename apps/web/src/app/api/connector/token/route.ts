import { CONNECT_SCOPE, PKCE_VERIFIER, TOKEN_SHAPE, uniqueParam } from '../../../../connector/config';
import { registeredResourceClient, personalClients } from '../../../../connector/personal-config';
import { connectConfig } from '../../../../connector/config';
import { connectorAuth } from '../../../../connector/runtime';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store', Pragma: 'no-cache' };
const error = (name: string, status = 400) => Response.json({ error: name }, { status, headers });
export async function POST(request: Request) {
  if (!connectConfig() && !personalClients().length) return new Response(null, { status: 404, headers });
  if (request.headers.get('authorization') || !request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) return error('invalid_request');
  try {
    // Bound input before decoding to limit allocation on anonymous endpoint.
    const reader = request.body?.getReader();
    if (!reader) return error('invalid_request');
    let length = 0; const chunks: Uint8Array[] = [];
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.length;
      if (length > 8192) { await reader.cancel(); return error('invalid_request', 413); }
      chunks.push(next.value);
    }
    const p = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
    const config = registeredResourceClient(uniqueParam(p, 'client_id'), uniqueParam(p, 'resource'));
    if (!config || p.has('client_secret')) return error('invalid_client', 401);
    const type = uniqueParam(p, 'grant_type');
    if ((type !== 'refresh_token' || p.has('resource')) && uniqueParam(p, 'resource') !== config.resource) return error('invalid_target');
    if (!await connectorAuth.takeThrottle('token:'+config.clientId,120)) return Response.json({error:'temporarily_unavailable'},{status:429,headers:{...headers,'Retry-After':'60'}});
    if (p.has('scope') && uniqueParam(p, 'scope') !== CONNECT_SCOPE) return error('invalid_scope');
    if (type === 'authorization_code') {
      const code = uniqueParam(p, 'code'), verifier = uniqueParam(p, 'code_verifier');
      if (!code || !TOKEN_SHAPE.test(code) || !verifier || !PKCE_VERIFIER.test(verifier) || uniqueParam(p, 'redirect_uri') !== config.redirectUri) return error('invalid_grant');
      const result = await connectorAuth.exchange({ ...config, redirectUri: config.redirectUri, code, verifier }, config.allowedUsers);
      return result ? Response.json(result, { headers }) : error('invalid_grant');
    }
    if (type === 'refresh_token') {
      const token = uniqueParam(p, 'refresh_token');
      if (!token || !TOKEN_SHAPE.test(token)) return error('invalid_grant');
      const result = await connectorAuth.refresh({ ...config, token }, config.allowedUsers);
      return result ? Response.json(result, { headers }) : error('invalid_grant');
    }
    return error('unsupported_grant_type');
  } catch { return error('server_error', 503); }
}
