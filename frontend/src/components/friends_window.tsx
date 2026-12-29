"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  ApiError,
  changeFriends,
  getFriends,
  setCollectionPrivate,
  type FriendChange,
  type FriendLists,
  type Person,
} from "@/lib/api";
import { fade } from "@/lib/fade";
import { longDay } from "@/lib/format";
import { Notice } from "./notice";
import { useSession, type SignedIn } from "./session";

/** Tailwind's `sm`. Below it the window covers the page. */
export const covers = () => !matchMedia("(min-width: 40rem)").matches;
/** The address that opens the window and moves on to the dashboard. */
export const FRIENDS_PATH = "/friends/";

const FriendsContext = createContext<{ open: boolean; setOpen: (open: boolean) => void }>({
  open: false,
  setOpen: () => {},
});
export const useFriendsWindow = () => useContext(FriendsContext);

/** Holds the friends window, which stays open while the player moves around the site. */
export function FriendsProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(path);
  if (seen !== path) {
    setSeen(path);
    // On a phone it would hide the page the player has just asked for.
    if (open && covers() && seen !== FRIENDS_PATH) setOpen(false);
  }
  if (open && session.status === "signed_out") setOpen(false); // not for the next to sign in
  return (
    <FriendsContext value={{ open, setOpen }}>
      {children}
      {open && session.status === "signed_in" && (
        // Keyed by player, so nothing of one account is ever left on screen for the next.
        <FriendsWindow
          key={session.userId}
          session={session}
          path={path}
          onClose={() => fade(() => setOpen(false))}
        />
      )}
    </FriendsContext>
  );
}

const said = (e: unknown) => (e instanceof ApiError ? e.message : "That did not work. Try again.");
const has = (people: Person[], name: string) =>
  people.find((p) => p.username.toLowerCase() === name.toLowerCase())?.username;

const HOME = { x: 0, y: 0 };

/** Lets the player move the window by its title bar, within the browser and below the header. */
function useDragging(ref: RefObject<HTMLDialogElement | null>) {
  const [offset, setOffset] = useState(HOME);
  const grip = useRef<{ x: number; y: number; from: typeof HOME; box: DOMRect } | null>(null);
  useEffect(() => {
    // Back to its corner when the browser changes size, or it could be left out of reach.
    const reset = () => setOffset(HOME);
    window.addEventListener("resize", reset);
    return () => window.removeEventListener("resize", reset);
  }, []);
  const within = (value: number, least: number, most: number) => Math.max(least, Math.min(value, most));
  const drop = () => {
    grip.current = null;
  };
  const bar = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.button !== 0 || covers() || !ref.current || (e.target as Element).closest("button")) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      grip.current = { x: e.clientX, y: e.clientY, from: offset, box: ref.current.getBoundingClientRect() };
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      if (!grip.current) return;
      const { x, y, from, box } = grip.current;
      const page = document.documentElement;
      const header = document.querySelector("header")!.offsetHeight;
      setOffset({
        x: from.x + within(e.clientX - x, -box.left, page.clientWidth - box.right),
        y: from.y + within(e.clientY - y, header - box.top, page.clientHeight - box.bottom),
      });
    },
    onPointerUp: drop,
    onPointerCancel: drop,
  };
  return { offset, bar };
}

