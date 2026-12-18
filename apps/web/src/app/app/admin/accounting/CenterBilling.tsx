"use client";
import { useState } from "react";
import { usd, type Snapshot } from "./model";
import { centerLines, type CenterReview } from "./center-model";
import { prepareCenterDraft } from "./actions";
export default function CenterBilling({ reviews, book, today, onSaved }: {reviews: CenterReview[]; book: Snapshot; today: string; onSaved: (message: string)=>void}) {
  const [selected,S]=useState(""), [error,E]=useState(""), [busy,B]=useState(false);
  const r=reviews.find(x=>JSON.stringify([x.firm,x.period])===selected);
  const options=(items: Record<string,string>)=>Object.entries(items).sort((a,b)=>a[1].localeCompare(b[1])).map(([id,name])=><option key={id} value={id}>{name}</option>);
  async function save(e:React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!r || busy) return;
    const p=new FormData(e.currentTarget);
    const str=(k:string)=>String(p.get(k)??"");
    const amount=(k:string)=>str(k).trim()!==""?Number(str(k)):NaN;
    B(true);E("");
    try {
      const result=await prepareCenterDraft({firm:r.firm,period:r.period,revision:r.revision,firmRevision:r.firmRevision,
        customer:str("customer"),date:str("date"),due:str("due"),subscription:amount("subscription"),did:amount("did"),overage:amount("overage"),
        items:{subscription:str("subscriptionItem"),telco:str("telcoItem"),did:str("didItem"),overage:str("overageItem")},
        ach:str("ach")==="on",reconciled:str("reconciled")==="on"});
      if (result.ok) onSaved(result.message); else E(result.message);
    } catch { E("Unable to confirm draft. Refresh before trying again."); }
    finally { B(false); }
  }
  return <section>
    <h2>Contact Center billing review</h2>
    <p>Prepare one QuickBooks invoice draft per client workspace and usage month. Select the actual customer and accounting items. No receivable, invoice email or payment is created at this step.</p>
    <label>Verified workspace and month <select value={selected} onChange={e=>{S(e.target.value);E("");}}><option value="">Select a verified month</option>{reviews.map(x=><option key={JSON.stringify([x.firm,x.period])} value={JSON.stringify([x.firm,x.period])}>{x.name} · {x.period} · {x.plan} / {x.seats} seats</option>)}</select></label>
    {!reviews.length && <p>No verified Contact Center usage is available. Save reconciled carrier and routing costs in the staff console first.</p>}
    {r && <form key={selected} onSubmit={save}>
      <p>Carrier {usd(r.carrier)} + routing {usd(r.routing)}; telecom charge including 30% markup: <b>{usd(centerLines(r,{subscription:0,did:0,overage:0},{subscription:"",telco:"",did:"",overage:""}).reduce((n,l)=>n+l.amount,0))}</b>.</p>
      <div className="bk-fields">
        <label>QuickBooks customer <select name="customer" required><option value="">Select customer</option>{options(book.customers)}</select></label>
        <label>Invoice date <input name="date" type="date" required defaultValue={today}/></label>
        <label>Due date <input name="due" type="date" required defaultValue={new Date(Date.parse(today)+15*86400000).toISOString().slice(0,10)}/></label>
      </div>
      <p>Enter the actual agreed subscription and any separately approved overage. Enter zero only if verified as zero. DID rental at provider cost; exclude it from the carrier/routing costs above.</p>
      <div className="bk-fields">
        <label>Agreed subscription ($) <input name="subscription" type="number" min="0" step="0.01" required/></label>
        <label>Subscription item <select name="subscriptionItem"><option value="">Select item (if billed)</option>{options(book.items)}</select></label>
        <label>Telecom item <select name="telcoItem"><option value="">Select item (if billed)</option>{options(book.items)}</select></label>
        <label>Verified DID rental ($) <input name="did" type="number" min="0" step="0.01" required/></label>
        <label>DID rental item <select name="didItem"><option value="">Select item (if billed)</option>{options(book.items)}</select></label>
        <label>Approved additional usage ($) <input name="overage" type="number" min="0" step="0.01" required/></label>
        <label>Additional usage item <select name="overageItem"><option value="">Select item (if billed)</option>{options(book.items)}</select></label>
      </div>
      <label><input name="ach" type="checkbox" defaultChecked/> Request ACH-only online payment on the QuickBooks invoice (requires eligible QuickBooks Payments account).</label>
      <p><label><input name="reconciled" type="checkbox" required/> I verified the period, contract, exact customer and service items, provider costs with no double counting, actual DID charges and approved overages. This is a draft, not an automatic charge.</label></p>
      {error && <p role="alert">{error}</p>}
      <button className="bk-main" disabled={busy}>Prepare local invoice draft</button>
    </form>}
  </section>;
}
