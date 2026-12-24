"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Notice } from "@/components/notice";
import type { SignedIn } from "@/components/session";
import { SignedInOnly } from "@/components/signed_in_only";
import {
  ApiError,
  changeFriends,
  getFriends,
  setCollectionPrivate,
  type FriendChange,
  type FriendLists,
  type Person,
} from "@/lib/api";
import { longDay } from "@/lib/format";

export default function FriendsRoute() {
  // Keyed by player, so nothing of one account is ever left on screen for the next.
  return <SignedInOnly>{(session) => <Friends key={session.userId} session={session} />}</SignedInOnly>;
}

const said = (e: unknown) => (e instanceof ApiError ? e.message : "That did not work. Try again.");
const has = (people: Person[], name: string) =>
  people.find((p) => p.username.toLowerCase() === name.toLowerCase())?.username;

function Friends({ session }: { session: SignedIn }) {
  const [lists, setLists] = useState<FriendLists | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const { onFriendRequests } = session;

  useEffect(() => {
    const leaving = new AbortController();
    getFriends(leaving.signal).then(
      (found) => {
        setLists(found);
        onFriendRequests(found.received.length);
      },
      (e) => !leaving.signal.aborted && setNotice({ tone: "error", text: said(e) }),
    );
    return () => leaving.abort();
  }, [onFriendRequests]);

  /** Every change answers with the new lists. */
  async function change(send: () => Promise<FriendLists>, done?: (now: FriendLists) => string) {
    if (busy) return false;
    setBusy(true);
    setNotice(null);
    try {
      const now = await send();
      setLists(now);
      onFriendRequests(now.received.length);
      if (done) setNotice({ tone: "info", text: done(now) });
      return true;
    } catch (e) {
      setNotice({ tone: "error", text: said(e) });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function ask(event: FormEvent) {
    event.preventDefault();
    const sent = await change(() => changeFriends("request", name), (now) => {
      const friend = has(now.friends, name);
      return friend
        ? `You and ${friend} are friends.`
        : `Request sent to ${has(now.sent, name) ?? name}. It shows on their Friends page.`;
    });
    if (sent) setName("");
  }

  const act = (label: string, what: FriendChange, sure?: string) => ({ label, what, sure });
  const block = act(
    "Block",
    "block",
    "Their requests will not reach you any more, and you will not be friends. They are not told.",
  );
  const list = (title: string, people: FriendLists["friends"], when: string, actions: Action[]) =>
    people.length > 0 && (
      <Section title={title} count={people.length}>
        <ul className="mt-2 divide-y divide-line border-y border-line">
          {people.map((p) => (
            <Row
              key={p.username}
              name={p.username}
              note={`${when} ${longDay(p.since)}${p.private ? ". Their collection is private." : ""}`}
              actions={actions}
              busy={busy}
              open={people === lists?.friends && !p.private}
              onAct={(what) => change(() => changeFriends(what, p.username))}
            />
          ))}
        </ul>
      </Section>
    );

  return (
    <div className="max-w-2xl space-y-12">
      <section>
        <h1 className="title">Friends</h1>
        <p className="mt-3 text-muted">
          Ask a player by their exact username.
          {session.username && (
            <>
              {" "}
              Yours is <span className="break-all text-ink">{session.username}</span>.
            </>
          )}
        </p>
        <p className="mt-2 text-muted">
          Friends can see each other&apos;s cards and what they are worth today, never what was paid.
        </p>
        <form onSubmit={ask} className="mt-6 flex max-w-md items-end gap-3">
          <label className="block min-w-0 flex-1 space-y-1.5 text-sm">
            <span>Username</span>
            <input
              className="field"
              name="friend"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              pattern="[A-Za-z0-9_]{3,20}"
              maxLength={20}
              title="3 to 20 letters, numbers or underscores"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button className="button button_primary shrink-0" disabled={busy}>
            Send request
          </button>
        </form>
        {notice && (
          <div className="mt-4 max-w-md">
            <Notice tone={notice.tone}>{notice.text}</Notice>
          </div>
        )}
        {lists?.collection_private !== undefined && (
          <div className="mt-8 max-w-md border-t border-line pt-6">
            <label className="flex cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-brass"
                aria-describedby="private_note"
                checked={lists.collection_private}
                onChange={(e) => {
                  const closed = e.target.checked;
                  void change(() => setCollectionPrivate(closed));
                }}
              />
              Keep my collection private
            </label>
            <p id="private_note" className="mt-1 pl-7 text-sm text-muted">
              {lists.collection_private
                ? "Your friends see that it is private, and none of your cards. You can still see theirs."
                : "Now, every friend can see your cards."}
            </p>
          </div>
        )}
      </section>
      {lists ? (
        <>
          {list("Requests for you", lists.received, "Asked", [
            act("Accept", "accept"),
            act("Decline", "remove"),
            block,
          ])}
          {list("Your friends", lists.friends, "Friends since", [
            act("Remove", "remove", "You will not be friends any more. They are not told."),
            block,
          ])}
          {lists.friends.length === 0 && (
            <Section title="Your friends">
              <p className="mt-2 text-muted">Nobody yet.</p>
            </Section>
          )}
          {list("Waiting for an answer", lists.sent, "Asked", [act("Cancel", "remove")])}
          {list("Blocked", lists.blocked, "Blocked", [act("Unblock", "unblock")])}
        </>
      ) : (
        !notice && <p className="text-muted">Loading your friends...</p>
      )}
    </div>
  );
}

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="text-xl font-semibold">
        {title}
        {count !== undefined && <span className="ml-2 text-base text-muted">{count}</span>}
      </h2>
      {children}
    </section>
  );
}

type Action = { label: string; what: FriendChange; sure?: string };

function Row({
  name,
  note,
  actions,
  busy,
  open,
  onAct,
}: {
  name: string;
  note: string;
  actions: Action[];
  busy: boolean;
  /** Whether their collection can be opened: only a friend's can, unless it is private. */
  open: boolean;
  onAct: (what: FriendChange) => Promise<boolean>;
}) {
  const [asking, setAsking] = useState<Action | null>(null); // "are you sure?"
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-3 py-3.5">
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-semibold break-all">{name}</p>
        <p className="text-sm text-muted">{asking ? asking.sure : note}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {asking ? (
          <>
            <button
              className="button button_danger"
              autoFocus
              disabled={busy}
              onClick={async () => (await onAct(asking.what)) || setAsking(null)}
            >
              {asking.label} {name}
            </button>
            <button className="button" onClick={() => setAsking(null)}>
              Keep
            </button>
          </>
        ) : (
          <>
            {open && (
              <Link
                href={`/friends/collection/?player=${encodeURIComponent(name)}`}
                className="button button_primary"
                aria-label={`See the collection of ${name}`}
              >
                See cards
              </Link>
            )}
            {actions.map((action) => (
              <button
                key={action.label}
                className={action.what === "accept" ? "button button_primary" : "button"}
                aria-label={`${action.label} ${name}`}
                disabled={busy}
                onClick={() => (action.sure ? setAsking(action) : onAct(action.what))}
              >
                {action.label}
              </button>
            ))}
          </>
        )}
      </div>
    </li>
  );
}
