"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { signInPath } from "@/lib/return_path";

/** A link to the sign-in page that comes back to this one. The address is read on the click,
 *  since a search changes it without drawing this link again. */
export function SignInLink({ className, children }: { className: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <Link
      href="/sign_in/"
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return; // a new tab: the plain address will do
        e.preventDefault();
        const { pathname, search } = window.location;
        if (pathname !== "/sign_in/") router.push(signInPath(pathname + search));
      }}
    >
      {children}
    </Link>
  );
}
