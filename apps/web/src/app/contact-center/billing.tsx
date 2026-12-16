"use client";
import { useState, useEffect } from "react";
import { plans, estimate, blankUsage, type Firm, type Input } from "./domain";
import { readBilling, billingAction } from "./billing-actions";
import type { Bill } from "./pay";
import { money, Field, form, when } from "./ui";
const labels = {
  company: "Legal business name",
  name: "Billing contact",
  email: "Billing email",
  line: "Street address",
  city: "City",
  state: "State or region",
  zip: "Postal code",
  country: "Country",
};
export default function Billing({
  firm,
  practice,
}: {
  firm: Firm;
  practice?: boolean;
}) {
  const [b, set] = useState<Bill>(),
    [msg, M] = useState(""),
    [busy, B] = useState(false),
    [show, S] = useState("");
  async function reload() {
    try {
      set(
        practice
          ? {
              revision: 0,
              profile: { company: firm.name },
              requested: null,
              auto: true,
              threshold: 20,
              amount: 200,
              balance: 41.67,
              connected: false,
              methods: [
                {
                  id: "sample",
                  card: {
                    brand: "Visa",
                    last4: "4242",
                    exp_month: 3,
                    exp_year: 2028,
                  },
                },
              ],
              primary: "sample",
              renewal: "",
              status: "Sample",
              warning: "",
              payments: [],
              wire: "",
            }
          : await readBilling(),
      );
    } catch {
      M("Billing could not load. Refresh or sign in again.");
    }
  }
  useEffect(() => {
    void reload();
  }, []);
  async function save(op: string, p: Input = {}) {
    if (!b || busy) return;
    B(true);
    M("");
    try {
      if (practice) {
        if (op === "settings" && p.auto === "yes" && p.consent !== "yes") {
          M("Confirm authorization first.");
          return;
        }
        set({
          ...b,
          revision: b.revision + 1,
          ...(op === "profile"
            ? { profile: p }
            : op === "plan"
              ? { requested: p.plan! }
              : {
                  amount: +p.amount!,
                  threshold: +p.threshold!,
                  auto: p.auto === "yes",
                }),
        });
        M("Practice changes last until you leave Billing.");
        S("");
        return;
      }
      const r = await billingAction({ ...p, op, rev: String(b.revision) });
      if (r.error) {
        M(r.error);
        return;
      }
      if (r.url) {
        location.assign(r.url);
        return;
      }
      await reload();
      M(r.message || "Updated");
      S("");
    } catch {
      M("Unable to complete this request. Refresh to verify before retrying.");
    } finally {
      B(false);
    }
  }
  if (!b) return <section>{msg || "Loading billing…"}</section>;
  const ready = b.connected && !!b.profile.email && !b.warning;
  const toggle = (x: string) => S(show === x ? "" : x);
  const submit = (op: string) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void save(op, form(e.currentTarget));
  };
  return (
    <fieldset disabled={busy} key={b.revision}>
      <div className="strip spread">
        {practice
          ? "Practice · sample balance and card"
          : b.connected
            ? "Test mode · no real payments"
            : "Payment processing offline · you can save a billing profile and preferences."}
        <button onClick={() => toggle("profile")}>Billing profile</button>
      </div>
      {(msg || b.warning) && (
        <p className="note" role="status">
          {msg || b.warning}
        </p>
      )}
      {(show === "profile" || (!b.profile.email && show === "")) && (
        <section>
          <h2>Billing profile</h2>
          <p>
            Enter business details only. Card information goes through hosted
            checkout.
          </p>
          <form onSubmit={submit("profile")}>
            <div className="fields">
              {Object.entries(labels).map(([k, v]) => (
                <Field
                  key={k}
                  name={k}
                  label={v}
                  value={
                    b.profile[k as keyof typeof labels] ??
                    (k === "company" ? firm.name : "")
                  }
                  required
                  type={k === "email" ? "email" : "text"}
                />
              ))}
            </div>
            <button className="primary">Save profile</button>
          </form>
        </section>
      )}
      <div className="split">
        <div>
          <section>
            <div className="spread">
              <h2>Usage balance</h2>
              <button
                className="primary"
                disabled={!ready}
                onClick={() => toggle("fund")}
              >
                Add funds
              </button>
            </div>
            <h1>{money(b.balance)}</h1>
            <p>Used for metered charges. Monthly plan billed separately.</p>
            {show === "fund" && (
              <form onSubmit={submit("fund")}>
                <Field
                  label="Amount in USD · $10 minimum"
                  name="dollars"
                  type="number"
                  value={200}
                  required
                />
                <button>Continue to checkout</button>
              </form>
            )}
          </section>
          <section>
            <div className="spread">
              <h2>Auto-recharge · {b.auto ? "On" : "Off"}</h2>
              <button onClick={() => toggle("settings")}>Settings</button>
            </div>
            <p>
              Add {money(b.amount)} when a usage posting drops your balance
              below {money(b.threshold)}.
            </p>
            {show === "settings" && (
              <form onSubmit={submit("settings")}>
                <Field
                  name="amount"
                  label="Recharge amount ($)"
                  type="number"
                  required
                  value={b.amount}
                />
                <Field
                  name="threshold"
                  label="When balance falls below ($)"
                  type="number"
                  required
                  value={b.threshold}
                />
                <label>
                  <input
                    type="checkbox"
                    name="auto"
                    value="yes"
                    disabled={!practice && (!ready || !b.primary)}
                    defaultChecked={b.auto}
                  />{" "}
                  Enable auto-recharge
                </label>
                <label>
                  <input type="checkbox" name="consent" value="yes" /> I
                  authorize automatic payments from my default card at these
                  settings.
                </label>
                {!b.primary && (
                  <p>Set a default card to enable automatic payments.</p>
                )}
                <button className="primary">Save settings</button>
              </form>
            )}
          </section>
          <section>
            <div className="spread">
              <h2>Bank wire or ACH</h2>
              <button disabled={!b.wire} onClick={() => toggle("wire")}>
                Wire details
              </button>
            </div>
            <p>$1,000 minimum {!b.wire && "· Instructions unavailable"}</p>
            {show === "wire" && (
              <div style={{ whiteSpace: "pre-wrap" }}>{b.wire}</div>
            )}
          </section>
        </div>
        <div>
          <section>
            <div className="spread">
              <h2>Monthly plan</h2>
              <button onClick={() => toggle("plan")}>Change plan</button>
            </div>
            <h3>
              {firm.plan} · {money(estimate(firm, blankUsage).base)}/mo
            </h3>
            <p>
              {firm.seats} seats · {b.status || "Subscription not connected"}
            </p>
            {b.renewal && <p>Current period ends {when(b.renewal)}</p>}
            {b.requested && (
              <p>Requested {b.requested} · Awaiting EMG review</p>
            )}
            {show === "plan" ? (
              <form onSubmit={submit("plan")}>
                <Field
                  name="plan"
                  label="Request a package"
                  options={plans.filter((x) => x !== firm.plan)}
                />
                <button>Request change</button>
              </form>
            ) : (
              <button
                disabled={!ready}
                onClick={() => save(b.status ? "portal" : "subscribe")}
              >
                {b.status ? "Manage subscription" : "Set up monthly payments"}
              </button>
            )}
          </section>
          <section>
            <div className="spread">
              <h2>Payment methods</h2>
              <button disabled={!ready} onClick={() => save("card")}>
                Add method
              </button>
            </div>
            {!b.methods.length && <p>No cards on file.</p>}
            {b.methods.map(({ id, card: c }) => (
              <div className="line" key={id}>
                <div className="grow">
                  <b>
                    {c.brand} •••• {c.last4}
                  </b>
                  <small>
                    Expires {c.exp_month}/{c.exp_year}
                  </small>
                </div>
                {b.primary === id ? (
                  <span className="pill">Default</span>
                ) : (
                  <button onClick={() => save("default", { method: id })}>
                    Make default
                  </button>
                )}
              </div>
            ))}
          </section>
        </div>
      </div>
      <section>
        <h2>Recent payments & usage</h2>
        {b.payments.length ? (
          b.payments.map((p) => (
            <div className="line" key={p.ref}>
              <b className="grow">{p.kind}</b>
              <span>{when(p.at)}</span>
              <b>{money(p.amount / 100)}</b>
            </div>
          ))
        ) : (
          <p>No transactions recorded.</p>
        )}
      </section>
    </fieldset>
  );
}
