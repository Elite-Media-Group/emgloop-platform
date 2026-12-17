"use client";
import { useEffect, useState } from "react";
import { signIn } from "./actions";
import { form } from "./ui";
import { EmgLoopWordmark } from "../crm/_brand/Logos";
import "./signin.css";
export default function Login({ agent = false }: { agent?: boolean }) {
  const [code, C] = useState(""),
    [choices, setChoices] = useState<{ key: string; label: string }[]>([]),
    [message, M] = useState(""),
    [busy, B] = useState(false);
  useEffect(() => {
    const h = new URLSearchParams(location.hash.slice(1));
    C(h.get("activate") || "");
    try {
      localStorage.removeItem("loop.company");
    } catch {}
    if (location.hash) history.replaceState(null, "", location.pathname);
  }, []);
  return (
    <main className="cc-entry">
      <div className="cc-entry-card">
        <div className="cc-identity">
          <EmgLoopWordmark height={30} tone="onDark" />
          <div>
            <h2>Contact Center</h2>
            <p>
              {agent
                ? "Answer calls, complete intake and manage your follow-ups."
                : "Manage your team, campaigns and customer relationships."}
            </p>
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
          onChange={(e) => {
            if (
              e.target instanceof HTMLInputElement &&
              e.target.type !== "checkbox"
            ) {
              setChoices([]);
              M("");
            }
          }}
          onSubmit={async (e) => {
            e.preventDefault();
            B(true);
            try {
              const r = await signIn({ ...form(e.currentTarget), code });
              if (r.error) {
                M(r.error);
                setChoices([]);
              } else if ("choices" in r && r.choices) {
                M("");
                setChoices(r.choices);
              } else location.replace("/contact-center");
            } catch {
              M("Could not sign in. Try again.");
            } finally {
              B(false);
            }
          }}
        >
          <h1>
            {code
              ? "Activate your account"
              : agent
                ? "Agent sign-in"
                : "Client sign-in"}
          </h1>
          <p>
            {code
              ? "Use the email your manager invited and create your password."
              : "Enter your work email and password."}
          </p>
          <label>
            <span>Work email</span>
            <input type="email" name="email" autoComplete="username" required />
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
          {!code && (
            <div className="cc-options">
              <label>
                <input name="remember" type="checkbox" value="yes" />
                Remember me for 7 days
              </label>
              <details>
                <summary>Forgot password?</summary>
                <p>
                  Ask your workspace manager or EMG support to reset access for
                  your work email. Open the private link they send you within 48
                  hours to set a new password.
                </p>
              </details>
            </div>
          )}
          {choices.length > 0 && (
            <label>
              Choose your workspace
              <select name="choice" defaultValue="" required autoFocus>
                <option value="" disabled>
                  Select a company
                </option>
                {choices.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {message && <p role="alert">{message}</p>}
          <button disabled={busy}>
            {busy
              ? "Checking…"
              : code
                ? "Activate and enter"
                : choices.length
                  ? "Open workspace →"
                  : "Sign in →"}
          </button>
          <p>Need access? Ask your workspace manager for an activation link.</p>
        </form>
      </div>
    </main>
  );
}
