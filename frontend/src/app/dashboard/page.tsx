"use client";

import { Dashboard } from "@/components/dashboard";
import { SignedInOnly } from "@/components/signed_in_only";

/** Where signing in leads, unless it was asked for from another page. */
export default function DashboardPage() {
  // Keyed by player, so nothing of one account is ever left on screen for the next.
  return <SignedInOnly>{(session) => <Dashboard key={session.userId} />}</SignedInOnly>;
}
