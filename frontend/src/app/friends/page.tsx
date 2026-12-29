"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useFriendsWindow } from "@/components/friends_window";
import { SignedInOnly } from "@/components/signed_in_only";

/** Friends are a window, not a page. This address, from when they were one, opens it over the
 *  dashboard, and gives way to the dashboard's own: else every refresh would open it again. */
export default function FriendsRoute() {
  return <SignedInOnly>{() => <OpenFriends />}</SignedInOnly>;
}

function OpenFriends() {
  const { setOpen } = useFriendsWindow();
  const router = useRouter();
  useEffect(() => {
    setOpen(true);
    router.replace("/dashboard/");
  }, [setOpen, router]);
  return <p className="text-muted">Opening your friends...</p>;
}
