"use client";
import "./shift.css";
import { Messages } from "./messages";
import { LinkBox } from "./link-box";
import { DocumentRequests } from "./request-documents";
import ContactFiles from "./contact-files";
import { recover, clearDraft } from "./recovery";
import { practiceRental } from "./rental";
import { Rentals } from "./number-picker";
import Campaigns from "./campaigns";
import { directory, updateDirectory } from "./sources";
import AgentDesk, { type Session } from "./agent-desk";
import { wrap } from "./wrap";
import TestPhone from "./test-phone";
import AudioCheck from "./audio-check";
import Billing from "./billing";
import { SourceReports } from "./source-reports";
import { useState, useEffect, useRef } from "react";
import {
  type Desk,
  type Item,
  type Input,
  templates,
  transition,
  stages,
  outcomes,
  level,
  plans,
  estimate,
  blankUsage,
} from "./domain";
import {
  Shell,
  Stats,
  Heading,
  Icon,
  Team,
  Invite,
  Dialog,
  Field,
  form,
  initials,
  money,
  duration,
  when,
} from "./ui";
import { mutate, refreshDesk, signOut } from "./actions";
const order = (x: string) => Date.parse(x);
const stamp = (x: string) => new Date(x).toDateString();
function Clock({ at }: { at: string }) {
  const [now, N] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => N(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <b>{duration(Math.max(0, Math.floor((now - order(at)) / 1000)))}</b>;
}
export default function Workspace({
  initial,
  recoveryKey,
}: {
  initial: Desk;
  recoveryKey?: string;
}) {
  const [phoneStatus, setPhoneStatus] = useState("Offline"),
    [stale, setStale] = useState(false),
    [asOf, setAsOf] = useState(() => Date.now());
  const [phonePanel, setPhonePanel] = useState<HTMLDivElement | null>(null);
  const [restoring, restore] = useState(!!recoveryKey);
  useEffect(() => {
    if (!recoveryKey) return;
    let disposed = false;
    recover(recoveryKey)
      .then((draft) => {
        if (disposed || !draft) return;
        if (initial.events.some((e) => e.detail.session === draft.key)) {
          clearDraft();
          return;
        }
        begin({
          caller: draft.caller,
          outbound: draft.outbound,
          key: draft.key,
          started: draft.started,
          ended: draft.ended || draft.updated,
          draft,
        });
      })
      .catch(() => {
        if (!disposed)
          N(
            "Draft unavailable. Recovery requires the original sign-in and tab.",
          );
      })
      .finally(() => {
        if (!disposed) restore(false);
      });
    return () => {
      disposed = true;
    };
  }, [recoveryKey]);
  const [session, setSession] = useState<Session | null>(null);
  function begin(s: Session) {
    M("");
    N("");
    I("");
    P("Calls");
    setSession(s);
    window.scrollTo(0, 0);
  }
  function finish() {
    setSession((s) =>
      s && !s.ended ? { ...s, ended: Date.now(), call: undefined } : s,
    );
  }
  const [d, D] = useState(initial),
    [page, P] = useState("Overview"),
    [filter, F] = useState(""),
    [id, I] = useState(""),
    [modal, M] = useState(""),
    [message, N] = useState(""),
    [busy, B] = useState(false),
    [code, C] = useState(""),
    [tab, T] = useState("Timeline"),
    [review, Q] = useState(""),
    [now, U] = useState(""),
    [stage, S] = useState("All"),
    [day, Y] = useState(""),
    [outcome, O] = useState(outcomes[0]!);
  const lock = useRef(false);
  useEffect(() => {
    U(new Date().toISOString());
    const t = setInterval(() => U(new Date().toISOString()), 30000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (location.hash === "#billing") {
      P("Billing");
      history.replaceState(null, "", location.pathname);
    } else if (location.hash === "#source-reports") {
      P("Source reports");
      history.replaceState(null, "", location.pathname);
    }
  }, []);
  useEffect(() => {
    if (
      d.practice ||
      session ||
      modal ||
      id ||
      busy ||
      !["Overview", "Queue", "Insights", "Routing"].includes(page)
    )
      return;
    let stopped = false,
      pending = false;
    async function reload() {
      if (document.hidden || pending || lock.current) return;
      pending = true;
      try {
        const next = await refreshDesk();
        if (stopped || lock.current) return;
        if (!next || next.me !== d.me) {
          setStale(true);
          return;
        }
        D(next);
        setAsOf(Date.now());
        setStale(false);
      } catch {
        if (!stopped) setStale(true);
      } finally {
        pending = false;
      }
    }
    const timer = setInterval(reload, 30000);
    document.addEventListener("visibilitychange", reload);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", reload);
    };
  }, [d.practice, d.me, session, modal, id, busy, page]);
  if (!now || restoring) return <div>Loading workspace…</div>;
  const time = now || "2026-01-01T00:00:00.000Z";
  const me = d.members.find((m) => m.id === d.me)!,
    manager = me.role === "Manager",
    write = me.role !== "Observer",
    f = d.firm,
    tier = level(f, time);
  const items = d.items.filter((x) => !x.archived),
    members = d.members,
    events = d.events,
    person = (v: string) =>
      members.find((m) => m.id === v)?.name || "Unassigned";
  const selected = items.find((x) => x.id === id),
    active = items.find((x) => x.active?.by === me.id);
  const queue = items.filter(
    (x) => !x.owner && !x.dnc && x.stage !== "Closed" && x.stage !== "Won",
  );
  const list = (page === "Queue" ? queue : items).filter(
    (x) =>
      [x.name, x.phone, x.email, x.source, person(x.owner)]
        .join(" ")
        .toLowerCase()
        .includes(filter.trim().toLowerCase()) &&
      (stage === "All" || x.stage === stage),
  );
  const tasks = items
    .flatMap((x) => x.tasks.filter((t) => !t.done).map((t) => ({ ...t, x })))
    .sort((a, b) => order(a.at) - order(b.at));
  const overdue = tasks.filter((t) => t.at < time),
    calls = events.filter((e) => e.kind === "Call logged"),
    won = items.filter((x) => x.stage === "Won");
  const questions = f.settings.questions ?? templates[f.vertical]!;
  const reviews = items
    .filter((x) => x.priorityReview && !x.priorityReview.accepted)
    .sort((a, b) => a.priorityReview!.at.localeCompare(b.priorityReview!.at));
  const mine = tasks.filter((t) => t.x.owner === me.id);
  const next = (manager ? tasks : mine)[0];
  const paperwork = items.filter(
    (x) => x.documents?.some((z) => !z.received) && !x.dnc,
  );
  const team = members.filter(
    (m) => m.active && m.joined && m.role !== "Observer",
  );
  const device = d.practice
    ? "Practice"
    : !d.voicePilot
      ? "Not enrolled"
      : phoneStatus;
  const selectedEvents = events.filter((e) => e.item === id);
  function go(p: string) {
    P(p);
    I("");
    M("");
    N("");
    F("");
    S("All");
    Y("");
    if (p === "Calls") window.scrollTo(0, 0);
  }
  function open(x: Item) {
    I(x.id);
    T("Timeline");
    M("");
    N("");
  }
  async function refresh() {
    if (!d.practice) {
      const updated = await refreshDesk();
      if (updated) {
        D(updated);
        setStale(false);
        setAsOf(Date.now());
      } else location.reload();
    }
  }
  async function send(p: Input, x?: Item, created?: (item: Item) => void) {
    if (lock.current) return;
    lock.current = true;
    B(true);
    N("");
    try {
      const req = x ? { ...p, id: x.id, rev: String(x.revision) } : p;
      let key = "";
      if (d.practice) {
        if (p.op === "presence")
          D({
            ...d,
            members: members.map((m) =>
              m.id === me.id ? { ...m, presence: p.presence! } : m,
            ),
          });
        else if (p.op === "directory") {
          const book =
            p.action === "practiceRental"
              ? practiceRental(
                  directory(f, true),
                  p.did!,
                  crypto.randomUUID(),
                  Date.now(),
                )
              : updateDirectory(
                  f,
                  p,
                  directory(f, true).numbers,
                  crypto.randomUUID(),
                  Date.now(),
                  true,
                );
          D({
            ...d,
            firm: {
              ...f,
              revision: f.revision + 1,
              settings: { ...f.settings, directory: book },
            },
          });
        } else if (p.op === "settings") {
          const qs = p.questions!.split("\n").filter(Boolean);
          if (!qs.length) throw Error("Add a question.");
          D({
            ...d,
            firm: {
              ...f,
              settings: {
                ...f.settings,
                questions: qs,
                follow: Number(p.follow),
                brand: p.brand,
                limit: Number(p.limit),
                overages: p.overages === "yes",
              },
            },
          });
        } else {
          const { item, e } =
            p.op === "wrap"
              ? wrap(
                  d,
                  req,
                  new Date().toISOString(),
                  crypto.randomUUID(),
                  session?.attribution,
                )
              : transition(
                  d,
                  req,
                  new Date().toISOString(),
                  crypto.randomUUID(),
                );
          key = item.id;
          if (created) created(item);
          D({
            ...d,
            items: [item, ...d.items.filter((x) => x.id !== item.id)],
            events: [e, ...events],
          });
        }
      } else {
        const r = await mutate(req);
        if (r.error) {
          N(r.error);
          return;
        }
        if ("code" in r && typeof r.code === "string" && r.code) C(r.code);
        if ("item" in r && typeof r.item === "string" && r.item) key = r.item;
        if (created) {
          const updated = await refreshDesk();
          const inserted = updated?.items.find((x) => x.id === key);
          if (!inserted || !updated) {
            N("Check Contacts before retrying.");
            return;
          }
          D(updated);
          created(inserted);
        } else await refresh();
      }
      if (created) return true;
      M("");
      if (p.op === "wrap") {
        setSession(null);
        I(key);
        T("Timeline");
        P("Contacts");
        N(
          d.practice
            ? "Saved in practice only."
            : p.reviewed === "yes"
              ? "Call saved. Check intake status and next steps below."
              : "Call saved with intake draft. Complete it under Intake.",
        );
        return true;
      }
      if (p.op === "archive" || p.op === "restore") {
        go("Contacts");
        N(
          p.op === "archive"
            ? "Contact removed. Restore it under Archived contacts."
            : "Contact restored.",
        );
        return true;
      }
      if (key && p.op === "new") {
        go("Contacts");
        I(key);
      }
      if (["call", "new", "note", "qa", "task", "intake"].includes(p.op!))
        T("Timeline");
      N(d.practice ? "Updated in practice only." : "Saved.");
      return true;
    } catch (e) {
      N(
        d.practice && e instanceof Error
          ? e.message
          : "Could not refresh. Check your connection and reload before retrying.",
      );
    } finally {
      lock.current = false;
      B(false);
    }
  }
  function show(m: string) {
    N("");
    O(outcomes[0]!);
    M(m);
  }
  const edit =
    selected &&
    (manager || !selected.owner || selected.owner === me.id) &&
    write;
  const self =
    selected && (!selected.owner || selected.owner === me.id) && write;
  function contact(x: Item) {
    return (
      <button className="contact" onClick={() => open(x)}>
        <i>{initials(x.name)}</i>
        <div>
          <b>{x.name}</b>
          <small>{x.phone || x.email}</small>
        </div>
      </button>
    );
  }
  function taskRows(rows: typeof tasks) {
    return rows.length ? (
      rows.map((t) => (
        <div className="line" key={t.id}>
          <div className="grow">
            <button className="text" onClick={() => open(t.x)}>
              {t.x.name}
            </button>
            <small>
              {t.title} · {person(t.x.owner)}
            </small>
          </div>
          <span className={"pill " + (t.at < time ? "late" : "")}>
            {when(t.at)}
          </span>
          {write && !t.x.owner && (
            <button onClick={() => send({ op: "claim" }, t.x)}>
              Claim first
            </button>
          )}
          {write && t.x.owner && (
            <button onClick={() => send({ op: "done", task: t.id }, t.x)}>
              Done
            </button>
          )}
        </div>
      ))
    ) : (
      <p className="empty">No open follow-ups in this view.</p>
    );
  }
  function activity(rows: typeof events) {
    return rows.length ? (
      rows.map((e) => {
        const x = (manager ? d.items : items).find((y) => y.id === e.item);
        return (
          <div className="line" key={e.id}>
            <i>{initials(person(e.actor))}</i>
            <div className="grow">
              {!selected && x && !x.archived && (
                <button className="text" onClick={() => open(x)}>
                  {x.name}
                </button>
              )}{" "}
              <b>{e.kind}</b>
              {x?.archived && <small>Archived · {x.name}</small>}
              <small>
                {person(e.actor)} · {when(e.at)} {e.detail.direction}{" "}
                {e.detail.seconds != null ? duration(e.detail.seconds) : ""}{" "}
                {e.detail.outcome}{" "}
                {e.detail.score != null ? e.detail.score + "/100" : ""}{" "}
                {e.detail.title}{" "}
                {e.detail.from && e.detail.from + " → " + e.detail.to}
              </small>
              {e.detail.attribution && (
                <p>
                  {[
                    e.detail.attribution.source,
                    e.detail.attribution.firm_code,
                    e.detail.attribution.campaign,
                    e.detail.attribution.did,
                  ].join(" · ")}
                </p>
              )}
              {e.detail.intake && (
                <details>
                  <summary>Intake answers</summary>
                  {e.detail.intake.map(([q, a]) => (
                    <p key={q}>
                      <b>{q}</b> · {a || "Not answered"}
                    </p>
                  ))}
                </details>
              )}
              {e.detail.screening && (
                <details>
                  <summary>Screening at this call</summary>
                  {e.detail.screening.map(([k, v]) => (
                    <p key={k}>
                      {k} · {v}
                    </p>
                  ))}
                </details>
              )}
              {e.detail.transcript && (
                <details>
                  <summary>Reviewed transcript</summary>
                  <p className="cc-transcript">{e.detail.transcript}</p>
                </details>
              )}
              {e.detail.note && <p className="note">{e.detail.note}</p>}
            </div>
            {manager && tier === 2 && e.kind === "Call logged" && x && (
              <button
                onClick={() => {
                  I(x.id);
                  Q(e.id);
                  show("Quality review");
                }}
              >
                Review
              </button>
            )}
          </div>
        );
      })
    ) : (
      <p className="empty">
        Activity will appear here when the team starts working.
      </p>
    );
  }
  function trend() {
    const days = Array.from({ length: 7 }, (_, i) => {
      const a = new Date(time);
      a.setDate(a.getDate() - 6 + i);
      return {
        name: a.toLocaleDateString("en-US", { weekday: "short" }),
        n: calls.filter(
          (x) =>
            (manager || x.actor === me.id) && stamp(x.at) === a.toDateString(),
        ).length,
      };
    });
    const max = Math.max(1, ...days.map((x) => x.n));
    return (
      <section>
        <div className="spread">
          <h2>Calls logged</h2>
          <span className="pill">Last 7 days</span>
        </div>
        <div className="trend">
          {days.map((x) => (
            <div key={x.name}>
              <b>{x.n}</b>
              <span style={{ height: Math.max(2, (110 * x.n) / max) }} />
              <small>{x.name}</small>
            </div>
          ))}
        </div>
      </section>
    );
  }
  const toolbar = (
    <div className="row search">
      <Icon name="Search" />
      <input
        type="search"
        aria-label="Search contacts"
        placeholder="Search name, phone, source or owner"
        value={filter}
        onChange={(e) => F(e.target.value)}
      />
      <select
        value={stage}
        onChange={(e) => S(e.target.value)}
        aria-label="Stage"
      >
        {["All", ...stages].map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    </div>
  );
  function table() {
    return (
      <section>
        {toolbar}
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {["Contact", "Stage", "Owner", "Source", "Next step", ""].map(
                  (h) => (
                    <th key={h}>{h}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {list.map((x) => (
                <tr key={x.id}>
                  <td>{contact(x)}</td>
                  <td>
                    <span className="pill">{x.stage}</span>
                  </td>
                  <td>{person(x.owner)}</td>
                  <td>{x.source}</td>
                  <td>{tasks.find((t) => t.x.id === x.id)?.title || "—"}</td>
                  <td>
                    {!x.owner && write && !x.dnc ? (
                      <button onClick={() => send({ op: "claim" }, x)}>
                        Claim
                      </button>
                    ) : (
                      <button onClick={() => open(x)}>Open</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!list.length && (
          <p className="empty">
            No matching contacts. Try another filter or add a contact.
          </p>
        )}
      </section>
    );
  }
  function panel(x: Item) {
    return (
      <>
        <button
          className="text"
          onClick={() => {
            I("");
            N("");
          }}
        >
          ← Back to {page.toLowerCase()}
        </button>
        <Heading
          title={x.name}
          description={[x.phone, x.email, x.source].filter(Boolean).join(" · ")}
        >
          {manager && (
            <button
              disabled={!!x.active || !!session}
              onClick={() => {
                if (
                  window.confirm(
                    "Remove " +
                      x.name +
                      " from active contacts? This hides the contact and pauses follow-ups until restored. Call and intake history will be kept.",
                  )
                )
                  void send({ op: "archive" }, x);
              }}
            >
              Remove contact
            </button>
          )}
          {edit && <button onClick={() => T("Documents")}>Upload files</button>}
          {edit && !x.dnc && (
            <button onClick={() => T("Intake")}>Intake & messages</button>
          )}
          {edit && <button onClick={() => show("Edit contact")}>Edit</button>}
          {self && !x.dnc && !x.active && (
            <>
              <button onClick={() => show("Log call")}>
                Log completed call
              </button>
              <button className="primary" onClick={() => show("Start session")}>
                Start manual timer
              </button>
            </>
          )}
        </Heading>
        {x.priorityReview && (
          <p className="warn">
            {x.priorityReview.accepted
              ? "Review acknowledged by " + person(x.priorityReview.accepted)
              : "Priority review awaiting manager"}{" "}
            {manager && !x.priorityReview.accepted && (
              <button onClick={() => send({ op: "acceptReview" }, x)}>
                Acknowledge
              </button>
            )}
          </p>
        )}
        {x.dnc && <p className="warn">Do not contact · tasks closed</p>}
        {x.active && (
          <div className="line warn">
            <b>
              {person(x.active.by)} · {x.active.direction} · manual timer
            </b>
            <Clock at={x.active.at} />
            {x.active.by === me.id && (
              <button onClick={() => show("Log call")}>Finish & log</button>
            )}
            {edit && (
              <button
                onClick={() =>
                  confirm("Cancel timer without a call record?") &&
                  send({ op: "cancel" }, x)
                }
              >
                Cancel
              </button>
            )}
          </div>
        )}
        <div className="split">
          <div>
            <section>
              <div className="tabs">
                {[
                  "Timeline",
                  "Intake",
                  "Follow-ups",
                  "Documents",
                  ...(write ? ["Messages"] : []),
                ].map((t) => (
                  <button
                    className={t === tab ? "on" : ""}
                    key={t}
                    onClick={() => T(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>
              {tab === "Messages" && write && (
                <Messages key={x.id} contact={x} practice={!!d.practice} />
              )}
              {tab === "Documents" && (
                <>
                  {edit && (
                    <ContactFiles
                      key={x.id}
                      intakes={selectedEvents.filter(
                        (e) =>
                          e.kind === "Intake saved" ||
                          (e.kind === "Call logged" && !!e.detail.intake),
                      )}
                      item={x.id}
                      manager={manager}
                      documents={x.documents||[]}
                      practice={!!d.practice}
                    />
                  )}
                  <h2>Document checklist</h2>
                  <p>Mark each requested document when received.</p>
                  {edit && (
                    <form
                      className="row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void send(
                          { ...form(e.currentTarget), op: "document" },
                          x,
                        );
                      }}
                    >
                      <input
                        className="grow"
                        aria-label="Document type"
                        required
                        maxLength={80}
                        name="title"
                        placeholder="Document type"
                      />
                      <button>Add to checklist</button>
                    </form>
                  )}
                  {x.documents?.map((z) => (
                    <div className="line" key={z.id}>
                      <b className="grow">{z.name}</b>
                      {z.received ? "Received" : "Outstanding"}
                      {edit && (
                        <button
                          onClick={() =>
                            send({ op: "document", document: z.id }, x)
                          }
                        >
                          {z.received ? "Reopen" : "Mark received"}
                        </button>
                      )}
                    </div>
                  ))}
                </>
              )}
              {tab === "Timeline" && (
                <>
                  {edit && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const g = e.currentTarget;
                        const v = form(g);
                        void send({ op: "note", ...v }, x);
                      }}
                    >
                      <textarea
                        name="note"
                        key={x.revision}
                        placeholder="Add a note for your team"
                        aria-label="New note"
                        maxLength={4000}
                        required
                      />
                      <button>Add note</button>
                    </form>
                  )}
                  {activity(selectedEvents)}
                </>
              )}
              {tab === "Intake" && (
                <button type="button" onClick={() => T("Documents")}>
                  Customer files →
                </button>
              )}
              {tab === "Intake" && (
                <form
                  key={x.revision}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send(
                      {
                        ...form(e.currentTarget),
                        op: "intake",
                        mode:
                          (
                            e.nativeEvent as SubmitEvent
                          ).submitter?.getAttribute("value") === "complete"
                            ? "complete"
                            : "draft",
                        template: JSON.stringify(questions),
                      },
                      x,
                    );
                  }}
                >
                  <h2>
                    {f.vertical} intake · {x.intakeState || "Unclassified"}
                  </h2>
                  {x.screening && (
                    <details>
                      <summary>Previous screening answers</summary>
                      {Object.entries(x.screening).map(([k, v]) => (
                        <p key={k}>
                          <b>{k}</b> {v}
                        </p>
                      ))}
                    </details>
                  )}
                  {edit && !x.dnc && (
                    <DocumentRequests contact={x} practice={!!d.practice} />
                  )}
                  {questions.map((q, i) => (
                    <Field
                      key={q}
                      label={q}
                      name={"q" + i}
                      value={x.answers[q] || ""}
                      type="area"
                    />
                  ))}
                  {Object.entries(x.answers)
                    .filter(([q]) => !questions.includes(q))
                    .map(([q, v]) => (
                      <p key={q}>
                        {q} · {v}
                      </p>
                    ))}
                  {edit && (
                    <div className="row">
                      <button value="draft">Save draft</button>
                      <button value="complete" className="primary">
                        Complete intake
                      </button>
                    </div>
                  )}
                </form>
              )}
              {tab === "Follow-ups" && (
                <>
                  {taskRows(tasks.filter((t) => t.x === x))}
                  {edit && !x.dnc && (
                    <button onClick={() => show("Schedule")}>
                      Schedule follow-up
                    </button>
                  )}
                </>
              )}
            </section>
          </div>
          <div>
            <section>
              <h2>Contact details</h2>
              <p>
                Assigned to <b>{person(x.owner)}</b>
              </p>
              {manager && (
                <p>
                  Estimated value <b>{money(x.value)}</b>
                </p>
              )}
              <label>
                Stage
                <select
                  disabled={!edit || x.dnc}
                  value={x.stage}
                  onChange={(e) =>
                    send({ op: "stage", stage: e.target.value }, x)
                  }
                >
                  {stages.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              {edit && !x.dnc && (
                <button className="primary" onClick={() => show("Schedule")}>
                  + Schedule
                </button>
              )}
            </section>
            <section>
              <small>INTAKE PROGRESS</small>
              <h2>
                {questions.filter((q) => x.answers[q]).length} of{" "}
                {questions.length} answered
              </h2>
              <progress
                max={questions.length}
                value={questions.filter((q) => x.answers[q]).length}
              />
              <p>
                {questions.find((q) => !x.answers[q]) ||
                  "Ready for human review."}
              </p>
              <button onClick={() => T("Intake")}>Open intake →</button>
            </section>
          </div>
        </div>
      </>
    );
  }
  const usage = d.usage || blankUsage,
    est = estimate(f, { ...usage, voice: usage.voice / 1.3 });
  const stats = (
    <Stats
      items={[
        ["Contacts", items.length, "Visible records"],
        ["Open queue", queue.length, "Awaiting assignment"],
        ["Follow-ups", tasks.length, overdue.length + " overdue"],
        [
          "Won",
          won.length,
          manager
            ? money(won.reduce((s, x) => s + x.value, 0)) + " estimated value"
            : "Visible wins",
        ],
      ]}
    />
  );
  const date = now
    ? new Date(time).toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
      })
    : "";
  const newItem = modal === "New contact",
    record = newItem
      ? undefined
      : modal === "Quality review" && manager
        ? d.items.find((x) => x.id === id)
        : selected;
  return (
    <Shell
      counts={{ Queue: queue.length, Schedule: overdue.length }}
      title={f.settings.brand || f.name}
      user={me.name}
      role={me.role + " · " + plans[tier]}
      nav={[
        "Overview",
        "Queue",
        "Calls",
        "Contacts",
        "Intake",
        "Pipeline",
        "Conversations",
        "Schedule",
        "Documents",
        "Insights",
        ...(manager && tier === 2 ? ["Quality"] : []),
        "Team",
        ...(manager
          ? [
              "Campaigns",
              "Phone Numbers",
              "Routing",
              "Automations",
              "Source reports",
              "Usage",
              "Billing",
              "Settings",
            ]
          : []),
      ]}
      page={page}
      go={go}
      bottom={
        <>
          {d.practice ? (
            <a href="/app/admin/contact-center">← Exit preview</a>
          ) : (
            <button
              onClick={async () => {
                if (
                  session &&
                  !confirm(
                    "Signing out ends your call and discards your unsaved intake. Sign out?",
                  )
                )
                  return;
                await signOut();
                clearDraft();
                location.replace(location.pathname);
              }}
            >
              Sign out
            </button>
          )}
        </>
      }
      top={
        <>
          <div className="spread strip">
            <form
              className="cc-find"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                const q = new FormData(e.currentTarget).get("find");
                go("Contacts");
                F(String(q || ""));
                e.currentTarget.reset();
              }}
            >
              <Icon name="Search" />
              <input
                name="find"
                aria-label="Search contacts"
                placeholder="Find a name, phone or email"
              />
              <button type="submit">Search</button>
            </form>
            <div className="row">
              {d.practice && (
                <span className="cc-demo">Demo · resets on reload</span>
              )}
              {write && !d.practice && (
                <button onClick={() => go("Calls")}>Phone · {device}</button>
              )}
              {session && (page !== "Calls" || selected) && (
                <button onClick={() => go("Calls")}>Return to intake</button>
              )}
              {active && (
                <button onClick={() => open(active)}>
                  Timer · <Clock at={active.active!.at} />
                </button>
              )}
              {!d.practice && (
                <button
                  onClick={() => refresh().catch(() => N("Refresh failed."))}
                >
                  Refresh
                </button>
              )}
              <select
                aria-label="Presence"
                value={me.presence}
                onChange={(e) =>
                  send({ op: "presence", presence: e.target.value })
                }
              >
                {["Available", "Away", "Offline"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>
          {!d.practice && page === "Calls" && !selected && (
            <small>
              {d.voicePilot
                ? "Start intake while connected. Finish and save after hang-up."
                : "Phone not enrolled. Ask the manager to verify pilot access. Manual timers do not dial."}{" "}
              Do not enter confidential case details, medical records or
              identification numbers.
            </small>
          )}
        </>
      }
    >
      {d.voicePilot && !d.practice && write && (
        <TestPhone
          onStatus={setPhoneStatus}
          target={
            self && selected && !selected.dnc && !selected.active && !session
              ? selected
              : undefined
          }
          panelRef={setPhonePanel}
          items={items}
          begin={begin}
          finish={finish}
          wrapping={!!session?.ended}
          open={open}
          visible={page === "Calls" && !selected}
          available={me.presence === "Available"}
        />
      )}
      {session && (
        <div hidden={page !== "Calls" || !!selected}>
          <AgentDesk
            phonePanel={phonePanel}
            key={session.key}
            recoveryKey={recoveryKey}
            session={session}
            desk={d}
            finish={finish}
            save={send}
            createContact={(p, callback) => send(p, undefined, callback)}
            discard={() => {
              setSession(null);
              N("");
            }}
          />
        </div>
      )}
      {message && !modal && (
        <div className="warn" role="status">
          {message} <button onClick={() => N("")}>Dismiss</button>
        </div>
      )}
      <fieldset
        hidden={!!session && page === "Calls" && !selected}
        disabled={busy}
      >
        {selected ? (
          panel(selected)
        ) : (
          <>
            <Heading
              title={
                page === "Overview"
                  ? manager
                    ? "Operations overview"
                    : "My day"
                  : page
              }
              description={
                page === "Overview"
                  ? date +
                    " · " +
                    queue.length +
                    " unassigned · " +
                    overdue.length +
                    " overdue"
                  : page === "Calls"
                    ? d.voicePilot
                      ? "Inbound test line · guided intake"
                      : "Check your headset and log external calls"
                    : page === "Schedule"
                      ? "Times use this device’s local time zone."
                      : "Workspace / " + (f.settings.brand || f.name)
              }
            >
              {page === "Overview" && (
                <button onClick={() => go("Queue")}>Work queue →</button>
              )}
              {write &&
                ["Overview", "Queue", "Contacts", "Pipeline"].includes(
                  page,
                ) && (
                  <button
                    className="primary"
                    onClick={() => show("New contact")}
                  >
                    + Add contact
                  </button>
                )}
            </Heading>
            {page === "Overview" && (
              <>
                <div className="shiftDeck">
                  <div className="shiftLead">
                    <div>
                      <small>
                        {manager ? "TEAM PRIORITIES" : "UP NEXT"} · {me.name}
                      </small>
                      <h2>
                        {reviews.length
                          ? "Priority review · " + reviews[0]!.name
                          : next
                            ? next.title
                            : queue.length
                              ? "Review unassigned contacts"
                              : "No open commitments"}
                      </h2>
                      <p>
                        {reviews.length
                          ? manager
                            ? "Acknowledge the request and arrange follow-up."
                            : "Manager acknowledgement pending. Use your escalation procedure for urgent issues."
                          : next
                            ? next.x.name +
                              " · " +
                              when(next.at) +
                              " · " +
                              person(next.x.owner)
                            : "Check your phone and upcoming work."}
                      </p>
                      <div className="row">
                        {reviews.length ? (
                          <button onClick={() => open(reviews[0]!)}>
                            Open review
                          </button>
                        ) : next ? (
                          <button
                            onClick={() => {
                              open(next.x);
                              T("Follow-ups");
                            }}
                          >
                            Open follow-up
                          </button>
                        ) : (
                          <button onClick={() => go("Queue")}>
                            View queue
                          </button>
                        )}
                        <button onClick={() => go("Calls")}>
                          Phone · {device}
                        </button>
                      </div>
                    </div>
                    <div>
                      <small>WORKSPACE SNAPSHOT</small>
                      <h2>
                        {stale
                          ? "Refresh needed"
                          : new Date(asOf).toLocaleTimeString([], {
                              hour: "numeric",
                              minute: "2-digit",
                            })}
                      </h2>
                      <p>
                        {d.practice
                          ? "Local practice only"
                          : manager
                            ? team.filter((m) => m.enrolled).length +
                              " activated phone seats · registration checked on each device"
                            : "Your status · " + me.presence}
                      </p>
                      <small>
                        {d.practice
                          ? "Synthetic contacts"
                          : stale
                            ? "Check connection and refresh"
                            : "Idle overview refreshes every 30 seconds"}
                      </small>
                    </div>
                  </div>
                  <div className="shiftTiles">
                    <button onClick={() => go("Schedule")}>
                      <b>
                        {
                          (manager ? tasks : mine).filter((t) => t.at < time)
                            .length
                        }
                      </b>{" "}
                      Overdue
                    </button>
                    <button onClick={() => go("Documents")}>
                      <b>{paperwork.length}</b> Contacts missing files
                    </button>
                    <button onClick={() => go("Intake")}>
                      <b>
                        {items.filter((x) => x.intakeState === "Draft").length}
                      </b>{" "}
                      Draft intakes
                    </button>
                    <button onClick={() => go(manager ? "Team" : "Insights")}>
                      <b>
                        {manager
                          ? members.filter((m) => m.active && !m.joined).length
                          : calls.filter(
                              (c) =>
                                c.actor === me.id &&
                                stamp(c.at) === stamp(time),
                            ).length}
                      </b>{" "}
                      {manager
                        ? "Pending invitations"
                        : "My visible logs today"}
                    </button>
                  </div>
                </div>
                {reviews.length > 0 && (
                  <section>
                    <h2>Priority requests</h2>
                    {reviews.map((x) => (
                      <div className="line" key={x.id}>
                        {contact(x)}
                        <span>
                          {when(x.priorityReview!.at)} ·{" "}
                          {person(x.priorityReview!.by)}
                        </span>
                        {manager && (
                          <button
                            onClick={() => send({ op: "acceptReview" }, x)}
                          >
                            Acknowledge
                          </button>
                        )}
                      </div>
                    ))}
                  </section>
                )}
                {manager && stats}
                <div className="split">
                  <div>
                    <section>
                      <div className="spread">
                        <h2>Upcoming & overdue</h2>
                        <button className="text" onClick={() => go("Schedule")}>
                          Full schedule →
                        </button>
                      </div>
                      {taskRows((manager ? tasks : mine).slice(0, 5))}
                    </section>
                    <section>
                      <h2>Recent activity</h2>
                      {activity(events.slice(0, 5))}
                    </section>
                  </div>
                  <div>
                    {trend()}
                    <section>
                      <div className="spread">
                        <h2>Unassigned</h2>
                        <button className="text" onClick={() => go("Queue")}>
                          View queue →
                        </button>
                      </div>
                      {queue.slice(0, 4).map((x) => (
                        <div className="line" key={x.id}>
                          {contact(x)}
                        </div>
                      ))}
                      {!queue.length && <p>Queue clear.</p>}
                    </section>
                  </div>
                </div>
              </>
            )}
            {["Contacts", "Queue"].includes(page) && table()}
            {page === "Contacts" && manager && (
              <section>
                <details>
                  <summary>
                    Archived contacts (
                    {d.items.filter((x) => x.archived).length})
                  </summary>
                  {d.items
                    .filter((x) => x.archived)
                    .map((x) => (
                      <p className="row" key={x.id}>
                        {x.name} · {x.phone || x.email}
                        <button onClick={() => send({ op: "restore" }, x)}>
                          Restore
                        </button>
                      </p>
                    ))}
                </details>
              </section>
            )}
            {page === "Pipeline" && (
              <>
                {toolbar}
                <div className="board">
                  {stages
                    .filter((s) => stage === "All" || s === stage)
                    .map((s) => (
                      <div key={s}>
                        <h3>
                          {s} · {list.filter((x) => x.stage === s).length}
                        </h3>
                        {list
                          .filter((x) => x.stage === s)
                          .map((x) => (
                            <section key={x.id}>
                              {contact(x)}
                              <p>
                                {x.source}
                                {manager ? " · " + money(x.value) : ""}
                              </p>
                              <small>{person(x.owner)}</small>
                            </section>
                          ))}
                      </div>
                    ))}
                </div>
              </>
            )}
            {page === "Schedule" && (
              <section>
                <div className="spread">
                  <h2>Open tasks & appointments</h2>
                  <input
                    aria-label="Day"
                    type="date"
                    value={day}
                    onChange={(e) => Y(e.target.value)}
                  />
                </div>
                {taskRows(
                  tasks.filter(
                    (t) => !day || stamp(t.at) === stamp(day + "T12:00:00"),
                  ),
                )}
                <p>
                  Times shown in{" "}
                  {Intl.DateTimeFormat().resolvedOptions().timeZone}. Confirm
                  the caller’s local time.
                </p>
                <button onClick={() => go("Contacts")}>
                  Choose a contact to schedule →
                </button>
              </section>
            )}
            {page === "Documents" && write && (
              <section>
                <LinkBox library manager={manager} practice={!!d.practice} />
              </section>
            )}
            {page === "Documents" && write && (
              <section>
                <ContactFiles
                  item="company"
                  manager={manager}
                  practice={!!d.practice}
                />
              </section>
            )}
            {["Intake", "Documents", "Conversations"].includes(page) &&
              write && (
                <section>
                  <h2>Customer actions</h2>
                  <p>
                    Select a contact for uploads, SMS and email. Pilot only. Use
                    fictional content and approved test recipients.
                  </p>
                  <div className="row">
                    <button onClick={() => show("New contact")}>
                      Add contact
                    </button>
                    <button onClick={() => go("Documents")}>
                      Find customer files
                    </button>
                    <button onClick={() => go("Intake")}>
                      Choose contact for SMS or email
                    </button>
                  </div>
                </section>
              )}
            {["Intake", "Documents"].includes(page) && (
              <section>
                {toolbar}
                {list.map((x) => (
                  <div className="line" key={x.id}>
                    <div className="grow">{contact(x)}</div>
                    <span>
                      {page === "Intake"
                        ? (x.intakeState || "Unclassified") +
                          " · " +
                          questions.filter((q) => x.answers[q]).length +
                          " / " +
                          questions.length +
                          " answered"
                        : x.documents?.length
                          ? x.documents.filter((z) => !z.received).length +
                            " outstanding"
                          : "No checklist"}
                    </span>
                    <button
                      onClick={() => {
                        open(x);
                        T(page);
                      }}
                    >
                      {page === "Documents" && write
                        ? "Upload or view files"
                        : "Open intake & messages"}{" "}
                      →
                    </button>
                  </div>
                ))}
                {!list.length && (
                  <p>
                    No matching contacts.{" "}
                    {write && (
                      <button onClick={() => show("New contact")}>
                        Add contact
                      </button>
                    )}
                  </p>
                )}
              </section>
            )}
            {page === "Conversations" && (
              <section>
                {toolbar}
                {write && (
                  <>
                    <h2>SMS & email</h2>
                    {list.map((x) => (
                      <div className="line" key={x.id}>
                        <div className="grow">{contact(x)}</div>
                        {x.dnc ? (
                          "Do not contact"
                        ) : !x.owner ? (
                          <button onClick={() => send({ op: "claim" }, x)}>
                            Claim first
                          </button>
                        ) : null}
                        <button
                          onClick={() => {
                            open(x);
                            T("Messages");
                          }}
                        >
                          Open messages →
                        </button>
                      </div>
                    ))}
                    {!list.length && (
                      <p>
                        No matching contacts. Add a contact or claim one in the
                        work queue.
                      </p>
                    )}
                  </>
                )}
                <h2>Recent calls and notes</h2>
                {activity(
                  events.filter(
                    (e) =>
                      ["Note", "Call logged"].includes(e.kind) &&
                      list.some((x) => x.id === e.item),
                  ),
                )}
              </section>
            )}
            {page === "Quality" && manager && tier === 2 && (
              <>
                <section>
                  <h2>Awaiting review</h2>
                  {activity(
                    calls.filter(
                      (c) => !events.some((e) => e.detail.call === c.id),
                    ),
                  )}
                </section>
                <section>
                  <h2>Completed reviews</h2>
                  {activity(events.filter((e) => e.kind === "Quality review"))}
                </section>
              </>
            )}
            {(page === "Campaigns" || page === "Phone Numbers") && manager && (
              <Campaigns
                refresh={refresh}
                numbersPage={page === "Phone Numbers"}
                desk={d}
                send={send}
                test={(attribution) => {
                  if (session) {
                    N("Finish your open intake first.");
                    return;
                  }
                  begin({
                    caller: "+12025550199",
                    key: crypto.randomUUID(),
                    started: Date.now(),
                    attribution,
                  });
                }}
              />
            )}
            {page === "Routing" && manager && (
              <section>
                <h2>Assign incoming work</h2>
                <p>
                  This page assigns CRM work only. Phone enrollment and live
                  call routing are separate. Select an agent for each unassigned
                  contact.
                </p>
                {members
                  .filter((m) => m.active && m.joined && m.role !== "Observer")
                  .map((m) => (
                    <div key={m.id} className="line">
                      <b className="grow">{m.name}</b>
                      {m.presence} ·{" "}
                      {
                        items.filter(
                          (x) =>
                            x.owner === m.id &&
                            !x.dnc &&
                            !["Won", "Closed"].includes(x.stage),
                        ).length
                      }{" "}
                      open
                    </div>
                  ))}
                <h2>Unassigned ({queue.length})</h2>
                {queue.map((x) => (
                  <div className="line" key={x.id}>
                    <div className="grow">{contact(x)}</div>
                    <button
                      onClick={() => {
                        open(x);
                        show("Edit contact");
                      }}
                    >
                      Assign →
                    </button>
                  </div>
                ))}
              </section>
            )}
            {page === "Source reports" && manager && <SourceReports practice={!!d.practice}/>}
            {page === "Automations" && manager && (
              <section>
                <h2>Follow-up after no answer or voicemail</h2>
                <p>
                  Create a callback task when an agent logs a missed connection.
                  No automatic calls or messages.
                </p>
                {tier > 0 ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void send({
                        ...form(e.currentTarget),
                        op: "settings",
                        rev: String(f.revision),
                        brand: f.settings.brand || f.name,
                        questions: questions.join("\n"),
                        limit: String(f.settings.limit ?? 0),
                        overages: f.settings.overages ? "yes" : "no",
                      });
                    }}
                  >
                    <Field
                      name="follow"
                      type="number"
                      label="Delay in hours · 0 disables automatic callbacks"
                      value={f.settings.follow ?? 0}
                    />
                    <button className="primary">Save rule</button>
                  </form>
                ) : (
                  <p>Available on Professional and Enterprise.</p>
                )}
              </section>
            )}
            {page === "Calls" && (
              <>
                {d.practice && (
                  <section>
                    <h2>Practice a caller intake</h2>
                    <button
                      className="primary"
                      onClick={() =>
                        begin({
                          caller: "+12025550199",
                          started: Date.now(),
                          key: crypto.randomUUID(),
                        })
                      }
                    >
                      Start practice call
                    </button>
                  </section>
                )}
                <AudioCheck />
                <section>
                  <h2>External calls</h2>
                  <p>
                    Choose a contact to time an external conversation or record
                    a completed call. Timers do not connect audio or count as
                    carrier minutes.
                  </p>
                  <button onClick={() => go("Contacts")}>Find contact</button>
                </section>
                <section>
                  <h2>History</h2>
                  {activity(calls)}
                </section>
              </>
            )}
            {page === "Insights" && (
              <>
                <section>
                  <h2>Follow-up health</h2>
                  <p>
                    {tasks.filter((t) => t.kind === "Callback").length} open
                    callbacks ·{" "}
                    {overdue.filter((t) => t.kind === "Callback").length}{" "}
                    overdue · {reviews.length} pending priority reviews ·{" "}
                    {paperwork.length} contacts waiting for documents
                  </p>
                  <div className="row">
                    <button onClick={() => go("Schedule")}>
                      Review schedule
                    </button>
                    <button onClick={() => go("Overview")}>
                      Open priorities
                    </button>
                  </div>
                </section>
                {!manager && (
                  <section>
                    <h2>My recent coaching</h2>
                    {activity(
                      events
                        .filter(
                          (e) =>
                            e.kind === "Quality review" &&
                            calls.some(
                              (c) =>
                                c.id === e.detail.call && c.actor === me.id,
                            ),
                        )
                        .slice(0, 5),
                    )}
                  </section>
                )}
                {stats}
                <div className="split">
                  <section>
                    <h2>{manager ? "Team activity" : "My visible calls"}</h2>
                    {members
                      .filter((m) => manager || m.id === me.id)
                      .map((m) => {
                        const rows = calls.filter((c) => c.actor === m.id);
                        return (
                          <div className="line" key={m.id}>
                            <i>{initials(m.name)}</i>
                            <div className="grow">
                              <b>{m.name}</b>
                              <small>
                                {rows.length} calls ·{" "}
                                {Math.round(
                                  rows.reduce(
                                    (n, c) => n + (c.detail.seconds ?? 0),
                                    0,
                                  ) / 60,
                                )}{" "}
                                minutes
                              </small>
                            </div>
                            <span className="pill">
                              {items.filter((x) => x.owner === m.id).length}{" "}
                              assigned
                            </span>
                          </div>
                        );
                      })}
                    <p>
                      Up to 2,000 recent visible events, including manual logs.
                      Access and reassignment affect counts. These are not
                      carrier totals.
                    </p>
                  </section>
                  {trend()}
                </div>
                {manager && (
                  <section>
                    <h2>Acquisition sources</h2>
                    {tier === 2 ? (
                      Array.from(new Set(items.map((x) => x.source))).map(
                        (s) => {
                          const v = items.filter((x) => x.source === s),
                            wins = v.filter((x) => x.stage === "Won");
                          return (
                            <div className="line" key={s}>
                              <b className="grow">{s}</b>
                              {wins.length} won / {v.length} ·{" "}
                              {money(wins.reduce((n, x) => n + x.value, 0))}{" "}
                              estimated
                            </div>
                          );
                        },
                      )
                    ) : (
                      <p>Source analysis is included with Enterprise.</p>
                    )}
                  </section>
                )}
              </>
            )}
            {page === "Team" && (
              <Team
                members={members}
                me={me.id}
                seats={f.seats}
                send={manager && !d.practice ? (p) => send(p) : undefined}
              />
            )}
            {page === "Billing" && manager && (
              <>
                <Billing firm={f} practice={d.practice} />
                <Rentals
                  book={directory(f, d.practice)}
                  practice={d.practice}
                />
              </>
            )}
            {page === "Usage" && manager && (
              <section>
                <h2>
                  {f.plan} · {d.period}
                </h2>
                {f.trial && <p>Enterprise trial ends {when(f.trial)}</p>}
                <p>
                  Planning estimate only. No invoice has been issued. AI, recording and DID rental
                  are separate and excluded from this forecast. Storage overage remains subject to the planning budget.
                </p>
                <Stats
                  items={[
                    ["Subscription", money(est.base), f.seats + " configured seats"],
                    [
                      "Telephone",
                      usage.verified ? money(usage.voice) : "Pending",
                      "Including markup",
                    ],
                    [
                      "Storage overage",
                      usage.verified ? money(est.over) : "Pending",
                      "Before limits",
                    ],
                    [
                      "Forecast",
                      usage.verified ? money(est.bill) : "Pending",
                      "Before tax",
                    ],
                  ]}
                />
                {(Object.keys(est.allowed) as (keyof typeof est.allowed)[]).map(
                  (k) => (
                    <div key={k}>
                      <p>
                        {k === "gb" ? "Storage GB" : k + " minutes"} ·{" "}
                        {usage.verified ? usage[k] : "Pending"}{k === "gb" ? " / " + est.allowed[k] : " · separately priced"}
                      </p>
                      {usage.verified && est.allowed[k] > 0 && (
                        <progress max={est.allowed[k]} value={usage[k]} />
                      )}
                    </div>
                  ),
                )}
                <p>
                  Storage overage budget ·{" "}
                  {f.settings.overages ? money(f.settings.limit ?? 0) : "Off"}
                </p>
              </section>
            )}
            {page === "Settings" && manager && (
              <section>
                <div className="spread">
                  <h2>Intake & workflow</h2>
                  <button onClick={() => go("Billing")}>
                    Billing profile →
                  </button>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    send({
                      ...form(e.currentTarget),
                      op: "settings",
                      rev: String(f.revision),
                    });
                  }}
                >
                  <Field
                    label="Display name"
                    name="brand"
                    value={f.settings.brand || f.name}
                  />
                  <Field
                    type="area"
                    required
                    name="questions"
                    label="Intake questions · one per line"
                    value={questions.join("\n")}
                  />
                  <Field
                    type="number"
                    name="follow"
                    label="Add callback after no answer or voicemail · hours (0 disables, Professional and above)"
                    value={f.settings.follow ?? 0}
                  />
                  <Field
                    type="number"
                    name="limit"
                    label="Monthly overage budget in USD (planning only)"
                    value={f.settings.limit ?? 0}
                  />
                  <label>
                    <input
                      name="overages"
                      type="checkbox"
                      value="yes"
                      defaultChecked={f.settings.overages}
                    />{" "}
                    Include overages up to budget in estimates
                  </label>
                  <button className="primary">Save settings</button>
                </form>
                <h3>Connections</h3>
                <p>
                  Phone, AI, external calendars and outbound messaging are
                  disconnected. Scheduling and reminders stay in Loop.
                </p>
              </section>
            )}
          </>
        )}
      </fieldset>
      {modal && (
        <Dialog title={modal} close={() => M("")}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const v = form(e.currentTarget);
              if (v.at) v.at = new Date(v.at).toISOString();
              const op = (
                {
                  "New contact": "new",
                  "Edit contact": "edit",
                  Schedule: "task",
                  "Quality review": "qa",
                  "Log call": "call",
                  "Start session": "start",
                } as Record<string, string>
              )[modal]!;
              void send({ ...v, op, call: review }, record);
            }}
          >
            {(newItem || modal === "Edit contact") && (
              <>
                <Field
                  name="name"
                  label="Full name"
                  required
                  value={record?.name}
                />
                <div className="fields">
                  <Field
                    name="phone"
                    label="Phone"
                    type="tel"
                    value={record?.phone}
                  />
                  <Field
                    name="email"
                    type="email"
                    label="Email"
                    value={record?.email}
                  />
                  <Field
                    name="source"
                    label="Source"
                    value={record?.source || "Direct"}
                    required
                  />
                  {manager && (
                    <Field
                      name="value"
                      label="Estimated value ($)"
                      type="number"
                      value={record?.value ?? 0}
                    />
                  )}
                </div>
                {manager && (
                  <label>
                    Assign to
                    <select name="owner" defaultValue={record?.owner ?? me.id}>
                      <option value="">Unassigned</option>
                      {members
                        .filter(
                          (m) => m.active && m.joined && m.role !== "Observer",
                        )
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </>
            )}
            {modal === "Schedule" && (
              <>
                <Field
                  name="kind"
                  label="Type"
                  options={["Callback", "Appointment", "Task"]}
                />
                <Field name="title" label="Title" required />
                <Field
                  name="at"
                  type="datetime-local"
                  label="Date and time"
                  required
                />
              </>
            )}
            {modal === "Quality review" && (
              <>
                <Field
                  name="score"
                  type="number"
                  label="Score out of 100"
                  required
                />
                <Field
                  name="note"
                  type="area"
                  label="Coaching feedback"
                  required
                />
              </>
            )}
            {modal === "Start session" && (
              <>
                <p>
                  This starts a manual timer only. Use your existing phone for
                  audio.
                </p>
                <Field
                  name="direction"
                  label="Timer direction · no dialing"
                  options={["Inbound", "Outbound"]}
                />
              </>
            )}
            {modal === "Log call" && (
              <>
                {!record?.active && (
                  <>
                    <Field
                      name="direction"
                      label="Completed call direction · no dialing"
                      options={["Inbound", "Outbound"]}
                    />
                    <Field
                      name="minutes"
                      type="number"
                      label="Duration in minutes"
                      required
                    />
                  </>
                )}
                <label>
                  Outcome
                  <select
                    name="outcome"
                    value={outcome}
                    onChange={(e) => O(e.target.value)}
                  >
                    {outcomes.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                {["Callback requested", "Appointment booked"].includes(
                  outcome,
                ) && (
                  <Field
                    name="at"
                    label="Date and time"
                    type="datetime-local"
                    required
                  />
                )}
                {outcome === "Do not contact" && (
                  <p className="warn">
                    This closes the record and all its tasks.
                  </p>
                )}
                <Field name="note" label="Summary" type="area" />
              </>
            )}
            {message && <p role="alert">{message}</p>}
            <button className="primary" disabled={busy}>
              {busy
                ? "Saving…"
                : modal === "Start session"
                  ? "Start timer"
                  : "Save"}
            </button>
          </form>
        </Dialog>
      )}
      {code && <Invite code={code} close={() => C("")} />}
    </Shell>
  );
}
