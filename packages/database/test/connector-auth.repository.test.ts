import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient, LoopConnectorGrant } from '@prisma/client';
import { ConnectorAuthRepository, connectorPkceChallenge } from '../src/repositories/connector-auth.repository';

// In-memory repository port, not a database integration/concurrency test.
function fixture() {
  const now=new Date('2026-12-23T00:00:00Z');
  const grants:LoopConnectorGrant[]=[];
  const refreshes:{hash:string;grantId:string;usedAt:Date|null}[]=[];
  const principal={organizationId:'tenant',userId:'owner-a'};
  const other={organizationId:'tenant',userId:'owner-b'};
  const client={clientId:'test-client',resource:'https://loop.example.test/api/connector/mcp'};
  const redirectUri='https://chatgpt.com/connector_platform_oauth_redirect';
  const verifier='a'.repeat(43);
  const allowed=[principal.userId,other.userId];
  const disabled=new Set<string>();
  const match=(record:Record<string,unknown>,where:Record<string,unknown>)=>Object.entries(where).every(([key,value])=>{
    if(value&&typeof value==='object'&&'gt' in value)return Number(record[key])>Number(value.gt);
    return record[key]===value;
  });
  const db={
    $transaction:async(fn:(tx:unknown)=>unknown)=>fn(db),
    user:{findFirst:async({where}:{where:{id:string;organizationId:string}})=>({id:where.id,organizationId:where.organizationId,status:disabled.has(where.id)?'DISABLED':'ACTIVE',metadata:{systemRole:'OWNER'},createdAt:now})},
    organizationMembership:{findFirst:async({where}:{where:{userId:string;organizationId:string}})=>({id:'member-'+where.userId,...where,status:disabled.has(where.userId)?'DISABLED':'ACTIVE',systemRole:'OWNER',effectiveFrom:new Date(0),effectiveTo:null})},
    auditLog:{create:async()=>({})},
    loopConnectorGrant:{
      create:async({data}:{data:Partial<LoopConnectorGrant>})=>{const grant={id:'g'+grants.length,accessHash:null,accessExpiresAt:null,revokedAt:null,createdAt:now,lastUsedAt:null,...data} as LoopConnectorGrant;grants.push(grant);return grant;},
      findUnique:async({where}:{where:Record<string,unknown>})=>{const row=grants.find(g=>match(g,where));return row?{...row}:null;},
      updateMany:async({where,data}:{where:Record<string,unknown>;data:Partial<LoopConnectorGrant>})=>{let count=0;for(const g of grants)if(match(g,where)){Object.assign(g,data);count++;}return {count};},
    },
    loopConnectorRefreshToken:{
      create:async({data}:{data:{hash:string;grantId:string}})=>{refreshes.push({...data,usedAt:null});return data;},
      findUnique:async({where}:{where:{hash:string}})=>{const r=refreshes.find(x=>x.hash===where.hash);return r?{...r,grant:{...grants.find(g=>g.id===r.grantId)}}:null;},
      updateMany:async({where,data}:{where:{hash:string;usedAt:null};data:{usedAt:Date}})=>{const r=refreshes.find(x=>x.hash===where.hash&&x.usedAt===null);if(!r)return{count:0};r.usedAt=data.usedAt;return{count:1};},
    },
  };
  const repository=new ConnectorAuthRepository(db as unknown as PrismaClient);
  async function issue(p=principal) { const code=await repository.issueCode(p,{...client,redirectUri,challenge:connectorPkceChallenge(verifier)},now);assert.ok(code);return code; }
  async function exchange(code:string) {const r=await repository.exchange({...client,code,redirectUri,verifier},allowed,now);assert.ok(r);return r;}
  return {repository,now,client,redirectUri,verifier,allowed,principal,other,disabled,issue,exchange,grants};
}

test('code is hashed, single-use, audience-bound and PKCE-bound',async()=>{
  const f=fixture(),code=await f.issue();
  assert.notEqual(f.grants[0]?.codeHash,code);
  const binding={...f.client,code,redirectUri:f.redirectUri,verifier:f.verifier};
  assert.equal(await f.repository.exchange({...binding,verifier:'b'.repeat(43)},f.allowed,f.now),null);
  assert.equal(await f.repository.exchange({...binding,resource:'https://wrong.example'},f.allowed,f.now),null);
  const result=await f.exchange(code);
  assert.notEqual(f.grants[0]?.accessHash,result.access_token);
  assert.equal(await f.repository.exchange(binding,f.allowed,f.now),null);
  assert.equal((await f.repository.authenticate(result.access_token,f.client,f.allowed,f.now))?.userId,f.principal.userId);
});

test('refresh rotates credentials, replay revokes only original grant',async()=>{
  const f=fixture(),a=await f.exchange(await f.issue()),b=await f.exchange(await f.issue(f.other));
  const later=new Date(f.now.getTime()+16*60_000);
  assert.equal(await f.repository.authenticate(a.access_token,f.client,f.allowed,later),null);
  const renewed=await f.repository.refresh({...f.client,token:a.refresh_token},f.allowed,later);
  assert.ok(renewed);
  assert.equal((await f.repository.authenticate(renewed.access_token,f.client,f.allowed,later))?.userId,f.principal.userId);
  assert.equal(await f.repository.refresh({...f.client,token:a.refresh_token},f.allowed,later),null);
  assert.equal(await f.repository.authenticate(renewed.access_token,f.client,f.allowed,later),null);
  assert.equal((await f.repository.authenticate(b.access_token,f.client,f.allowed,f.now))?.userId,f.other.userId);
});

test('role change / disable and allowlist removal deny even an unexpired access token',async()=>{
  const f=fixture(),a=await f.exchange(await f.issue());
  assert.equal(await f.repository.authenticate(a.access_token,f.client,[f.other.userId],f.now),null);
  f.disabled.add(f.principal.userId);
  assert.equal(await f.repository.authenticate(a.access_token,f.client,f.allowed,f.now),null);
  assert.equal(await f.repository.refresh({...f.client,token:a.refresh_token},f.allowed,f.now),null);
});
