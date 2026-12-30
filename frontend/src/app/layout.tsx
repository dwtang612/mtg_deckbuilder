import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk } from "next/font/google";
import Link from "next/link";
import type { ReactNode } from "react";
import { ClickFocus } from "@/components/click_focus";
import { FriendsProvider } from "@/components/friends_window";
import { Header } from "@/components/header";
import { QuickBar } from "@/components/quick_bar";
import { SessionProvider } from "@/components/session";
import { VisitCounter } from "@/components/visit_counter";
import { ANALYTICS, REPORT_URL } from "@/lib/config";
import { VERSION } from "@/lib/releases";
import { SAVED_SIGN_IN_SCRIPT } from "@/lib/saved_sign_in";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

// Downloaded when the site is built and served with it: visitors never contact Google.
const body = Hanken_Grotesk({ subsets: ["latin", "latin-ext"], variable: "--font-body" });

export const metadata: Metadata = {
  metadataBase: new URL("https://mtgdeckwright.com"),
  title: { default: "Deckwright", template: "%s | Deckwright" },
  description: "Keep track of your Magic: The Gathering collection and what it is worth.",
  // What chat apps show for a shared link. Without a picture named here they take the first
  // one on the page, which is a Magic card.
  openGraph: {
    siteName: "Deckwright",
    type: "website",
    images: [
      {
        url: "/link_preview.png",
        width: 1200,
        height: 630,
        alt: "Deckwright. Know what is in your boxes, and what it is worth.",
      },
    ],
  },
  twitter: { card: "summary_large_image" },
};

// To the edges of a phone's screen, so the bar at the bottom reaches it; globals.css keeps what is on
// it clear of the rounded corners.
export const viewport: Viewport = { viewportFit: "cover" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The scripts below may have changed this element before React starts.
    <html lang="en" className={body.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: SAVED_SIGN_IN_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col antialiased">
        <ClickFocus />
        <SessionProvider>
          <FriendsProvider>
            <Header />
            <QuickBar />
            <main className="page_width flex-1 px-4 pt-4 pb-6 sm:px-6 sm:py-8">{children}</main>
          </FriendsProvider>
        </SessionProvider>
        <footer className="border-t border-line">
          <div className="page_width flex flex-col items-start gap-4 px-4 py-6 text-xs leading-relaxed text-muted sm:flex-row sm:justify-between sm:gap-10 sm:px-6">
            <div className="space-y-2">
              <p>
                Card data and images from Scryfall. Deckwright is unofficial Fan Content permitted under
                the Fan Content Policy. Not approved or endorsed by Wizards. Portions of the
                materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
              </p>
              {ANALYTICS && (
                <p>
                  Vercel counts visits for us, without cookies: the page, where you came from, rough
                  location, browser and device. Your searches, decks and account are not included.
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-5">
              <Link href="/updates/" className="underline-offset-4 hover:text-ink hover:underline">
                Version {VERSION}: Release Notes
              </Link>
              <a
                href={REPORT_URL}
                target="_blank"
                rel="noreferrer"
                title="Opens a public report on GitHub"
                className="button min-h-8 shrink-0 px-3 text-xs font-medium whitespace-nowrap"
              >
                Report a bug or idea
              </a>
            </div>
          </div>
        </footer>
        {ANALYTICS && <VisitCounter />}
      </body>
    </html>
  );
}
