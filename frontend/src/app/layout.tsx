import type { Metadata } from "next";
import { Hanken_Grotesk, Zilla_Slab } from "next/font/google";
import type { ReactNode } from "react";
import { Header } from "@/components/header";
import { SessionProvider } from "@/components/session";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

// Downloaded when the site is built and served with it: visitors never contact Google.
const body = Hanken_Grotesk({ subsets: ["latin", "latin-ext"], variable: "--font-body" });
const heading = Zilla_Slab({ subsets: ["latin"], weight: ["600"], variable: "--font-heading" });

export const metadata: Metadata = {
  title: { default: "Deckwright", template: "%s | Deckwright" },
  description: "Keep track of your Magic: The Gathering collection and what it is worth.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The script below may have set the theme before React starts.
    <html lang="en" className={`${body.variable} ${heading.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col antialiased">
        <SessionProvider>
          <Header />
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">{children}</main>
        </SessionProvider>
        <footer className="border-t border-line">
          <p className="mx-auto max-w-6xl px-4 py-6 text-xs leading-relaxed text-muted sm:px-6">
            Card data and images from Scryfall. Deckwright is unofficial Fan Content permitted under
            the Fan Content Policy. Not approved or endorsed by Wizards. Portions of the materials
            used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
          </p>
        </footer>
      </body>
    </html>
  );
}
