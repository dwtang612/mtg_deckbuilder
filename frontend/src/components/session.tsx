"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { getUsername, type Username } from "@/lib/api";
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
    getUsername(leaving.signal).then(
      (saved) => setName({ ...saved, userId }),
      () => {}, // the site works without it; the next page load asks again
    );
    return () => leaving.abort();
  }, [userId]);

  const own = name?.userId === userId ? name : null;
  const session: Session =
    account.status === "signed_in"
      ? {
          ...account,
          username: own?.username,
          usernameLockedUntil: own?.username_locked_until ?? null,
          onUsername: (saved) => setName({ ...saved, userId: account.userId }),
        }
      : account;
  return <SessionContext value={session}>{children}</SessionContext>;
}
