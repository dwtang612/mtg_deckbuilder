import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Cards",
  description: "Search every Magic: The Gathering card and printing, with prices and legality.",
};
export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
