import test from "node:test";
import assert from "node:assert/strict";
import { mediaCount, mediaSubject, retrievePilotPhoto } from "../src/app/contact-center/mms-photo";
const account="AC"+"a".repeat(32),username="SK"+"b".repeat(32),
  message="MM"+"c".repeat(32), media="ME"+"d".repeat(32);
const input={account,username,secret:"mock-only",message,from:"+12025550101",to:"+12025550102"};
const asset={sid:media,account_sid:account,parent_sid:message,content_type:"image/png"};
const baseMessage={sid:message,account_sid:account,direction:"inbound",from:input.from,to:input.to,num_media:"1"};
const signature=new Uint8Array([137,80,78,71,13,10,26,10,1]);
const image=()=>new Response(signature,{headers:{"content-type":"image/png"}});
function fixture(
  options:{msg?:Record<string,unknown>;list?:Record<string,unknown>;binary?:()=>Response;cdn?:()=>Response}={}
){
  const calls:{url:string;auth:string|null;redirect:string|undefined}[]=[];
  const fetcher:typeof fetch=async(url,init)=>{
    const path=String(url),headers=new Headers(init?.headers);
    calls.push({url:path,auth:headers.get("authorization"),redirect:init?.redirect});
    if(path.endsWith("/"+message+".json"))return Response.json({...baseMessage,...options.msg});
    if(path.endsWith("/Media.json?PageSize=10"))return Response.json({media_list:[asset],next_page_uri:null,...options.list});
    if(path.endsWith("/Media/"+media))return options.binary?options.binary():image();
    if(path.startsWith("https://mms.twiliocdn.com/"))return options.cdn?options.cdn():image();
    throw Error("Unexpected fetch");
  };
  return {calls,fetcher};
}
test("MMS metadata only recognizes bounded integer counts",()=>{
 assert.equal(mediaCount("1"),1);assert.equal(mediaCount(10),10);assert.equal(mediaCount("1.5"),0);
 assert.equal(mediaCount(11),0);assert.equal(mediaCount(true),0);
 assert.equal(mediaSubject("2"),"MMS · 2 attachments");
 assert.equal(mediaSubject(0),"");
});
test("direct authenticated image retrieval uses the exact account/message/media",async()=>{
  const {calls,fetcher}=fixture();
  const r=await retrievePilotPhoto(input,fetcher);
  assert.equal(r.name,"mms-test-photo.png");assert.deepEqual(new Uint8Array(r.bytes),signature);
  assert.equal(calls.length,3);
  assert.ok(calls.every(c=>c.url.startsWith("https://api.twilio.com/")&&c.auth?.startsWith("Basic ")));
});
test("signed Twilio CDN redirect is allowed without credentials",async()=>{
  const {calls,fetcher}=fixture({binary:()=>new Response(null,{status:302,headers:{location:"https://mms.twiliocdn.com/mock?sig=mock"}})});
  await retrievePilotPhoto(input,fetcher);
  assert.equal(calls[3]?.auth,null);assert.equal(calls[3]?.redirect,"error");
});
test("wrong sender/recipient/account, outbound, and multiple media are rejected before download",async()=>{
 for(const msg of [{from:"+12025550103"},{to:"+12025550103"},{account_sid:"AC"+"e".repeat(32)},{direction:"outbound-api"},{num_media:"2"}]){
  const {calls,fetcher}=fixture({msg});
  await assert.rejects(retrievePilotPhoto(input,fetcher));assert.equal(calls.length,1);
 }
});
test("untrusted list, unexpected mime and foreign media parent are rejected",async()=>{
 for(const list of [{media_list:[{...asset,parent_sid:"MM"+"e".repeat(32)}]},{media_list:[{...asset,content_type:"text/html"}]},{media_list:[asset,asset]},{next_page_uri:"/unexpected"}]){
  const {calls,fetcher}=fixture({list});await assert.rejects(retrievePilotPhoto(input,fetcher));assert.equal(calls.length,2);
 }
});
test("public, arbitrary, insecure and credential-containing redirects are rejected",async()=>{
 for(const location of ["https://s3-external-1.amazonaws.com/object","https://example.org/","http://mms.twiliocdn.com/","https://user:pw@mms.twiliocdn.com/","https://mms.twiliocdn.com.evil.example/"]){
  const {calls,fetcher}=fixture({binary:()=>new Response(null,{status:302,headers:{location}})});
  await assert.rejects(retrievePilotPhoto(input,fetcher));assert.equal(calls.length,3);
 }
});
test("invalid file signatures, excessive size and conflicting MIME fail closed",async()=>{
 for(const binary of [()=>new Response("wrong",{headers:{"content-type":"image/png"}}),
  ()=>new Response(signature,{headers:{"content-type":"image/png","content-length":"2097153"}}),
  ()=>new Response(new Uint8Array(2097153),{headers:{"content-type":"image/png"}}),
  ()=>new Response(signature,{headers:{"content-type":"image/jpeg"}})]){
  const {fetcher}=fixture({binary});await assert.rejects(retrievePilotPhoto(input,fetcher));
 }
});
