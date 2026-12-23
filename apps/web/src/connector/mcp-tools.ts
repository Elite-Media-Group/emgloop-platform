import 'server-only';
import { createHash } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { repositories, prisma, PIPELINE_STATUSES, type Resource, type Action, type PipelineStatus } from '@emgloop/database';
import { connectorAuth } from './runtime';
import { createOperationGateway, type ConnectionPrincipal, type Operation } from './operation-gateway';
import { creatorDomain } from '../creator/creator-runtime';
import { allowed as contactCenterAllowed } from '../app/app/admin/contact-center/costs/access';
import { firms, period } from '../app/contact-center/server';
import { loadYourDay } from '../daily-loop/your-day';
import { ownCaptures } from '../notetaker/capture';
import { readConnectorBookSnapshot } from '../app/app/admin/accounting/server';
import { workspaceChange, workspaceChanges } from './workspace-changes';
import type { ConnectConfig } from './config';

const digest = (customerId: string, status: string) => createHash('sha256').update(JSON.stringify({ customerId, status })).digest('hex');
const stageArgs = z.object({ customerId: z.string().min(1).max(128), status: z.string().refine(v => PIPELINE_STATUSES.includes(v as PipelineStatus)) }).strict();
const approvedArgs = stageArgs.extend({ approvalId: z.string().min(1).max(128) }).strict();
const empty = z.object({}).strict();
const limit = z.number().int().min(1).max(50).default(25);
const page = z.number().int().min(1).max(10000).default(1);
const readResult = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });
const error = (code: string) => ({ isError: true, content: [{ type: 'text' as const, text: code }] });
const can = (p: ConnectionPrincipal, permission: { resource: Resource; action: Action }) => repositories.iam.can({ organizationId: p.organizationId, userId: p.userId, ...permission });

