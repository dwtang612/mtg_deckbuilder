"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ChangeUsername, ChooseUsername } from "@/components/choose_username";
import { Notice } from "@/components/notice";
import type { SignedIn } from "@/components/session";
import { SignedInOnly } from "@/components/signed_in_only";
import { ApiError, deleteAccount } from "@/lib/api";
import { authMessage, MIN_PASSWORD } from "@/lib/auth_message";
import { isLeaked, LEAKED } from "@/lib/leaked_password";
import { forgetKey } from "@/lib/provider_key";
import { supabase } from "@/lib/supabase";

export default function AccountPage() {
  return <SignedInOnly anyone>{(session) => <Account session={session} />}</SignedInOnly>;
}

function Account({ session }: { session: SignedIn }) {
  const router = useRouter();

  async function signOut() {
    forgetKey(); // the next person at this computer must not spend this player's money
    await supabase?.auth.signOut({ scope: "local" });
    // Signing out can take a while; a player who has moved on by then stays where they are.
    if (window.location.pathname === "/account/") router.replace("/");
  }

  return (
    <div className="max-w-md space-y-12">
      <section>
        <h1 className="title break-all">{session.username ?? "Account"}</h1>
        <p className="mt-3 text-muted">
          You sign in with <span className="break-all text-ink">{session.email}</span>. Only you
          can see this address.
        </p>
        <button className="button mt-5" onClick={signOut}>
          Sign out
        </button>
      </section>
      {session.username === null && <ChooseUsername session={session} nested />}
      {session.username && <ChangeUsername session={session} />}
      <ChangePassword />
      <DeleteAccount onDeleted={signOut} />
    </div>
  );
}

function ChangePassword() {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "error" | "info"; text: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    if (await isLeaked(password)) {
      setNotice({ tone: "error", text: LEAKED });
      setBusy(false);
      return;
    }
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    setNotice(
      error
        ? { tone: "error", text: authMessage(error) }
        : { tone: "info", text: "Your password is changed." },
    );
    if (!error) setPassword("");
  }

  return (
    <section>
      <h2 className="text-xl font-semibold">Set a new password</h2>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <label className="block space-y-1.5 text-sm">
          <span>New password</span>
          <input
            className="field"
            type="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <span className="block text-muted">At least {MIN_PASSWORD} characters. Your browser checks it against known data leaks at Have I
            Been Pwned without sending it.</span>
        </label>
        {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
        <button className="button" disabled={busy}>
          {busy ? "Changing..." : "Change password"}
        </button>
      </form>
    </section>
  );
}

function DeleteAccount({ onDeleted }: { onDeleted: () => Promise<void> }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || typed.trim().toLowerCase() !== "delete") return;
    setBusy(true);
    setError(null);
    try {
      await deleteAccount();
      await onDeleted();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Your account could not be deleted.");
      setBusy(false);
    }
  }

  return (
    <section>
      <h2 className="text-xl font-semibold">Delete your account</h2>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        This removes your sign-in, your username, your friends and trades, your whole collection and the record of its value for good.
        Our backup copies are gone 30 days later. Export your collection first if you want to keep
        a copy.
      </p>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <label className="block space-y-1.5 text-sm">
          <span>Type &quot;delete&quot; to confirm</span>
          <input
            className="field"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <button
          className="button button_danger"
          disabled={busy || typed.trim().toLowerCase() !== "delete"}
        >
          {busy ? "Deleting..." : "Delete my account"}
        </button>
      </form>
    </section>
  );
}
