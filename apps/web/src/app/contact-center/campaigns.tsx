"use client";
import { useState, useRef } from "react";
import {
  directory,
  updateDirectory,
  resolveRoute,
  type Attribution,
} from "./sources";
import type { Desk, Input } from "./domain";
import "./campaigns.css";
import { Picker, Rentals } from "./number-picker";
export default function Campaigns({
  refresh,
  numbersPage,
  desk,
  send,
  test,
}: {
  refresh: () => Promise<void>;
  numbersPage: boolean;
  desk: Desk;
  send: (p: Input) => Promise<boolean | undefined>;
  test: (a: Attribution) => void;
}) {
  const f = desk.firm,
    b = directory(f, desk.practice);
  const [campaign, select] = useState(b.campaigns[0]!),
    [kind, mode] = useState(""),
    [picked, pick] = useState<string[]>([]),
    [existing, choose] = useState(""),
    [pool, group] = useState(false),
    [name, setName] = useState(""),
    [msg, note] = useState(""),
    [waiting, setWait] = useState(false);
  const [shop, shopping] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const all = b.routes.filter((r) => !r.end),
    rows = all.filter((r) => r.campaign === campaign);
  const free = (desk.practice ? b.numbers : desk.inventory || []).filter(
    (d) => !all.some((r) => r.did === d),
  );
  function open(type: string) {
    shopping(type === "buy");
    mode(type);
    pick([]);
    choose("");
    group(false);
    setName("");
    note("");
    dialog.current?.showModal();
  }
  async function commit(input: Input) {
    const p: Input = { ...input, rev: String(f.revision), op: "directory" };
    try {
      setWait(true);
      updateDirectory(
        f,
        p,
        desk.practice ? b.numbers : desk.inventory || [],
        "preview",
        Date.now(),
        desk.practice,
      );
      if (await send(p)) {
        if (p.action === "campaign") select(p.campaign!.trim());
        dialog.current?.close();
        mode("");
        note("");
      } else
        note("Could not save. Refresh the workspace and check assignments.");
    } catch (e) {
      note(e instanceof Error ? e.message : "Check the selection.");
    } finally {
      setWait(false);
    }
  }
  return (
    <section className="cc-sources">
      {numbersPage && (
        <>
          <div className="spread">
            <h2>Phone numbers</h2>
            <button className="primary" onClick={() => open("buy")}>
              Buy number
            </button>
          </div>
          <Rentals book={b} practice={desk.practice} />
          {free.map((d) => (
            <div key={d} className="spread cc-route">
              <b>{d}</b>
              <small>Unassigned</small>
              <button
                onClick={() => {
                  open("assign");
                  pick([d]);
                }}
              >
                Assign source
              </button>
            </div>
          ))}
          <hr />
        </>
      )}
      <div className="spread">
        <label>
          Campaign
          <select value={campaign} onChange={(e) => select(e.target.value)}>
            {b.campaigns.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <button onClick={() => open("campaign")}>+ New campaign</button>
      </div>
      <hr />
      <div className="spread">
        <div>
          <h2>Sources</h2>
          <small>
            {new Set(rows.map((r) => r.sourceId)).size} sources · {rows.length}{" "}
            assigned numbers · {free.length} available
          </small>
        </div>
        <button className="primary" onClick={() => open("assign")}>
          + Add source
        </button>
      </div>
      <p>
        {desk.practice
          ? "Fictional numbers only. Test a number to see the source in intake."
          : "Assignments label calls on connected lines. Routing and scheduled reports remain unchanged."}
      </p>
      {!rows.length && (
        <div className="cc-empty">
          Add a source to identify incoming calls by the number dialed.
        </div>
      )}
      {rows.map((r) => (
        <div className="spread cc-route" key={r.did}>
          <div>
            <b>{r.source}</b>
            <div>Firm code · {r.firm_code}</div>
            <small>{r.pool ? "Pool · " + r.pool : "Dedicated number"}</small>
          </div>
          <strong>{r.did}</strong>
          <div className="row">
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(r.did);
                  note("Number copied.");
                } catch {
                  note("Select the number to copy it manually.");
                }
              }}
            >
              Copy DID
            </button>
            {desk.practice && (
              <button onClick={() => test(resolveRoute(b, r.did, Date.now())!)}>
                Test call
              </button>
            )}
            <button
              onClick={() => {
                if (
                  confirm(
                    "Unassign " +
                      r.did +
                      " from " +
                      r.source +
                      "? This preserves call history and does not cancel any rental.",
                  )
                )
                  void commit({ action: "release", did: r.did });
              }}
            >
              Unassign
            </button>
          </div>
        </div>
      ))}
      {!kind && msg && <p role="status">{msg}</p>}
      <dialog
        ref={dialog}
        aria-label={
          shop
            ? "Buy number"
            : kind === "campaign"
              ? "New campaign"
              : "Add source"
        }
        onCancel={(e) => {
          if (waiting || shop) e.preventDefault();
          else mode("");
        }}
      >
        {shop && (
          <Picker
            practice={!!desk.practice}
            book={b}
            send={send}
            refresh={refresh}
            cancel={() => {
              shopping(false);
              if (kind === "buy") {
                dialog.current?.close();
                mode("");
              }
            }}
            done={(did) => {
              shopping(false);
              if (kind === "buy") {
                dialog.current?.close();
                mode("");
                note(did + " added to inventory.");
              } else {
                pick((old) => [...old, did]);
                note("Number added. Save the source to finish assignment.");
              }
            }}
          />
        )}
        <form
          hidden={shop}
          style={shop ? { display: "none" } : undefined}
          key={kind}
          onSubmit={(e) => {
            e.preventDefault();
            const v = new FormData(e.currentTarget),
              get = (k: string) => String(v.get(k) || "");
            void commit({
              action: kind,
              campaign: kind === "campaign" ? get("campaign") : campaign,
              name,
              sourceId: existing,
              numbers: picked.join(","),
              code: get("code"),
              email: get("email"),
              pool: get("pool"),
            });
          }}
        >
          {kind === "campaign" ? (
            <>
              <h2>New campaign</h2>
              <label>
                Campaign name
                <input required name="campaign" maxLength={80} />
              </label>
            </>
          ) : (
            <>
              <h2>Add source</h2>
              <p>Assign phone numbers to a source in {campaign}.</p>
              <label>
                Source
                <select
                  value={existing}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">+ Create new source</option>
                  {b.sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {s.code}
                    </option>
                  ))}
                </select>
              </label>
              {!existing && (
                <>
                  <div className="fields">
                    <label>
                      Source name
                      <input
                        required
                        maxLength={80}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </label>
                    <label>
                      Firm code
                      <input
                        placeholder={name || "Defaults to name"}
                        maxLength={80}
                        name="code"
                      />
                    </label>
                  </div>
                  <label>
                    Reporting email · optional
                    <input type="email" name="email" maxLength={180} />
                  </label>
                  <small>Saved for setup. No reports will be sent.</small>
                </>
              )}
              <div className="spread">
                <strong>Phone numbers</strong>
                <button type="button" onClick={() => shopping(true)}>
                  Buy number
                </button>
              </div>
              {free.map((d) => (
                <label key={d} className="row">
                  <input
                    type="checkbox"
                    checked={picked.includes(d)}
                    onChange={(e) =>
                      pick(
                        e.target.checked
                          ? [...picked, d]
                          : picked.filter((v) => v !== d),
                      )
                    }
                  />
                  {d}
                </label>
              ))}
              {!free.length && <p>No unassigned numbers in this workspace.</p>}
              <label>
                Number pool
                <select
                  value={pool ? "new" : ""}
                  onChange={(e) => group(!!e.target.value)}
                >
                  <option value="">No number pool</option>
                  <option value="new">
                    Group selected numbers into a new pool
                  </option>
                </select>
              </label>
              {pool && (
                <label>
                  Pool name
                  <input required name="pool" maxLength={60} />
                </label>
              )}
            </>
          )}
          {msg && (
            <p className="warn" role="status">
              {msg}
            </p>
          )}
          <footer className="row">
            <button
              type="button"
              disabled={waiting}
              onClick={() => {
                dialog.current?.close();
                mode("");
                note("");
              }}
            >
              Cancel
            </button>
            <button
              className="primary"
              disabled={waiting || (kind === "assign" && !picked.length)}
            >
              {waiting
                ? "Saving…"
                : kind === "campaign"
                  ? "Create campaign"
                  : "Add source"}
            </button>
          </footer>
        </form>
      </dialog>
    </section>
  );
}
