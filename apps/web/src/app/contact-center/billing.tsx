"use client";
import { useState, useEffect } from "react";
import { plans, estimate, blankUsage, packagePricing, aiPackages, aiOverageRate, type Firm, type Input } from "./domain";
import { readBilling, billingAction } from "./billing-actions";
import type { Bill } from "./pay";
import { money, Field, form } from "./ui";
const labels = {
  company: "Legal business name", name: "Billing contact", email: "Billing email",
  line: "Street address", city: "City", state: "State or region",
  zip: "Postal code", country: "Country",
};
export default function Billing({ firm, practice }: { firm: Firm; practice?: boolean }) {
  const [b, set] = useState<Bill>(), [msg, M] = useState(""),
    [busy, B] = useState(false), [show, S] = useState("");
  async function reload() {
    try {
      set(practice ? { revision: 0, profile: { company: firm.name }, requested: null, invoices: [], invoiceStatusUnavailable: false } : await readBilling());
    } catch { M("Billing could not load. Refresh or sign in again."); }
  }
  useEffect(() => { void reload(); }, []);
  async function save(op: "profile" | "plan", p: Input) {
    if (!b || busy) return;
    B(true); M("");
    try {
      if (practice) {
        set({ ...b, revision: b.revision + 1, ...(op === "profile" ? { profile: p } : { requested: p.plan! }) });
        M("Practice changes are not saved or invoiced.");
      } else {
        const r = await billingAction({ ...p, op, rev: String(b.revision) });
        if (r.error) { M(r.error); return; }
        await reload(); M(r.message || "Updated");
      }
      S("");
    } catch { M("Unable to complete this request. Refresh to verify before retrying."); }
    finally { B(false); }
  }
  if (!b) return <section>{msg || "Loading billing…"}</section>;
  const toggle = (x: string) => S(show === x ? "" : x);
  const submit = (op: "profile" | "plan") => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); void save(op, form(e.currentTarget));
  };
  return (
    <fieldset disabled={busy} key={b.revision}>
      <div className="strip spread">
        {practice ? "Practice · no invoices" : "QuickBooks billing · EMG reviews invoices before issuing"}
        <button onClick={() => toggle("profile")}>Billing profile</button>
      </div>
      {msg && <p className="note" role="status">{msg}</p>}
      {(show === "profile" || (!b.profile.email && show === "")) && (
        <section>
          <h2>Billing profile</h2>
          <p>Enter business details only. Payment information stays with QuickBooks.</p>
          <form onSubmit={submit("profile")}>
            <div className="fields">
              {Object.entries(labels).map(([k, v]) => <Field key={k} name={k} label={v}
                value={b.profile[k as keyof typeof labels] ?? (k === "company" ? firm.name : "")}
                required type={k === "email" ? "email" : "text"} />)}
            </div>
            <button className="primary">Save profile</button>
          </form>
        </section>
      )}
      <div className="split">
        <section>
          <div className="spread"><h2>Monthly plan</h2><button onClick={() => toggle("plan")}>Change plan</button></div>
          <h3>{firm.plan} · {money(estimate(firm, blankUsage).base)}/mo list estimate</h3>
          <p>{packagePricing[firm.plan].includedSeats} agent seats included · {money(packagePricing[firm.plan].extraSeat)} per additional agent / month.</p>
          <p>{firm.seats} configured access seats. One non-calling manager is offered free, subject to EMG review and provisioning. The list estimate is before any manager credit; actual subscription and terms are confirmed by EMG.</p>
          {b.requested && <p>Requested {b.requested} · Awaiting EMG review</p>}
          {show === "plan" && <form onSubmit={submit("plan")}>
            <Field name="plan" label="Request a package" options={plans.filter((x) => x !== firm.plan)} />
            <button>Request change</button>
          </form>}
        </section>
        <section>
          <h2>Payment through QuickBooks</h2>
          <p>EMG issues QuickBooks invoices for the agreed monthly subscription, verified telecom and routing costs plus 30%, DID rental at actual cost, and other separately agreed services. ACH payment is through QuickBooks when enabled on the invoice.</p>
          <p>{b.profile.email ? "Invoice contact: " + b.profile.email : "Save your billing profile to provide an invoice contact."}</p>
          <p>No automatic debits, prepaid wallet or card entry in Contact Center. A usage estimate is not a payment or an issued invoice.</p>
        </section>
      </div>
      <section>
        <h2>Optional AI packages · pricing catalog</h2>
        <p>Separate from the subscription. Additional minutes are ${aiOverageRate.toFixed(3)} each. Enrollment and automated metering are not enabled; contact EMG for an approved agreement. Autonomous voice agents are separately quoted.</p>
        {aiPackages.map((p) => <div className="line" key={p.name}><b className="grow">{p.name} · {p.minutes.toLocaleString("en-US")} minutes</b><span>{money(p.monthly)}/mo</span></div>)}
      </section>
      <section>
        <h2>Issued invoices</h2>
        <p>QuickBooks balances reflect the latest staff accounting refresh. Use the invoice from EMG to pay through QuickBooks.</p>
        {b.invoiceStatusUnavailable && <p>Invoice status is unavailable; check the original QuickBooks invoice.</p>}
        {!b.invoiceStatusUnavailable && !b.invoices.length && <p>No recorded Contact Center invoices.</p>}
        {b.invoices.map((i)=><details key={i.period}>
          <summary className="line">
          <div className="grow"><b>{i.period} {i.invoice ? "· #" + i.invoice : ""}</b><small>{i.asOf ? "As of " + i.asOf : "Awaiting accounting refresh"}{i.due ? " · Due " + i.due : ""}</small></div>
          <span>{i.open===null ? "Pending" : i.open<=0 ? "Closed" : money(i.open)+" open"}</span>
          {i.total!==null && <b>{money(i.total)}</b>}
          </summary>
          {i.lines.length > 0 && <div><h3>Invoice line items</h3>{i.lines.map((l,n)=><div className="line" key={n}><span>{l.description || "Service"}</span><b>{money(l.amount)}</b></div>)}</div>}
          <h3>Recorded payment history</h3>
          {i.payments === null ? <p>Payment history is unavailable until the accounting refresh succeeds.</p> : i.payments.length ? i.payments.map((p,n)=><div className="line" key={n}><span>{p.date}</span><b>{money(p.amount)}</b></div>) : <p>No unambiguous linked payments in this accounting snapshot.</p>}
          <small>Credits or other adjustments may affect the remaining balance. Refer to your QuickBooks invoice for complete details.</small>
        </details>)}
      </section>
    </fieldset>
  );
}
