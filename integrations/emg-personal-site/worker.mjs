// Owner-private ChatGPT Site adapter. No credentials in source; no raw-record tools.
const ISSUER='https://app.emgloop.com';
const RESOURCE=ISSUER+'/api/connector/personal';
const EXPANDED=RESOURCE+'/operations';
const COMMUNICATIONS=RESOURCE+'/communications';
const TOKEN=ISSUER+'/api/connector/token';
const scope='loop:operate';
const enc=new TextEncoder(),dec=new TextDecoder();
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const un64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),x=>x.charCodeAt(0));
const random=()=>b64(crypto.getRandomValues(new Uint8Array(32)));
const shape=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s);
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const json=(x,status=200)=>Response.json(x,{status,headers});
const fail=()=>new Error('Connection unavailable. Open the private Site and reconnect if necessary.');
const tools=[
 ['loop_connection_status','Check your own authorized EMG Loop connection.',{type:'object',properties:{},additionalProperties:false},'connection_status'],
 ['loop_team_count','Count organization team records, without names or contact details.',{type:'object',properties:{},additionalProperties:false},'team_counts'],
 ['loop_integration_count','Count integration records, without credentials or configuration.',{type:'object',properties:{},additionalProperties:false},'integration_counts'],
 ['loop_marketplace_totals','Read Loop-recorded aggregate marketplace revenue, payouts, costs and call counts for an exact UTC interval up to 31 days; not reconciled provider data.',{type:'object',properties:{start:{type:'string',format:'date-time'},end:{type:'string',format:'date-time'}},required:['start','end'],additionalProperties:false},'marketplace_totals']
];
const pageProps={page:{type:'integer',minimum:1,maximum:10000},limit:{type:'integer',minimum:1,maximum:50}};
const schema=(properties={},required=[])=>({type:'object',properties,required,additionalProperties:false});
const id={type:'string',minLength:1,maxLength:128};
// A simple object schema is easier for hosts to import. The backend still
// applies its exact discriminated-union validator and refuses excess fields.
const change=schema({kind:{type:'string',enum:['customer_tag','work_comment','workflow_pause','booking_publish']},customerId:id,tag:{type:'string',minLength:1,maxLength:60},present:{type:'boolean'},workId:id,body:{type:'string',minLength:1,maxLength:2000},workflowId:id,eventId:id,published:{type:'boolean'}},['kind']);
const expandedTools=[
 ['loop_team_roster','List team member names, roles and status.',schema(pageProps),'team_roster'],
 ['loop_crm_customers','Read CRM record IDs and pipeline status only; no names, contact details or intake content.',schema(pageProps),'crm_customers'],
 ['loop_integrations','List integration providers and connection status, not credentials.',schema(pageProps),'integrations'],
 ['loop_creators','List creator roster and production counts.',schema(pageProps),'creators'],
 ['loop_work_types','List work types.',schema(pageProps),'work_types'],
 ['loop_my_work','List your own work queue.',schema(pageProps),'my_work'],
 ['loop_work_detail','Read one organization work record and stage status.',schema({id},['id']),'work_detail'],
 ['loop_workflows','List workflow activation and run status.',schema(pageProps),'workflows'],
 ['loop_contact_center','Read eligible contact center workspace aggregate counts; no caller records.',schema(pageProps),'contact_center'],
 ['loop_own_booking','Read your own booking settings and event types.',schema(),'own_booking'],
 ['loop_own_meetings','Read your own meeting capture status, not recordings or transcripts.',schema({limit:pageProps.limit}),'own_meetings'],
 ['loop_own_accounting','Read your own stored accounting invoice totals, not live provider data.',schema(pageProps),'own_accounting'],
 ['loop_prepare_change','Prepare a CRM tag, work comment, workflow pause, or own booking publication change for manual approval inside Loop.',schema({change},['change']),'prepare_change'],
 ['loop_apply_change','Execute exactly the change approved by you inside Loop, using its single-use approval ID.',schema({change,approvalId:id},['change','approvalId']),'apply_change']
];
const communicationsTools=[
 ['loop_chat_connections','Read your own Teams and Telegram connection and freshness status. Teams ingestion is not yet available.',schema(),'chat_connections'],
 ['loop_telegram_followups','Read your own Loop-derived, current Telegram business conversation follow-ups; no original messages.',schema({limit:{type:'integer',minimum:1,maximum:25}}),'telegram_followups']
];
const communicationsOnly=new Set(communicationsTools.map(t=>t[3]));
const communicationsInventory=communicationsTools.map(([name,description,inputSchema])=>({name,description,inputSchema,annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}}));
const expandedOnly=new Set(expandedTools.map(t=>t[3]));
export const expandedInventory=expandedTools.map(([name,description,inputSchema,op])=>({name,description,inputSchema,annotations:{readOnlyHint:!['prepare_change','apply_change'].includes(op),destructiveHint:op==='apply_change',openWorldHint:op==='apply_change'}}));
export const inventory=tools.map(([name,description,inputSchema])=>({name,description,inputSchema,annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}}));
export function operation(name,args){
 const row=[...tools,...expandedTools,...communicationsTools].find(t=>t[0]===name);
 if(!row||!args||typeof args!=='object'||Array.isArray(args))throw fail();
 const keys=Object.keys(args).sort();
 if(expandedOnly.has(row[3])||communicationsOnly.has(row[3])){if(keys.some(k=>!Object.hasOwn(row[2].properties,k)))throw fail();return {...args,operation:row[3]};}
 if(row[3]==='marketplace_totals'){
  if(keys.join(',')!=='end,start'||typeof args.start!=='string'||typeof args.end!=='string'||!/^\d{4}-\d{2}-\d{2}T/.test(args.start)||!/^\d{4}-\d{2}-\d{2}T/.test(args.end)||!args.start.endsWith('Z')||!args.end.endsWith('Z')||!(Date.parse(args.end)>Date.parse(args.start))||Date.parse(args.end)-Date.parse(args.start)>31*86400000)throw fail();
  return {operation:row[3],start:args.start,end:args.end};
 }
 if(keys.length)throw fail();
 return {operation:row[3]};
}
function cfg(env){
 if(!shape(env.LOOP_VAULT_KEY)||typeof env.LOOP_CLIENT_ID!=='string'||!/^[A-Za-z0-9_-]{24,128}$/.test(env.LOOP_CLIENT_ID)||!env.DB)throw fail();
 const u=new URL(env.LOOP_SITE_ORIGIN);
 if(u.protocol!=='https:'||u.origin!==env.LOOP_SITE_ORIGIN)throw fail();
 return {origin:u.origin,redirect:u.origin+'/loop/callback',client:env.LOOP_CLIENT_ID,resource:env.LOOP_PERSONAL_OPERATIONS==='true'?(env.LOOP_PERSONAL_COMMUNICATIONS==='true'?COMMUNICATIONS:EXPANDED):RESOURCE,expanded:env.LOOP_PERSONAL_OPERATIONS==='true',communications:env.LOOP_PERSONAL_OPERATIONS==='true'&&env.LOOP_PERSONAL_COMMUNICATIONS==='true'};
}
async function key(env){return crypto.subtle.importKey('raw',un64(env.LOOP_VAULT_KEY),'AES-GCM',false,['encrypt','decrypt']);}
async function seal(env,uid,purpose,data){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(uid+':'+purpose)},await key(env),enc.encode(JSON.stringify(data)));
 return b64(iv)+'.'+b64(ct);
}
async function open(env,uid,purpose,value){
 const [iv,ct]=value.split('.');
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(iv),additionalData:enc.encode(uid+':'+purpose)},await key(env),un64(ct));
 return JSON.parse(dec.decode(plain));
}
const row=(env,uid)=>env.DB.prepare('SELECT pending,tokens,lock_id FROM loop_vault WHERE user_id=?').bind(uid).first();
async function exchange(c,params){
 const body=new URLSearchParams({client_id:c.client,resource:c.resource,...params});
 const r=await fetch(TOKEN,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body,redirect:'error'});
 if(!r.ok)throw fail();
 const j=await r.json();
 if(!shape(j.access_token)||!shape(j.refresh_token)||j.token_type!=='Bearer'||j.expires_in!==900||j.scope!==scope)throw fail();
 return {access:j.access_token,refresh:j.refresh_token,expires:Date.now()+j.expires_in*1000,resource:c.resource};
}
async function access(env,c,uid){
 const current=await row(env,uid);
 if(!current?.tokens||current.lock_id)throw fail();
 const old=await open(env,uid,'tokens',current.tokens);
 const resource=old.resource??RESOURCE;
 if(resource!==RESOURCE&&!(c.expanded&&resource===EXPANDED)&&!(c.communications&&resource===COMMUNICATIONS))throw fail();
 if(old.expires>Date.now()+30000)return {bearer:old.access,resource};
 // CAS lock; never automatically retry a potentially consumed refresh token.
 const lock=random();
 const won=await env.DB.prepare('UPDATE loop_vault SET lock_id=? WHERE user_id=? AND tokens=? AND lock_id IS NULL').bind(lock,uid,current.tokens).run();
 if(won.meta.changes!==1)throw fail();
 try{
  const fresh=await exchange({...c,resource},{grant_type:'refresh_token',refresh_token:old.refresh});
  const updated=await env.DB.prepare('UPDATE loop_vault SET tokens=?,lock_id=NULL WHERE user_id=? AND lock_id=?').bind(await seal(env,uid,'tokens',fresh),uid,lock).run();
  if(updated.meta.changes!==1)throw fail();
  return {bearer:fresh.access,resource};
 }catch(e){await env.DB.prepare('UPDATE loop_vault SET tokens=NULL,lock_id=NULL WHERE user_id=? AND lock_id=?').bind(uid,lock).run();throw fail();}
}
async function api(env,c,uid,op){
 const {bearer,resource}=await access(env,c,uid);
 if(communicationsOnly.has(op.operation)&&resource!==COMMUNICATIONS)throw fail();
 if(expandedOnly.has(op.operation)&&resource!==EXPANDED&&resource!==COMMUNICATIONS)throw fail();
 const response=await fetch(resource,{method:'POST',headers:{Authorization:'Bearer '+bearer,'X-Loop-Client-Id':c.client,'Content-Type':'application/json'},body:JSON.stringify(op),redirect:'error'});
 if(!response.ok)throw fail();
 return response.json();
}
// Short-lived commissioning diagnostics. No real mutation is requested.
// Every read uses the real operation mapping and same owner's audience-bound
// token; only HTTP status and pass/fail leave this function.
export async function verifyOperations(env,c,uid){
 const {bearer,resource}=await access(env,c,uid);
 if(resource!==EXPANDED&&resource!==COMMUNICATIONS)throw fail();
 const probe=async(name,args,expected=200)=>{
  try{
   const op=operation(name,args);
   const r=await fetch(resource,{method:'POST',headers:{Authorization:'Bearer '+bearer,'X-Loop-Client-Id':c.client,'Content-Type':'application/json'},body:JSON.stringify(op),redirect:'error'});
   const payload=r.ok?await r.json():null;
   return {name,status:r.status,passed:r.status===expected,payload};
  }catch{return {name,status:0,passed:false,payload:null};}
 };
 const date=new Date();date.setUTCHours(0,0,0,0);const end=date.toISOString(),start=new Date(date.getTime()-86400000).toISOString();
 const page={page:1,limit:1};
 const reads=[
  ['loop_connection_status',{}],['loop_team_count',{}],['loop_integration_count',{}],['loop_marketplace_totals',{start,end}],
  ['loop_team_roster',page],['loop_crm_customers',page],['loop_integrations',page],['loop_creators',page],['loop_work_types',page],['loop_my_work',page],
  ['loop_workflows',page],['loop_contact_center',page],['loop_own_booking',{}],['loop_own_meetings',{limit:1}],['loop_own_accounting',page]
 ];
 const results=[];
 for(let i=0;i<reads.length;i+=3)results.push(...await Promise.all(reads.slice(i,i+3).map(([n,a])=>probe(n,a))));
 const work=results.find(x=>x.name==='loop_my_work')?.payload?.items?.[0]?.id;
 const diagnosticId='diagnostic-nonexistent-'+random();
 const detail=await probe('loop_work_detail',{id:typeof work==='string'?work:diagnosticId});
 results.push(detail);
 // A cryptographically random nonexistent workflow and nonexistent approval
 // exercise the deny paths. Never approve or execute an actual change.
 const change={kind:'workflow_pause',workflowId:diagnosticId};
 results.push(await probe('loop_prepare_change',{change},403),await probe('loop_apply_change',{change,approvalId:'diagnostic-nonexistent-'+random()},403));
 return {mode:'read-only and negative write checks',advertised:inventory.length+expandedInventory.length,passed:results.filter(r=>r.passed).length,checks:results.map(({name,status,passed})=>({name,status,passed}))};
}
async function html(env,c,uid,connected,notice=''){
 const csrf=await seal(env,uid,'start-form',{nonce:random(),expires:Date.now()+300000});
 return new Response('<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>EMG Loop Connect</title><style>body{font:16px system-ui;max-width:480px;margin:64px auto;padding:24px;color:#182234}h1{font-size:32px}button{padding:12px 20px;background:#192b47;color:white;border:none;border-radius:8px;font:inherit}a{color:#284a78}</style><h1>EMG Loop Connect</h1><p>'+ (c.communications?'Private EMG Loop business operations and own Telegram follow-ups; no chat sending.':c.expanded?'Private EMG Loop business operations; changes require separate approval.':'Private, aggregate-only EMG Loop access.')+'</p><p>'+ (connected?'Authorization saved. Use the plugin to verify the connection.':'Connect your own EMG Loop owner account.')+'</p><p>'+notice+'</p><form method="post" action="'+c.origin+'/loop/start"><input type="hidden" name="csrf" value="'+csrf+'"><button>'+(c.communications?'Authorize business and communications access':c.expanded?'Authorize expanded EMG Loop access':connected?'Reconnect':'Authorize EMG Loop')+'</button></form><p><a href="'+ISSUER+'/app/connections/chatgpt">Manage and revoke grants in EMG Loop</a></p></html>',{headers:{...headers,'Content-Type':'text/html;charset=utf-8','Referrer-Policy':'strict-origin','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' "+ISSUER+"; base-uri 'none'; frame-ancestors 'none'"}});
}
export default {async fetch(req,env){
 const url=new URL(req.url),uid=req.headers.get('oai-authenticated-user-id');
 if(!uid)return json({error:'Authentication required'},401);
 try{
  if(url.pathname==='/mcp'&&req.method==='POST'){
   const len=Number(req.headers.get('content-length')||0);if(len>8192)return json({error:'Too large'},413);
   const reader=req.body?.getReader();if(!reader)return json({error:'Invalid request'},400);
   let text='',size=0;const decoder=new TextDecoder();
   for(;;){const n=await reader.read();if(n.done)break;size+=n.value.length;if(size>8192){await reader.cancel();return json({error:'Too large'},413);}text+=decoder.decode(n.value,{stream:true});}text+=decoder.decode();
   const m=JSON.parse(text);const reply=result=>json({jsonrpc:'2.0',id:m.id??null,result});
   if(m.method==='server/discover')return reply({supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
   if(m.method==='tools/list')return reply({tools:[...inventory,...expandedInventory,...communicationsInventory]});
   if(m.method==='tools/call'){
    try{const c=cfg(env);const op=operation(m.params?.name,m.params?.arguments??{});if(expandedOnly.has(op.operation)&&!c.expanded)throw fail();const result=await api(env,c,uid,op);
     if(op.operation==='connection_status'&&result.scope==='business-operations-v2'&&Number(env.LOOP_DIAGNOSTIC_UNTIL)>Date.now())result.verification=await verifyOperations(env,c,uid);
     return reply({content:[{type:'text',text:JSON.stringify(result)}]});}
    catch{return reply({isError:true,content:[{type:'text',text:'EMG Loop connection unavailable or operation not permitted. Open the private Site to authorize or reconnect.'}]});}
   }
   return json({jsonrpc:'2.0',id:m.id??null,error:{code:-32601,message:'Method not found'}});
  }
  const c=cfg(env);
  // Sites dispatch authenticates the caller and routes this private Worker. The
  // forwarded request URL may use an internal origin; never use it as an OAuth
  // redirect origin or browser-CSRF authority. All redirects remain pinned.
  if(url.pathname==='/'&&req.method==='GET'){const r=await row(env,uid);return html(env,c,uid,!!r?.tokens);}
  if(url.pathname==='/loop/start'&&req.method==='POST'){
   const origin=req.headers.get('origin');
   if(origin&&origin!=='null'&&origin!==c.origin)return json({error:'Invalid origin'},403);
   // Encrypted, short-lived token bound to the authenticated Site user is
   // required even for same-origin requests. Missing/null browser Origin
   // is supported only with this proof, not by wildcarding trusted origins.
   if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers.get('content-type')||''))return json({error:'Invalid form'},403);
   const reader=req.body?.getReader();if(!reader)return json({error:'Invalid form'},403);
   let body='',size=0;const decoder=new TextDecoder();
   for(;;){const n=await reader.read();if(n.done)break;size+=n.value.length;if(size>2048){await reader.cancel();return json({error:'Invalid form'},403);}body+=decoder.decode(n.value,{stream:true});}body+=decoder.decode();
   const form=new URLSearchParams(body),csrf=form.get('csrf');
   if(form.getAll('csrf').length!==1||!csrf||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(csrf))return json({error:'Invalid form'},403);
   try{const proof=await open(env,uid,'start-form',csrf);if(!shape(proof.nonce)||!(proof.expires>Date.now()))throw fail();}
   catch{return json({error:'Invalid or expired form. Reopen the portal.'},403);}
   const state=random(),verifier=random();
   const pending=await seal(env,uid,'pending',{state,verifier,resource:c.resource,expires:Date.now()+300000});
   await env.DB.prepare('INSERT INTO loop_vault(user_id,pending) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET pending=excluded.pending').bind(uid,pending).run();
   const p=new URLSearchParams({client_id:c.client,redirect_uri:c.redirect,resource:c.resource,response_type:'code',code_challenge_method:'S256',state,code_challenge:b64(await crypto.subtle.digest('SHA-256',enc.encode(verifier))),scope});
   return new Response(null,{status:303,headers:{...headers,Location:ISSUER+'/app/connections/chatgpt/authorize?'+p}});
  }
  if(url.pathname==='/loop/callback'&&req.method==='GET'){
   const rec=await row(env,uid);
   if(!rec?.pending)return html(env,c,uid,false,'Connection request expired.');
   const p=await open(env,uid,'pending',rec.pending);
   if(url.searchParams.getAll('state').length!==1||url.searchParams.get('state')!==p.state||p.expires<Date.now()||url.searchParams.get('iss')!==ISSUER)return json({error:'Invalid callback'},400);
   const consumed=await env.DB.prepare('UPDATE loop_vault SET pending=NULL WHERE user_id=? AND pending=?').bind(uid,rec.pending).run();
   if(consumed.meta.changes!==1)throw fail();
   if(url.searchParams.has('error'))return html(env,c,uid,!!rec.tokens,'Authorization cancelled.');
   const code=url.searchParams.get('code');
   if(url.searchParams.getAll('code').length!==1||!shape(code))throw fail();
   const resource=p.resource??RESOURCE;if(resource!==RESOURCE&&!(c.expanded&&resource===EXPANDED)&&!(c.communications&&resource===COMMUNICATIONS))throw fail();
   const t=await exchange({...c,resource},{grant_type:'authorization_code',code,code_verifier:p.verifier,redirect_uri:c.redirect});
   await env.DB.prepare('UPDATE loop_vault SET tokens=?,lock_id=NULL WHERE user_id=?').bind(await seal(env,uid,'tokens',t),uid).run();
   return new Response(null,{status:303,headers:{...headers,Location:c.origin+'/'}});
  }
  return json({error:'Not found'},404);
 }catch{return json({error:'Connection unavailable'},503);}
}};
