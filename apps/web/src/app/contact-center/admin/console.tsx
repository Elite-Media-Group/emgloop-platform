"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import type { Account } from "../server";
import { manage, linkCompany } from "../actions";
import { previewTelecom, scheduledTelecom } from "../telecom-actions";
import type { TelecomSummary } from "../telecom-cost";
import { type Input, plans, templates, blankUsage, estimate, packagePricing, aiPackages, aiOverageRate } from "../domain";
import {
  Shell,
  Heading,
  Stats,
  Team,
  Invite,
  Field,
  Dialog,
  form,
  money,
  initials,
  when,
} from "../ui";
const labels = {
  minutes: "Connected minutes",
  voice: "Carrier voice + messaging cost ($)",
  grid: "Additional routing cost ($)",
  recording: "Recording minutes",
  transcription: "Transcription minutes",
  assist: "Live assistance minutes",
  gb: "Storage GB",
  cost: "AI, recording & processing costs ($)",
  other: "Hosting, support & other costs ($)",
};
export default function Console({
  accounts,
  user,
  period,
  history,
}: {
  accounts: Account[];
  user: string;
  period: string;
  history: { name: string; kind: string; at: string }[];
}) {
  const [id, I] = useState(""),
    [page, P] = useState("Overview"),
    [modal, M] = useState(false),
    [msg, N] = useState(""),
    [busy, B] = useState(false),
    [code, C] = useState(""),
    [q, F] = useState("");
  const [carrier, setCarrier]=useState<{firm:string;data:TelecomSummary}|null>(null);
  const [copyCarrier,setCopyCarrier]=useState(false);
  const f = accounts.find((x) => x.id === id);
  const imported=carrier?.firm===id?carrier.data:null;
  const [scheduled,setScheduled]=useState<Awaited<ReturnType<typeof scheduledTelecom>>>(null);
  useEffect(()=>{let alive=true;setScheduled(null);if(id)scheduledTelecom(id,period).then(x=>{if(alive)setScheduled(x);}).catch(()=>{});return()=>{alive=false;};},[id,period]);
  async function importCarrier(){
    if(!f||busy)return;
    B(true);N("");setCopyCarrier(false);setCarrier(null);
    try{
      const result=await previewTelecom(f.id,period);
      if(result.data)setCarrier({firm:f.id,data:result.data});else N(result.error||"Carrier snapshot unavailable.");
    }catch{N("Carrier snapshot unavailable.");}finally{B(false);}
  }
  const router = useRouter();
  async function send(p: Input) {
    if (busy) return;
    B(true);
    N("");
    try {
      const r =
        p.op === "link"
          ? await linkCompany(id, p.crm ?? "")
          : await manage({ ...p, firm: id, period });
      if (r.error) {
        N(r.error);
        return;
      }
      if ("firm" in r && typeof r.firm === "string") I(r.firm);
      if ("code" in r && typeof r.code === "string") C(r.code);
      M(false);
      N("Changes saved.");
      setCarrier(null);setCopyCarrier(false);
      router.refresh();
    } catch {
      N("Unable to save. Verify your staff permissions and refresh.");
    } finally {
      B(false);
    }
  }
  const active = accounts.filter((x) => x.status === "Active"),
    total = active.reduce((sum, x) => sum + estimate(x, blankUsage).base, 0);
  const usage = f?.usage ?? blankUsage;
  const forecast = f ? estimate(f, usage) : null;
  function go(n: string) {
    P(n);
    I("");
    N("");
    F("");
  }
  const accountsList = (
    <section>
      <div className="spread">
        <h2>Client workspaces</h2>
        <input
          value={q}
          onChange={(e) => F(e.target.value)}
          placeholder="Find a company"
          aria-label="Find a company"
        />
      </div>
      {accounts.length ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Company</th>
                <th>Plan</th>
                <th>Seats</th>
                <th>Contacts</th>
                <th>Logged calls</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {accounts
                .filter((x) => x.name.toLowerCase().includes(q.toLowerCase()))
                .map((x) => (
                  <tr key={x.id}>
                    <td>
                      <button
                        className="contact"
                        onClick={() => {
                          I(x.id);
                          N("");
                        }}
                      >
                        <i>{initials(x.name)}</i>
                        <div>
                          <b>{x.name}</b>
                          <small>{x.vertical}</small>
                        </div>
                      </button>
                    </td>
                    <td>
                      {x.plan}
                      {x.requested && <small>Requested {x.requested}</small>}
                    </td>
                    <td>
                      {x.members.filter((m) => m.active).length}/{x.seats}
                    </td>
                    <td>{x.contacts}</td>
                    <td>{x.calls}</td>
                    <td>
                      <span className="pill">{x.status}</span>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">
          <h3>Set up your first client</h3>
          <p>
            Choose an intake template, set the plan and create a private manager
            invitation.
          </p>
          <button onClick={() => M(true)}>Create workspace</button>
        </div>
      )}
    </section>
  );
  return (
    <Shell
      embedded
      title="Elite Media Group"
      role="Staff console"
      user={user}
      page={page}
      go={go}
      nav={["Overview", "Accounts", "Usage", "Audit"]}
      bottom={
        <>
          <a href="/app/admin/contact-center/costs">
            Profitability calculator ↗
          </a>
        </>
      }
      top={
        <div className="strip spread">
          <span>EMG / CONTACT CENTER</span>
          <div className="row">
            <a
              href="https://contact.emgloop.com/contact-center"
              target="_blank"
              rel="noreferrer"
            >
              Client sign-in ↗
            </a>
            <button onClick={() => router.refresh()}>Refresh</button>
          </div>
        </div>
      }
    >
      <fieldset disabled={busy}>
        {msg && !modal && (
          <p className="warn" role="status">
            {msg}
          </p>
        )}
        {f && forecast ? (
          <>
            <button className="text" onClick={() => go(page)}>
              ← Back to {page.toLowerCase()}
            </button>
            <Heading
              title={f.name}
              description={f.vertical + " · " + f.status + " · " + f.id}
            >
              <a
                href={"https://contact.emgloop.com/contact-center"}
                target="_blank"
                rel="noreferrer"
              >
                Client portal ↗
              </a>
            </Heading>
            <Stats
              items={[
                ["Contacts", f.contacts, "Workspace records"],
                ["Calls", f.calls, period + " · manual"],
                ["Plan", f.plan, f.seats + " seats"],
                [
                  "Trial ends",
                  f.trial ? new Date(f.trial).toISOString().slice(0, 10) : "—",
                  "UTC",
                ],
              ]}
            />
            <div className="split">
              <div>
                <Team members={f.members} send={send} seats={f.seats} />
                <section>
                  <h2>Monthly usage · {period} UTC</h2>
                  <p>
                    Enter verified month-to-date totals. Use zero only for known
                    zeroes. These figures update the client's estimate. Review reconciled totals
                    separately before preparing an invoice. No payments are initiated.
                  </p>
                  {scheduled && <div className="note">
                    <b>Stored daily carrier observations</b>
                    <p>{scheduled.days} days captured · {scheduled.since} through {scheduled.through}; verify there are no missing dates or unsettled prices.</p>
                    <p>Carrier resources {money(scheduled.cost)} · {scheduled.calls} call legs · {scheduled.messages} messages · {scheduled.unresolved} unresolved</p>
                    <p>30% markup estimate: {money(Math.round(scheduled.cost*130)/100)}. DID rental is separate at actual provider cost. This is not yet a verified bill.</p>
                    {!scheduled.unresolved && <button type="button" onClick={()=>{setCarrier({firm:id,data:{period,calls:scheduled.calls,messages:scheduled.messages,minutes:Math.round(scheduled.seconds/60*100)/100,carrierCost:scheduled.cost,buyerCost:Math.round(scheduled.cost*130)/100,unresolved:0,fetchedAt:scheduled.fetchedAt}});setCopyCarrier(true);}}>Use observed totals as draft inputs</button>}
                  </div>}
                  <button type="button" onClick={importCarrier}>Retrieve Twilio pilot costs</button>
                  {imported && <div className="note">
                    <b>Provider snapshot · {new Date(imported.fetchedAt).toLocaleString()}</b>
                    <p>{imported.calls} call legs · {imported.messages} messages · {imported.minutes} connected minutes</p>
                    <p>Resource costs {money(imported.carrierCost)} · 30% markup estimate {money(imported.buyerCost)}</p>
                    <p>Reconcile against the carrier statement: recording, add-on costs, unpriced or failed messages, boundary calls, credits, and number rental are not automatically included. No invoice or payment has been created.</p>
                    {imported.unresolved ? <p className="warn">{imported.unresolved} unavailable or unresolved resource prices. Do not save as verified.</p>
                    : <button type="button" onClick={()=>setCopyCarrier(true)}>Use resource totals as draft inputs</button>}
                  </div>}
                  <form
                    key={String(usage.revision)+":"+id+":"+(copyCarrier?imported?.fetchedAt||"":"")}
                    onSubmit={(e) => {
                      e.preventDefault();
                      send({
                        ...form(e.currentTarget),
                        op: "usage",
                        revision: String(usage.revision),
                      });
                    }}
                  >
                    <div className="fields">
                      {(Object.keys(labels) as (keyof typeof labels)[]).map(
                        (k) => (
                          <Field
                            name={k}
                            type="number"
                            key={k}
                            value={copyCarrier && imported && !imported.unresolved && k==="minutes" ? imported.minutes : copyCarrier && imported && !imported.unresolved && k==="voice" ? imported.carrierCost : usage.verified ? usage[k] : ""}
                            label={labels[k]}
                            required
                          />
                        ),
                      )}
                    </div>
                    <button className="primary">Save verified usage</button>
                  </form>
                </section>
              </div>
              <div>
                <section>
                  <h2>Plan and access</h2>
                  <form
                    key={f.revision}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const v = form(e.currentTarget);
                      if (
                        v.status !== "Suspended" ||
                        confirm(
                          "Suspend this company and end all client sessions?",
                        )
                      )
                        send({ ...v, op: "update", rev: String(f.revision) });
                    }}
                  >
                    {f.requested && (
                      <p className="note">
                        Client requested {f.requested}. Check the subscription
                        before changing access.
                      </p>
                    )}
                    <Field
                      label="Package"
                      name="plan"
                      options={plans}
                      value={f.plan}
                    />
                    <Field
                      name="seats"
                      label="Team seats"
                      type="number"
                      value={f.seats}
                      required
                    />
                    <Field
                      label="Access"
                      name="status"
                      options={["Active", "Suspended"]}
                      value={f.status}
                    />
                    {f.trial && (
                      <label>
                        <input type="checkbox" name="end" value="yes" /> End
                        trial now
                      </label>
                    )}
                    <button>Save plan</button>
                  </form>
                </section>
                <section>
                  <h2>Economics</h2>
                  <p>Full subscription list estimate · {money(forecast.base)}</p>
                  <a href="https://app.emgloop.com/app/admin/accounting" target="_blank" rel="noreferrer">QuickBooks invoice review →</a>
                  {usage.verified ? (
                    <>
                      <p>Client estimate (excludes separately billed items) · {money(forecast.bill)}</p>
                      <p>Costs entered · {money(forecast.spend)}</p>
                      <p className={forecast.margin < 0.5 ? "warn" : ""}>
                        Estimated margin · {(100 * forecast.margin).toFixed(1)}%
                      </p>
                      {forecast.over > 0 && (
                        <p>Storage overage before limits · {money(forecast.over)}</p>
                      )}
                    </>
                  ) : (
                    <p>Awaiting verified usage.</p>
                  )}
                  <small>
                    Full subscribed month, no proration or trial discounts.
                    Estimates only.
                  </small>
                </section>
                <section>
                  <h2>Loop CRM</h2>
                  {f.crm && (
                    <a href={"/crm/customers/" + encodeURIComponent(f.crm)}>
                      Open linked CRM record ↗
                    </a>
                  )}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      send({ ...form(e.currentTarget), op: "link" });
                    }}
                  >
                    <Field
                      name="crm"
                      label="Internal CRM record ID"
                      value={f.crm ?? ""}
                    />
                    <p>
                      Staff-only company link. No contact data is copied to
                      clients. Clear to unlink.
                    </p>
                    <button>Save link</button>{" "}
                    <a href="/crm/customers" target="_blank" rel="noreferrer">
                      Find record ↗
                    </a>
                  </form>
                </section>
              </div>
            </div>
          </>
        ) : (
          <>
            <Heading
              title={page === "Overview" ? "Contact center" : page}
              description={"EMG operations · " + period + " UTC"}
            >
              <a href="/contact-center/practice" className="secondary">
                Preview client portal ↗
              </a>
              <button
                className="primary"
                onClick={() => {
                  N("");
                  M(true);
                }}
              >
                + New workspace
              </button>
            </Heading>
            {page === "Overview" && (
              <>
                <Stats
                  items={[
                    ["Active companies", active.length, "Excludes suspended"],
                    [
                      "Allocated seats",
                      active.reduce((n, x) => n + x.seats, 0),
                      "Across active plans",
                    ],
                    [
                      "Logged calls",
                      active.reduce((n, x) => n + x.calls, 0),
                      "Manual · this month",
                    ],
                    ["Plan value", money(total), "Monthly list price"],
                  ]}
                />
                <div className="hero">
                  <small>AGENT EXPERIENCE</small>
                  <h2>Walk through a client intake</h2>
                  <p>
                    Claim a fictional inquiry, complete the questionnaire and
                    schedule a callback. Practice changes stay in this tab.
                  </p>
                  <a href="/contact-center/practice">
                    Launch practice workspace →
                  </a>
                </div>
              </>
            )}
            {["Overview", "Accounts"].includes(page) && accountsList}
            {page === "Overview" && (
              <div className="split">
                <section>
                  <h2>Workspace setup</h2>
                  <p>1 · Select the client’s industry and manager.</p>
                  <p>2 · Share the one-time activation link privately.</p>
                  <p>3 · Configure intake questions and assign people.</p>
                  <p>
                    4 · Pilot with non-sensitive data before onboarding live
                    cases.
                  </p>
                </section>
                <section>
                  <h2>Connections</h2>
                  {[
                    "Loop CRM · staff link",
                    "Usage ledger · manual",
                    "Voice · disconnected",
                    "AI & transcription · disconnected",
                    "Payments · QuickBooks invoice review only",
                  ].map((x) => (
                    <div className="line" key={x}>
                      {x}
                    </div>
                  ))}
                </section>
              </div>
            )}
            {page === "Usage" && (
              <section>
                <h2>Company forecasts</h2>
                <p>
                  Founding monthly list pricing. Verified telecom and routing costs plus 30%;
                  DID rental at cost. One non-calling manager is offered at no extra cost,
                  subject to EMG review of eligibility and access. Forecasts use configured seats
                  before any manager credit. AI and recording are separate. No invoices or automatic charges.
                </p>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Package</th>
                        <th>Monthly</th>
                        <th>Included agent seats</th>
                        <th>Additional seat / month</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plans.map((p) => (
                        <tr key={p}>
                          <td>{p}</td>
                          <td>{money(packagePricing[p].monthly)}</td>
                          <td>{packagePricing[p].includedSeats}</td>
                          <td>{money(packagePricing[p].extraSeat)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <h3>Optional AI packages · pricing catalog</h3>
                <p>AI overage: ${aiOverageRate.toFixed(3)} per minute. Enrollment and automated metering are not enabled. Autonomous voice agents are separately quoted.</p>
                <div className="scroll"><table>
                  <thead><tr><th>AI package</th><th>Monthly</th><th>Included minutes</th></tr></thead>
                  <tbody>{aiPackages.map((p) => (
                    <tr key={p.name}><td>{p.name}</td><td>{money(p.monthly)}</td><td>{p.minutes.toLocaleString("en-US")}</td></tr>
                  ))}</tbody>
                </table></div>
                <h3>Monthly reconciliation</h3>
                {active.length ? (
                  active.map((x) => {
                    const v = estimate(x, x.usage ?? blankUsage);
                    return (
                      <div className="line" key={x.id}>
                        <button className="text grow" onClick={() => I(x.id)}>
                          {x.name}
                        </button>
                        {x.usage ? (
                          <span className={v.margin < 0.5 ? "warn" : ""}>
                            {money(v.bill)} estimate · {money(v.spend)} costs ·{" "}
                            {(v.margin * 100).toFixed(1)}%
                          </span>
                        ) : (
                          "Awaiting usage"
                        )}
                      </div>
                    );
                  })
                ) : (
                  <p>No active plans.</p>
                )}
              </section>
            )}
            {page === "Audit" && (
              <section>
                <h2>Access and configuration · latest 50</h2>
                {history.length ? (
                  history.map((x, i) => (
                    <div key={i} className="line">
                      <b className="grow">{x.name}</b>
                      {x.kind}
                      <small>{when(x.at)}</small>
                    </div>
                  ))
                ) : (
                  <p>No account events yet.</p>
                )}
              </section>
            )}
          </>
        )}
      </fieldset>
      {modal && (
        <Dialog title="New client workspace" close={() => M(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send({ ...form(e.currentTarget), op: "create" });
            }}
          >
            <Field label="Company name" name="company" required />
            <Field
              label="Industry template"
              name="vertical"
              options={Object.keys(templates)}
            />
            <div className="fields">
              <Field name="plan" label="Subscribed plan" options={plans} />
              <Field
                label="Team seats"
                name="seats"
                type="number"
                value={5}
                required
              />
            </div>
            <label>
              <input type="checkbox" value="yes" name="trial" defaultChecked />{" "}
              30 days of Enterprise feature access
            </label>
            <h3>First manager</h3>
            <Field label="Name" name="name" required />
            <Field name="email" type="email" label="Work email" required />
            <p>
              Creates an isolated pilot workspace. No email is sent and no
              subscriptions are charged.
            </p>
            {msg && <p role="alert">{msg}</p>}
            <button className="primary" disabled={busy}>
              Create & generate link
            </button>
          </form>
        </Dialog>
      )}
      {code && <Invite code={code} close={() => C("")} />}
    </Shell>
  );
}

