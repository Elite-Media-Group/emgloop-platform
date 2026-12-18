import "server-only";
import { monthBounds, summarizeTelecom, type CostResource } from "./telecom-cost";
const origin="https://api.twilio.com";
const did="+14433028681";
// Only the isolated EMG-owned pilot. Never extrapolate from account-wide
// totals to other clients or assume rental charges from list prices.
export async function collectPilotTelecom(firm:string,month:string,day?:string) {
  const env=process.env,account=env.LOOP_CENTER_TWILIO_ACCOUNT_SID,
    key=env.LOOP_CENTER_TWILIO_KEY_SID,secret=env.LOOP_CENTER_TWILIO_KEY_SECRET;
  if(firm!==env.LOOP_CENTER_VOICE_PILOT_FIRM||env.LOOP_CENTER_VOICE_PILOT!=="enabled"||
    !account||!/^AC[\da-f]{32}$/i.test(account)||!key||!/^SK[\da-f]{32}$/i.test(key)||!secret)
    throw Error("Twilio pilot not configured");
  const bounds=monthBounds(month), start=day||bounds.start.slice(0,10), end=day||bounds.last;
  if(day && (!/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(day)||!day.startsWith(month+"-")||new Date(day+"T00:00:00Z").toISOString().slice(0,10)!==day))throw Error("Invalid day");
  const callStart=new Date(Date.parse(start+"T00:00:00Z")-86400000).toISOString().slice(0,10);
  // Calls use a strict before-date bound. Include the next day as the API
  // upper boundary, then allocate only the exact requested interval locally.
  const endAfter=new Date(Date.parse(end+"T00:00:00Z")+86400000).toISOString().slice(0,10);
  if(month>new Date().toISOString().slice(0,7)) throw Error("Future month");
  const root="/2010-04-01/Accounts/"+account+"/";
  const auth="Basic "+Buffer.from(key+":"+secret).toString("base64");
  const deadline=Date.now()+26000;
  let pageCount=0;
  async function readList(kind:"Calls"|"Messages",params:Record<string,string>) {
    const path=root+kind+".json";
    let next:URL|null=new URL(origin+path+"?"+new URLSearchParams({...params,PageSize:"1000"}));
    const rows:CostResource[]=[];
    while(next){
      if(next.origin!==origin||next.pathname!==path||++pageCount>80||Date.now()>=deadline)
        throw Error("Incomplete provider pagination");
      const res=await fetch(next,{headers:{Authorization:auth},cache:"no-store",redirect:"error",
        signal:AbortSignal.timeout(Math.min(5000,Math.max(1,deadline-Date.now())))});
      if(!res.ok) throw Error("Provider "+kind+" HTTP "+res.status);
      const payload=await res.json() as Record<string,unknown>;
      const list=payload[kind.toLowerCase()];
      if(!Array.isArray(list)) throw Error("Unexpected provider response");
      rows.push(...list.map((x:Record<string,unknown>)=>({
        sid:String(x.sid||""),account_sid:String(x.account_sid||""),
        parent_call_sid:typeof x.parent_call_sid==="string"?x.parent_call_sid:null,
        from:typeof x.from==="string"?x.from:undefined,to:typeof x.to==="string"?x.to:undefined,
        direction:typeof x.direction==="string"?x.direction:undefined,
        start_time:typeof x.start_time==="string"?x.start_time:null,
        date_sent:typeof x.date_sent==="string"?x.date_sent:null,
        date_created:typeof x.date_created==="string"?x.date_created:null,
        duration:typeof x.duration==="string"?x.duration:null,
        price:typeof x.price==="string"?x.price:null,price_unit:typeof x.price_unit==="string"?x.price_unit:null,
        status:typeof x.status==="string"?x.status:undefined
      })));
      if(payload.next_page_uri!==null&&payload.next_page_uri!==undefined&&typeof payload.next_page_uri!=="string")
        throw Error("Invalid provider next page");
      next=typeof payload.next_page_uri==="string"&&payload.next_page_uri?new URL(payload.next_page_uri,origin):null;
    }
    return rows;
  }
  const [inbound,outbound,received,sent]=await Promise.all([
    readList("Calls",{To:did,"StartTime>":callStart,"StartTime<":endAfter}),
    readList("Calls",{From:did,"StartTime>":callStart,"StartTime<":endAfter}),
    readList("Messages",{To:did,"DateSent>":start,"DateSent<":endAfter}),
    readList("Messages",{From:did,"DateSent>":start,"DateSent<":endAfter}),
  ]);
  const calls=new Map([...inbound,...outbound].filter(x=>x.account_sid===account).map(x=>[x.sid,x]));
  // Query each owned root's descendants by provider parent SID. Shared account
  // calls not descended from a root are never allocated to the pilot.
  const checked=new Set<string>(),queue=[...calls.values()].filter(x=>!x.parent_call_sid&&
    /^CA[\da-f]{32}$/i.test(x.sid)&&((x.direction==="inbound"&&x.to===did)||
    (x.direction?.startsWith("outbound")&&x.from===did)));
  for(const parent of queue){
    if(checked.has(parent.sid)) continue;
    checked.add(parent.sid);
    const legs=await readList("Calls",{ParentCallSid:parent.sid});
    for(const leg of legs) if(leg.account_sid===account&&leg.parent_call_sid===parent.sid&&/^CA[\da-f]{32}$/i.test(leg.sid)){
      calls.set(leg.sid,leg); if(!checked.has(leg.sid))queue.push(leg);
    }
  }
  return summarizeTelecom({account,did,period:month,calls:[...calls.values()],
    messages:[...received,...sent],day,fetchedAt:new Date().toISOString()});
}
