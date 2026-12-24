import { prisma,repositories,type Resource } from '@emgloop/database';
import { expandedPersonalClients,communicationsPersonalClients } from '../../../../../connector/personal-config';
import { TOKEN_SHAPE } from '../../../../../connector/config';
import { connectorAuth } from '../../../../../connector/runtime';
import { expandedRequest } from '../../../../../connector/personal-expanded';
import { financialTotals,validWindow } from '../../../../../connector/personal-operations';
import { workspaceChanges } from '../../../../../connector/workspace-changes';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store'};
const err=(status:number)=>new Response(null,{status,headers});
const paginate=<T>(rows:T[],page:number,limit:number)=>({total:rows.length,page,items:rows.slice((page-1)*limit,page*limit)});
export async function POST(request:Request){
 const communications=new URL(request.url).pathname==='/api/connector/personal/communications';
 const configs=communications?communicationsPersonalClients():expandedPersonalClients();if(!configs.length)return err(404);
 const config=configs.find(c=>c.clientId===request.headers.get('x-loop-client-id'));
 const bearer=/^Bearer ([A-Za-z0-9_-]+)$/i.exec(request.headers.get('authorization')??'')?.[1];
 if(!config||!bearer||!TOKEN_SHAPE.test(bearer))return err(401);
 if(request.headers.has('origin')||!request.headers.get('content-type')?.startsWith('application/json'))return err(403);
 try{
  const principal=await connectorAuth.authenticate(bearer,config,config.allowedUsers);
  if(!principal||principal.systemRole!=='OWNER') return err(401);
  if(!await connectorAuth.takeThrottle('personal-expanded:'+principal.connectionId,60))return err(429);
  const reader=request.body?.getReader();if(!reader)return err(400);
  let size=0;const chunks:Uint8Array[]=[];
  for(;;){const n=await reader.read();if(n.done)break;size+=n.value.length;if(size>8192){await reader.cancel();return err(413);}chunks.push(n.value);}
  let raw:unknown;try{raw=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return err(400);}
  const parsed=expandedRequest.safeParse(raw);if(!parsed.success)return err(400);const a=parsed.data;
  const p=principal,org=p.organizationId;
  if((a.operation==='chat_connections'||a.operation==='telegram_followups')&&!config.communications)return err(403);
  if(a.operation==='prepare_change'||a.operation==='apply_change'){
   const changes=workspaceChanges(config,bearer);
   if(a.operation==='prepare_change'){const r=await changes.prepare(a.change);return r?Response.json(r,{headers}):err(403);}
   const r=await changes.apply(a.change,a.approvalId);return r.ok?Response.json(r.value,{headers}):err(403);
  }
  const permissions:Record<typeof a.operation,Resource>={connection_status:'organizations',team_counts:'users',integration_counts:'integrations',marketplace_totals:'intelligence',team_roster:'users',crm_customers:'customers',integrations:'integrations',creators:'organizations',work_types:'work',my_work:'work',work_detail:'work',workflows:'workflows',contact_center:'intelligence',own_booking:'employeeIntelligence',own_meetings:'employeeIntelligence',own_accounting:'intelligence',chat_connections:'sourceConnections',telegram_followups:'employeeIntelligence'};
  if(!await repositories.iam.can({organizationId:org,userId:p.userId,resource:permissions[a.operation],action:'view'}))return err(403);
  let result:unknown;
  switch(a.operation){
   case 'connection_status':result={state:'AUTHORIZED',role:'OWNER',scope:config.communications?'communications-v3':'business-operations-v2'};break;
   case 'chat_connections':case 'telegram_followups':{
    const {readCommunications}=await import('../../../../../connector/personal-communications');
    const r=await readCommunications(p,a.operation==='telegram_followups'?a.limit:null);
    if(!r)return err(403);
    const current=await connectorAuth.authenticate(bearer,config,config.allowedUsers);
    if(!current||current.connectionId!==p.connectionId||current.userId!==p.userId||current.organizationId!==p.organizationId||current.systemRole!=='OWNER')return err(401);
    result=r;break;
   }
   case 'team_counts':result={total:(await repositories.iam.listUsers(org)).length};break;
   case 'integration_counts':result={total:(await repositories.integrations.listConnections(org)).length};break;
   case 'marketplace_totals':if(!validWindow(a.start,a.end))return err(400);result={start:a.start,end:a.end,...financialTotals(await repositories.marketplaceCalls.aggregateHistoryWindow(org,new Date(a.start),new Date(a.end)))};break;
   case 'team_roster':result=paginate((await repositories.iam.listUsers(org)).map(r=>({id:r.id,name:r.name,status:r.status,role:r.systemRole})),a.page,a.limit);break;
   case 'crm_customers':{const r=await repositories.crm.listCustomers(org,{page:a.page,pageSize:a.limit});result={total:r.total,page:a.page,items:r.rows.map(x=>({id:x.id,status:x.status}))};break;}
   case 'integrations':result=paginate((await repositories.integrations.listConnections(org)).map(r=>({id:r.id,provider:r.provider,category:r.category,status:r.status,lastSyncedAt:r.lastSyncedAt})),a.page,a.limit);break;
   case 'creators':{const {creatorDomain}=await import('../../../../../creator/creator-runtime');result=paginate((await creatorDomain().records.roster(org)).map(r=>({id:r.profile.id,displayName:r.profile.displayName,handle:r.profile.handle,categories:r.profile.categories,needsEmg:r.needsEmg,needsCreator:r.needsCreator,inProduction:r.inProduction,dueSoon:r.dueSoon,contentCount:r.contentCount})),a.page,a.limit);break;}
   case 'work_types':result=paginate((await repositories.work.listWorkTypes(org)).map(r=>({id:r.id,name:r.name})),a.page,a.limit);break;
   case 'my_work':result=paginate((await repositories.work.listMyWork(p.userId,org)).map(r=>({id:r.id,title:r.title,status:r.status,expectedReturnAt:r.expectedReturnAt})),a.page,a.limit);break;
   case 'work_detail':{const r=await repositories.work.getWorkInstance(org,a.id);result=r?{id:r.id,title:r.title,status:r.status,expectedReturnAt:r.expectedReturnAt,stages:r.stages.map(s=>({id:s.id,name:s.name,status:s.status,dueAt:s.dueAt}))}:{state:'NOT_FOUND'};break;}
   case 'workflows':result=paginate((await repositories.workflows.listWorkflows(org)).map(r=>({id:r.id,name:r.name,isActive:r.isActive,lastRunStatus:r.lastRunStatus,lastRunAt:r.lastRunAt,runCount:r.runCount})),a.page,a.limit);break;
   case 'contact_center':{const {allowed:contactAllowed}=await import('../../../../app/admin/contact-center/costs/access');const {firms,period}=await import('../../../../contact-center/server');if(!contactAllowed(p))return err(403);result={month:period(),...paginate((await firms(prisma,org)).map(r=>({id:r.id,name:r.name,plan:r.plan,seats:r.seats,status:r.status,contacts:r.contacts,calls:r.calls})),a.page,a.limit)};break;}
   case 'own_booking':result={profile:await prisma.employeeBookingProfile.findFirst({where:{userId:p.userId,user:{organizationId:org}},select:{slug:true,isPublished:true,timeZone:true,notetakerDefault:true,eventTypes:{take:50,orderBy:{createdAt:'desc'},select:{id:true,slug:true,title:true,durationMinutes:true,isPublished:true}}}})};break;
   case 'own_meetings':{const {ownCaptures}=await import('../../../../../notetaker/capture');const rows=await prisma.meetingCapture.findMany({where:ownCaptures(p),orderBy:{createdAt:'desc'},take:a.limit+1,select:{id:true,status:true,meetingAt:true,createdAt:true}});result={items:rows.slice(0,a.limit),truncated:rows.length>a.limit};break;}
   case 'own_accounting':{const {readConnectorBookSnapshot}=await import('../../../../app/admin/accounting/server');const r=await readConnectorBookSnapshot(p,a.page,a.limit);result=r?{company:r.company,asOf:r.asOf,bookDate:r.bookDate,totalInvoices:r.totalInvoices,page:r.page,items:r.items.map(i=>({id:i.id,number:i.number,date:i.date,due:i.due,total:i.total,open:i.open}))}:{state:'NOT_CONNECTED'};break;}
  }
  await repositories.audit.record({organizationId:org,userId:p.userId,action:'connector.personal_expanded_read',entityType:'LoopConnectorGrant',entityId:p.connectionId,metadata:{operation:a.operation}});
  return Response.json(result,{headers});
 }catch{return err(503);}
}
