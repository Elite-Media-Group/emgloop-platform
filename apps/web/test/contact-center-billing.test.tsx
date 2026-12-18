import test from "node:test";
import assert from "node:assert/strict";
import { centerInvoice, centerLines, type CenterReview } from "../src/app/app/admin/accounting/center-model";
import { draft, invoiceBody, type Snapshot } from "../src/app/app/admin/accounting/model";
const r: CenterReview={firm:"fictional-company",name:"Fictional",plan:"Core",seats:5,period:"2026-11",revision:3,firmRevision:2,carrier:10,routing:5};
const items={subscription:"sub",telco:"tel",did:"did",overage:"over"};
const book: Snapshot={date:"2026-12-01",invoices:[],source:"fictional",customers:{buyer:"Buyer"},items:{sub:"Subscription",tel:"Telecom",did:"Number",over:"Additional usage"}};
const input={customer:"buyer",date:"2026-12-01",due:"2026-12-16",subscription:199,did:4,overage:2,items,ach:true};
test("charges telecom markup once and DID rental at cost; verifies exact approved subscription",()=>{
 const x=draft(centerInvoice(r,input),book);
 assert.equal(x.total,224.5);
 assert.deepEqual(x.lines.map(l=>l.amount),[199,19.5,4,2]);
 assert.deepEqual(x.center,{firm:r.firm,period:r.period,revision:3,firmRevision:2});
 const body=invoiceBody(x,"draft-key");
 assert.equal(body.AllowOnlineACHPayment,true);
 assert.equal(body.AllowOnlineCreditCardPayment,false);
 assert.equal(body.Line.length,4);
});
test("provider fractions are summed before rounding and zero lines are excluded",()=>{
 assert.deepEqual(centerLines({...r,carrier:0.004,routing:0.004},{subscription:0,did:0,overage:0},items).map(l=>l.amount),[0.01]);
});
test("rejects malformed amounts and an unmapped billing item",()=>{
 assert.throws(()=>centerInvoice(r,{...input,did:NaN}));
 assert.throws(()=>centerInvoice(r,{...input,subscription:-1}));
 assert.throws(()=>draft(centerInvoice(r,{...input,items:{...items,telco:"unknown"}}),book));
 assert.throws(()=>draft(centerInvoice(r,{...input,customer:"other"}),book));
});
test("legacy accounting invoices retain their existing non-ACH payload",()=>{
 const x=draft({...centerInvoice(r,input),ach:false,center:undefined},book);
 assert.equal("AllowOnlineACHPayment" in invoiceBody(x,"other"),false);
});
