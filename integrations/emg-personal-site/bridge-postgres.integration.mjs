import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import repoModule from '../../packages/database/src/repositories/connector-auth.repository.ts';
import tokenModule from '../../apps/web/src/app/api/connector/token/route.ts';
import personalModule from '../../apps/web/src/app/api/connector/personal/route.ts';
import expandedModule from '../../apps/web/src/app/api/connector/personal/operations/route.ts';
import worker from './worker.mjs';
const url=new URL(process.env.DATABASE_URL);assert.equal(url.hostname,'127.0.0.1');assert.equal(url.pathname,'/connector_test');
const db=new PrismaClient(),repo=new repoModule.ConnectorAuthRepository(db),realFetch=globalThis.fetch;
const org=await db.organization.create({data:{name:'Synthetic two owner E2E',slug:'two-owner-test-'+Date.now()}});
let vaults=[];
try{
 const create=async suffix=>{const u=await db.user.create({data:{organizationId:org.id,email:suffix+'@example.invalid',status:'ACTIVE',metadata:{systemRole:'OWNER'}}});await db.organizationMembership.create({data:{organizationId:org.id,userId:u.id,systemRole:'OWNER',status:'ACTIVE'}});return u.id};
 const owners=await Promise.all([create('a'),create('b')]),resource='https://app.emgloop.com/api/connector/personal';
 const records=owners.map((id,i)=>({clientId:randomBytes(32).toString('base64url'),redirectUri:'https://owner-'+i+'.example.invalid/loop/callback',userId:id}));
 Object.assign(process.env,{LOOP_CONNECT_ENABLED:'false',LOOP_CONNECT_ORIGIN:'https://app.emgloop.com',LOOP_CONNECT_ALLOWED_USER_IDS:owners.join(','),LOOP_PERSONAL_BRIDGE_ENABLED:'true',LOOP_PERSONAL_OPERATIONS_ENABLED:'true',LOOP_PERSONAL_BRIDGE_CLIENTS:JSON.stringify(records)});
 globalThis.fetch=async(url,options)=>{
   const target=new URL(url);assert.equal(target.origin,'https://app.emgloop.com');
   const req=new Request(url,options);
   if(target.pathname==='/api/connector/token')return tokenModule.POST(req);
   if(target.pathname==='/api/connector/personal')return personalModule.POST(req);
   if(target.pathname==='/api/connector/personal/operations')return expandedModule.POST(req);
   throw Error('Unexpected network destination');
 };
 const clients=records.map((record,i)=>{
  const d=new DatabaseSync(':memory:');vaults.push(d);d.exec(readFileSync('./integrations/emg-personal-site/migrations/0001_vault.sql','utf8'));
  const DB={prepare(sql){return {bind(...args){return {first:async()=>d.prepare(sql).get(...args),run:async()=>({meta:{changes:Number(d.prepare(sql).run(...args).changes)}})}}}}};
  const origin=new URL(record.redirectUri).origin,uid='synthetic-site-owner-'+i,env={DB,LOOP_SITE_ORIGIN:origin,LOOP_CLIENT_ID:record.clientId,LOOP_VAULT_KEY:randomBytes(32).toString('base64url')};
  const req=(path,method='GET',body,user=uid)=>new Request(origin+path,{method,headers:{'oai-authenticated-user-id':user,...(method==='POST'?{origin,'content-type':'application/json'}:{})},body});
  return {record,d,uid,env,req};
 });
 const begin=async(c)=>{const page=await worker.fetch(c.req('/'),c.env);assert.equal(page.status,200);const csrf=(await page.text()).match(/name="csrf" value="([^"]+)"/)[1];const r=await worker.fetch(new Request(c.env.LOOP_SITE_ORIGIN+'/loop/start',{method:'POST',headers:{'oai-authenticated-user-id':c.uid,origin:c.env.LOOP_SITE_ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({csrf})}),c.env);assert.equal(r.status,303);return new URL(r.headers.get('location'));};
 const callback=(a,code)=>'/loop/callback?'+new URLSearchParams({state:a.searchParams.get('state'),iss:'https://app.emgloop.com',code});
 const issue=async(c,a,user=c.record.userId)=>repo.issueCode({organizationId:org.id,userId:user},{clientId:c.record.clientId,resource:a.searchParams.get('resource'),redirectUri:c.record.redirectUri,challenge:a.searchParams.get('code_challenge')});
 const call=async(c,name,args={},user=c.uid)=>{const r=await worker.fetch(c.req('/mcp','POST',JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}),user),c.env);return (await r.json()).result;};
 const a=await begin(clients[0]),b=await begin(clients[1]);
 const codeA=await issue(clients[0],a),codeB=await issue(clients[1],b);
 // Actual callback handlers reject different identity and invalid state before token exchange.
 const mismatched=await worker.fetch(clients[0].req(callback(a,codeA),'GET',undefined,'wrong-site-user'),clients[0].env);assert.match(await mismatched.text(),/expired/);
 const wrongState=await worker.fetch(clients[1].req(callback(a,codeA)),clients[1].env);assert.equal(wrongState.status,400);
 assert.equal((await worker.fetch(clients[0].req(callback(a,codeA)),clients[0].env)).status,303);
 assert.equal((await worker.fetch(clients[1].req(callback(b,codeB)),clients[1].env)).status,303);
 for(const c of clients){
   assert.match((await call(c,'loop_connection_status')).content[0].text,/AUTHORIZED/);
   assert.equal((await call(c,'loop_team_count')).isError,undefined);
   assert.equal((await call(c,'loop_integration_count')).isError,undefined);
   assert.equal((await call(c,'loop_marketplace_totals',{start:'2026-12-20T00:00:00Z',end:'2026-12-21T00:00:00Z'})).isError,undefined);
   assert.equal((await call(c,'loop_search_customers')).isError,true);
   assert.equal((await call(c,'loop_connection_status',{},'wrong-site-user')).isError,true);
 }
 const aRow=await db.loopConnectorGrant.findFirstOrThrow({where:{userId:owners[0],clientId:records[0].clientId}});
 const bRow=await db.loopConnectorGrant.findFirstOrThrow({where:{userId:owners[1],clientId:records[1].clientId}});
 assert.notEqual(aRow.id,bRow.id);
 // Force the locally held vault's expiry, exercising real refresh rotation.
 const c=clients[0],encrypted=c.d.prepare('SELECT tokens FROM loop_vault WHERE user_id=?').get(c.uid).tokens;
 const [iv,ct]=encrypted.split('.'),key=await crypto.subtle.importKey('raw',Buffer.from(c.env.LOOP_VAULT_KEY,'base64url'),'AES-GCM',false,['encrypt','decrypt']);
 const aad=Buffer.from(c.uid+':tokens');
 const raw=JSON.parse(Buffer.from(await crypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(iv,'base64url'),additionalData:aad},key,Buffer.from(ct,'base64url'))).toString());
 raw.expires=Date.now()-1000;const nextIv=randomBytes(12);const ct2=Buffer.from(await crypto.subtle.encrypt({name:'AES-GCM',iv:nextIv,additionalData:aad},key,Buffer.from(JSON.stringify(raw))));
 c.d.prepare('UPDATE loop_vault SET tokens=? WHERE user_id=?').run(nextIv.toString('base64url')+'.'+ct2.toString('base64url'),c.uid);
 assert.match((await call(c,'loop_connection_status')).content[0].text,/AUTHORIZED/);
 const changed=await db.loopConnectorGrant.findUniqueOrThrow({where:{id:aRow.id}});assert.notEqual(changed.accessHash,aRow.accessHash);
 assert.equal(await repo.revoke({organizationId:org.id,userId:owners[0]},aRow.id),true);
 assert.equal((await call(c,'loop_connection_status')).isError,true);
 assert.match((await call(clients[1],'loop_connection_status')).content[0].text,/AUTHORIZED/);
 // An existing v1 bearer remains valid only for v1, never for expanded reads.
 const cB=clients[1];cB.env.LOOP_PERSONAL_OPERATIONS='true';
 assert.equal((await call(cB,'loop_team_roster')).isError,true);
 assert.equal((await call(cB,'loop_team_count')).isError,undefined);
 const v2=await begin(cB);assert.equal(v2.searchParams.get('resource'),resource+'/operations');
 const v2code=await issue(cB,v2);
 assert.equal((await worker.fetch(cB.req(callback(v2,v2code)),cB.env)).status,303);
 const status=await call(cB,'loop_connection_status');assert.match(status.content[0].text,/business-operations-v2/);
 assert.equal((await call(cB,'loop_team_roster')).isError,undefined);
 assert.equal((await call(cB,'loop_team_roster',{organizationId:'other'})).isError,true);
 assert.equal((await call(cB,'loop_team_roster',{},'wrong-site-user')).isError,true);
 const w=await db.workflow.create({data:{organizationId:org.id,name:'Synthetic test workflow',isActive:true}});
 const change={kind:'workflow_pause',workflowId:w.id};
 const prepared=await call(cB,'loop_prepare_change',{change});assert.equal(prepared.isError,undefined);
 const {approvalId}=JSON.parse(prepared.content[0].text);
 assert.equal((await call(cB,'loop_apply_change',{change,approvalId})).isError,true);
 assert.equal((await db.workflow.findUniqueOrThrow({where:{id:w.id}})).isActive,true);
 assert.equal(await repo.approve({organizationId:org.id,userId:owners[0]},approvalId),false);
 assert.equal(await repo.approve({organizationId:org.id,userId:owners[1]},approvalId),true);
 assert.equal((await call(cB,'loop_apply_change',{change:{...change,workflowId:'different'},approvalId})).isError,true);
 assert.equal((await call(cB,'loop_apply_change',{change,approvalId})).isError,undefined);
 assert.equal((await db.workflow.findUniqueOrThrow({where:{id:w.id}})).isActive,false);
 assert.equal((await call(cB,'loop_apply_change',{change,approvalId})).isError,true);
 console.log('PASS: expanded grant requires fresh authorization; old grant stays readable; owner-specific approval, exact args, and single-use execution verified.');
 console.log('PASS: two actual Worker callback handlers + real Loop token and API handlers on isolated PostgreSQL; four operations per owner, wrong-state/user rejection, real refresh rotation and independent revocation.');
} finally{globalThis.fetch=realFetch;for(const d of vaults)d.close();await db.organization.delete({where:{id:org.id}});await db.$disconnect();}
