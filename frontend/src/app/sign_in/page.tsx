"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CheckFailed, useHumanCheck } from "@/components/human_check";
import { Notice } from "@/components/notice";
import { useSession } from "@/components/session";
import { authMessage, checkMessage, MIN_PASSWORD } from "@/lib/auth_message";
import { ACCOUNTS, siteUrl, TURNSTILE_KEY } from "@/lib/config";
import { fade } from "@/lib/fade";
import { isLeaked, LEAKED } from "@/lib/leaked_password";
import { returnPath } from "@/lib/return_path";
import { supabase } from "@/lib/supabase";

type Mode = "sign_in" | "create" | "forgot";
const COPY: Record<Mode, { title: string; submit: string }> = {
  sign_in: { title: "Sign in", submit: "Sign in" },
  create: { title: "Create an account", submit: "Create account" },
  forgot: { title: "Reset your password", submit: "Send reset link" },
};

export default function SignInPage() {
  const session = useSession();
  const router = useRouter();
  const { box, pass, renew } = useHumanCheck();
  const [mode, setMode] = useState<Mode>("sign_in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  // The form is on the page before our script runs. Sent then, the browser itself would send it, with
  // the password in the address: so its button waits, which holds back the Enter key too. What was
  // typed or filled in meanwhile is taken over.
  const [ready, setReady] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const typed = new FormData(form.current ?? undefined);
    setEmail(String(typed.get("email") ?? ""));
    setPassword(String(typed.get("password") ?? ""));
    setReady(true);
  }, []);
  const [notice, setNotice] = useState<{ tone: "error" | "info"; text: string } | null>(null);

  useEffect(() => {
    if (session.status === "signed_in") router.replace(returnPath(window.location.search));
  }, [session.status, router]);

  function change(next: Mode) {
    fade(() => {
      setMode(next);
      setPassword("");
      setNotice(null);
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    setNotice(null);
    const address = email.trim();
    try {
      if (mode === "create" && (await isLeaked(password))) {
        setNotice({ tone: "error", text: LEAKED });
        return;
      }
      const captchaToken = await pass(); // Supabase refuses all three without it
      if (mode === "sign_in") {
        const { error } = await supabase.auth.signInWithPassword({
          email: address,
          password,
          options: { captchaToken },
        });
        if (error) setNotice({ tone: "error", text: authMessage(error) });
      } else if (mode === "create") {
        const { data, error } = await supabase.auth.signUp({
          email: address,
          password,
          options: { emailRedirectTo: siteUrl("/"), captchaToken },
        });
        if (error) setNotice({ tone: "error", text: authMessage(error) });
        else if (!data.session)
          setNotice({
            tone: "info",
            text: "Check your email and open the link we sent. If you already have an account, sign in instead.",
          });
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(address, {
          redirectTo: siteUrl("/account/"),
          captchaToken,
        });
        if (error) setNotice({ tone: "error", text: authMessage(error) });
        else
          setNotice({
            tone: "info",
            text: "If that email has an account, a reset link is on its way.",
          });
      }
      renew();
    } catch (e) {
      if (!(e instanceof CheckFailed)) throw e;
      setNotice({ tone: "error", text: checkMessage(e.code) });
    } finally {
      setBusy(false);
    }
  }

  if (session.status === "unavailable")
    return <Notice tone="error">Sign-in is not set up on this copy of the site.</Notice>;

  return (
    <div className="mx-auto max-w-sm">
      <h1 className="title">{COPY[mode].title}</h1>
      <form ref={form} onSubmit={submit} className="mt-8 space-y-5">
        <label className="block space-y-1.5 text-sm">
          <span>Email</span>
          <input
            className="field"
            type="email"
            name="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          {mode === "create" && (
            <span className="block text-muted">
              For signing in. Other players never see it: they see the username you choose next.
            </span>
          )}
        </label>
        {mode !== "forgot" && (
          <label className="block space-y-1.5 text-sm">
            <span>Password</span>
            <input
              className="field"
              type="password"
              name="password"
              autoComplete={mode === "create" ? "new-password" : "current-password"}
              minLength={mode === "create" ? MIN_PASSWORD : undefined}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {mode === "create" && (
              <span className="block text-muted">At least {MIN_PASSWORD} characters.</span>
            )}
          </label>
        )}
        {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
        {mode === "create" && (
          <p className="text-sm leading-relaxed text-muted">
            We keep your email address, your username, the collection you enter with a daily record of
            what it is worth, your list of friends, requests and blocked players, and the trades you
            offer, are offered or make, which only the two of you can see. Friends you accept
            can see your cards and their prices today, unless you keep your collection private, and never
            what you paid or your email address.
            Supabase runs our sign-in and holds your password, which we never see. Your browser checks it against known data leaks at Have I Been Pwned without sending it.
            Resend delivers our emails about your account. Resend and our hosting companies keep
            logs, including email and IP addresses, for a limited time. You can delete everything
            else at any time on the Account page; our backup copies of it are gone 30 days later.
          </p>
        )}
        {box}
        <button className="button button_primary w-full" disabled={busy || !ready}>
          {busy ? "One moment..." : COPY[mode].submit}
        </button>
      </form>
      <div className="mt-6 flex flex-wrap gap-x-6 gap-y-3 text-sm">
        {mode !== "sign_in" && (
          <button className="link" onClick={() => change("sign_in")}>
            Sign in instead
          </button>
        )}
        {ACCOUNTS && mode !== "create" && (
          <button className="link" onClick={() => change("create")}>
            Create an account
          </button>
        )}
        {mode === "sign_in" && (
          <button className="link" onClick={() => change("forgot")}>
            Forgot your password?
          </button>
        )}
      </div>
      {TURNSTILE_KEY && (
        <p className="mt-8 text-xs leading-relaxed text-muted">
          To keep robots out, Cloudflare checks this form using your IP address and details of your
          browser.{" "}
          <a className="link" href="https://www.cloudflare.com/turnstile-privacy-policy/">
            How Cloudflare uses them
          </a>
        </p>
      )}
      {!ACCOUNTS && (
        <p className="mt-8 border-t border-line pt-5 text-sm leading-relaxed text-muted">
          New accounts are not open yet. Card search and deck checking work without one.
        </p>
      )}
    </div>
  );
}