export function createLoopMcp(config: ConnectConfig, bearer: string) {
  const server = new McpServer({ name: 'EMG Loop Connect', version: '0.1.0' });
  const auth = () => connectorAuth.authenticate(bearer, config, config.allowedUsers);
  const registerRead = <S extends z.ZodObject<z.ZodRawShape>>(name: string, description: string, schema: S, resource: Resource,
    read: (principal: ConnectionPrincipal, args: z.output<S>) => Promise<unknown>) => {
    server.registerTool(name, { description, inputSchema: schema as z.ZodObject<z.ZodRawShape>, annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } },
      async (args: unknown) => {
        try {
          const principal = await auth();
          if (!principal) return error('UNAUTHENTICATED');
          if (!await can(principal, { resource, action: 'view' })) return error('FORBIDDEN');
          const parsed = schema.safeParse(args);
          if (!parsed.success) return error('INVALID_ARGUMENTS');
          const result = await read(principal, parsed.data);
          await repositories.audit.record({ organizationId: principal.organizationId, userId: principal.userId,
            action: 'connector.tool_read', entityType: 'LoopConnectorGrant', entityId: principal.connectionId, metadata: { tool: name } });
          return readResult(result);
        } catch { return error('READ_FAILED'); }
      });
  };
  registerRead('loop_connection_status', 'Verify your current Loop organization and independent authorized connection.', empty, 'organizations', async p => ({
    organizationId: p.organizationId, userId: p.userId, systemRole: p.systemRole, connectionId: p.connectionId,
    connectionState: 'AUTHORIZED', capabilities: 'Initial tools only; consult tools/list for enabled operations.',
  }));
  registerRead('loop_list_members', 'List Loop team members and account status, up to 50 per page.', z.object({ page, limit }).strict(), 'users', async (p, a) => {
    const rows = await repositories.iam.listUsers(p.organizationId);
    return { total: rows.length, page: a.page, members: rows.slice((a.page-1)*a.limit, a.page*a.limit) };
  });
  registerRead('loop_search_customers', 'Search CRM customer records, tenant-scoped and paginated.', z.object({ search: z.string().max(120).optional(), page, limit }).strict(), 'customers', async (p,a) => {
    const result = await repositories.crm.listCustomers(p.organizationId, { search: a.search, page: a.page, pageSize: a.limit });
    return { ...result, rows: result.rows.map(r => ({ id:r.id, name:r.name, company:r.company, status:r.status, city:r.city, state:r.state, tags:r.tags })) };
  });
  registerRead('loop_list_integrations', 'Read integration connection status only; credentials and configuration are excluded.', z.object({ page, limit }).strict(), 'integrations', async (p,a) => {
    const rows = await repositories.integrations.listConnections(p.organizationId);
    return { total: rows.length, page: a.page, items: rows.slice((a.page-1)*a.limit,a.page*a.limit).map(r => ({ id:r.id, category:r.category, provider:r.provider, displayName:r.displayName, status:r.status, lastSyncedAt:r.lastSyncedAt })) };
  });
  registerRead('loop_recent_calls', 'Read recent marketplace call summaries, not financial totals; requested window at most 7 days.', z.object({ days:z.number().int().min(1).max(7).default(1), limit }).strict(), 'intelligence', async (p,a) => {
    const until = new Date(), since = new Date(until.getTime()-a.days*86_400_000);
    const rows = await repositories.marketplaceCalls.listWindowSummaries(p.organizationId, since, until, a.limit + 1);
    return { since: since.toISOString(), until: until.toISOString(), truncated: rows.length>a.limit,
      items: rows.slice(0,a.limit).map(r => ({ ...r, sourceOccurredAt:r.sourceOccurredAt.toISOString() })) };
  });
  registerRead('loop_marketplace_financial_summary', 'Loop-recorded marketplace financial totals for an exact UTC time window; missing monetary values are withheld or marked partial, not source-reconciled.', z.object({ start: z.string().datetime(), end: z.string().datetime() }).strict(), 'intelligence', async (p,a) => {
    const start=new Date(a.start),end=new Date(a.end);
    if(end<=start||end.getTime()-start.getTime()>31*86_400_000) throw new Error('INVALID_WINDOW');
    const r=await repositories.marketplaceCalls.aggregateHistoryWindow(p.organizationId,start,end);
    const value=(cents:number,covered:number)=>({ reportedCents: covered===0?null:cents, coveredCalls:covered, coverage:covered===0?'UNKNOWN':covered===r.calls?'ALL_RECORDED_CALLS':'PARTIAL' });
    return { start:a.start,end:a.end,calls:r.calls,monetized:r.monetized,converted:r.converted,
      revenue:value(r.revenueCents,r.callsWithRevenue), payouts:value(r.payoutCents,r.callsWithPayout), costs:value(r.costCents,r.callsWithCost),
      source:'Loop-recorded marketplace calls; provider parity and ingestion completeness not established' };
  });
  registerRead('loop_list_creators', 'Read managed creator roster and production counts, excluding private contact, mail, and banking details.', z.object({page,limit}).strict(),'organizations',async(p,a)=>{
    const rows=await creatorDomain().records.roster(p.organizationId);
    return {total:rows.length,page:a.page,items:rows.slice((a.page-1)*a.limit,a.page*a.limit).map(r=>({
      id:r.profile.id,displayName:r.profile.displayName,handle:r.profile.handle,categories:r.profile.categories,
      needsEmg:r.needsEmg,needsCreator:r.needsCreator,inProduction:r.inProduction,dueSoon:r.dueSoon,contentCount:r.contentCount
    }))};
  });
  registerRead('loop_list_work_types', 'List organization work types, without underlying metadata.', z.object({ page, limit }).strict(), 'work', async (p,a) => {
    const rows = await repositories.work.listWorkTypes(p.organizationId);
    return { total: rows.length, page:a.page, items:rows.slice((a.page-1)*a.limit,a.page*a.limit).map(r => ({ id:r.id, name:r.name, description:r.description })) };
  });
  registerRead('loop_contact_center_workspaces','Read eligible Contact Center workspaces, seat limits and aggregate activity; no caller files, transcripts, agent passwords or configuration.',z.object({page,limit}).strict(),'intelligence',async(p,a)=>{
    if(!contactCenterAllowed(p)) throw new Error('FORBIDDEN');
    const rows=await firms(prisma,p.organizationId);
    return {month:period(),total:rows.length,page:a.page,items:rows.slice((a.page-1)*a.limit,a.page*a.limit).map(r=>({
      id:r.id,name:r.name,vertical:r.vertical,plan:r.plan,seats:r.seats,status:r.status,contacts:r.contacts,calls:r.calls,
      activeMembers:r.members.filter(m=>m.active).length,totalMembers:r.members.length,revision:r.revision
    }))};
  });
  registerRead('loop_own_calendar','Read your own cached calendar for today, with provider freshness. Cannot access another employee calendar.',empty,'employeeIntelligence',async p=>{
    const d=await loadYourDay(p,{allowRefresh:false});
    if(!d)return {state:'NOT_AVAILABLE'};
    const event=(e:typeof d.todaySchedule.timed[number])=>({eventId:e.eventId,summary:e.summary,startsAt:e.startsAt,endsAt:e.endsAt,allDay:e.allDay,startDate:e.startDate,endDateExclusive:e.endDateExclusive,status:e.status});
    return {zone:d.zone,today:d.today,freshness:d.freshness,lastSyncedAt:d.lastSyncedAt,
      timed:d.todaySchedule.timed.slice(0,50).map(event),allDay:d.todaySchedule.allDay.slice(0,50).map(event),
      truncated:d.todaySchedule.timed.length>50||d.todaySchedule.allDay.length>50};
  });
  registerRead('loop_own_notetaker_captures','Read the status of your own Notetaker captures, not recordings, transcripts, provider credentials or other employee meetings.',z.object({limit}).strict(),'employeeIntelligence',async(p,a)=>{
    const rows=await prisma.meetingCapture.findMany({where:ownCaptures(p),orderBy:{createdAt:'desc'},take:a.limit+1,select:{id:true,title:true,status:true,meetingAt:true,createdAt:true}});
    return {items:rows.slice(0,a.limit),truncated:rows.length>a.limit};
  });
  registerRead('loop_own_booking_settings','Read your own published booking profile and event types; no other employee calendar or booking guest PII.',empty,'employeeIntelligence',async p=>{
    const profile=await prisma.employeeBookingProfile.findFirst({where:{userId:p.userId,user:{organizationId:p.organizationId}},select:{
      slug:true,isPublished:true,timeZone:true,notetakerDefault:true,eventTypes:{take:50,orderBy:{createdAt:'desc'},select:{id:true,slug:true,title:true,durationMinutes:true,style:true,isPublished:true,notetakerPolicy:true}}
    }});
    return {profile};
  });
  registerRead('loop_own_accounting_snapshot','Read the Loop-stored QuickBooks invoice snapshot for your existing authorized accounting connection. Not a live QuickBooks refresh.',z.object({page,limit}).strict(),'intelligence',async(p,a)=>{
    const result=await readConnectorBookSnapshot(p,a.page,a.limit);
    return result??{state:'NOT_CONNECTED'};
  });
  registerRead('loop_list_workflows','Read organization CRM workflow names, activation and last-run status; excludes executable definitions.',z.object({page,limit}).strict(),'workflows',async(p,a)=>{
    const rows=await repositories.workflows.listWorkflows(p.organizationId);
    return {total:rows.length,page:a.page,items:rows.slice((a.page-1)*a.limit,a.page*a.limit)};
  });
  registerRead('loop_my_work_queue','Read your own active work queue and stage status.',z.object({page,limit}).strict(),'work',async(p,a)=>{
    const rows=await repositories.work.listMyWork(p.userId,p.organizationId);
    return {total:rows.length,page:a.page,items:rows.slice((a.page-1)*a.limit,a.page*a.limit).map(r=>({id:r.id,title:r.title,status:r.status,expectedReturnAt:r.expectedReturnAt,
      stages:r.stages.map(s=>({id:s.id,name:s.name,status:s.status,ownerUserId:s.ownerUserId,dueAt:s.dueAt}))}))};
  });
  registerRead('loop_get_work_item','Read a specific tenant-scoped work item and internal stage status; no raw metadata or comments.',z.object({id:z.string().min(1).max(128)}).strict(),'work',async(p,a)=>{
    const r=await repositories.work.getWorkInstance(p.organizationId,a.id);
    return r?{id:r.id,title:r.title,status:r.status,expectedReturnAt:r.expectedReturnAt,stages:r.stages.map(s=>({id:s.id,name:s.name,status:s.status,ownerUserId:s.ownerUserId,dueAt:s.dueAt}))}:{state:'NOT_FOUND'};
  });
  server.registerTool('loop_request_pipeline_status_change', { description: 'Prepare a CRM pipeline status change for approval in Loop. Does not change the CRM record. Open the returned approval URL and approve as yourself.', inputSchema: stageArgs, annotations: { readOnlyHint:false, destructiveHint:false, openWorldHint:false } }, async args => {
    try {
      const p = await auth();
      if (!p || !await can(p,{resource:'pipeline',action:'update'}) || !await can(p,{resource:'customers',action:'view'})) return error('FORBIDDEN');
      const parsed = stageArgs.safeParse(args);
      if (!parsed.success) return error('INVALID_ARGUMENTS');
      const { customerId, status } = parsed.data;
      const record = await repositories.crm.getConnectorCustomer(p.organizationId,customerId);
      if (!record) return error('NOT_FOUND');
      const approval = await connectorAuth.requestApproval(p, 'pipeline_status_v1', digest(customerId,status), JSON.stringify({ customerId, customer:record.name, newStatus:status }));
      if (!approval) return error('APPROVAL_FAILED');
      return readResult({ approvalId: approval.id, expiresAt:approval.expiresAt.toISOString(), approvalUrl:config.issuer+'/app/connections/chatgpt', status:'PENDING_HUMAN_APPROVAL' });
    } catch { return error('APPROVAL_FAILED'); }
  });
  const change: Operation = { name:'pipeline_status_v1', permission:{resource:'pipeline',action:'update'}, effect:'write',
    parse: a => { const r=stageArgs.safeParse(a); return r.success ? r.data : null; },
    execute: async (p,a) => {
      if (!await can(p,{resource:'customers',action:'view'})) throw new Error('FORBIDDEN');
      const user=await repositories.iam.getUser(p.organizationId,p.userId);
      if (!user) throw new Error('FORBIDDEN');
      const result=await repositories.crm.setPipelineStatus(p.organizationId,String(a.customerId),a.status as PipelineStatus,{userId:p.userId,name:user.name??user.email,systemRole:p.systemRole});
      if (!result) throw new Error('NOT_FOUND');
      return { id:result.id,status:String(a.status) };
    } };
  const dispatch=createOperationGateway([change],{
    authenticate:()=>auth(), can,
    consumeApproval:(p,operation,a,id)=>connectorAuth.consumeApproval(p,operation,digest(String(a.customerId),String(a.status)),id),
  });
  server.registerTool('loop_set_approved_pipeline_status', { description:'Execute the exact previously approved CRM pipeline status change. Requires an unexpired approval created and confirmed by this connection. Never invent an approval ID.', inputSchema:approvedArgs, annotations:{readOnlyHint:false,destructiveHint:true,openWorldHint:false} }, async a => {
    const result=await dispatch({bearer,operation:change.name,args:{customerId:a.customerId,status:a.status},approvalId:a.approvalId});
    return result.ok ? readResult(result.value) : error(result.code);
  });
  const changes=workspaceChanges(config,bearer);
  server.registerTool('loop_prepare_workspace_change',{
    description:'Prepare one explicit CRM tag change, internal work comment, workflow pause, or own booking-event publication change. Requires human approval in Loop; no business record is modified by preparation.',
    inputSchema:z.object({change:workspaceChange}).strict(),
    annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false}
  },async a=>{try{const r=await changes.prepare(a.change);return r?readResult(r):error('FORBIDDEN_OR_NOT_FOUND');}catch{return error('APPROVAL_FAILED');}});
  server.registerTool('loop_apply_workspace_change',{
    description:'Execute exactly the change confirmed by the current owner in Loop using its single-use, unexpired approval ID.',
    inputSchema:z.object({change:workspaceChange,approvalId:z.string().min(1).max(128)}).strict(),
    annotations:{readOnlyHint:false,destructiveHint:true,openWorldHint:false}
  },async a=>{try{const r=await changes.apply(a.change,a.approvalId);return r.ok?readResult(r.value):error(r.code);}catch{return error('EXECUTION_FAILED');}});
  return server;
}
