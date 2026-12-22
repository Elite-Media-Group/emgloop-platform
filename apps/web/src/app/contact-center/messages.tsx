"use client";
import { useState, useEffect, useRef } from "react";
import type { Item } from "./domain";
import { saveMessage, messageHistory, syncMessages } from "./message-actions";
import {
  type Channel,
  type MessageRow,
  address,
  validate,
} from "./message-policy";
import { LinkBox } from "./link-box";
import "./messages.css";
const fake = new Map<string, MessageRow[]>();
export function Messages({
  contact,
  practice = false,
}: {
  contact: Item;
  practice?: boolean;
}) {
  const [channel, setChannel] = useState<Channel>(
    !contact.phone && contact.email ? "email" : "sms",
  );
  const [history, H] = useState<Awaited<ReturnType<typeof messageHistory>>>();
  const [drafts, D] = useState({
    sms: { id: "", body: "", subject: "" },
    email: { id: "", body: "", subject: "" },
  });
  const [confirmed, C] = useState(false),
    [busy, B] = useState(false),
    [note, N] = useState("");
  const lock = useRef(false),
    root = useRef<HTMLDivElement>(null);
  const d = drafts[channel],
    sms = channel === "sms",
    label = sms ? "SMS" : "Email";
  const to = address(channel, sms ? contact.phone : contact.email);
  const blocked = contact.dnc
    ? "Do not contact"
    : !contact.owner
      ? "Claim this contact first"
      : !to
        ? "Save a valid recipient first"
        : (history?.[channel] ?? "Loading");
  async function load() {
    if (practice)
      H({
        rows: fake.get(contact.id) || [],
        sms: "",
        email: "",
        error: "",
        inbox: true,
      });
    else H(await messageHistory(contact.id));
  }
  useEffect(() => {
    C(false);
    void load().catch(() => N("Unable to load this conversation."));
  }, [contact.id, contact.phone, contact.email]);
  const [refreshNote, report] = useState("");
  const [photoChecklist, selectPhotoChecklist] = useState("");
  useEffect(() => { selectPhotoChecklist(""); }, [contact.id]);
  const outstanding = (contact.documents || []).filter(doc => !doc.received);
  async function importPhoto(message: string) {
    if (practice || lock.current || !photoChecklist || contact.dnc ||
        !confirm("Import this one harmless fictional JPEG/PNG to the selected checklist item? Do not import identity, health or financial documents via MMS. A manager must scan and approve the encrypted quarantined file.")) return;
    lock.current=true; B(true); N("");
    try {
      const res=await fetch("/contact-center/mms-import",{
        method:"POST", headers:{"Content-Type":"application/json","x-loop-document":"1"},
        body:JSON.stringify({item:contact.id,message,checklist:photoChecklist,synthetic:true}),
        cache:"no-store"
      });
      const result=await res.json();
      N(typeof result.message==="string"?result.message:"Check Documents before retrying.");
      if(res.ok&&result.ok)selectPhotoChecklist("");
    } catch {
      N("Photo import not confirmed. Check Documents before retrying.");
    } finally { B(false); lock.current=false; }
  }
  const tracks = (c: Channel) => !practice && history?.[c] === "" &&
    history.rows.some(r => r.channel === c && r.direction === "out" &&
      !["Draft", "Submitting", "Unconfirmed"].includes(r.state));
  const trackSMS = tracks("sms"), trackEmail = tracks("email");
  useEffect(() => {
    if (!trackSMS && !trackEmail) return;
    let stopped = false, checking = false;
    async function refresh() {
      if (checking || lock.current || document.hidden || stopped) return;
      checking = true;
      try {
        const results: string[] = [];
        if (trackSMS) results.push(await syncMessages(contact.id, "sms"));
        if (trackEmail && !stopped) results.push(await syncMessages(contact.id, "email"));
        if (stopped || lock.current) return;
        const next = await messageHistory(contact.id);
        if (stopped || lock.current) return;
        H(next);
        report(results.some(x => !/^\d+ status changes · \d+ new replies$/.test(x))
          ? "Some updates could not be verified. Use Sync to check the channel."
          : results.some(x => /· [1-9]/.test(x)) ? "New reply received."
          : "Last checked " + new Date().toLocaleTimeString());
      } catch {
        if (!stopped) report("Refresh failed. Retrying automatically.");
      } finally { checking = false; }
    }
    const timer = window.setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [contact.id, trackSMS, trackEmail]);
  function set(p: Partial<typeof d>) {
    D((old) => ({ ...old, [channel]: { ...old[channel], ...p } }));
    C(false);
    N("");
  }
  async function act(action: "send" | "draft" | "sync") {
    if (lock.current) return;
    lock.current = true;
    B(true);
    N("");
    try {
      if (action === "sync") {
        if (!practice) N(await syncMessages(contact.id, channel));
        await load();
        return;
      }
      const send = action === "send";
      const m = {
        ...d,
        id: d.id || crypto.randomUUID(),
        channel,
        destination: to,
        confirmed,
      };
      const invalid = validate(m);
      if (invalid) {
        N(invalid);
        return;
      }
      const form = root.current?.closest("form");
      const field = form?.querySelector<HTMLInputElement>(
        sms ? "input[name=phone]" : "input[name=email]",
      );
      if (field && address(channel, field.value) !== to) {
        N(
          "The intake recipient changed. Save the contact before messaging the new address.",
        );
        return;
      }
      if (
        send &&
        (blocked ||
          !confirmed ||
          !window.confirm(
            (practice ? "Simulate " : "Send ") +
              label +
              " to " +
              to +
              "?" +
              (sms
                ? " Test texts include the EMG Loop label and STOP instructions."
                : "") +
              "\n\n" +
              (d.subject ? d.subject + "\n" : "") +
              d.body,
          ))
      )
        return;
      D((old) => ({ ...old, [channel]: { ...old[channel], id: m.id } }));
      if (practice) {
        const row: MessageRow = {
          ...m,
          direction: "out",
          state: send ? "Simulated" : "Draft",
          at: new Date().toISOString(),
        };
        fake.set(contact.id, [
          row,
          ...(fake.get(contact.id) || []).filter((x) => x.id !== m.id),
        ]);
        N(send ? "Practice only. Nothing sent." : "Practice draft saved.");
      } else {
        const result = await saveMessage(contact.id, m, send);
        N(result.message);
        if (!result.ok) return;
      }
      if (send) {
        C(false);
        D((old) => ({ ...old, [channel]: { id: "", subject: "", body: "" } }));
      }
      await load();
    } catch {
      N("Could not verify the request. Check history before retrying.");
    } finally {
      B(false);
      lock.current = false;
    }
  }
  return (
    <div
      className="loopMessages"
      ref={root}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement)
          e.preventDefault();
      }}
    >
      <div className="spread">
        <h3>Messages · {contact.name}</h3>
        <small>
          {practice
            ? "Practice · local only"
            : "Pilot · fictional content only"}
        </small>
      </div>
      <fieldset disabled={busy}>
        <div className="row">
          {(["sms", "email"] as Channel[]).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={channel === c}
              className={channel === c ? "primary" : ""}
              onClick={() => {
                setChannel(c);
                C(false);
                N("");
              }}
            >
              {c === "sms" ? "SMS" : "Email"}
            </button>
          ))}
          <b>To · {to || "Missing or invalid"}</b>
        </div>
        {blocked && <p className="warn">{blocked}</p>}
        {!practice && !sms && !history?.inbox && (
          <p>
            Replies go to the configured email inbox. Automatic import is off.
          </p>
        )}
        {!sms && (
          <label>
            Subject
            <input
              maxLength={140}
              value={d.subject}
              onChange={(e) => set({ subject: e.target.value })}
            />
          </label>
        )}
        <div className="row">
          {["Document request", "Signature", "Callback"].map((name, i) => (
            <button
              type="button"
              key={name}
              onClick={() =>
                set({
                  subject: sms ? "" : d.subject || name,
                  body: [
                    d.body,
                    [
                      "Please use this secure link to upload the requested documents.",
                      "Please review and sign your paperwork using this secure link.",
                      "What time and time zone work best for a return call?",
                    ][i],
                  ]
                    .filter(Boolean)
                    .join(" "),
                })
              }
            >
              {name}
            </button>
          ))}
        </div>
        <label>
          {label} message
          <textarea
            rows={4}
            maxLength={sms ? 800 : 6000}
            value={d.body}
            placeholder="Write a message or paste an HTTPS link"
            onChange={(e) => set({ body: e.target.value })}
          />
        </label>
        <small>
          {d.body.length} / {sms ? 800 : 6000} · Do not include case details,
          IDs or medical information. Messages and links are stored in the CRM.
        </small>
        <details>
          <summary>Insert a shared link</summary>
          <LinkBox
            practice={practice}
            insert={(url) => set({ body: (d.body + " " + url).trim() })}
          />
        </details>
        {sms && !practice && (
          <details>
            <summary>Required SMS pilot consent and enrollment</summary>
            <p>
              Ask the invited adult EMG participant: “May Elite Media Group
              (EMG Loop) send occasional non-marketing SMS test messages,
              pilot/account updates and requested support follow-ups to your
              mobile number? Message frequency varies. Message and data rates
              may apply. Reply STOP to opt out and HELP for help, or email
              hello@elitemediagroup.io. Participation is voluntary and is not
              required to use or purchase a service. Do you agree? Please
              answer yes or no.”
            </p>
            <p>
              Provide the participant with the{" "}
              <a href="https://app.emgloop.com/privacy#sms-pilot" target="_blank" rel="noreferrer">SMS pilot privacy policy</a>{" "}
              and{" "}
              <a href="https://app.emgloop.com/terms#sms-pilot" target="_blank" rel="noreferrer">SMS pilot terms</a>{" "}
              before obtaining an explicit verbal or written yes.
              Record the consent source in the contact's notes (no private
              case details). The send action records the operator and consent
              timestamp. Do not send on silence or refusal.
            </p>
            <button
              type="button"
              onClick={() => set({ body: "You're enrolled in the EMG Loop pilot for occasional test, account and requested support messages. Message frequency varies. Message and data rates may apply. Reply HELP for help." })}
            >Use enrollment confirmation</button>
            <small>Send this first after explicit consent. No live client or claimant texting.</small>
          </details>
        )}
        <label className="row">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => C(e.target.checked)}
          />
          {sms && !practice
            ? "I verified the approved EMG pilot recipient, provided the SMS disclosure and policy links, recorded their explicit yes, and confirmed they have not opted out."
            : "I verified this recipient and their permission for " + label + "."}
        </label>
        <div className="row">
          <button
            type="button"
            className="primary"
            disabled={!confirmed || !!blocked || !d.body.trim()}
            onClick={() => act("send")}
          >
            {practice ? "Simulate" : "Review & send"} {label}
          </button>
          <button
            type="button"
            disabled={!to || !d.body.trim() || contact.dnc || !contact.owner}
            onClick={() => act("draft")}
          >
            Save draft
          </button>
          <button
            type="button"
            disabled={!d.body}
            onClick={() =>
              navigator.clipboard
                .writeText(d.body)
                .then(() => N("Copied."))
                .catch(() => N("Select the message text to copy."))
            }
          >
            Copy
          </button>
        </div>
        <p role="status">{busy ? "Working…" : note || history?.error}</p>
        <div className="spread">
          <h3>Recent conversation</h3>
          <button type="button" onClick={() => act("sync")}>
            {practice ? "Refresh" : "Sync " + label}
          </button>
        </div>
        {!practice && (
          <small>
            {trackSMS || trackEmail ? (
              <span role="status">Checking every 30 seconds while visible. {refreshNote} </span>
            ) : "Sync checks the selected channel. "}
            {!history?.inbox && "Email replies go to the external inbox. "}
            Incoming content is unverified. Never open unexpected links.
          </small>
        )}
        {history?.rows.length === 0 && <p>No messages yet.</p>}
        {history?.rows.map((r) => (
          <div className={"msgLine " + r.direction} key={r.id}>
            <small>
              {r.channel.toUpperCase()} ·{" "}
              {r.direction === "in" ? "Incoming" : "Outgoing"} · {r.state} ·{" "}
              {new Date(r.at).toLocaleString()}
            </small>
            {r.subject && <b>{r.subject}</b>}
            <p>{r.body==="[Media not imported]"?"Photo attachment received. Secure import required.":r.body}</p>
            {!practice&&r.channel==="sms"&&r.direction==="in"&&r.state==="Received"&&
              (r.subject.startsWith("MMS · ")||r.body==="[Media not imported]"||r.body==="[MMS attachment pending secure import]")&&(
                <div className="note">
                  <small>For harmless, consenting pilot photos only. Ask for identity or sensitive documents through the secure upload link instead. One JPEG/PNG up to 2 MB.</small>
                  <label>Attach to outstanding document
                    <select value={photoChecklist} onChange={e=>selectPhotoChecklist(e.target.value)}>
                      <option value="">Select document</option>
                      {outstanding.map(doc=><option key={doc.id} value={doc.id}>{doc.name}</option>)}
                    </select>
                  </label>
                  {!outstanding.length&&<small>Add a requested checklist item in Documents first.</small>}
                  <button type="button" disabled={busy||!photoChecklist||!!contact.dnc}
                    onClick={()=>importPhoto(r.id)}>Import test photo to quarantine</button>
                  <small>Imported photos appear in Documents. They remain unavailable for viewing until manager review.</small>
                </div>
              )}
            {r.state === "Draft" && (
              <button
                type="button"
                onClick={() => {
                  if (
                    drafts[r.channel].body &&
                    !confirm("Replace the open text with this saved draft?")
                  )
                    return;
                  setChannel(r.channel);
                  C(false);
                  N("");
                  D((old) => ({
                    ...old,
                    [r.channel]: { id: r.id, body: r.body, subject: r.subject },
                  }));
                }}
              >
                Resume draft
              </button>
            )}
          </div>
        ))}
      </fieldset>
    </div>
  );
}

