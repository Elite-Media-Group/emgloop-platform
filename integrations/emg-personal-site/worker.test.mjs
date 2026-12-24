import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{inventory,operation} from './worker.mjs';
test('four explicit read-only tools; no arbitrary methods',()=>{
 assert.equal(inventory.length,4);assert.ok(inventory.every(t=>t.annotations.readOnlyHint));
 for(const [name,args] of [['loop_search_customers',{}],['loop_team_count',{organizationId:'other'}],['loop_marketplace_totals',{start:'2026-01-01T00:00:00Z',end:'2026-12-01T00:00:00Z'}]])assert.throws(()=>operation(name,args));
 assert.deepEqual(operation('loop_team_count',{}),{operation:'team_counts'});
});
test('anonymous requests denied before any configuration or IO',async()=>{
 const response=await worker.fetch(new Request('https://test.example/mcp',{method:'POST'}),{});
 assert.equal(response.status,401);
});

import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {randomBytes,createHash} from 'node:crypto';
test('synthetic persistent authorization, identity isolation, rotating refresh and revoked response',async()=>{
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('./migrations/0001_vault.sql',import.meta.url),'utf8'));
 const D1={prepare(sql){return {bind(...args){return {first:async()=>db.prepare(sql).get(...args),run:async()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}})}}}}};
 const origin='https://owner-a.example.test',env={DB:D1,LOOP_SITE_ORIGIN:origin,LOOP_CLIENT_ID:'a-client-id-123456789012345',LOOP_VAULT_KEY:randomBytes(32).toString('base64url')};
 const identity=(id='owner-a')=>({'oai-authenticated-user-id':id});
 const request=(path,method='GET',id='owner-a',body)=>new Request(origin+path,{method,headers:{...identity(id),...(method==='POST'?{origin,'content-type':'application/json'}:{})},body});
 const portal=await worker.fetch(request('/'),env);assert.equal(portal.status,200);
 const csrf=(await portal.text()).match(/name="csrf" value="([^"]+)"/)[1];
 const start=await worker.fetch(new Request(origin+'/loop/start',{method:'POST',headers:{...identity(),origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({csrf})}),env);assert.equal(start.status,303);
 const auth=new URL(start.headers.get('location'));assert.equal(auth.searchParams.get('redirect_uri'),origin+'/loop/callback');
 const fakeCode=randomBytes(32).toString('base64url'),t1=randomBytes(32).toString('base64url'),r1=randomBytes(32).toString('base64url'),t2=randomBytes(32).toString('base64url'),r2=randomBytes(32).toString('base64url');
 let refreshes=0,revoked=false;
 const originalFetch=globalThis.fetch,originalNow=Date.now;let now=originalNow();Date.now=()=>now;
 globalThis.fetch=async(url,options)=>{
  if(url.endsWith('/token')){
   const p=options.body;
   assert.equal(p.get('client_id'),env.LOOP_CLIENT_ID);
   if(p.get('grant_type')==='authorization_code'){
    assert.equal(p.get('code'),fakeCode);
    assert.equal(createHash('sha256').update(p.get('code_verifier')).digest('base64url'),auth.searchParams.get('code_challenge'));
    return Response.json({access_token:t1,refresh_token:r1,token_type:'Bearer',expires_in:900,scope:'loop:operate'});
   }
   assert.equal(p.get('refresh_token'),r1);refreshes++;
   return Response.json({access_token:t2,refresh_token:r2,token_type:'Bearer',expires_in:900,scope:'loop:operate'});
  }
  assert.equal(url,'https://app.emgloop.com/api/connector/personal');
  assert.equal(options.headers.Authorization,'Bearer '+(refreshes?t2:t1));
  assert.deepEqual(JSON.parse(options.body),{operation:'connection_status'});
  return revoked?new Response(null,{status:401}):Response.json({state:'AUTHORIZED'});
 };
 try{
  const callback='/loop/callback?'+new URLSearchParams({state:auth.searchParams.get('state'),iss:'https://app.emgloop.com',code:fakeCode});
  const other=await worker.fetch(request(callback,'GET','owner-b'),env);assert.equal(other.status,200);assert.match(await other.text(),/expired/);
  assert.equal((await worker.fetch(request(callback),env)).status,303);
  const stored=db.prepare('SELECT tokens FROM loop_vault WHERE user_id=?').get('owner-a').tokens;assert.ok(stored&&!stored.includes(t1)&&!stored.includes(r1));
  const body=JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'loop_connection_status',arguments:{}}});
  const read=async(id='owner-a')=>(await (await worker.fetch(request('/mcp','POST',id,body),env)).json()).result;
  assert.match((await read()).content[0].text,/AUTHORIZED/);
  assert.equal((await read('owner-b')).isError,true);
  now+=901000;
  assert.match((await read()).content[0].text,/AUTHORIZED/);assert.equal(refreshes,1);
  revoked=true;assert.equal((await read()).isError,true);
 }finally{globalThis.fetch=originalFetch;Date.now=originalNow;db.close();}
});

