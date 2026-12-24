"use client";

import { useState, type FormEvent } from "react";
import { ApiError, chooseUsername } from "@/lib/api";
import { Notice } from "./notice";
import type { SignedIn } from "./session";

/** The last step of a new account, and asked once of players from before there were usernames. */
export function ChooseUsername({ session, nested }: { session: SignedIn; nested?: boolean }) {
  const Heading = nested ? "h2" : "h1";
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      session.setUsername(await chooseUsername(username));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Your username could not be saved.");
      setBusy(false);
    }
  }

  return (
    <section className="max-w-sm">
      <Heading className={nested ? "text-xl font-semibold" : "title"}>
        Choose a username
      </Heading>
      <p className="mt-3 text-muted">
        This is the name other players will see. They never see your email address. It cannot be
        changed later.
      </p>
      <form onSubmit={submit} className="mt-6 space-y-5">
        <label className="block space-y-1.5 text-sm">
          <span>Username</span>
          <input
            className="field"
            name="username"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            pattern="[A-Za-z0-9_]{3,20}"
            maxLength={20}
            title="3 to 20 letters, numbers or underscores"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <span className="block text-muted">3 to 20 letters, numbers or underscores.</span>
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <button className="button button_primary" disabled={busy}>
          {busy ? "One moment..." : "Save username"}
        </button>
      </form>
    </section>
  );
}
