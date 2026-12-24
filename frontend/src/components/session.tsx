"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { getMe, type Username } from "@/lib/api";
import { supabase } from "@/lib/supabase";

export interface SignedIn {
  status: "signed_in";
  userId: string;
  email: string; // the player's own: shown on their Account page and nowhere else
  /** null: not chosen yet. undefined: not known (still asking, or the server did not answer). */
  username: string | null | undefined;
  /** The day it may next be changed; null for now. */
  usernameLockedUntil: string | null;
  onUsername: (saved: Username) => void;
  /** How many requests await the player's answer. */
  friendRequests: number;
  onFriendRequests: (count: number) => void;
  /** The same for trade offers; undefined while not known, or if the server cannot do trades yet. */
  tradeOffers: number | undefined;
  onTradeOffers: (count: number) => void;
}
export type Session = { status: "loading" | "signed_out" | "unavailable" } | SignedIn;

const SessionContext = createContext<Session>({ status: "loading" });
export const useSession = () => useContext(SessionContext);

type Account =
  | { status: "loading" | "signed_out" | "unavailable" }
  | { status: "signed_in"; userId: string; email: string };

export function SessionProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account>({
    status: supabase ? "loading" : "unavailable",
  });
  const [name, setName] = useState<(Username & { userId: string }) | null>(null);
  const [requests, setRequests] = useState({ userId: "", count: 0 });
  const [offers, setOffers] = useState<{ userId: string; count?: number }>({ userId: "" });
  const userId = account.status === "signed_in" ? account.userId : null;

  useEffect(() => {
    // Fires once with the saved sign-in, then on every change, other tabs' included.
    const listener = supabase?.auth.onAuthStateChange((_event, current) =>
      setAccount(
        current
          ? { status: "signed_in", userId: current.user.id, email: current.user.email ?? "" }
          : { status: "signed_out" },
      ),
    );
    return () => listener?.data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!userId) return;
    const leaving = new AbortController();
    getMe(leaving.signal).then(
      (me) => {
        setName({ ...me, userId });
        setRequests({ userId, count: me.friend_requests });
        setOffers({ userId, count: me.trade_offers });
      },
      () => {}, // the site works without it; the next page load asks again
    );
    return () => leaving.abort();
  }, [userId]);

  const onFriendRequests = useCallback(
    (count: number) => userId && setRequests({ userId, count }),
    [userId],
  );
  const onTradeOffers = useCallback(
    (count: number) => userId && setOffers({ userId, count }),
    [userId],
  );
  const own = name?.userId === userId ? name : null;
  const session: Session =
    account.status === "signed_in"
      ? {
          ...account,
          username: own?.username,
          usernameLockedUntil: own?.username_locked_until ?? null,
          onUsername: (saved) => setName({ ...saved, userId: account.userId }),
          friendRequests: requests.userId === userId ? requests.count : 0,
          onFriendRequests,
          tradeOffers: offers.userId === userId ? offers.count : undefined,
          onTradeOffers,
        }
      : account;
  return <SessionContext value={session}>{children}</SessionContext>;
}
