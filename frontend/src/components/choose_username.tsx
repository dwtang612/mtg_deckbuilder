"use client";

import { useState, type FormEvent } from "react";
import { ApiError, setUsername } from "@/lib/api";
import { longDay } from "@/lib/format";
import { Notice } from "./notice";
import type { SignedIn } from "./session";

/** The last step of a new account, and asked once of players from before there were usernames. */
export function ChooseUsername({ session, nested }: { session: SignedIn; nested?: boolean }) {
  const Heading = nested ? "h2" : "h1";
  return (
    <section className="max-w-sm">
      <Heading className={nested ? "text-xl font-semibold" : "title"}>Choose a username</Heading>
      <p className="mt-3 text-muted">
        This is the name other players will see. They never see your email address. You can change
        it later, at most once a year.
      </p>
      <UsernameForm session={session} label="Username" submit="Save username" />
    </section>
  );
}

export function ChangeUsername({ session }: { session: SignedIn }) {
  const [changed, setChanged] = useState(false);
  const locked = session.usernameLockedUntil;
  return (
    <section>
      <h2 className="text-xl font-semibold">Change your username</h2>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        {locked
          ? `You can change it again on ${longDay(locked)}.`
          : "You can do this once a year."}{" "}
        Nobody else can take your old name until you change it again.
      </p>
      {changed && (
        <div className="mt-4">
          <Notice tone="info">Your username is changed.</Notice>
        </div>
      )}
      {!locked && (
        <UsernameForm
          session={session}
          label="New username"
          submit="Change username"
          onSaved={() => setChanged(true)}
        />
      )}
    </section>
  );
}

function UsernameForm({
  session,
  label,
  submit,
  onSaved,
}: {
  session: SignedIn;
  label: string;
  submit: string;
  onSaved?: () => void;
}) {
  const [username, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const same = username === session.username;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || same) return;
    setBusy(true);
    setError(null);
    try {
      session.onUsername(await setUsername(username));
      onSaved?.();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Your username could not be saved.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={save} className="mt-4 space-y-4">
      <label className="block space-y-1.5 text-sm">
        <span>{label}</span>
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
          onChange={(e) => setTyped(e.target.value)}
        />
        <span className="block text-muted">3 to 20 letters, numbers or underscores.</span>
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <button
        className={session.username ? "button" : "button button_primary"}
        disabled={busy || same}
      >
        {busy ? "One moment..." : submit}
      </button>
    </form>
  );
}
