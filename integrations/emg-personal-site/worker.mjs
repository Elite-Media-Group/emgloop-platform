// Owner-private ChatGPT Site adapter. No credentials in source; no raw-record tools.
const ISSUER='https://app.emgloop.com';
const RESOURCE=ISSUER+'/api/connector/personal';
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
export const inventory=tools.map(([name,description,inputSchema])=>({name,description,inputSchema,annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}}));
export function operation(name,args){
 const row=tools.find(t=>t[0]===name);
 if(!row||!args||typeof args!=='object'||Array.isArray(args))throw fail();
 const keys=Object.keys(args).sort();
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
 return {origin:u.origin,redirect:u.origin+'/loop/callback',client:env.LOOP_CLIENT_ID};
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
 const body=new URLSearchParams({client_id:c.client,resource:RESOURCE,...params});
 const r=await fetch(TOKEN,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body,redirect:'error'});
 if(!r.ok)throw fail();
 const j=await r.json();
 if(!shape(j.access_token)||!shape(j.refresh_token)||j.token_type!=='Bearer'||j.expires_in!==900||j.scope!==scope)throw fail();
 return {access:j.access_token,refresh:j.refresh_token,expires:Date.now()+j.expires_in*1000};
}
async function access(env,c,uid){
 const current=await row(env,uid);
 if(!current?.tokens||current.lock_id)throw fail();
 const old=await open(env,uid,'tokens',current.tokens);
 if(old.expires>Date.now()+30000)return old.access;
 // CAS lock; never automatically retry a potentially consumed refresh token.
 const lock=random();
 const won=await env.DB.prepare('UPDATE loop_vault SET lock_id=? WHERE user_id=? AND tokens=? AND lock_id IS NULL').bind(lock,uid,current.tokens).run();
 if(won.meta.changes!==1)throw fail();
 try{
  const fresh=await exchange(c,{grant_type:'refresh_token',refresh_token:old.refresh});
  const updated=await env.DB.prepare('UPDATE loop_vault SET tokens=?,lock_id=NULL WHERE user_id=? AND lock_id=?').bind(await seal(env,uid,'tokens',fresh),uid,lock).run();
  if(updated.meta.changes!==1)throw fail();
  return fresh.access;
 }catch(e){await env.DB.prepare('UPDATE loop_vault SET tokens=NULL,lock_id=NULL WHERE user_id=? AND lock_id=?').bind(uid,lock).run();throw fail();}
}
async function api(env,c,uid,op){
 const bearer=await access(env,c,uid);
 const response=await fetch(RESOURCE,{method:'POST',headers:{Authorization:'Bearer '+bearer,'X-Loop-Client-Id':c.client,'Content-Type':'application/json'},body:JSON.stringify(op),redirect:'error'});
 if(!response.ok)throw fail();
 return response.json();
}
async function html(env,c,uid,connected,notice=''){
 const csrf=await seal(env,uid,'start-form',{nonce:random(),expires:Date.now()+300000});
 return new Response('<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>EMG Loop Connect</title><style>body{font:16px system-ui;max-width:480px;margin:64px auto;padding:24px;color:#182234}h1{font-size:32px}button{padding:12px 20px;background:#192b47;color:white;border:none;border-radius:8px;font:inherit}a{color:#284a78}</style><h1>EMG Loop Connect</h1><p>Private, aggregate-only EMG Loop access.</p><p>'+ (connected?'Authorization saved. Use the plugin to verify the connection.':'Connect your own EMG Loop owner account.')+'</p><p>'+notice+'</p><form method="post" action="'+c.origin+'/loop/start"><input type="hidden" name="csrf" value="'+csrf+'"><button>'+(connected?'Reconnect':'Authorize EMG Loop')+'</button></form><p><a href="'+ISSUER+'/app/connections/chatgpt">Manage and revoke grants in EMG Loop</a></p></html>',{headers:{...headers,'Content-Type':'text/html;charset=utf-8','Referrer-Policy':'strict-origin','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' "+ISSUER+"; base-uri 'none'; frame-ancestors 'none'"}});
}
export default {async fetch(req,env){
 const url=new URL(req.url),uid=req.headers.get('oai-authenticated-user-id');
 if(!uid)return json({error:'Authentication required'},401);
 try{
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
   const pending=await seal(env,uid,'pending',{state,verifier,expires:Date.now()+300000});
   await env.DB.prepare('INSERT INTO loop_vault(user_id,pending) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET pending=excluded.pending').bind(uid,pending).run();
   const p=new URLSearchParams({client_id:c.client,redirect_uri:c.redirect,resource:RESOURCE,response_type:'code',code_challenge_method:'S256',state,code_challenge:b64(await crypto.subtle.digest('SHA-256',enc.encode(verifier))),scope});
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
   const t=await exchange(c,{grant_type:'authorization_code',code,code_verifier:p.verifier,redirect_uri:c.redirect});
   await env.DB.prepare('UPDATE loop_vault SET tokens=?,lock_id=NULL WHERE user_id=?').bind(await seal(env,uid,'tokens',t),uid).run();
   return new Response(null,{status:303,headers:{...headers,Location:c.origin+'/'}});
  }
  if(url.pathname==='/mcp'&&req.method==='POST'){
   const len=Number(req.headers.get('content-length')||0);if(len>8192)return json({error:'Too large'},413);
   const reader=req.body?.getReader();if(!reader)return json({error:'Invalid request'},400);
   let text='',size=0;const decoder=new TextDecoder();
   for(;;){const n=await reader.read();if(n.done)break;size+=n.value.length;if(size>8192){await reader.cancel();return json({error:'Too large'},413);}text+=decoder.decode(n.value,{stream:true});}text+=decoder.decode();
   const m=JSON.parse(text);const reply=result=>json({jsonrpc:'2.0',id:m.id??null,result});
   if(m.method==='server/discover')return reply({supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
   if(m.method==='tools/list')return reply({tools:inventory});
   if(m.method==='tools/call'){
    try{const result=await api(env,c,uid,operation(m.params?.name,m.params?.arguments??{}));return reply({content:[{type:'text',text:JSON.stringify(result)}]});}
    catch{return reply({isError:true,content:[{type:'text',text:'EMG Loop connection unavailable or operation not permitted. Open the private Site to authorize or reconnect.'}]});}
   }
   return json({jsonrpc:'2.0',id:m.id??null,error:{code:-32601,message:'Method not found'}});
  }
  return json({error:'Not found'},404);
 }catch{return json({error:'Connection unavailable'},503);}
}};
