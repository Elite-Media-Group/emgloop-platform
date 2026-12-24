import { CONNECT_SCOPE, REDIRECT_URI, connectConfig, type ConnectConfig } from './config';

export type PersonalClient = ConnectConfig & { redirectUri: string; personal: true };
export type RegisteredClient = ConnectConfig & { redirectUri: string; personal: boolean; expanded?: boolean; communications?: boolean };

// Independently enabled, exact owner and callback registration, no wildcard redirect.
export function personalClients(env: Record<string,string|undefined> = process.env): PersonalClient[] {
  if (env.LOOP_PERSONAL_BRIDGE_ENABLED !== 'true') return [];
  try {
    const origin = new URL(env.LOOP_CONNECT_ORIGIN ?? '');
    if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/') return [];
    const owners = new Set((env.LOOP_CONNECT_ALLOWED_USER_IDS ?? '').split(',').map(x=>x.trim()).filter(Boolean));
    const entries: unknown = JSON.parse(env.LOOP_PERSONAL_BRIDGE_CLIENTS ?? '[]');
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > 2) return [];
    const ids = new Set<string>(), redirects = new Set<string>(), users = new Set<string>();
    const result: PersonalClient[] = [];
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object' || Object.keys(entry).sort().join(',') !== 'clientId,redirectUri,userId') return [];
      const {clientId,redirectUri,userId} = entry;
      if (typeof clientId !== 'string' || !/^[A-Za-z0-9_-]{24,128}$/.test(clientId) || clientId === env.LOOP_CONNECT_CLIENT_ID ||
          typeof userId !== 'string' || !owners.has(userId) || typeof redirectUri !== 'string') return [];
      const url = new URL(redirectUri);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/loop/callback' ||
          url.origin === origin.origin || url.href !== redirectUri || ids.has(clientId) || redirects.has(redirectUri) || users.has(userId)) return [];
      ids.add(clientId); redirects.add(redirectUri); users.add(userId);
      result.push({issuer:origin.origin,resource:origin.origin+'/api/connector/personal',clientId,redirectUri,allowedUsers:[userId],personal:true});
    }
    return result;
  } catch { return []; }
}

export function registeredClient(clientId: string|null, env: Record<string,string|undefined> = process.env): RegisteredClient|null {
  const direct = connectConfig(env);
  if (direct && direct.clientId === clientId) return {...direct,redirectUri:REDIRECT_URI,personal:false};
  return personalClients(env).find(c=>c.clientId===clientId) ?? null;
}
// Expanded grants have a distinct resource/audience; old access and refresh
// tokens cannot authorize the new tools, even for the same registered owner.
export function expandedPersonalClients(env: Record<string,string|undefined> = process.env): RegisteredClient[] {
  if (env.LOOP_PERSONAL_OPERATIONS_ENABLED !== 'true') return [];
  return personalClients(env).map(c=>({...c,resource:c.issuer+'/api/connector/personal/operations',expanded:true}));
}
// New audience requires fresh owner consent; existing V2 grants cannot read this resource.
export function communicationsPersonalClients(env: Record<string,string|undefined> = process.env): RegisteredClient[] {
  if (env.LOOP_PERSONAL_COMMUNICATIONS_ENABLED !== 'true') return [];
  return expandedPersonalClients(env).map(c=>({...c,resource:c.issuer+'/api/connector/personal/communications',communications:true}));
}
export function registeredResourceClient(clientId:string|null, resource:string|null, env:Record<string,string|undefined>=process.env): RegisteredClient|null {
  const legacy=registeredClient(clientId,env);
  if(legacy&&(!resource||resource===legacy.resource))return legacy;
  return [...expandedPersonalClients(env),...communicationsPersonalClients(env)].find(c=>c.clientId===clientId&&c.resource===resource)??null;
}
export { CONNECT_SCOPE };
