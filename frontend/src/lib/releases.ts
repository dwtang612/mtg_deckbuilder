/** What changed on the site, newest first. The first entry is the site's version.
 *
 *  Each release adds an entry here, in the same change, in words for players: the middle number goes
 *  up for something new, the last for fixes only. `package.json` carries the same number
 *  (`npm version <number> --no-git-tag-version`); a unit test holds the two together. */
export interface Release {
  version: string;
  day: string;
  title: string;
  changes: string[];
}

export const RELEASES: [Release, ...Release[]] = [
  {
    version: "1.1.0",
    day: "2026-12-24",
    title: "Friends",
    changes: [
      "Ask another player to be friends by their exact username, and accept, decline or block requests on the new Friends page.",
      "A dot beside Friends shows when a request is waiting for you.",
      "Version numbers, and this page.",
    ],
  },
  {
    version: "1.0.0",
    day: "2026-12-24",
    title: "Open to everyone",
    changes: [
      "Anyone can create an account.",
      "Choose a username. It is what other players see; your email address stays private. You can change it once a year.",
      "New passwords are checked against known data leaks.",
      "A plain card with the name and text stands in when a picture cannot be loaded.",
      "The color filter shows colorless cards only when you choose colorless.",
    ],
  },
  {
    version: "0.9.0",
    day: "2026-12-23",
    title: "Dashboard and a new look",
    changes: [
      "A dashboard of what your collection is worth and what you paid, with price changes, breakdowns and your most valuable cards. Values are recorded every day.",
      "Filters for your collection, and deleting chosen cards or all of them.",
      "Search by set code as well as by name.",
      "A new design, with a light and a dark theme.",
    ],
  },
  {
    version: "0.8.0",
    day: "2026-12-22",
    title: "The first published site",
    changes: [
      "Keep your collection by printing, finish, condition and language, with what you paid. Import it from a CSV file, and export it again.",
      "Search every card and every printing, with prices refreshed daily.",
      "Check a decklist against its format's rules, and see its price and mana curve.",
    ],
  },
];

/** "1.1", and "1.1.2" once there are fixes. */
export const shown = (version: string) => version.replace(/\.0$/, "");
export const VERSION = shown(RELEASES[0].version);
