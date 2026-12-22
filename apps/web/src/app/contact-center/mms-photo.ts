// Synthetic, one-image pilot. Never forward Twilio credentials to a CDN or
// fetch a URL supplied by a caller, an agent, or an unvalidated media record.
import { boundedBytes } from "./document-return-policy";
import { validDocument } from "./file-policy";
type Input = { account:string; username:string; secret:string; message:string; from:string; to:string };
const origin="https://api.twilio.com";
const messageSid=/^(SM|MM)[a-f\d]{32}$/i, mediaSid=/^ME[a-f\d]{32}$/i;
const safePhone=/^\+1[2-9]\d{9}$/;
const mime=(type:unknown)=>typeof type==="string"?type.split(";")[0]!.trim().toLowerCase():"";
export function mediaCount(raw:unknown){
  return ((typeof raw==="number"&&Number.isInteger(raw))||(typeof raw==="string"&&/^\d{1,2}$/.test(raw)))&&Number(raw)>=1&&Number(raw)<=10?Number(raw):0;
}
export function mediaSubject(raw:unknown){
  const n=mediaCount(raw);
  return n?"MMS · "+n+" attachment"+(n===1?"":"s"):"";
}
export async function retrievePilotPhoto(input:Input,fetcher:typeof fetch=fetch){
  const {account,username,secret,message,from,to}=input;
  if(!/^AC[a-f\d]{32}$/i.test(account)||!/^SK[a-f\d]{32}$/i.test(username)||!secret||
      !messageSid.test(message)||!safePhone.test(from)||!safePhone.test(to)||from===to)throw Error("Invalid pilot media scope");
  const root=origin+"/2010-04-01/Accounts/"+account+"/Messages/"+message;
  const auth="Basic "+Buffer.from(username+":"+secret).toString("base64");
  const deadline=Date.now()+14000;
  function request(url:string,secure:boolean,redirect:RequestRedirect){
    const remaining=deadline-Date.now();
    if(remaining<=0)throw Error("Media request timed out");
    return fetcher(url,{headers:secure?{Authorization:auth}:{},cache:"no-store",redirect,
      signal:AbortSignal.timeout(Math.max(1,Math.min(5000,remaining)))});
  }
  async function json(url:string){
    const r=await request(url,true,"error");
    if(!r.ok)throw Error("Media metadata unavailable");
    return await r.json();
  }
  const msg=await json(root+".json");
  if(msg.sid!==message||msg.account_sid!==account||msg.direction!=="inbound"||
     msg.from!==from||msg.to!==to||mediaCount(msg.num_media)!==1)
    throw Error("Only one verified inbound pilot image is supported");
  const list=await json(root+"/Media.json?PageSize=10");
  if(!Array.isArray(list.media_list)||list.media_list.length!==1||list.next_page_uri)
    throw Error("Only one image per test message is supported");
  const asset=list.media_list[0];
  const type=mime(asset?.content_type);
  if(asset?.account_sid!==account||asset?.parent_sid!==message||
     typeof asset?.sid!=="string"||!mediaSid.test(asset.sid)||!["image/jpeg","image/png"].includes(type))
    throw Error("Unsupported or unverified MMS image");
  let response=await request(root+"/Media/"+asset.sid,true,"manual");
  if([301,302,303,307,308].includes(response.status)){
    const location=response.headers.get("location");
    if(!location)throw Error("Missing secure media location");
    const url=new URL(location);
    // Twilio's documented authenticated media redirect domain only.
    if(url.protocol!=="https:"||url.hostname!=="mms.twiliocdn.com"||url.port||url.username||url.password)
      throw Error("Untrusted media redirect");
    if(response.body)await response.body.cancel();
    response=await request(url.href,false,"error");
  }
  if(!response.ok||mime(response.headers.get("content-type"))!==type)
    throw Error("Unexpected media content type");
  const bytes=await boundedBytes(response);
  const name="mms-test-photo."+(type==="image/png"?"png":"jpg");
  if(!validDocument(name,bytes))throw Error("Invalid or oversized pilot image");
  return {name,bytes};
}
