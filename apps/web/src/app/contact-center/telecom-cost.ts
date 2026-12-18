// Provider resource costs are not rate estimates. Do not silently turn absent
// prices, foreign currency, or credits into zeroes. Invoice review is separate.
export type CostResource = {
  sid: string;
  account_sid: string;
  parent_call_sid?: string | null;
  from?: string;
  to?: string;
  direction?: string;
  start_time?: string | null;
  date_sent?: string | null;
  date_created?: string | null;
  duration?: string | null;
  price?: string | null;
  price_unit?: string | null;
  status?: string;
};
export type TelecomSummary = {
  period: string;
  calls: number;
  messages: number;
  minutes: number;
  carrierCost: number;
  buyerCost: number;
  unresolved: number;
  fetchedAt: string;
  seconds?: number;
};
export function monthBounds(period: string) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(period)) throw Error("Invalid billing month");
  const start = new Date(period + "-01T00:00:00.000Z");
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth()+1, 1));
  return { start: start.toISOString(), end: end.toISOString(), last: new Date(+end-86400000).toISOString().slice(0,10) };
}
// Exact integer micro-dollar totals so multiple small resource costs are
// combined before rounding the final customer charge, not per leg.
function charge(resource: CostResource) {
  if (resource.price_unit?.toUpperCase() !== "USD" ||
      typeof resource.price !== "string" ||
      !/^-?\d{1,7}(\.\d{1,6})?$/.test(resource.price)) return null;
  const n = Number(resource.price);
  if (!Number.isFinite(n) || n > 0) return null; // uncertain adjustment
  return Math.round(-n * 1e6);
}
export function summarizeTelecom(input: {
  account: string; did: string; period: string; calls: CostResource[];
  messages: CostResource[]; fetchedAt: string; day?: string;
}): TelecomSummary {
  let bounds=monthBounds(input.period);
  if(input.day){
    if(!/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(input.day)||!input.day.startsWith(input.period+"-"))throw Error("Invalid day");
    const start=new Date(input.day+"T00:00:00Z");
    if(start.toISOString().slice(0,10)!==input.day)throw Error("Invalid day");
    bounds={start:start.toISOString(),end:new Date(+start+86400000).toISOString(),last:input.day};
  }
  const dates=(x: CostResource, call:boolean)=>{
    const time=Date.parse((call?x.start_time:x.date_sent)||x.date_created||"");
    return Number.isFinite(time)&&time>=Date.parse(bounds.start)&&time<Date.parse(bounds.end);
  };
  const valid=(x:CostResource,call:boolean)=>x.account_sid===input.account&&
    (call?/^CA[\da-f]{32}$/i:/^(SM|MM)[\da-f]{32}$/i).test(x.sid);
  const unique=new Map<string,CostResource>();
  for(const c of input.calls) if(valid(c,true)) unique.set(c.sid,c);
  const own=new Set<string>();
  for(const c of unique.values()) if(!c.parent_call_sid && (
      (c.direction==="inbound"&&c.to===input.did) ||
      (c.direction?.startsWith("outbound")&&c.from===input.did)
    )) own.add(c.sid);
  // Preserve a root's descendants including multiple bridge/transfer legs.
  for(let changed=true;changed;) {
    changed=false;
    for(const c of unique.values()) if(c.parent_call_sid&&own.has(c.parent_call_sid)&&!own.has(c.sid)){
      own.add(c.sid); changed=true;
    }
  }
  const calls=[...unique.values()].filter(c=>own.has(c.sid)&&dates(c,true));
  const msg=new Map<string,CostResource>();
  for(const m of input.messages) if(valid(m,false)&&dates(m,false)&&(
    (m.direction==="inbound"&&m.to===input.did)||(m.direction?.startsWith("outbound")&&m.from===input.did)
  )) msg.set(m.sid,m);
  const messages=[...msg.values()];
  let micro=0,unresolved=0,seconds=0;
  for(const x of [...calls,...messages]){
    const p=charge(x);
    if(p===null) unresolved++; else micro+=p;
  }
  // Count connected customer conversations once, on the root only. The cost
  // includes each distinct billable provider leg, even where times overlap.
  for(const c of calls) if(!c.parent_call_sid&&c.status==="completed"&&
    typeof c.duration==="string"&&/^\d{1,7}$/.test(c.duration)) seconds+=Number(c.duration);
  return {period:input.period,calls:calls.length,messages:messages.length,
    minutes:Math.round(seconds/60*100)/100,seconds,carrierCost:micro/1e6,
    buyerCost:Math.round(micro*1.3/10000)/100,unresolved,fetchedAt:input.fetchedAt};
}
