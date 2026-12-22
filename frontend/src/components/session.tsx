"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";

export type Session =
  | { status: "loading" | "signed_out" | "unavailable" }
  | { status: "signed_in"; userId: string; email: string };

const SessionContext = createContext<Session>({ status: "loading" });
export const useSession = () => useContext(SessionContext);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({
    status: supabase ? "loading" : "unavailable",
  });

  useEffect(() => {
    // Fires once with the saved sign-in, then on every change, other tabs' included.
    const listener = supabase?.auth.onAuthStateChange((_event, current) =>
      setSession(
        current
          ? { status: "signed_in", userId: current.user.id, email: current.user.email ?? "" }
          : { status: "signed_out" },
      ),
    );
    return () => listener?.data.subscription.unsubscribe();
  }, []);

  return <SessionContext value={session}>{children}</SessionContext>;
}