/** Docked in the corner, over the page but not in its way: the page behind it still works. */
function FriendsWindow({
  session,
  path,
  onClose,
}: {
  session: SignedIn;
  path: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { offset, bar } = useDragging(ref);
  // As in Dialog: closed while still on the page, so focus goes back to where it was.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.show();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Friends"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      style={{ translate: `${offset.x}px ${offset.y}px` }}
      className="fixed inset-x-0 top-13 bottom-(--bar) z-10 m-0 flex h-auto max-h-none w-full max-w-none flex-col border-line bg-panel p-0 text-ink sm:top-auto sm:right-4 sm:bottom-[calc(var(--bar)+1rem)] sm:left-auto sm:h-[min(38rem,calc(100dvh-9.5rem))] md:h-[min(38rem,calc(100dvh-6.5rem))] sm:w-88 sm:rounded-2xl sm:border sm:shadow-2xl"
    >
      <div
        {...bar}
        className="flex items-center justify-between gap-3 border-b border-line bg-raised py-1.5 pr-2 pl-4 select-none sm:cursor-move sm:touch-none sm:rounded-t-2xl"
      >
        <h2 className="font-semibold">Friends</h2>
        <button
          aria-label="Close friends"
          className="size-9 shrink-0 rounded-md text-2xl leading-none text-muted transition-colors duration-200 hover:text-ink"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      {session.username === null ? (
        <p className="p-4 text-sm text-muted">
          Friends find each other by username. Choose yours on the{" "}
          <Link href="/account/" className="link">
            Account page
          </Link>{" "}
          first.
        </p>
      ) : (
        <Friends session={session} path={path} />
      )}
    </dialog>
  );
}

function Friends({ session, path }: { session: SignedIn; path: string }) {
  const [lists, setLists] = useState<FriendLists | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const changes = useRef(0);
  const { onFriendRequests, tradeOffers } = session;
  const { setOpen } = useFriendsWindow();

  // Asked again on every page the player moves to, since the window can stay open for hours.
  useEffect(() => {
    const leaving = new AbortController();
    const before = changes.current;
    getFriends(leaving.signal).then(
      (found) => {
        if (leaving.signal.aborted || changes.current !== before) return; // older than a change since
        setLists(found);
        onFriendRequests(found.received.length);
      },
      (e) => !leaving.signal.aborted && setNotice({ tone: "error", text: said(e) }),
    );
    return () => leaving.abort();
  }, [onFriendRequests, path]);

  /** Every change answers with the new lists. */
  async function change(send: () => Promise<FriendLists>, done?: (now: FriendLists) => string) {
    if (busy) return false;
    changes.current += 1;
    setBusy(true);
    setNotice(null);
    try {
      const now = await send();
      changes.current += 1;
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
    const sent = await change(
      () => changeFriends("request", name),
      (now) => {
        const friend = has(now.friends, name);
        return friend
          ? `You and ${friend} are friends.`
          : `Request sent to ${has(now.sent, name) ?? name}. They see it under Friends.`;
      },
    );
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
        <ul className="mt-1 divide-y divide-line">
          {people.map((p) => (
            <Row
              key={p.username}
              name={p.username}
              note={p.private ? "Private collection" : `${when} ${longDay(p.since)}`}
              actions={actions}
              busy={busy}
              open={people === lists?.friends && !p.private}
              tucked={people === lists?.friends}
              trades={people === lists?.friends && tradeOffers !== undefined}
              onTrade={() => setOpen(false)}
              onAct={(what) => change(() => changeFriends(what, p.username))}
            />
          ))}
        </ul>
      </Section>
    );

  return (
    <>
      {tradeOffers !== undefined && (
        <Link
          href="/trades/"
          onClick={() => setOpen(false)}
          className="flex min-h-11 items-center justify-between gap-3 border-b border-line px-4 text-sm font-semibold transition-colors duration-200 hover:text-accent"
        >
          Trades
          <span className={`font-normal ${tradeOffers ? "text-accent" : "text-muted"}`}>
            {tradeOffers ? `${tradeOffers} for you to answer` : "See your offers"}
          </span>
        </Link>
      )}
      <div className="space-y-3 border-b border-line p-4">
        <form onSubmit={ask} className="flex items-end gap-2">
          <label className="block min-w-0 flex-1 space-y-1.5 text-sm">
            <span>Add a friend by username</span>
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
        {session.username && (
          <p className="text-xs text-muted">
            Yours is <span className="break-all text-ink">{session.username}</span>.
          </p>
        )}
        {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      </div>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain p-4">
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
                <p className="mt-2 text-sm text-muted">Nobody yet.</p>
              </Section>
            )}
            {list("Waiting for an answer", lists.sent, "Asked", [act("Cancel", "remove")])}
            {list("Blocked", lists.blocked, "Blocked", [act("Unblock", "unblock")])}
          </>
        ) : (
          !notice && <p className="text-sm text-muted">Loading your friends...</p>
        )}
      </div>
      {lists?.collection_private !== undefined && (
        <div className="border-t border-line p-4 text-sm">
          <label className="flex cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-accent"
              aria-describedby="private_note"
              checked={lists.collection_private}
              onChange={(e) => {
                const closed = e.target.checked;
                void change(() => setCollectionPrivate(closed));
              }}
            />
            Keep my collection private
          </label>
          <p id="private_note" className="mt-1 pl-7 text-xs text-muted">
            {lists.collection_private
              ? "Your friends see that it is private, and none of your cards. You can still see theirs."
              : "Now, every friend can see your cards and what they are worth today, never what you paid."}
          </p>
        </div>
      )}
    </>
  );
}

