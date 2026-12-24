"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { getUsername } from "@/lib/api";
import { supabase } from "@/lib/supabase";

export interface SignedIn {
  status: "signed_in";
  userId: string;
  email: string; // the player's own: shown on their Account page and nowhere else
  /** null: not chosen yet. undefined: not known (still asking, or the server did not answer). */
  username: string | null | undefined;
  setUsername: (username: string) => void;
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
  const [name, setName] = useState<{ userId: string; username: string | null } | null>(null);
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
      (username) => setName({ userId, username }),
      () => {}, // the site works without it; the next page load asks again
    );
    return () => leaving.abort();
  }, [userId]);

  const session: Session =
    account.status === "signed_in"
      ? {
          ...account,
          username: name?.userId === account.userId ? name.username : undefined,
          setUsername: (username) => setName({ userId: account.userId, username }),
        }
      : account;
  return <SessionContext value={session}>{children}</SessionContext>;
}
