"use client";

import type { ReactNode } from "react";
import { ChooseUsername } from "./choose_username";
import { useSession, type SignedIn } from "./session";
import { SignInLink } from "./sign_in_link";

/** Shows its content to a signed-in player, and a way in to everyone else. The API checks
 *  the sign-in on every request; this only decides what to draw. A player without a username
 *  chooses one first, unless `anyone` lets them by. */
export function SignedInOnly({
  anyone = false,
  children,
}: {
  anyone?: boolean;
  children: (session: SignedIn) => ReactNode;
}) {
  const session = useSession();
  if (session.status === "signed_in")
    return session.username === null && !anyone ? (
      <ChooseUsername session={session} />
    ) : (
      children(session)
    );
  if (session.status === "loading") return <p className="text-muted">Checking your sign-in...</p>;
  return (
    <div className="max-w-md">
      <h1 className="title">Sign in first</h1>
      <p className="mt-3 text-muted">
        {session.status === "unavailable"
          ? "Sign-in is not set up on this copy of the site."
          : "Your collection is private, so this page needs to know who you are."}
      </p>
      {session.status === "signed_out" && (
        <SignInLink className="button button_primary mt-6">Sign in</SignInLink>
      )}
    </div>
  );
}
