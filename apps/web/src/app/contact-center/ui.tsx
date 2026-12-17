"use client";
import { EmgLoopWordmark } from "../crm/_brand/Logos";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { type Member, type Input } from "./domain";
import "./center.css";
import "./portal.css";
export const form = (f: HTMLFormElement) =>
  Object.fromEntries(new FormData(f)) as Input;
export const money = (v: number) =>
  v.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
export const initials = (s: string) =>
  s
    .split(/\s+/)
    .map((x) => x[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
export const when = (x: string) =>
  new Date(x).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
export const duration = (seconds: number) =>
  Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
const icons: Record<string, string> = {
  Intake: "M5 5h14v16H5z M9 3h6v4H9z M8 14l3 3 5-6",
  Documents: "M5 3h9l5 5v13H5z M14 3v6h5 M9 13h6 M9 17h5",
  Conversations: "M3 4h18v13H9l-6 4z M7 9h10 M7 13h6",
  Quality: "M12 2l9 4v6q-1 6-9 10-8-4-9-10V6z M8 12l3 3 5-6",
  "Phone Numbers": "M4 4H20V20H4Z M8 8H16 M8 12H16 M8 16H13",
  Campaigns: "M3 10L19 4V18L3 14Z M6 15L8 21H12L10 16 M21 9V13",
  Routing: "M12 3v6M5 16V9h14v7M2 16h6v5H2z M16 16h6v5h-6z",
  Automations: "M14 2L4 14h7l-1 8 10-12h-7z",
  Billing: "M3 5h18v14H3z M3 10h18 M7 15h3",
  Overview: "M3 3h7v8H3z M14 3h7v5h-7z M3 15h7v6H3z M14 12h7v9h-7z",
  Contacts:
    "M15 21v-2a5 5 0 00-5-5H7a5 5 0 00-5 5v2 M12 7a4 4 0 11-8 0 4 4 0 018 0 M16 4a4 4 0 010 7 M18 15q4 0 4 6",
  Pipeline: "M4 4v16h16 M9 8v7 M14 5v10 M19 10v5",
  Calls:
    "M4 3h4l2 5-3 2q2 5 7 7l2-3 5 2v4q0 2-4 1Q5 18 3 7q-1-4 1-4Z M15 3q6 1 6 6 M15 7q2 0 2 2",
  Schedule: "M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 14h2 M14 14h2 M8 17h2",
  Team: "M3 21v-3q0-4 4-4h5q4 0 4 4v3 M13 7a4 4 0 11-8 0 4 4 0 018 0 M19 6v6 M16 9h6",
  Insights: "M3 17l6-6 4 3 8-10 M15 4h6v6 M3 21h18",
  Settings:
    "M3 6h5m5 0h8M3 12h10m5 0h3M3 18h5m5 0h8 M13 6a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0 M18 12a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0 M13 18a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0",
  Usage: "M3 5h18v14H3z M3 10h18 M6 15h4",
  Accounts: "M3 21h18 M5 21V4h10v17 M15 9h5v12 M8 8h3 M8 12h3 M8 16h3",
  Audit: "M4 5h16v16H4z M9 3h6v4H9z M8 12h8 M8 16h6",
  Search: "M17 10a7 7 0 11-14 0 7 7 0 0114 0 M15 15l6 6",
  Queue: "M3 4h18v16H3z M3 13h5l2 3h4l2-3h5",
};
export function Icon({ name }: { name: string }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={icons[name] || icons.Overview} />
    </svg>
  );
}
export function Shell({
  children,
  embedded,
  counts = {},
  nav = [],
  page = "",
  go,
  title = "",
  user = "",
  role = "",
  bottom,
  top,
}: {
  children: ReactNode;
  counts?: Record<string, number>;
  embedded?: boolean;
  nav?: string[];
  page?: string;
  go?: (s: string) => void;
  title?: string;
  user?: string;
  role?: string;
  bottom?: ReactNode;
  top?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const labels: Record<string, string> = {
    Overview: "Dashboard",
    Schedule: "Tasks & calendar",
    Calls: "Phone & call log",
    Contacts: "Contacts & CRM",
    Insights: "Reports",
    Quality: "Quality assurance",
    Routing: "Routing",
    Queue: "Work queue",
  };
  function visit(n: string) {
    setExpanded(false);
    go?.(n);
    window.scrollTo(0, 0);
  }
  if (embedded)
    return (
      <div className="center-app cc-in-loop">
        {top}
        <div className="spread cc-subnav">
          <div className="tabs">
            {nav.map((n) => (
              <button
                type="button"
                key={n}
                aria-pressed={page === n}
                className={page === n ? "on" : ""}
                onClick={() => go?.(n)}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="row">{bottom}</div>
        </div>
        {children}
      </div>
    );
  return (
    <div className="center-app cc-portal">
      <aside className={expanded ? "expanded" : ""}>
        <button
          className="brand"
          onClick={() => visit("Overview")}
          aria-label="Contact Center dashboard"
        >
          <EmgLoopWordmark height={24} tone="onDark" />
          <span>Contact Center</span>
        </button>
        <button
          className="cc-menu"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Close ×" : "☰ Menu"}
        </button>
        <div className="company">
          <b>{title}</b>
          <span>{role}</span>
        </div>
        <nav aria-label="Contact Center">
          {nav.map((n) => (
            <div key={n}>
              {n === "Overview" || n === "Insights" || n === "Team" ? (
                <small>
                  {n === "Overview"
                    ? "Workspace"
                    : n === "Insights"
                      ? "Performance"
                      : "Management"}
                </small>
              ) : null}
              <button
                aria-current={page === n ? "page" : undefined}
                className={page === n ? "selected" : ""}
                onClick={() => visit(n)}
              >
                <Icon name={n} />
                {labels[n] || n}
                {!!counts[n] && <span>{counts[n]}</span>}
              </button>
            </div>
          ))}
        </nav>
        <div className="foot">
          <div className="row">
            <i>{initials(user)}</i>
            <b>{user}</b>
          </div>
          {bottom}
        </div>
      </aside>
      <main>
        {top}
        {children}
      </main>
    </div>
  );
}
export function Heading({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <header>
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="row">{children}</div>
    </header>
  );
}
export function Stats({ items }: { items: [string, ReactNode, string][] }) {
  return (
    <div className="stats">
      {items.map(([k, v, h]) => (
        <div key={k}>
          <span>{k}</span>
          <strong>{v}</strong>
          <small>{h}</small>
        </div>
      ))}
    </div>
  );
}
export function Field({
  name,
  label,
  type = "text",
  value = "",
  required,
  options,
  placeholder,
}: {
  name: string;
  label: string;
  type?: string;
  value?: string | number;
  required?: boolean;
  options?: readonly string[];
  placeholder?: string;
}) {
  const attrs = { name, required, defaultValue: value };
  return (
    <label>
      {label}
      {options ? (
        <select {...attrs}>
          {options.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      ) : type === "area" ? (
        <textarea {...attrs} placeholder={placeholder} />
      ) : (
        <input
          {...attrs}
          placeholder={placeholder}
          type={type}
          min={type === "number" ? 0 : undefined}
          step={type === "number" ? "any" : undefined}
        />
      )}
    </label>
  );
}
export function Dialog({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const x = ref.current!;
    x.showModal();
    return () => x.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={close}>
      <div className="spread">
        <h2>{title}</h2>
        <button type="button" aria-label="Close" onClick={close}>
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Invite({ code, close }: { code: string; close: () => void }) {
  const [copied, set] = useState(false);
  const url =
    (location.hostname === "app.emgloop.com"
      ? "https://contact.emgloop.com"
      : location.origin) +
    "/contact-center#activate=" +
    encodeURIComponent(code);
  return (
    <Dialog title="Activation link ready" close={close}>
      <p>
        Share privately with the invited person only. This single-use link
        expires after 48 hours. No email has been sent.
      </p>
      <textarea value={url} readOnly onFocus={(e) => e.target.select()} />
      <button
        className="primary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            set(true);
          } catch {
            set(false);
          }
        }}
      >
        {copied ? "Copied" : "Copy private link"}
      </button>
    </Dialog>
  );
}
export function Team({
  members,
  send,
  me = "",
  seats,
}: {
  members: Member[];
  send?: (p: Input) => void;
  me?: string;
  seats: number;
}) {
  const n = members.filter((m) => m.active).length;
  return (
    <section>
      <h2>
        Team access · {n} / {seats}
      </h2>
      {members.map((m) => (
        <div className="line" key={m.id}>
          <i>{initials(m.name)}</i>
          <div className="grow">
            <b>{m.name}</b>
            <small>
              {m.role} {m.email}{" "}
              {m.enrolled !== undefined
                ? m.enrolled
                  ? " · Phone enrolled"
                  : " · No phone slot"
                : ""}
            </small>
          </div>
          <span className="pill">
            {!m.active ? "Disabled" : !m.joined ? "Invited" : m.presence}
          </span>
          {send && m.id !== me && (
            <>
              <button
                onClick={() =>
                  confirm("Reset access and invalidate previous sessions?") &&
                  send({ op: "reset", member: m.id })
                }
              >
                {m.active ? "Reset access" : "Reactivate"}
              </button>
              {m.active && (
                <button
                  onClick={() =>
                    confirm(
                      "Disable access, end sessions and return records to the queue?",
                    ) && send({ op: "disable", member: m.id })
                  }
                >
                  Disable
                </button>
              )}
            </>
          )}
        </div>
      ))}
      {send && n < seats && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send({ ...form(e.currentTarget), op: "invite" });
          }}
        >
          <h3>Invite a teammate</h3>
          <div className="fields">
            <Field name="name" label="Name" required />
            <Field name="email" type="email" label="Email" required />
            <Field
              name="role"
              label="Access"
              options={["Agent", "Manager", "Observer"]}
            />
          </div>
          <p>
            Managers control team access and company settings. Agents see
            assigned and unassigned contacts. Observers have read-only access to
            all contacts.
          </p>
          <button className="primary">Create activation link</button>
        </form>
      )}
    </section>
  );
}
