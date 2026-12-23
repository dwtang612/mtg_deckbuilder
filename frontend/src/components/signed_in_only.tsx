"use client";

import type { ReactNode } from "react";
import { ACCOUNTS } from "@/lib/config";
import { useSession, type Session } from "./session";
import { SignInLink } from "./sign_in_link";

type SignedIn = Extract<Session, { status: "signed_in" }>;

/** Shows its content to a signed-in player, and a way in to everyone else. The API checks
 *  the sign-in on every request; this only decides what to draw. */
export function SignedInOnly({ children }: { children: (session: SignedIn) => ReactNode }) {
  const session = useSession();
  if (session.status === "signed_in") return children(session);
  if (session.status === "loading") return <p className="text-muted">Checking your sign-in...</p>;
  return (
    <div className="max-w-md">
      <h1 className="title">{ACCOUNTS ? "Sign in first" : "Not open yet"}</h1>
      <p className="mt-3 text-muted">
        {session.status === "unavailable"
          ? "Sign-in is not set up on this copy of the site."
          : ACCOUNTS
            ? "Your collection is private, so this page needs to know who you are."
            : "Accounts and collections are coming soon."}
      </p>
      {session.status === "signed_out" && (
        <SignInLink className="button button_primary mt-6">Sign in</SignInLink>
      )}
    </div>
  );
}
