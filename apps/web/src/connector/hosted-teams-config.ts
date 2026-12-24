// Hosted browser evaluation: no provider password, cookie, token or stream key in Loop.
type Owner = Readonly<{organizationId:string;userId:string;systemRole:string}>;
type Viewer = Readonly<{organizationId:string;userId:string;viewerUrl:string}>;

// Deployment-provided, distinct origins under EMG's dedicated hosted-browser DNS zone.
// The remote gateway MUST independently authenticate each HTTP/WebSocket request to
// that owner's stream. This allowlist is not a replacement for gateway authorization.
export function hostedTeamsViewer(owner:Owner,env:Record<string,string|undefined>=process.env):Viewer|null {
 if(env.LOOP_HOSTED_TEAMS_ENABLED!=='true'||owner.systemRole!=='OWNER'||!owner.organizationId||!owner.userId)return null;
 const owners=new Set((env.LOOP_CONNECT_ALLOWED_USER_IDS??'').split(',').map(x=>x.trim()).filter(Boolean));
 if(!owners.has(owner.userId))return null;
 try{
  const raw:unknown=JSON.parse(env.LOOP_HOSTED_TEAMS_VIEWERS??'[]');
  if(!Array.isArray(raw)||raw.length<1||raw.length>2)return null;
  const users=new Set<string>(),origins=new Set<string>();
  const entries:Viewer[]=[];
  for(const x of raw){
   if(!x||typeof x!=='object'||Object.keys(x).sort().join(',')!=='organizationId,userId,viewerUrl')return null;
   const {organizationId,userId,viewerUrl}=x;
   if(typeof organizationId!=='string'||!organizationId||typeof userId!=='string'||!owners.has(userId)||typeof viewerUrl!=='string')return null;
   const url=new URL(viewerUrl);
   // Exact stable HTTPS origin only. Gateway root serves the interactive viewer.
   // No query, fragment, credentials, port, wildcard, dynamic destination or bearer link.
   if(url.protocol!=='https:'||url.port||url.username||url.password||url.search||url.hash||
    url.pathname!=='/'||viewerUrl!==url.origin+'/'||!(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.teams-browser\.emgloop\.com$/.test(url.hostname))||
    users.has(userId)||origins.has(url.origin))return null;
   users.add(userId);origins.add(url.origin);entries.push({organizationId,userId,viewerUrl});
  }
  return entries.find(x=>x.organizationId===owner.organizationId&&x.userId===owner.userId)??null;
 }catch{return null;}
}
