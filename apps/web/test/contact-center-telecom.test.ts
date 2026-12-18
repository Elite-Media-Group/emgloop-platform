import assert from "node:assert/strict";
import { test } from "node:test";
import { monthBounds,summarizeTelecom,type CostResource } from "../src/app/contact-center/telecom-cost.ts";
const account="AC"+"1".repeat(32), did="+14433028681", now="2026-12-31T13:00:00Z";
const sid=(n:number,p="CA")=>p+String(n).padStart(32,"0");
const call=(n:number,more:Partial<CostResource>={}):CostResource=>({
  sid:sid(n),account_sid:account,from:"+12025550101",to:did,direction:"inbound",
  start_time:now,price:"-0.011111",price_unit:"USD",status:"completed",duration:"60",...more
});
test("roots, distinct bridge legs and in/out messages are counted once; unrelated account calls excluded",()=>{
  const parent=call(1),child=call(2,{parent_call_sid:parent.sid,to:"client:pilot",direction:"outbound-dial",price:"-0.022222"});
  const unrelated=call(3,{to:"+12025550102"});
  const msg=call(4,{sid:sid(4,"SM"),date_sent:now,price:"-0.012222",direction:"inbound"});
  const summary=summarizeTelecom({account,did,period:"2026-12",calls:[parent,parent,child,unrelated],messages:[msg,msg],fetchedAt:now});
  assert.equal(summary.calls,2); assert.equal(summary.messages,1);assert.equal(summary.minutes,1);
  assert.equal(summary.carrierCost,0.045555); assert.equal(summary.buyerCost,0.06);assert.equal(summary.unresolved,0);
});
test("unpriced, credits and currencies require reconciliation; out-of-period and foreign-account resources excluded",()=>{
  const a=summarizeTelecom({account,did,period:"2026-12",calls:[call(1,{price:null}),call(2,{price:"0.01"}),call(3,{price_unit:"EUR"}),call(4,{start_time:"2027-01-01T00:00:00Z"}),call(5,{account_sid:"AC"+"2".repeat(32)})],messages:[],fetchedAt:now});
  assert.equal(a.calls,3);assert.equal(a.unresolved,3);assert.equal(a.carrierCost,0);
  assert.equal(monthBounds("2026-12").last,"2026-12-31");
  assert.throws(()=>monthBounds("2026-13"));
});
test("daily snapshots assign child leg price to its own UTC day without double-counting root minutes",()=>{
 const root=call(1,{start_time:"2026-12-30T23:59:00Z"});
 const leg=call(2,{parent_call_sid:root.sid,direction:"outbound-dial",to:"client:pilot",start_time:"2026-12-31T00:00:00Z"});
 const result=summarizeTelecom({account,did,period:"2026-12",day:"2026-12-31",calls:[root,leg],messages:[],fetchedAt:now});
 assert.equal(result.calls,1);assert.equal(result.minutes,0);assert.equal(result.carrierCost,0.011111);
});
