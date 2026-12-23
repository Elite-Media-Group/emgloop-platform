import { repositories, type Resource } from '@emgloop/database';
import { personalClients } from '../../../../connector/personal-config';
import { TOKEN_SHAPE } from '../../../../connector/config';
import { connectorAuth } from '../../../../connector/runtime';
import { financialTotals, personalRequest, validWindow } from '../../../../connector/personal-operations';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store'};
const err=(status:number)=>new Response(null,{status,headers});
export async function POST(request:Request) {
  const configs=personalClients();
  if(!configs.length) return err(404);
  const clientId=request.headers.get('x-loop-client-id');
  const config=configs.find(c=>c.clientId===clientId);
  const bearer=/^Bearer ([A-Za-z0-9_-]+)$/i.exec(request.headers.get('authorization')??'')?.[1];
  if(!config||!bearer||!TOKEN_SHAPE.test(bearer)) return err(401);
  if(request.headers.has('origin')||!request.headers.get('content-type')?.startsWith('application/json')) return err(403);
  try {
    const principal=await connectorAuth.authenticate(bearer,config,config.allowedUsers);
    if(!principal||principal.systemRole!=='OWNER') return err(401);
    if(!await connectorAuth.takeThrottle('personal:'+principal.connectionId,60)) return err(429);
    const reader=request.body?.getReader(); if(!reader) return err(400);
    let size=0; const chunks:Uint8Array[]=[];
    for(;;){const n=await reader.read(); if(n.done)break;size+=n.value.length;if(size>2048){await reader.cancel();return err(413);}chunks.push(n.value);}
    let raw:unknown;try{raw=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return err(400);}
    const parsed=personalRequest.safeParse(raw);if(!parsed.success)return err(400);
    const a=parsed.data;
    const resource:Resource=a.operation==='team_counts'?'users':a.operation==='integration_counts'?'integrations':a.operation==='marketplace_totals'?'intelligence':'organizations';
    if(!await repositories.iam.can({organizationId:principal.organizationId,userId:principal.userId,resource,action:'view'})) return err(403);
    let result:unknown;
    if(a.operation==='connection_status') result={state:'AUTHORIZED',role:'OWNER',scope:'aggregate-read-only'};
    else if(a.operation==='team_counts') {const rows=await repositories.iam.listUsers(principal.organizationId);result={total:rows.length};}
    else if(a.operation==='integration_counts') {const rows=await repositories.integrations.listConnections(principal.organizationId);result={total:rows.length};}
    else {
      if(!validWindow(a.start,a.end))return err(400);
      const r=await repositories.marketplaceCalls.aggregateHistoryWindow(principal.organizationId,new Date(a.start),new Date(a.end));
      result={start:a.start,end:a.end,...financialTotals(r)};
    }
    await repositories.audit.record({organizationId:principal.organizationId,userId:principal.userId,action:'connector.personal_read',entityType:'LoopConnectorGrant',entityId:principal.connectionId,metadata:{operation:a.operation}});
    return Response.json(result,{headers});
  }catch{return err(503);}
}
