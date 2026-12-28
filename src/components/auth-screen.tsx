"use client";

import Image from "next/image";
import { FormEvent, useEffect, useState } from "react";
import { authClient, type SessionUser } from "@/lib/auth-client";

export function AuthScreen({ onAuthenticated }: { onAuthenticated: (user: SessionUser) => void }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    fetch("/api/config")
      .then((response) => response.json())
      .then((config) => setGoogleEnabled(Boolean(config.googleEnabled)))
      .catch(() => setGoogleEnabled(false));
  }, []);

  async function finishSignIn() {
    const result = await authClient.getSession();
    if (result.data?.user) {
      onAuthenticated(result.data.user as SessionUser);
      return true;
    }
    return false;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") || "").trim();
    const password = String(form.get("password") || "");
    const name = String(form.get("name") || "").trim();
    try {
      if (mode === "signup") {
        if (name.length < 2) throw new Error("Please enter your name.");
        if (password.length < 8) throw new Error("Password must be at least 8 characters.");
        const result = await authClient.signUp.email({ email, password, name });
        if (result.error) throw new Error(result.error.message || "Could not create your account.");
        if (!(await finishSignIn())) {
          setMessage("Account created. You can now sign in.");
          setMode("signin");
        }
      } else {
        const result = await authClient.signIn.email({ email, password });
        if (result.error) throw new Error(result.error.message || "Invalid email or password.");
        if (!(await finishSignIn())) throw new Error("Signed in, but the session could not be loaded. Please retry.");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function googleSignIn() {
    setError("");
    setBusy(true);
    try {
      const result = await authClient.signIn.social({ provider: "google", callbackURL: "/" });
      if (result.error) throw new Error(result.error.message || "Google sign-in is not configured yet.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Google sign-in could not be started.");
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="auth-title">
        <Image src="/hisably-logo.png" alt="Hisably logo" width={96} height={96} className="auth-logo" unoptimized />
        <h1 id="auth-title">Welcome to Hisably</h1>
        <p className="subtitle">Your money, your control. Sign in to sync your records securely, or use them offline after your first visit.</p>
        <div className="auth-tabs" role="tablist" aria-label="Account access">
          <button type="button" className={mode === "signin" ? "active" : ""} onClick={() => { setMode("signin"); setError(""); setMessage(""); }}>Sign in</button>
          <button type="button" className={mode === "signup" ? "active" : ""} onClick={() => { setMode("signup"); setError(""); setMessage(""); }}>Create account</button>
        </div>
        <form onSubmit={submit}>
          {mode === "signup" && (
            <div className="field">
              <label htmlFor="name">Your name</label>
              <input id="name" name="name" autoComplete="name" placeholder="How should we call you?" required />
            </div>
          )}
          <div className="field">
            <label htmlFor="email">Email address</label>
            <input id="email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input id="password" name="password" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} placeholder={mode === "signup" ? "At least 8 characters" : "Your password"} minLength={8} required />
          </div>
          {error && <div className="auth-error" role="alert">{error}</div>}
          {message && <div className="auth-success" role="status">{message}</div>}
          <button className="primary full" type="submit" disabled={busy}>{busy ? "Please wait…" : mode === "signin" ? "Sign in securely" : "Create my account"}</button>
        </form>
        <div className="divider">or continue with</div>
        <button className="google-btn" type="button" onClick={googleSignIn} disabled={busy || googleEnabled === false} title={googleEnabled === false ? "Add Google OAuth credentials to enable this option" : "Continue with Google"}>
          <span className="google-icon">G</span> Google
        </button>
        {googleEnabled === false && <p className="auth-foot">Google sign-in is available after the site administrator adds Google OAuth credentials.</p>}
        <p className="auth-foot">Passwords are handled by Better Auth. Hisably never stores your password or Turso database token in the browser.</p>
      </section>
    </main>
  );
}
