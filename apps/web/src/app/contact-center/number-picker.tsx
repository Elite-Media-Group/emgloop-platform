"use client";
import { useState } from "react";
import { searchNumbers, orderNumber } from "./number-actions";
import { mockNumbers, monthly, validSearch, type Quote } from "./rental";
import type { Directory } from "./sources";
import type { Input } from "./domain";
type Offer = Quote & { token: string; until: number };
const money = (n: number) => "$" + (n / 100).toFixed(2);
export function Rentals({
  book,
  practice,
}: {
  book: Directory;
  practice?: boolean;
}) {
  return (
    <section>
      <div className="spread">
        <h2>Number rentals</h2>
        <strong>{money(monthly(book))} / month</strong>
      </div>
      <small>
        {practice
          ? "Fictional rental preview. No charges."
          : "Estimated at order prices for numbers acquired here. Excludes existing lines, taxes and usage. Rental continues when unassigned."}
      </small>
      {book.rentals?.map((r) => (
        <div className="spread cc-route" key={r.orderId}>
          <div>
            <b>{r.did}</b>
            <div>
              {book.routes.find((v) => !v.end && v.did === r.did)?.source ||
                "Unassigned"}{" "}
              · {r.kind === "Local" ? "Local" : "Toll-free"} ·{" "}
              {r.ordered.slice(0, 10)}
            </div>
          </div>
          <strong>
            {r.status === "Active"
              ? money(r.cents) + " / month"
              : r.status + " · contact EMG before retrying"}
          </strong>
        </div>
      ))}
    </section>
  );
}
export function Picker({
  practice,
  book,
  send,
  refresh,
  done,
  cancel,
}: {
  practice: boolean;
  book: Directory;
  send: (p: Input) => Promise<boolean | undefined>;
  refresh: () => Promise<void>;
  done: (did: string) => void;
  cancel: () => void;
}) {
  const [kind, type] = useState<Quote["kind"]>("Local"),
    [area, change] = useState(""),
    [results, list] = useState<Offer[]>([]),
    [offer, choose] = useState<Offer>(),
    [ok, confirm] = useState(false),
    [busy, wait] = useState(false),
    [msg, note] = useState("");
  function reset() {
    list([]);
    choose(undefined);
    confirm(false);
    note("");
  }
  async function search() {
    reset();
    wait(true);
    try {
      const rows = practice
        ? mockNumbers(kind, area).map((q) => ({
            ...q,
            token: "demo",
            until: 0,
          }))
        : await searchNumbers(kind, area);
      if (!rows)
        return note(
          "Live inventory or pricing unavailable. Check pilot access and Twilio configuration.",
        );
      const items = rows.filter(
        (q) =>
          !book.numbers.includes(q.did) &&
          !book.rentals?.some((r) => r.did === q.did),
      );
      list(items);
      if (!items.length)
        note("No available numbers. Try another area code or type.");
    } catch {
      note("Search temporarily unavailable.");
    } finally {
      wait(false);
    }
  }
  async function buy() {
    if (!offer || !ok || busy || !offer.token) return;
    wait(true);
    try {
      if (practice) {
        if (
          !(await send({
            op: "directory",
            action: "practiceRental",
            did: offer.did,
          }))
        )
          return note("Unable to add number.");
      } else {
        const result = await orderNumber(offer, offer.did);
        await refresh();
        if (result) {
          reset();
          return note(result);
        }
      }
      done(offer.did);
    } catch {
      reset();
      note("Check Phone Numbers before retrying.");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="cc-pick">
      <h2>{practice ? "Practice number search" : "Buy a US number"}</h2>
      <p>
        {practice
          ? "Fictional numbers and sample prices. No purchase or carrier activity."
          : "Check availability and current monthly rental. Live ordering requires EMG activation."}
      </p>
      <fieldset disabled={busy}>
        <label>
          Number type
          <select
            value={kind}
            onChange={(e) => {
              reset();
              type(e.target.value as Quote["kind"]);
              change("");
            }}
          >
            <option value="Local">US local</option>
            <option value="TollFree">US toll-free</option>
          </select>
        </label>
        {kind === "Local" && (
          <label>
            Area code
            <input
              value={area}
              maxLength={3}
              inputMode="numeric"
              placeholder="312"
              onChange={(e) => {
                reset();
                change(e.target.value.replace(/\D/g, ""));
              }}
            />
          </label>
        )}
        <button
          type="button"
          disabled={!validSearch(kind, area)}
          onClick={search}
        >
          Search numbers
        </button>
        {results.map((q) => (
          <label className="row" key={q.did}>
            <input
              type="radio"
              name="offer"
              checked={offer === q}
              onChange={() => {
                choose(q);
                confirm(false);
              }}
            />
            {q.did} · {money(q.cents)}/mo
          </label>
        ))}
        {offer && (
          <div className="cc-quote">
            <b>
              {offer.did} · {money(offer.cents)} per month
            </b>
            <p>
              Usage and applicable fees are separate. Closing source setup after
              purchase leaves the rental active.
            </p>
            {offer.token ? (
              <>
                <label className="row">
                  <input
                    type="checkbox"
                    checked={ok}
                    onChange={(e) => confirm(e.target.checked)}
                  />
                  {practice
                    ? "Simulate a monthly rental"
                    : "I authorize this recurring monthly rental"}
                </label>
                <button
                  className="primary"
                  type="button"
                  disabled={!ok}
                  onClick={buy}
                >
                  {practice ? "Add practice number" : "Confirm purchase"}
                </button>
              </>
            ) : (
              <small>
                Search only · purchases are disabled for this number.
              </small>
            )}
          </div>
        )}
        {(busy || msg) && <p role="status">{busy ? "Working…" : msg}</p>}
        <button type="button" onClick={cancel}>
          Back
        </button>
      </fieldset>
    </div>
  );
}