const origin='https://owner.example.test';
const internal='https://internal-worker.example.test';
const issuer='https://app.emgloop.com';
function fixture(){
 const rows=new Map();
 const DB={prepare(sql){return{bind(...args){return{async first(){assert.match(sql,/SELECT pending/);return rows.get(args[0])??null},async run(){assert.match(sql,/INSERT INTO loop_vault/);rows.set(args[0],{pending:args[1]});return{meta:{changes:1}}}}}}}};
 const env={DB,LOOP_SITE_ORIGIN:origin,LOOP_CLIENT_ID:'client_abcdefghijklmno1234567890',LOOP_VAULT_KEY:Buffer.alloc(32,7).toString('base64url')};
 const request=(path,opts={},uid='owner',host=internal)=>worker.fetch(new Request(host+path,{...opts,headers:{...(uid?{'oai-authenticated-user-id':uid}:{}),...opts.headers}}),env);
 const form=async (uid='owner')=>{const r=await request('/',{},uid);assert.equal(r.status,200);assert.equal(r.headers.get('referrer-policy'),'strict-origin');const html=await r.text();assert.ok(html.includes('action="'+origin+'/loop/start"'));return html.match(/name="csrf" value="([^"]+)"/)[1]};
 const start=(csrf,headerOrigin,uid='owner')=>request('/loop/start',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',...(headerOrigin===undefined?{}:{Origin:headerOrigin})},body:new URLSearchParams(csrf?{csrf}:{})},uid);
 return{request,form,start,rows};
}
test('authenticated forwarded GET serves form, direct GET works, anonymous blocked',async()=>{
 const f=fixture();await f.form();
 assert.equal((await f.request('/',{},'owner',origin)).status,200);
 assert.equal((await f.request('/',{},null)).status,401);
});
test('canonical, null and missing browser origins work only with owner-bound CSRF proof',async()=>{
 for(const o of [origin,'null',undefined]){
  const f=fixture();const csrf=await f.form();const r=await f.start(csrf,o);assert.equal(r.status,303);
  const loc=new URL(r.headers.get('location'));assert.equal(loc.origin,issuer);assert.equal(loc.searchParams.get('redirect_uri'),origin+'/loop/callback');assert.equal(loc.searchParams.get('code_challenge_method'),'S256');assert.ok(f.rows.get('owner')?.pending);
 }
});
test('cross-origin, missing, forged and wrong-owner proofs fail without pending write',async()=>{
 const f=fixture(),csrf=await f.form();
 for(const [p,o,u] of [[csrf,'https://evil.example.test','owner'],[null,origin,'owner'],['fake.fake','null','owner'],[csrf,origin,'wrong-owner'],[null,undefined,'owner']]){
  assert.equal((await f.start(p,o,u)).status,403);
 }
 assert.equal(f.rows.size,0);
});
test('callback state is still required even through forwarded origin',async()=>{
 const f=fixture();await f.start(await f.form(),origin);
 const r=await f.request('/loop/callback?iss='+encodeURIComponent(issuer)+'&state=wrong&code=fake');assert.equal(r.status,400);
 assert.ok(f.rows.get('owner')?.pending);
});

test('authenticated discovery lists all 20 tools regardless of runtime credentials',async()=>{
 const request=(uid)=>worker.fetch(new Request(internal+'/mcp',{method:'POST',headers:{...(uid?{'oai-authenticated-user-id':uid}:{})},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})}),{});
 const r=await request('owner');assert.equal(r.status,200);const j=await r.json();assert.equal(j.result.tools.length,20);
 assert.equal(new Set(j.result.tools.map(t=>t.name)).size,20);
 assert.ok(j.result.tools.find(t=>t.name==='loop_apply_change').annotations.destructiveHint);
 assert.equal((await request(null)).status,401);
});
test('discovery does not bypass runtime authentication or authorization',async()=>{
 const r=await worker.fetch(new Request(internal+'/mcp',{method:'POST',headers:{'oai-authenticated-user-id':'owner'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'loop_team_roster',arguments:{}}})}),{});
 assert.equal((await r.json()).result.isError,true);
});
test('live diagnostic maps 18 tools, only emits statuses, and checks negative write paths',async()=>{
 const {verifyOperations}=await import('./worker.mjs');
 const keyBytes=Buffer.alloc(32,7), uid='owner', resource=issuer+'/api/connector/personal/operations';
 const iv=Buffer.alloc(12,8),key=await crypto.subtle.importKey('raw',keyBytes,'AES-GCM',false,['encrypt']);
 const bearer='x'.repeat(43);
 const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:Buffer.from(uid+':tokens')},key,Buffer.from(JSON.stringify({access:bearer,refresh:'y'.repeat(43),expires:Date.now()+900000,resource})));
 const tokens=iv.toString('base64url')+'.'+Buffer.from(ciphertext).toString('base64url');
 const env={LOOP_VAULT_KEY:keyBytes.toString('base64url'),DB:{prepare(){return{bind(){return{first:async()=>({tokens,lock_id:null})}}}}}};
 const old=globalThis.fetch,calls=[];
 globalThis.fetch=async(url,opts)=>{
  assert.equal(url,resource);assert.equal(opts.headers.Authorization,'Bearer '+bearer);
  const body=JSON.parse(opts.body);calls.push(body.operation);
  if(['prepare_change','apply_change'].includes(body.operation)){assert.match(body.change.workflowId,/^diagnostic-nonexistent-/);return new Response(null,{status:403});}
  return Response.json({items:[{id:'sample-work',private:'do-not-output'}]});
 };
 try{const r=await verifyOperations(env,{client:'client',expanded:true},uid);assert.equal(r.advertised,18);assert.equal(r.passed,18);assert.equal(new Set(calls).size,18);assert.doesNotMatch(JSON.stringify(r),/do-not-output|sample-work/);}
 finally{globalThis.fetch=old;}
});

