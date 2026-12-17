"use client";
import { useEffect, useState } from "react";
import { signIn } from "./actions";
import { form } from "./ui";
import { EmgLoopWordmark } from "../crm/_brand/Logos";
import "./signin.css";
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
    <main className="cc-entry">
      <div className="cc-entry-card">
        <div className="cc-identity">
          <EmgLoopWordmark height={30} tone="onDark" />
          <div>
            <h2>Contact Center</h2>
            <p>Manage calls, intake and follow-ups with your team.</p>
          </div>
          <svg viewBox="0 0 460 180" aria-hidden="true" focusable="false">
            {Array.from({ length: 24 }, (_, i) => (
              <path
                key={i}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
                opacity={0.28 + i * 0.022}
                d={`M-5 ${96 - i * 2} C95 ${-105 + i * 9} 136 ${293 - i * 9} 231 90 S380 ${110 + i * 7} 470 ${28 + i * 4}`}
              />
            ))}
          </svg>
        </div>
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
          <h1>{code ? "Activate your account" : "Client sign-in"}</h1>
          <p>
            {code
              ? "Use the email your manager invited and create your password."
              : "Enter your workspace details to continue."}
          </p>
          {!code && (
            <label>
              <span>Workspace ID</span>
              <input
                value={firm}
                required
                onChange={(e) => F(e.target.value)}
                name="workspace"
              />
            </label>
          )}
          <label>
            <span>Work email</span>
            <input type="email" name="email" autoComplete="email" required />
          </label>
          <label>
            <span>{code ? "New password · 12+ characters" : "Password"}</span>
            <input
              type="password"
              name="password"
              autoComplete={code ? "new-password" : "current-password"}
              required
              minLength={12}
            />
          </label>
          {message && <p role="alert">{message}</p>}
          <button disabled={busy}>
            {busy ? "Checking…" : code ? "Activate and enter" : "Sign in →"}
          </button>
          <p>Need access? Ask your workspace manager for an activation link.</p>
        </form>
      </div>
    </main>
  );
}
