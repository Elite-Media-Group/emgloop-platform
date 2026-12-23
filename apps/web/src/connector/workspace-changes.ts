import 'server-only';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { prisma, repositories, type Resource, type Action } from '@emgloop/database';
import { createOperationGateway, type ConnectionPrincipal, type Operation } from './operation-gateway';
import { connectorAuth } from './runtime';
import type { ConnectConfig } from './config';

const id=z.string().min(1).max(128);
const schemas={
  customer_tag:z.object({kind:z.literal('customer_tag'),customerId:id,tag:z.string().trim().min(1).max(60),present:z.boolean()}).strict(),
  work_comment:z.object({kind:z.literal('work_comment'),workId:id,body:z.string().trim().min(1).max(2000)}).strict(),
  workflow_pause:z.object({kind:z.literal('workflow_pause'),workflowId:id}).strict(),
  booking_publish:z.object({kind:z.literal('booking_publish'),eventId:id,published:z.boolean()}).strict(),
};
export const workspaceChange=z.discriminatedUnion('kind',[schemas.customer_tag,schemas.work_comment,schemas.workflow_pause,schemas.booking_publish]);
type Change=z.infer<typeof workspaceChange>;
const name=(a:Change)=>'workspace_change_'+a.kind+'_v1';
const canonical=(a:Change)=>JSON.stringify(a);
const hash=(a:Change)=>createHash('sha256').update(canonical(a)).digest('hex');
function permission(a:Change):{resource:Resource;action:Action}{
  switch(a.kind){
    case 'customer_tag':return{resource:'customers',action:'update'};
    case 'work_comment':return{resource:'work',action:'update'};
    case 'workflow_pause':return{resource:'workflows',action:'update'};
    case 'booking_publish':return{resource:'employeeIntelligence',action:'update'};
  }
}
const can=(p:ConnectionPrincipal,x:{resource:Resource;action:Action})=>repositories.iam.can({organizationId:p.organizationId,userId:p.userId,...x});

// Every preview resolves the record under the authenticated actor's tenant/own-user boundary.
async function preview(p:ConnectionPrincipal,a:Change){
  switch(a.kind){
    case 'customer_tag':{
      if(!await can(p,{resource:'customers',action:'view'}))return null;
      const r=await repositories.crm.getConnectorCustomer(p.organizationId,a.customerId);
      return r?{record:r.name,operation:a}:null;
    }
    case 'work_comment':{
      if(!await can(p,{resource:'work',action:'view'}))return null;
      const r=await repositories.work.getWorkInstance(p.organizationId,a.workId);
      return r?{record:r.title,operation:a,visibility:'internal'}:null;
    }
    case 'workflow_pause':{
      if(!await can(p,{resource:'workflows',action:'view'}))return null;
      const r=await repositories.workflows.getWorkflow(p.organizationId,a.workflowId);
      return r?{record:r.name,operation:a,impact:'Stops future automatic workflow execution; does not undo prior actions.'}:null;
    }
    case 'booking_publish':{
      if(!await can(p,{resource:'employeeIntelligence',action:'view'}))return null;
      const r=await prisma.employeeBookingEventType.findFirst({where:{id:a.eventId,profileUserId:p.userId,profile:{user:{organizationId:p.organizationId}}},select:{title:true}});
      return r?{record:r.title,operation:a,impact:'Changes the public availability of your own booking event type.'}:null;
    }
  }
}
async function execute(p:ConnectionPrincipal,a:Change){
  if(!await preview(p,a))throw Error('NOT_FOUND');
  switch(a.kind){
    case 'customer_tag':{
      const r=a.present?await repositories.crm.addTag(p.organizationId,a.customerId,a.tag):await repositories.crm.removeTag(p.organizationId,a.customerId,a.tag);
      if(!r)throw Error('NOT_FOUND');
      break;
    }
    case 'work_comment':
      await repositories.work.addWorkComment({organizationId:p.organizationId,workInstanceId:a.workId,userId:p.userId,body:a.body,visibility:'internal'});
      break;
    case 'workflow_pause':
      if(!await repositories.workflows.setActive(p.organizationId,a.workflowId,false))throw Error('NOT_FOUND');
      break;
    case 'booking_publish':{
      const r=await prisma.employeeBookingEventType.updateMany({where:{id:a.eventId,profileUserId:p.userId,profile:{user:{organizationId:p.organizationId}}},data:{isPublished:a.published}});
      if(r.count!==1)throw Error('NOT_FOUND');
      break;
    }
  }
  await repositories.audit.record({organizationId:p.organizationId,userId:p.userId,action:'connector.workspace_change',entityType:'LoopConnectorGrant',entityId:p.connectionId,metadata:{operation:a.kind,argumentHash:hash(a)}});
  return {status:'APPLIED',operation:a.kind};
}

export function workspaceChanges(config:ConnectConfig,bearer:string){
  const auth=async()=>{
    const p=await connectorAuth.authenticate(bearer,config,config.allowedUsers);
    return config.resource.endsWith('/personal/operations')&&p?.systemRole!=='OWNER'?null:p;
  };
  const operations=Object.keys(schemas).map(kind=>{
    // The discriminated validator produces the actual permission; this table is
    // closed and does not accept route names, SQL, arbitrary methods or resources.
    const permissionByKind:Record<string,{resource:Resource;action:Action}>={
      customer_tag:{resource:'customers',action:'update'},work_comment:{resource:'work',action:'update'},
      workflow_pause:{resource:'workflows',action:'update'},booking_publish:{resource:'employeeIntelligence',action:'update'},
    };
    const perm=permissionByKind[kind]!;
    return {name:'workspace_change_'+kind+'_v1',permission:perm,effect:'write',
      parse:(raw:unknown)=>{const r=workspaceChange.safeParse(raw);return r.success&&r.data.kind===kind?r.data:null;},
      execute:async(p,a)=>{const r=workspaceChange.parse(a);return execute(p,r);}
    } satisfies Operation;
  });
  const dispatch=createOperationGateway(operations,{authenticate:auth,can,consumeApproval:(p,op,args,approvalId)=>{
    const a=workspaceChange.parse(args);return connectorAuth.consumeApproval(p,op,hash(a),approvalId);
  }});
  return {
    async prepare(change:unknown){
      const a=workspaceChange.parse(change),p=await auth();
      if(!p||!await can(p,permission(a)))return null;
      const detail=await preview(p,a);if(!detail)return null;
      const approval=await connectorAuth.requestApproval(p,name(a),hash(a),JSON.stringify(detail));
      return approval?{approvalId:approval.id,expiresAt:approval.expiresAt.toISOString(),approvalUrl:config.issuer+'/app/connections/chatgpt',status:'PENDING_HUMAN_APPROVAL'}:null;
    },
    async apply(change:unknown,approvalId:string){
      const a=workspaceChange.parse(change);
      return dispatch({bearer,operation:name(a),args:a,approvalId});
    }
  };
}
