"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { Notice } from "@/components/notice";
import { authMessage } from "@/lib/auth_message";
import { readEmailLink } from "@/lib/email_link";
import { supabase } from "@/lib/supabase";

const COPY = {
  email: {
    title: "Confirm your email",
    text: "One press, and your account is ready.",
    button: "Confirm my email",
    next: "/dashboard/",
  },
  recovery: {
    title: "Reset your password",
    text: "This signs you in and takes you to where you can set a new password.",
    button: "Continue",
    next: "/account/",
  },
};

const subscribe = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};

/** Where links in our emails lead, in any browser. The code works once, and some mail services open
 *  every link before the reader does, so nothing is used up until the button is pressed. */
export default function ConfirmPage() {
  const router = useRouter();
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (hash === null) return null; // the page as built, before the link is known

  const link = readEmailLink(hash);
  if (!link || !supabase)
    return (
      <div className="mx-auto max-w-sm">
        <h1 className="title">This link does not work</h1>
        <p className="mt-3 text-muted">
          Part of it is missing. Open it from the email again, or ask for a new one.
        </p>
        <Link className="button button_primary mt-6" href="/sign_in/">
          Go to sign in
        </Link>
      </div>
    );

  const copy = COPY[link.type];
  const confirm = async () => {
    if (!supabase || busy) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.verifyOtp({ token_hash: link.token, type: link.type });
    if (!error) return router.replace(copy.next);
    setError(authMessage(error));
    setBusy(false);
  };
  return (
    <div className="mx-auto max-w-sm">
      <h1 className="title">{copy.title}</h1>
      <p className="mt-3 text-muted">{copy.text}</p>
      {error && (
        <div className="mt-6 space-y-3">
          <Notice tone="error">{error}</Notice>
          <Link className="link text-sm" href="/sign_in/">
            Go to sign in
          </Link>
        </div>
      )}
      <button className="button button_primary mt-6 w-full" disabled={busy} onClick={confirm}>
        {busy ? "One moment..." : copy.button}
      </button>
    </div>
  );
}