test('communications tool parser has no user, organization or arbitrary chat selector',()=>{
 assert.deepEqual(operation('loop_chat_connections',{}),{operation:'chat_connections'});
 assert.deepEqual(operation('loop_telegram_followups',{limit:5}),{operation:'telegram_followups',limit:5});
 for(const args of [{userId:'other'},{organizationId:'other'},{chatId:'other'},{provider:'MICROSOFT_TEAMS'}])assert.throws(()=>operation('loop_telegram_followups',args));
});

test('V2 tokens cannot invoke communications, V3 tokens preserve owner-scoped business reads',async()=>{
 const uid='owner',keyBytes=Buffer.alloc(32,7),iv=Buffer.alloc(12,9),key=await crypto.subtle.importKey('raw',keyBytes,'AES-GCM',false,['encrypt']);
 const resource2=issuer+'/api/connector/personal/operations',resource3=issuer+'/api/connector/personal/communications';
 let tokens;async function grant(resource){const c=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:Buffer.from(uid+':tokens')},key,Buffer.from(JSON.stringify({access:'x'.repeat(43),refresh:'y'.repeat(43),expires:Date.now()+900000,resource})));tokens=iv.toString('base64url')+'.'+Buffer.from(c).toString('base64url');}
 const env={LOOP_CLIENT_ID:'client_abcdefghijklmno1234567890',LOOP_SITE_ORIGIN:origin,LOOP_VAULT_KEY:keyBytes.toString('base64url'),LOOP_PERSONAL_OPERATIONS:'true',LOOP_PERSONAL_COMMUNICATIONS:'true',DB:{prepare(){return{bind(){return{first:async()=>({tokens,lock_id:null})}}}}}};
 const call=async(name,who=uid)=>(await (await worker.fetch(new Request(origin+'/mcp',{method:'POST',headers:{'oai-authenticated-user-id':who},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{}}})}),env)).json()).result;
 const old=globalThis.fetch,calls=[];globalThis.fetch=async(url,opts)=>{calls.push([url,JSON.parse(opts.body).operation]);return Response.json({state:'AUTHORIZED'});};
 try{await grant(resource2);assert.equal((await call('loop_telegram_followups')).isError,true);assert.equal(calls.length,0);
 await grant(resource3);assert.equal((await call('loop_telegram_followups')).isError,undefined);assert.equal((await call('loop_team_count')).isError,undefined);assert.equal((await call('loop_chat_connections','other')).isError,true);
 assert.deepEqual(calls,[[resource3,'telegram_followups'],[resource3,'team_counts']]);delete env.LOOP_PERSONAL_COMMUNICATIONS;assert.equal((await call('loop_telegram_followups')).isError,true);
 }finally{globalThis.fetch=old;}
});
