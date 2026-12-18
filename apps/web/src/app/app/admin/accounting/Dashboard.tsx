"use client";
import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  sum,
  age,
  state,
  usd,
  type View,
  type Invoice,
  type Line,
  type ReportRow,
} from "./model";
import { bookAction } from "./actions";
import CenterBilling from "./CenterBilling";
import type { CenterReview } from "./center-model";
import "./books.css";
const line = (): Line => ({
  qty: 1,
  rate: 0,
  name: "",
  description: "",
  amount: 0,
  item: "",
});
const addDays = (day: string, n: number) =>
  new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
const short = (s: string) => s.slice(5).replace("-", "/") + "/" + s.slice(2, 4);
export default function Dashboard({
  data: d,
  connection,
  center = [],
}: {
  data: View;
  connection: string;
  center?: CenterReview[];
}) {
  const b = d.book,
    f = d.base,
    router = useRouter(),
    lock = useRef(false);
  const empty = (): Invoice => ({
    id: "",
    customer: "",
    name: "",
    num: "",
    date: d.today,
    due: addDays(d.today, 15),
    total: 0,
    open: 0,
    lines: [line()],
  });
  const [page, P] = useState(connection ? "Connection" : "Overview"),
    [filter, F] = useState("All"),
    [q, Q] = useState(""),
    [message, M] = useState(
      connection === "failed"
        ? "Connection failed. Select the EMG company and try again."
        : connection === "linked"
          ? "Connected. Refresh invoices to retrieve the latest balances."
          : "",
    ),
    [busy, B] = useState(false),
    [selected, S] = useState(""),
    [edit, E] = useState<Invoice | null>(null),
    [key, K] = useState(""),
    [count, C] = useState(30);
  const open = b.invoices.filter((x) => x.open > 0),
    late = open.filter((x) => x.due < b.date);
  const total = (xs: Invoice[]) => sum(xs.map((x) => x.open));
  const rows = b.invoices.filter(
    (x) =>
      (filter === "All" ||
        (filter === "Outstanding"
          ? x.open > 0
          : state(x, b.date) === filter)) &&
      [x.name, x.num, x.date, x.due, ...x.lines.map((l) => l.name)]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase().trim()),
  );
  const pending = d.drafts.filter((x) =>
    ["Draft", "Posting"].includes(x.status),
  );
  const invoice = b.invoices.find((x) => x.id === selected);
  const days = [0, 30, 60, 90, Infinity];
  function go(p: string, filter = "All", query = "") {
    P(p);
    F(filter);
    Q(query);
    E(null);
    S("");
    M("");
    C(30);
  }
  function start(x = empty(), id = "") {
    go("Drafts");
    E(x);
    K(id);
  }
  async function act(op: string, id = "", input?: Invoice) {
    if (lock.current) return;
    if (
      op === "post" &&
      !confirm(
        "Record this invoice in QuickBooks? This changes receivables. No email will be sent.",
      )
    )
      return;
    if (
      op === "disconnect" &&
      !confirm("Revoke the Intuit connection? Imported records will remain.")
    )
      return;
    lock.current = true;
    B(true);
    M("");
    try {
      const r = await bookAction(op, id, input, d.revision);
      if (r.url) {
        location.assign(r.url);
        return;
      }
      M(r.message);
      if (r.ok) {
        E(null);
        router.refresh();
      }
    } catch {
      M("Could not confirm the result. Check the register before retrying.");
    } finally {
      B(false);
      lock.current = false;
    }
  }
  function csv() {
    const safe = (s: string | number) =>
      '"' +
      (typeof s === "string" && /^[\s]*[=+@-]/.test(s) ? "'" : "") +
      String(s).replaceAll('"', '""') +
      '"';
    const file = [
      ["Invoice", "Customer", "Date", "Due", "Total USD", "Open USD", "Status"],
      ...rows.map((x) => [
        x.num,
        x.name,
        x.date,
        x.due,
        x.total,
        x.open,
        state(x, b.date),
      ]),
    ]
      .map((r) => r.map(safe).join(","))
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([file], { type: "text/csv" }));
    a.download = "EMG-invoices-" + b.date + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function grid(list: Invoice[]) {
    return (
      <div className="bk-scroll">
        <table>
          <thead>
            <tr>
              {[
                "Invoice",
                "Customer",
                "Issued",
                "Due",
                "Status",
                "Amount",
                "Open",
              ].map((s) => (
                <th key={s}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((x) => (
              <tr key={x.id}>
                <td>
                  <button className="bk-link" onClick={() => S(x.id)}>
                    #{x.num}
                  </button>
                </td>
                <td>{x.name}</td>
                <td>{short(x.date)}</td>
                <td>{short(x.due)}</td>
                <td>
                  <span data-status={state(x, b.date)}>{state(x, b.date)}</span>
                </td>
                <td>{usd(x.total)}</td>
                <td>
                  <strong>{usd(x.open)}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <p>No invoices in this view.</p>}
      </div>
    );
  }
  function other(list: ReportRow[]) {
    return (
      <div className="bk-scroll">
        <table>
          <thead>
            <tr>
              <th>Account</th>
              <th>Type</th>
              <th>Date</th>
              <th>Due</th>
              <th>Open</th>
            </tr>
          </thead>
          <tbody>
            {list.map((x, i) => (
              <tr key={i}>
                <td>{x.name || "Unassigned"}</td>
                <td>
                  {x.kind.replaceAll("_", " ").toLowerCase()} {x.num}
                </td>
                <td>{x.date}</td>
                <td>{x.due}</td>
                <td>{usd(x.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  function summary(list: [string, number, string][]) {
    return (
      <div className="bk-cards">
        {list.map(([label, n, hint]) => (
          <article key={label}>
            <small>{label}</small>
            <strong>{usd(n)}</strong>
            <small>{hint}</small>
          </article>
        ))}
      </div>
    );
  }
  function editor(x: Invoice) {
    const update = (i: number, p: Partial<Line>) =>
      E({ ...x, lines: x.lines.map((l, j) => (i === j ? { ...l, ...p } : l)) });
    return (
      <section>
        <div className="bk-row">
          <h2>{key ? "Edit draft" : "New invoice draft"}</h2>
          <button onClick={() => E(null)}>Cancel</button>
        </div>
        <p>
          Local only until reviewed. Defaults to Net 15. Verify billing dates,
          billable calls and buyer terms before posting.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act("save", key, x);
          }}
        >
          <div className="bk-row">
            <label>
              QuickBooks customer
              <select
                required
                value={x.customer}
                onChange={(e) => E({ ...x, customer: e.target.value })}
              >
                <option value="">Select customer</option>
                {Object.entries(b.customers)
                  .sort((a, b) => a[1].localeCompare(b[1]))
                  .map(([id, name]) => (
                    <option value={id} key={id}>
                      {name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Invoice date
              <input
                type="date"
                min="2026-01-01"
                max={d.today}
                required
                value={x.date}
                onChange={(e) => {
                  const date = e.target.value;
                  E({ ...x, date, due: date ? addDays(date, 15) : "" });
                }}
              />
            </label>
            <label>
              Due date
              <input
                type="date"
                required
                min={x.date}
                value={x.due}
                onChange={(e) => E({ ...x, due: e.target.value })}
              />
            </label>
          </div>
          {x.lines.map((l, i) => (
            <div className="bk-line" key={i}>
              <label>
                Product or service
                <select
                  required
                  value={l.item}
                  onChange={(e) => update(i, { item: e.target.value })}
                >
                  <option value="">Choose item</option>
                  {Object.entries(b.items).map(([id, n]) => (
                    <option key={id} value={id}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Description
                <input
                  value={l.description}
                  required
                  maxLength={900}
                  onChange={(e) => update(i, { description: e.target.value })}
                />
              </label>
              <label>
                Quantity
                <input
                  type="number"
                  required
                  min=".0001"
                  step=".0001"
                  value={l.qty || ""}
                  onChange={(e) => update(i, { qty: Number(e.target.value) })}
                />
              </label>
              <label>
                Unit price ($)
                <input
                  type="number"
                  required
                  min="0"
                  step=".0001"
                  value={l.rate || ""}
                  onChange={(e) => update(i, { rate: Number(e.target.value) })}
                />
              </label>
              <button
                type="button"
                disabled={x.lines.length === 1}
                onClick={() =>
                  E({ ...x, lines: x.lines.filter((_, j) => j !== i) })
                }
              >
                Remove
              </button>
            </div>
          ))}
          <div className="bk-row">
            <button
              type="button"
              disabled={x.lines.length >= 50}
              onClick={() => E({ ...x, lines: [...x.lines, line()] })}
            >
              + Add line
            </button>
            <h2>{usd(sum(x.lines.map((l) => l.qty * l.rate)))}</h2>
            <button className="bk-main">Save Loop draft</button>
          </div>
        </form>
      </section>
    );
  }
  return (
    <div className="books">
      <div className="bk-head">
        <div>
          <small>EMG &nbsp; / &nbsp; FINANCE</small>
          <h1>Accounting</h1>
          <p>{d.company} · USD · QuickBooks Online</p>
        </div>
        <div className="bk-actions">
          <button onClick={() => go("Connection")}>
            {d.connected ? "Connected" : "Imported data"} · {b.date}
          </button>
          <button className="bk-main" onClick={() => start()}>
            + New invoice
          </button>
        </div>
      </div>
      <div className="bk-tabs">
        {[
          "Overview",
          "Invoices",
          "Drafts",
          "Contact Center",
          "Customers",
          "Payables",
          "Reports",
          "Connection",
        ].map((n) => (
          <button aria-pressed={page === n} key={n} onClick={() => go(n)}>
            {n}
            {n === "Drafts" ? " (" + pending.length + ")" : ""}
          </button>
        ))}
      </div>
      {message && (
        <p role="status" className="bk-banner">
          {message}
        </p>
      )}
      <fieldset disabled={busy}>
        {invoice ? (
          <section>
            <div className="bk-row">
              <button onClick={() => S("")}>← Back</button>
              <a
                href={
                  "https://qbo.intuit.com/app/login?pagereq=invoice%3FtxnId%3D" +
                  encodeURIComponent(invoice.id) +
                  "&deeplinkcompanyid=" +
                  d.realm
                }
                target="_blank"
                rel="noreferrer"
              >
                Open in QuickBooks ↗
              </a>
            </div>
            <h2>
              #{invoice.num} · {invoice.name}
            </h2>
            <p>
              Issued {invoice.date} · Due {invoice.due} ·{" "}
              {state(invoice, b.date)}
            </p>
            {invoice.lines.map((l, i) => (
              <div className="bk-row bk-rule" key={i}>
                <div>
                  <strong>{l.name}</strong>
                  <p>{l.description}</p>
                </div>
                <span>
                  {l.qty > 0 ? (
                    <>
                      {l.qty} × {usd(l.rate)}
                    </>
                  ) : (
                    "Line total"
                  )}
                </span>
                <b>{usd(l.amount)}</b>
              </div>
            ))}
            <h3>
              Total {usd(invoice.total)} · Open {usd(invoice.open)}
            </h3>
            <button
              onClick={() =>
                start({
                  ...empty(),
                  customer: invoice.customer,
                  lines: invoice.lines.filter(
                    (l) => !!b.items[l.item] && l.rate >= 0 && l.qty > 0,
                  ).length
                    ? invoice.lines
                        .filter(
                          (l) => !!b.items[l.item] && l.rate >= 0 && l.qty > 0,
                        )
                        .map((l) => ({
                          ...l,
                          description: l.description || l.name,
                        }))
                    : [line()],
                })
              }
            >
              Copy eligible service lines to draft
            </button>
          </section>
        ) : edit ? (
          editor(edit)
        ) : (
          <>
            {page === "Overview" && (
              <>
                {summary([
                  [
                    "Open invoices",
                    total(open),
                    open.length + " outstanding · " + b.date,
                  ],
                  [
                    "Past due",
                    total(late),
                    late.length + " invoices · " + b.date,
                  ],
                  ["Net receivables", f.ar, "After adjustments · " + f.date],
                  ["Net payables", f.ap, "QuickBooks · " + f.date],
                ])}
                <div className="bk-split">
                  <section>
                    <div className="bk-row">
                      <h2>Receivables aging</h2>
                      <button
                        className="bk-link"
                        onClick={() => go("Invoices", "Outstanding")}
                      >
                        See open invoices →
                      </button>
                    </div>
                    <p>Invoice balances as of {b.date}</p>
                    {days.map((n, i) => {
                      const v = total(
                        open.filter((x) => {
                          const a = age(x.due, b.date);
                          return (i === 0 || a > days[i - 1]!) && a <= n;
                        }),
                      );
                      return (
                        <div className="bk-bar" key={i}>
                          <span>
                            {
                              [
                                "Current",
                                "1–30 days",
                                "31–60 days",
                                "61–90 days",
                                "91+ days",
                              ][i]
                            }
                          </span>
                          <div>
                            <div
                              style={{
                                width:
                                  (total(open) ? (100 * v) / total(open) : 0) +
                                  "%",
                              }}
                            />
                          </div>
                          <b>{usd(v)}</b>
                        </div>
                      );
                    })}
                  </section>
                  <section>
                    <h2>Balance reconciliation</h2>
                    <p>A/R aging report · {f.date}</p>
                    {[
                      [
                        "Invoice balances",
                        f.ar - sum(f.adjustments.map((x) => x.amount)),
                      ],
                      [
                        "Payments & journals",
                        sum(f.adjustments.map((x) => x.amount)),
                      ],
                      ["Net receivables", f.ar],
                    ].map(([s, n]) => (
                      <div key={s} className="bk-row bk-rule">
                        <span>{s}</span>
                        <b>{usd(Number(n))}</b>
                      </div>
                    ))}
                    <button className="bk-link" onClick={() => go("Reports")}>
                      Review adjustments →
                    </button>
                  </section>
                </div>
                <section>
                  <div className="bk-row">
                    <h2>Largest overdue balances</h2>
                    <button
                      className="bk-link"
                      onClick={() => go("Invoices", "Overdue")}
                    >
                      View all →
                    </button>
                  </div>
                  {grid(late.sort((a, b) => b.open - a.open).slice(0, 6))}
                </section>
              </>
            )}
            {page === "Invoices" && (
              <section>
                <div className="bk-row">
                  <h2>Invoice register</h2>
                  <button onClick={csv}>Export filtered CSV</button>
                </div>
                <p>
                  January 1, 2026 through {b.date} · {b.source} · Closed
                  includes paid and voided invoices.
                </p>
                <div className="bk-actions">
                  <input
                    type="search"
                    aria-label="Find invoices"
                    placeholder="Customer, invoice, item or date"
                    value={q}
                    onChange={(e) => {
                      Q(e.target.value);
                      C(30);
                    }}
                  />
                  <select
                    aria-label="Invoice status"
                    value={filter}
                    onChange={(e) => {
                      F(e.target.value);
                      C(30);
                    }}
                  >
                    {[
                      "All",
                      "Outstanding",
                      "Overdue",
                      "Partial",
                      "Open",
                      "Closed",
                    ].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </div>
                <p>
                  {rows.length} invoices · {usd(total(rows))} open
                </p>
                {grid(rows.slice(0, count))}
                {rows.length > count && (
                  <button onClick={() => C(count + 50)}>Load more</button>
                )}
              </section>
            )}
            {page === "Customers" && (
              <section>
                <h2>Customers</h2>
                <p>
                  Customers represented in this import or active at last sync.
                  Click a customer to filter invoices.
                </p>
                {Object.entries(b.customers)
                  .map(([id, name]) => ({
                    id,
                    name,
                    list: b.invoices.filter((r) => r.customer === id),
                  }))
                  .sort((a, b) => total(b.list) - total(a.list))
                  .map((x) => (
                    <div className="bk-row bk-rule" key={x.id}>
                      <button
                        className="bk-link"
                        onClick={() => go("Invoices", "All", x.name)}
                      >
                        {x.name}
                      </button>
                      <span>
                        {x.list.length} invoices · {usd(total(x.list))} open
                      </span>
                      <button
                        onClick={() => start({ ...empty(), customer: x.id })}
                      >
                        + Draft
                      </button>
                    </div>
                  ))}
              </section>
            )}
            {page === "Contact Center" && <CenterBilling reviews={center} book={b} today={d.today} onSaved={(message)=>{go("Drafts"); M(message); router.refresh();}} />}
            {page === "Drafts" && (
              <section>
                <h2>Invoice review</h2>
                <p>
                  Drafts stay in Loop. Recording creates a receivable in
                  QuickBooks without sending an email. Review taxes, discounts
                  and special terms directly in QuickBooks.
                </p>
                {!d.drafts.length && (
                  <p>
                    No drafts yet. Start a new invoice or copy service lines
                    from the invoice register.
                  </p>
                )}
                {d.drafts.map(({ id, data: x, status, remote }) => (
                  <details key={id}>
                    <summary>
                      {x.name} · {usd(x.total)} ·{" "}
                      {status === "Posting"
                        ? "Check QuickBooks before retrying"
                        : status}{" "}
                      {remote ? " · ID " + remote : ""}
                    </summary>
                    <p>
                      {x.date} → {x.due}
                    </p>
                    {x.center && <p>Contact Center · {x.center.period} · reviewed usage revision {x.center.revision}. {x.ach ? "ACH requested." : "QuickBooks payment settings."}</p>}
                    {x.lines.map((l, i) => (
                      <p key={i}>
                        {l.name} · {l.description} · {l.qty} × {usd(l.rate)} ={" "}
                        {usd(l.amount)}
                      </p>
                    ))}
                    {status === "Draft" && (
                      <div className="bk-actions">
                        {x.center ? <button onClick={() => go("Contact Center")}>Refresh review</button> : <button onClick={() => start(x, id)}>Edit</button>}
                        <button onClick={() => act("archive", id)}>
                          Archive
                        </button>
                        <button
                          disabled={!d.connected || !d.configured}
                          onClick={() => act("post", id, x)}
                        >
                          Record in QuickBooks · no email
                        </button>
                      </div>
                    )}
                  </details>
                ))}
              </section>
            )}
            {page === "Payables" && (
              <section>
                <h2>Accounts payable · {usd(f.ap)}</h2>
                <p>
                  As of {f.date}. Includes historical bills and journal
                  adjustments. Reconcile before making payments.
                </p>
                {other(f.bills)}
              </section>
            )}
            {page === "Reports" && (
              <>
                <p>
                  QuickBooks statements through {f.date} · independent of
                  invoice refreshes
                </p>
                {summary([
                  ["Income", f.income, "Year to date"],
                  ["Net income", f.net, "Year to date"],
                  ["Processing fees", f.fees, "QuickBooks Payments"],
                  ["Total assets", f.assets, "Balance sheet"],
                ])}
                <section>
                  <h2>Balance sheet</h2>
                  <p>
                    Assets {usd(f.assets)} · Liabilities {usd(f.liabilities)} ·
                    Equity {usd(f.equity)}
                  </p>
                </section>
                <section>
                  <h2>Receivables adjustments</h2>
                  {other(f.adjustments)}
                </section>
                <section>
                  <h2>Profit and loss · January 1 to {f.date}</h2>
                  <pre>{f.report}</pre>
                </section>
              </>
            )}
            {page === "Connection" && (
              <>
                <section>
                  <h2>
                    QuickBooks Online ·{" "}
                    {d.connected ? "Connected" : "Snapshot only"}
                  </h2>
                  <p>
                    Invoice register through {b.date}. Financial statements and
                    aging adjustments through {f.date}.{" "}
                    {d.configured
                      ? "Authorize Elite Media Group LLC to refresh invoices, customers and items."
                      : "Live sync is waiting for Intuit production approval and credentials."}
                  </p>
                  <div className="bk-actions">
                    <button
                      disabled={!d.configured}
                      onClick={() => act("connect")}
                    >
                      {d.connected ? "Reconnect" : "Connect QuickBooks"}
                    </button>
                    <button
                      disabled={!d.connected || !d.configured}
                      onClick={() => act("sync")}
                    >
                      Refresh invoices
                    </button>
                    {d.connected && (
                      <button onClick={() => act("disconnect")}>
                        Disconnect
                      </button>
                    )}
                  </div>
                  <p>
                    Payments, automatic recharges, invoice delivery and bank
                    transfers are off.
                  </p>
                  <a href="/app/admin/contact-center">Contact center →</a>
                </section>
                <section>
                  <h2>Activity · Eastern time</h2>
                  {d.history.map((x, i) => (
                    <div className="bk-row bk-rule" key={i}>
                      {x.action}
                      <small>{x.day}</small>
                    </div>
                  ))}
                </section>
              </>
            )}
          </>
        )}
      </fieldset>
    </div>
  );
}
