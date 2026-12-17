"use client";
import { useEffect, useState, useRef } from "react";
import { secureUrl } from "./link-policy";
import { teamLinks } from "./link-actions";
type Link = { label: string; id: string; url: string };
let practiceLinks: Link[] = [];
export function LinkBox({
  insert,
  manager = false,
  practice = false,
  library = false,
  phone = "",
}: {
  insert?: (url: string) => void;
  manager?: boolean;
  practice?: boolean;
  library?: boolean;
  phone?: string;
}) {
  const [rows, set] = useState<Link[]>([]),
    [label, L] = useState(""),
    [url, U] = useState(""),
    [msg, M] = useState(""),
    [status, S] = useState(""),
    [busy, B] = useState(false),
    [mobile, P] = useState(phone),
    [consent, C] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  async function update(op: string, id = "") {
    B(true);
    S("");
    try {
      if (op === "add" && (!label.trim() || !secureUrl(url)))
        return S("Enter a label and valid HTTPS link.");
      if (practice) {
        if (op === "add")
          practiceLinks = [
            ...practiceLinks,
            { id: crypto.randomUUID(), label, url },
          ];
        if (op === "remove")
          practiceLinks = practiceLinks.filter((l) => l.id !== id);
        set(practiceLinks);
      } else set(await teamLinks(op, op === "remove" ? id : label, url));
      if (op === "add") {
        L("");
        U("");
        S("Link saved.");
      }
    } catch {
      S("Could not update links. Refresh and try again.");
    } finally {
      B(false);
    }
  }
  useEffect(() => {
    void update("list");
    const input = root.current
      ?.closest("form")
      ?.querySelector<HTMLInputElement>('input[name="phone"]');
    if (!input) return;
    const sync = () => {
      P(input.value);
      C(false);
    };
    sync();
    input.addEventListener("input", sync);
    return () => input.removeEventListener("input", sync);
  }, []);
  const to = mobile.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const valid =
    msg.trim() &&
    msg
      .trim()
      .split(/\s+/)
      .some((t) => secureUrl(t)) &&
    !/http:\/\//i.test(msg);
  async function copy(v: string) {
    try {
      await navigator.clipboard.writeText(v);
      S("Copied.");
    } catch {
      S("Select and copy the text manually.");
    }
  }
  return (
    <div ref={root}>
      <h3>{library || insert ? "Shared links" : "Text a document link"}</h3>
      {library && manager && (
        <>
          <p>
            Save reusable company links only. Paste recipient-specific links
            directly into intake.
          </p>
          <div className="row">
            <input
              aria-label="Link name"
              placeholder="e.g. Blank retainer"
              maxLength={70}
              value={label}
              onChange={(e) => L(e.target.value)}
            />
            <input
              aria-label="Reusable URL"
              placeholder="https://"
              maxLength={1600}
              value={url}
              onChange={(e) => U(e.target.value.trim())}
            />
            <button type="button" disabled={busy} onClick={() => update("add")}>
              Save link
            </button>
          </div>
        </>
      )}
      {rows.map((l) => (
        <div className="row" key={l.id}>
          <button
            type="button"
            onClick={() => {
              if (insert) insert(l.url);
              else if (library) void copy(l.url);
              else {
                M((msg.trim() + " " + l.url).trim());
                C(false);
                S("");
              }
            }}
          >
            {library ? "Copy" : "Insert"} · {l.label}
          </button>
          <small>{new URL(l.url).hostname}</small>
          {library && manager && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (confirm("Remove this shared link?"))
                  void update("remove", l.id);
              }}
            >
              Remove
            </button>
          )}
        </div>
      ))}
      {!rows.length && !busy && (
        <p>Managers can save reusable links in Documents → Shared links.</p>
      )}
      {!library && !insert && (
        <>
          <textarea
            aria-label="SMS message"
            placeholder="Paste a secure upload or signature link, or insert one above."
            maxLength={2000}
            value={msg}
            onChange={(e) => {
              M(e.target.value);
              C(false);
              S("");
            }}
          />
          <p>
            Verify the link and recipient. Never include ID details. This draft
            is temporary.
          </p>
          <label>
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => C(e.target.checked)}
            />
            Caller agreed to a text at {mobile || "the intake number"}
          </label>
          <div className="row">
            <button
              type="button"
              disabled={!msg.trim()}
              onClick={() => copy(msg)}
            >
              Copy message
            </button>
            {!practice &&
            valid &&
            consent &&
            /^[2-9]\d{2}[2-9]\d{6}$/.test(to) ? (
              <a href={"sms:+1" + to + "?body=" + encodeURIComponent(msg)}>
                Open SMS app
              </a>
            ) : null}
          </div>
          <small>
            {practice
              ? "Practice only. No text delivery."
              : "Requires a connected SMS app. Review and send there. Loop does not track delivery."}
          </small>
        </>
      )}
      <p role="status">{status}</p>
    </div>
  );
}
