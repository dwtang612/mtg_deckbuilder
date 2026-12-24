"use client";

import { useEffect } from "react";
import { Dashboard } from "@/components/dashboard";
import { useFriendsWindow } from "@/components/friends_window";
import { SignedInOnly } from "@/components/signed_in_only";

/** Friends are a window, not a page. This address, from when they were one, opens it. */
export default function FriendsRoute() {
  return (
    <SignedInOnly>
      {(session) => (
        <>
          <OpenFriends />
          <Dashboard key={session.userId} />
        </>
      )}
    </SignedInOnly>
  );
}

function OpenFriends() {
  const { setOpen } = useFriendsWindow();
  useEffect(() => setOpen(true), [setOpen]);
  return null;
}
