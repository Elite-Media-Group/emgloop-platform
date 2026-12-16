"use client";
import { useEffect, useState } from "react";
import { signIn } from "./actions";
import { Shell, Field, form } from "./ui";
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
    <Shell login>
      <form
        className="cc-login"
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
        <small>CLIENT WORKSPACE</small>
        <h1>{code ? "Activate your account" : "Welcome back"}</h1>
        <p>
          {code
            ? "Use the email your manager invited and create your password."
            : "Sign in to manage your intake and follow-ups."}
        </p>
        {!code && (
          <label>
            Workspace ID
            <input
              value={firm}
              required
              onChange={(e) => F(e.target.value)}
              name="workspace"
            />
          </label>
        )}
        <Field name="email" label="Work email" type="email" required />
        <label>
          {code ? "New password · 12+ characters" : "Password"}
          <input
            type="password"
            name="password"
            autoComplete={code ? "new-password" : "current-password"}
            required
            minLength={12}
          />
        </label>
        {message && <p role="alert">{message}</p>}
        <button className="primary" disabled={busy}>
          {busy ? "Checking…" : code ? "Activate and enter" : "Sign in →"}
        </button>
        <p className="muted">
          Need access? Ask your workspace manager for a new activation link.
        </p>
      </form>
    </Shell>
  );
}
