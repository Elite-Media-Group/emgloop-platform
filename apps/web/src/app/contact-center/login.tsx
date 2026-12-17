"use client";
import { useEffect, useState } from "react";
import { signIn } from "./actions";
import { form } from "./ui";
import { EmgLoopWordmark } from "../crm/_brand/Logos";
export default function Login() {
  const [code, C] = useState(""),
    [firm, F] = useState(""),
    [message, M] = useState(""),
    [busy, B] = useState(false);
  useEffect(() => {
    const h = new URLSearchParams(location.hash.slice(1));
    C(h.get("activate") || "");
    F(h.get("workspace") || localStorage.getItem("loop.company") || "");
    if (location.hash) history.replaceState(null, "", location.pathname);
  }, []);
  return (
    <div className="crm crm--standalone">
      <div className="loop-auth">
        <aside className="loop-auth__brand">
          <div className="loop-auth__brand-top">
            <EmgLoopWordmark height={30} />
          </div>
          <div className="loop-auth__brand-body">
            <h2 className="loop-auth__headline">Contact Center</h2>
            <p className="loop-auth__lede">
              Manage calls, intake and follow-ups with your team in EMG Loop.
            </p>
          </div>
        </aside>
        <main className="loop-auth__panel">
          <div className="loop-auth__panel-inner">
            <div className="loop-auth__mobile-brand">
              <EmgLoopWordmark height={26} />
            </div>
            <section className="loop-auth__card">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  B(true);
                  try {
                    const r = await signIn({ ...form(e.currentTarget), code });
                    if (r.error) M(r.error);
                    else {
                      try {
                        localStorage.setItem("loop.company", firm);
                      } catch {}
                      location.replace("/contact-center");
                    }
                  } catch {
                    M("Could not sign in. Try again.");
                  } finally {
                    B(false);
                  }
                }}
              >
                <h1 className="loop-auth__title">
                  {code ? "Activate your account" : "Client sign in"}
                </h1>
                <p className="loop-auth__sub">
                  {code
                    ? "Use the email your manager invited and create your password."
                    : "Sign in to manage your intake and follow-ups."}
                </p>
                {!code && (
                  <label className="crm-field">
                    <span>Workspace ID</span>
                    <input
                      className="crm-input"
                      value={firm}
                      required
                      onChange={(e) => F(e.target.value)}
                      name="workspace"
                    />
                  </label>
                )}
                <label className="crm-field">
                  <span>Work email</span>
                  <input
                    className="crm-input"
                    type="email"
                    name="email"
                    autoComplete="email"
                    required
                  />
                </label>
                <label className="crm-field">
                  <span>
                    {code ? "New password · 12+ characters" : "Password"}
                  </span>
                  <input
                    className="crm-input"
                    type="password"
                    name="password"
                    autoComplete={code ? "new-password" : "current-password"}
                    required
                    minLength={12}
                  />
                </label>
                {message && <p role="alert">{message}</p>}
                <button className="crm-btn-primary" disabled={busy}>
                  {busy
                    ? "Checking…"
                    : code
                      ? "Activate and enter"
                      : "Sign in →"}
                </button>
                <p className="loop-auth__sub">
                  Need access? Ask your workspace manager for a new activation
                  link.
                </p>
              </form>
              <div className="loop-auth__links">
                <a href="/app/admin/contact-center">EMG staff sign in →</a>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
