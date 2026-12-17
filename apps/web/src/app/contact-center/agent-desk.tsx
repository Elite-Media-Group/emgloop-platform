"use client";
import ContactFiles from "./contact-files";
import { DocumentRequests } from "./request-documents";
import type { Call } from "@twilio/voice-sdk";
import { backup, clearDraft, type Draft } from "./recovery";
import { useState, useEffect, useRef } from "react";
import { type Desk, type Input, templates, level } from "./domain";
import { duration, form, when } from "./ui";
import { extract, matchLine, safeLine, type Picks } from "./assist";
import { ringingSource } from "./voice-actions";
import Captions from "./captions";
import "./agent-desk.css";
export type Session = {
  outbound?: string;
  attribution?: import("./sources").Attribution;
  caller: string;
  started: number;
  ended?: number;
  key: string;
  call?: Call;
  draft?: Draft;
};
const norm = (s: string) => s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
import { extra } from "./screening";
export default function AgentDesk({
  createContact,
  phonePanel,
  desk,
  recoveryKey,
  session,
  finish,
  save,
  discard,
}: {
  createContact?: (
    p: Input,
    callback: (x: import("./domain").Item) => void,
  ) => Promise<boolean | undefined>;
  phonePanel: HTMLDivElement | null;
  desk: Desk;
  recoveryKey?: string;
  session: Session;
  finish: () => void;
  save: (p: Input) => Promise<boolean | undefined>;
  discard: () => void;
}) {
  const [source, setSource] = useState(session.attribution);
  useEffect(() => {
    let active = true;
    if (!desk.practice && /^CA[0-9a-f]{32}$/i.test(session.key))
      void ringingSource(session.key)
        .then((s) => {
          if (active && s) setSource(s);
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [session.key, desk.practice]);
  const draft = session.draft;
  const root = useRef<HTMLFormElement>(null);
  const seq = useRef(0);
  const closed = useRef(false);
  const [status, statusText] = useState("Draft in this tab");
  const [now, tick] = useState(Date.now()),
    [busy, wait] = useState(false),
    [result, choose] = useState(draft?.values.outcome || ""),
    [flag, alertFlag] = useState(draft?.flag || false),
    [error, warn] = useState(""),
    [page, tab] = useState(draft?.page || 0);
  const { caller, started, ended, call } = session;
  const [initial, setInitial] = useState(() => {
    if (session.outbound)
      return desk.items.find((x) => x.id === session.outbound);
    if (draft) return desk.items.find((x) => x.id === draft.contact);
    const rows = desk.items.filter(
      (x) => norm(caller) && norm(x.phone) === norm(caller),
    );
    return rows.length === 1 ? rows[0] : undefined;
  });
  const [questions] = useState(
    () =>
      draft?.questions ??
      desk.firm.settings.questions ??
      templates[desk.firm.vertical]!,
  );
  const ssdi = desk.firm.vertical === "SSDI law";
  const [answers, answer] = useState<Record<string, string>>({
    ...(draft?.answers ?? initial?.answers),
  });
  const [details, setDetails] = useState<Record<string, string>>(
    draft?.details || {},
  );
  const fields = ["Full name", ...questions, ...(ssdi ? extra : [])];
  const [name, setName] = useState(draft?.values.name ?? initial?.name ?? "");
  const [pending, propose] = useState<Picks>(draft?.pending ?? {});
  const [mode, setMode] = useState("Waiting for caller speech");
  const [sample, changeSample] = useState("");
  const locked = useRef(new Set(draft?.locked ?? []));
  const generation = useRef(0);
  const work = useRef(Promise.resolve());
  const enabled =
    desk.practice || level(desk.firm, new Date().toISOString()) > 0;
  const values = fields.map((q, i) =>
    !i ? name : (i <= questions.length ? answers : details)[q] || "",
  );
  const protectedFields = useRef(
    new Set(values.flatMap((v, i) => (v ? [i] : []))),
  );
  const missing = fields.find((q, i) => !values[i]?.trim() && !pending[i]);
  const ids = Object.keys(pending).map(Number);
  useEffect(() => {
    if (ended) generation.current++;
    return () => {
      generation.current++;
    };
  }, [ended]);
  function receive(line: string) {
    if (!enabled || ended || !safeLine(line)) return;
    const token = generation.current;
    function add(p: Picks) {
      if (token !== generation.current) return;
      propose((old) => {
        const next = { ...old };
        for (const [k, v] of Object.entries(p)) {
          const i = Number(k);
          if (
            !locked.current.has(i) &&
            !protectedFields.current.has(i) &&
            !next[i]
          )
            next[i] = v;
        }
        return next;
      });
    }
    add(matchLine(fields, line));
    work.current = work.current.then(async () => {
      if (token !== generation.current) return;
      try {
        const picks = await extract(fields, line);
        if (token === generation.current) {
          add(picks);
          setMode("On-device AI and phrase matching");
        }
      } catch {
        if (token === generation.current)
          setMode("Phrase matching only · local AI unavailable");
      }
    });
  }
  function edit(i: number, v?: string) {
    locked.current.add(i);
    propose((old) => {
      const next = { ...old };
      delete next[i];
      return next;
    });
    if (v === undefined) return;
    if (i === 0) setName(v);
    else
      (i <= questions.length ? answer : setDetails)((old) => ({
        ...old,
        [fields[i]!]: v,
      }));
  }
  const history = desk.events
    .filter((e) => initial && e.item === initial.id)
    .slice(0, 3);
  useEffect(() => {
    const leave = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", leave);
    const t = setInterval(() => tick(Date.now()), 1000);
    return () => {
      clearInterval(t);
      window.removeEventListener("beforeunload", leave);
    };
  }, []);
  function clear() {
    closed.current = true;
    seq.current++;
    if (recoveryKey) clearDraft();
  }
  function store() {
    if (!recoveryKey || !root.current || closed.current) return;
    const v = form(root.current);
    const values: Input = {};
    for (const field of [
      "name",
      "phone",
      "email",
      "note",
      "outcome",
      "at",
      "requestedDocs",
    ])
      values[field] = v[field] || "";
    values.name = name;
    const version = ++seq.current;
    const current = () => seq.current === version && !closed.current;
    const snapshot: Draft = {
      pending,
      locked: [...locked.current],
      values,
      answers,
      details,
      flag,
      page,
      questions,
      started,
      ended,
      key: session.key,
      outbound: session.outbound,
      caller,
      updated: Date.now(),
      contact: draft?.contact ?? initial?.id,
      rev: draft?.rev ?? initial?.revision,
    };
    backup(recoveryKey, snapshot, current)
      .then(() => {
        if (current()) statusText("Draft saved · this tab");
      })
      .catch(() => {
        if (current()) statusText("Recovery unavailable · keep this tab open");
      });
  }
  useEffect(() => {
    store();
  }, [initial, answers, details, flag, page, ended, result, name, pending]);
  useEffect(() => {
    const t = setInterval(() => {
      if (!ended) store();
    }, 15000);
    return () => clearInterval(t);
  }, [initial, answers, details, flag, page, ended, result, name, pending]);
  const seconds = Math.floor(((ended || now) - started) / 1000);
  const schedule = ["Callback requested", "Appointment booked"].includes(
    result,
  );
  const list = page === 0 ? questions : extra;
  const done = questions.filter((q) => answers[q]?.trim()).length;
  return (
    <form
      className="cc-intake"
      ref={root}
      onInput={() => store()}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ended || busy || ids.length) return;
        const v = form(e.currentTarget);
        const note = [
          flag ? "Priority • Attorney review requested" : "",
          ...Object.entries(details)
            .filter(([, value]) => value.trim())
            .map(([q, value]) => q + " — " + value),
          v.note,
        ]
          .filter(Boolean)
          .join("\n");
        const req: Input = {
          op: "wrap",
          reviewed: v.reviewed || "",
          priority: flag ? "yes" : "no",
          ...Object.fromEntries(
            extra.map((q, i) => ["extra" + i, ssdi ? details[q] || "" : ""]),
          ),
          requestedDocs: v.requestedDocs || "",
          name: v.name!,
          phone: v.phone!,
          email: v.email!,
          id: draft?.contact || initial?.id || "",
          rev: String(draft?.rev ?? initial?.revision ?? 0),
          session: session.key,
          direction: session.outbound ? "Outbound" : "Inbound",
          seconds: String(seconds),
          outcome: result,
          note,
          template: JSON.stringify(questions),
          at: schedule ? new Date(v.at!).toISOString() : "",
          consent: v.consent || "",
          transcript: v.include === "yes" ? v.draft || "" : "",
        };
        questions.forEach((q, i) => (req["q" + i] = answers[q] || ""));
        wait(true);
        warn("");
        try {
          if (await save(req)) clear();
          else warn("Intake not saved. Review the message below and retry.");
        } finally {
          wait(false);
        }
      }}
    >
      <div className="cc-call-title">
        <div>
          <small>
            {desk.practice
              ? "PRACTICE"
              : session.outbound
                ? "OUTBOUND"
                : "INBOUND"}{" "}
            · {desk.firm.vertical} · {status}
          </small>
          <h2>
            {ended ? "Complete intake" : initial?.name || "New caller"} ·{" "}
            {duration(seconds)}
          </h2>
        </div>
        <div>
          {initial ? "Returning caller" : "New contact"} · {caller}
        </div>
        {desk.practice && !ended && (
          <button type="button" onClick={finish}>
            End practice call
          </button>
        )}
      </div>
      {draft && (
        <p className="warn">
          Recovered intake from this tab. Audio and unsaved transcript are not
          restored.{" "}
          {draft.ended ? "" : "Duration is estimated from the last save."}{" "}
          Review before completing.
        </p>
      )}
      <div className="cc-columns">
        <div>
          <section>
            <h2>1 · Confirm caller details</h2>
            {source ? (
              <p className="pill">
                {[
                  source.source,
                  source.firm_code,
                  source.campaign,
                  source.did,
                ].join(" · ")}
              </p>
            ) : (
              !desk.practice && (
                <small>
                  {session.outbound ? "Outbound callback" : "Source pending"}
                </small>
              )
            )}
            <p>
              “Thank you for calling{" "}
              {desk.firm.settings.brand || desk.firm.name}. Who am I speaking
              with, and what is the best number if we get disconnected?”
            </p>
            {initial && (
              <p className="warn">
                Confirm identity before discussing prior activity. Caller ID
                alone is insufficient.
              </p>
            )}
            {initial?.dnc && (
              <p role="alert">
                Do not contact. Refer this record to a manager.
              </p>
            )}
            <div className="fields">
              <label>
                Full name
                <input
                  name="name"
                  required
                  maxLength={100}
                  value={pending[0] ?? name}
                  data-suggested={!!pending[0]}
                  onChange={(e) => edit(0, e.target.value)}
                />
              </label>
              <label>
                Phone
                <input
                  name="phone"
                  type="tel"
                  maxLength={32}
                  defaultValue={
                    draft?.values.phone ??
                    (initial?.phone || (norm(caller).length >= 7 ? caller : ""))
                  }
                />
              </label>
            </div>
            <label>
              Work or personal email · optional
              <input
                name="email"
                type="email"
                maxLength={190}
                defaultValue={draft?.values.email ?? initial?.email}
              />
            </label>
            {initial?.screening && (
              <details>
                <summary>
                  Previous screening · verify before relying on it
                </summary>
                {Object.entries(initial.screening).map(([k, v]) => (
                  <p key={k}>
                    <b>{k}</b> {v}
                  </p>
                ))}
              </details>
            )}
            {initial ? (
              <details className="ccRequests">
                <summary>Upload or view files · {initial.name}</summary>
                <p>
                  Verify the caller first. Files here attach to this existing
                  customer. For this new intake, upload after saving.
                </p>
                <ContactFiles
                  key={initial.id}
                  item={initial.id}
                  practice={!!desk.practice}
                />
              </details>
            ) : (
              <div>
                <p>
                  Save verified contact details to message this caller or upload
                  files during the call. The contact stays in the CRM even if
                  you discard this intake.
                </p>
                {createContact && (
                  <button
                    disabled={busy || !!pending[0]}
                    type="button"
                    onClick={async () => {
                      if (!root.current) return;
                      const v = form(root.current);
                      if (
                        !name.trim() ||
                        !(v.phone?.trim() || v.email?.trim())
                      ) {
                        warn("Enter a name and a phone or email first.");
                        return;
                      }
                      if (
                        !confirm(
                          "Create this CRM contact now? Verify the caller and destination first.",
                        )
                      )
                        return;
                      wait(true);
                      warn("");
                      try {
                        const ok = await createContact(
                          {
                            op: "new",
                            name,
                            phone: v.phone || "",
                            email: v.email || "",
                            source: source?.source || "Inbound phone",
                            value: "0",
                          },
                          setInitial,
                        );
                        if (!ok)
                          warn(
                            "Check the workspace message and existing contacts before retrying.",
                          );
                      } finally {
                        wait(false);
                      }
                    }}
                  >
                    Save contact for SMS, email & files
                  </button>
                )}
              </div>
            )}
            <DocumentRequests
              contact={initial}
              practice={!!desk.practice}
              initial={draft?.values.requestedDocs}
              disabled={!!initial?.dnc}
            />
            {initial && (
              <details>
                <summary>Recent contact history</summary>
                {history.map((e) => (
                  <p key={e.id}>
                    {when(e.at)} · {e.kind} ·{" "}
                    {e.detail.outcome || e.detail.title}
                  </p>
                ))}
              </details>
            )}
          </section>
          <section>
            <div className="spread">
              <h2>2 · Guided intake</h2>
              <span className="pill">
                {done} / {questions.length} answered
              </span>
            </div>
            {ssdi && (
              <>
                <p>
                  Check for a denial, hearing or deadline first. Flag
                  time-sensitive notices for the firm. Never promise eligibility
                  or a filing date.
                </p>
                <div className="tabs">
                  {["Firm questions", "Additional screening"].map((x, i) => (
                    <button
                      type="button"
                      key={x}
                      className={page === i ? "on" : ""}
                      onClick={() => tab(i)}
                    >
                      {x}
                    </button>
                  ))}
                </div>
              </>
            )}
            {list.map((q, j) => {
              const i = 1 + j + (page ? questions.length : 0);
              return (
                <label key={q}>
                  {q}
                  <input
                    maxLength={page === 0 ? 1000 : 180}
                    value={pending[i] ?? values[i] ?? ""}
                    data-suggested={!!pending[i]}
                    onChange={(e) => edit(i, e.target.value)}
                  />
                </label>
              );
            })}
            <label className="row">
              <input
                type="checkbox"
                checked={flag}
                onChange={(e) => {
                  alertFlag(e.target.checked);
                  if (e.target.checked && !result) choose("Needs review");
                }}
              />
              Flag for priority review
            </label>
            {flag && (
              <p className="warn">
                Contact a supervisor now for urgent issues. Saving adds a
                priority alert to the manager dashboard. No external alert is
                sent.
              </p>
            )}
          </section>
        </div>
        <div>
          {enabled && (
            <section className="cc-assist">
              <div className="spread">
                <h2>Intake assistant</h2>
                <span className="pill" role="status">
                  {ids.length} to review
                </span>
              </div>
              <small>{ended ? "Review before saving" : mode}</small>
              {!ended && (
                <p>
                  <strong>Ask next</strong> ·{" "}
                  {missing || "Confirm the details with the caller."}
                </p>
              )}
              {!desk.practice && !ended && (
                <small>
                  After everyone agrees, start transcription in Agent phone.
                  Check suggestions against the caller’s words.
                </small>
              )}
              {desk.practice && !ended && (
                <div>
                  <label>
                    Practice caller statement
                    <textarea
                      rows={2}
                      value={sample}
                      onChange={(e) => changeSample(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!sample.trim()}
                    onClick={() => {
                      receive(sample.trim());
                      changeSample("");
                    }}
                  >
                    Use statement
                  </button>{" "}
                  <button
                    type="button"
                    onClick={() =>
                      receive(
                        "My name is Alex Example. I need help with SSDI. I live in Ohio. I was denied last week. I stopped working in March.",
                      )
                    }
                  >
                    Simulate caller
                  </button>
                </div>
              )}
              {ids.map((i) => (
                <div key={i} className="cc-proposal">
                  <strong>{fields[i]}</strong>
                  <div>{pending[i]}</div>
                  <button
                    type="button"
                    aria-label={"Confirm " + fields[i]}
                    onClick={() => edit(i, pending[i])}
                  >
                    Confirm
                  </button>{" "}
                  <button
                    type="button"
                    aria-label={"Dismiss " + fields[i]}
                    onClick={() => edit(i)}
                  >
                    Dismiss
                  </button>
                </div>
              ))}
              {ids.length > 0 && (
                <p>
                  Confirm or dismiss each suggestion. Typing in a field keeps
                  your edit.
                </p>
              )}
            </section>
          )}
          <section>
            <h2>3 · Agent notes</h2>
            <textarea
              rows={5}
              maxLength={2000}
              name="note"
              defaultValue={draft?.values.note}
              aria-label="Agent notes"
              placeholder="What happened? What did you promise? Who owns the next step?"
            />
            <small>
              Pilot only. Use fictional information. No SSNs, medical records or
              confidential case details.
            </small>
            {desk.practice ? (
              <p>Practice has no audio stream.</p>
            ) : level(desk.firm, new Date().toISOString()) > 0 ? (
              <Captions
                phonePanel={phonePanel}
                onCaller={receive}
                onRevoke={() => {
                  generation.current++;
                  propose({});
                  setMode("Paused");
                }}
                call={call}
                ended={!!ended}
                started={started}
              />
            ) : (
              <p>Transcription requires Professional or Enterprise.</p>
            )}
          </section>
          <section>
            <h2>4 · Next step</h2>
            <label>
              Outcome
              <select
                required
                value={result}
                onChange={(e) => choose(e.target.value)}
              >
                <option disabled value="">
                  Choose outcome
                </option>
                {[
                  "Spoke with contact",
                  "Needs review",
                  "Callback requested",
                  "Appointment booked",
                  "Do not contact",
                ].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            {schedule && (
              <label>
                When · {Intl.DateTimeFormat().resolvedOptions().timeZone}
                <input
                  required
                  type="datetime-local"
                  name="at"
                  defaultValue={draft?.values.at}
                />
              </label>
            )}
            <p>
              {ended
                ? "Review before saving. Incomplete answers stay in draft even when the call is logged."
                : "Confirm the next step with the caller. Your draft stays open after hang-up."}
            </p>
            {ended && done === questions.length && (
              <label className="row">
                <input type="checkbox" name="reviewed" value="yes" />I verified
                all core answers for this intake. Leave unchecked to keep a
                draft.
              </label>
            )}
            {ids.length > 0 && (
              <p>
                Review {ids.length} suggestions in Intake assistant before
                saving.
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            <button
              className="primary"
              disabled={!ended || busy || initial?.dnc || !!ids.length}
              type="submit"
            >
              {busy
                ? "Saving…"
                : desk.practice
                  ? "Save practice intake"
                  : "Save call to CRM"}
            </button>
            {ended && (
              <button
                disabled={busy}
                type="button"
                onClick={() => {
                  if (confirm("Discard this unsaved intake?"))
                    (clear(), discard());
                }}
              >
                Discard intake
              </button>
            )}
          </section>
        </div>
      </div>
    </form>
  );
}