const SMALL = "button min-h-8 px-2.5 text-[0.8125rem]";

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="text-sm font-semibold">
        {title}
        {count !== undefined && <span className="ml-2 font-normal text-muted">{count}</span>}
      </h3>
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
  tucked,
  trades,
  onTrade,
  onAct,
}: {
  name: string;
  note: string;
  actions: Action[];
  busy: boolean;
  /** Whether their collection can be opened: only a friend's can, unless it is private. */
  open: boolean;
  /** Whether the actions wait behind a button, so that many friends fit in view. */
  tucked: boolean;
  /** Whether a trade can be offered to them. */
  trades: boolean;
  onTrade: () => void;
  onAct: (what: FriendChange) => Promise<boolean>;
}) {
  const [asking, setAsking] = useState<Action | null>(null); // "are you sure?"
  const [more, setMore] = useState(false);
  const trade = (look: string) => (
    <Link
      href={`/trades/offer/?player=${encodeURIComponent(name)}`}
      onClick={onTrade}
      className={look}
      aria-label={`Offer ${name} a trade`}
    >
      Offer a trade
    </Link>
  );
  return (
    <li className="space-y-2.5 py-3">
      <div className="flex items-center gap-2.5">
        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-md bg-ink/10 text-sm font-bold uppercase">
          {name[0]}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold break-all">{name}</p>
          <p className="text-xs leading-relaxed text-muted">{asking ? asking.sure : note}</p>
        </div>
        {open && !asking && (
          <Link
            href={`/friends/collection/?player=${encodeURIComponent(name)}`}
            className={`${SMALL} button_primary shrink-0`}
            aria-label={`See the collection of ${name}`}
          >
            See cards
          </Link>
        )}
        {!open && trades && !asking && trade(`${SMALL} shrink-0`)}
        {tucked && !asking && (
          <button
            aria-label={`More for ${name}`}
            aria-expanded={more}
            className="size-9 shrink-0 rounded-md text-lg leading-none text-muted transition-colors duration-200 hover:text-ink aria-expanded:text-ink"
            onClick={() => setMore(!more)}
          >
            ⋯
          </button>
        )}
      </div>
      {(asking || more || !tucked) && (
        <div className="flex flex-wrap gap-2">
          {asking ? (
            <>
              <button
                className={`${SMALL} button_danger`}
                autoFocus
                disabled={busy}
                onClick={async () => (await onAct(asking.what)) || setAsking(null)}
              >
                {asking.label} {name}
              </button>
              <button className={SMALL} onClick={() => setAsking(null)}>
                Keep
              </button>
            </>
          ) : (
            <>
              {open && trades && trade(SMALL)}
              {actions.map((action) => (
                <button
                  key={action.label}
                  className={action.what === "accept" ? `${SMALL} button_primary` : SMALL}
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
      )}
    </li>
  );
}
