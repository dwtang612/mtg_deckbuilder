import type { ReactNode } from "react";

/** A message about something that just happened; read out by screen readers. */
export function Notice({ tone, children }: { tone: "error" | "info"; children: ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-md border px-3 py-2 text-sm ${
        tone === "error" ? "border-loss text-loss" : "border-line bg-panel text-ink"
      }`}
    >
      {children}
    </p>
  );
}
