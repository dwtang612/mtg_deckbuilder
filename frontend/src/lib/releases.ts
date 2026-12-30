/** What changed on the site, newest first. The first entry is the site's version.
 *
 *  Each release adds an entry here, in the same change, in words for players: the middle number goes
 *  up for something new, the last for fixes and improvements only. `package.json` carries the same number
 *  (`npm version <number> --no-git-tag-version`); a unit test holds the two together. */
export interface Release {
  version: string;
  day: string;
  title: string;
  /** What players can do now that they could not before. */
  added?: string[];
  /** What was there and works better. */
  improved?: string[];
  /** What was wrong. Say what a player saw go wrong, not what was wrong in the code. */
  fixed?: string[];
}

/** The groups in the order they are shown. One with nothing in it is left out. */
export const GROUPS = [
  ["added", "New"],
  ["improved", "Improved"],
  ["fixed", "Fixed"],
] as const;

export const RELEASES: [Release, ...Release[]] = [
  {
    version: "1.7.1",
    day: "2026-12-30",
    title: "Set codes with a number",
    improved: [
      "Type a set code with a card's number, such as MUL 33, and the gray text tells you which card it is. Tab takes its name; leave it, and you keep that exact printing.",
      "A set code and number can be typed together: mul33.",
    ],
    fixed: [
      "The set filter found nothing for a set code with a number. It now shows that card.",
      "The set filter did not complete some sets from their code, such as TRC for Star Trek Commander.",
    ],
  },
  {
    version: "1.7.0",
    day: "2026-12-29",
    title: "See your cards of one set",
    added: [
      "Collections, yours and a friend's, have a set filter. Type a set's name or code: it completes the names of the sets in that collection when you press Tab.",
    ],
  },
  {
    version: "1.6.0",
    day: "2026-12-29",
    title: "Made for your phone, and better filters",
    added: [
      "On a phone, a bar at the bottom of the screen with Dashboard, Collection, Cards, Decks and Friends, large enough for a thumb.",
      "Rows: a small picture, the name, the printing and the price, so many cards fit on a phone's screen. Your collection opens this way there, and each page remembers whether you like rows or a wall.",
      "The Cards page can show only cards you own, or only those you do not.",
      "The set filter takes a set's name as well as its code, and completes it when you press Tab.",
      "Extras: shows the cards in your collection that you have two or more of.",
      "In a friend's collection, a filter for the cards you do not own yet.",
      "On a phone, your collection can be put in order by name, price, value, gain and more, on the wall too.",
    ],
    improved: [
      "Card types are chosen from a list. Any other type, such as Elf, can still be typed.",
      "Filters in use turn violet, and one button says how many there are and clears them.",
      "On a phone all filters fit in four short lines, so the first cards are in view at once.",
      "On a phone a card slides up from the bottom, and the button that adds it to your collection stays in reach.",
      "On a phone you build a trade one side at a time, with larger buttons. The balance, the cash and Send stay at the bottom of the screen.",
      "Import, Export and Delete all are behind one Manage button on a phone.",
      "The condition filter made room for the new ones. Conditions are still shown, and the table still sorts by them.",
    ],
    fixed: [
      "On a phone, the menu's links were small and easy to miss with a finger.",
      "On a phone, the collection's table hid the prices off to the side.",
      "On a phone, a collection had two search boxes, one above the other.",
    ],
  },
  {
    version: "1.5.2",
    day: "2026-12-29",
    title: "Safer sign-in, and a fix for Safari",
    improved: [
      "The home page now loads in from top to bottom too, also when it is the first page you open.",
    ],
    fixed: [
      "On a slow connection, pressing Sign in before the page had finished loading reloaded it, with your email and password in the address bar and so in your browser's history. The button now waits until the page is ready, and keeps what you typed. If you have seen this happen, choose a new password.",
      "Letters typed into a card search before the page had finished loading were ignored. They now count.",
      "In Safari, closing a card or the friends window lost your place on the page for the keyboard. It now returns to the button you pressed.",
    ],
  },
  {
    version: "1.5.1",
    day: "2026-12-29",
    title: "Pages that load in from top to bottom",
    improved: [
      "Moving to another page brings it in from top to bottom, each part dropping into place just after the one above it. Cards, table rows and dashboard panels do the same as they load. If your device is set to reduce motion, everything still appears at once.",
    ],
  },
  {
    version: "1.5.0",
    day: "2026-12-29",
    title: "Trades that update both collections",
    added: [
      "Once you have met a friend and swapped the cards of an agreed trade, each of you presses We traded. When both have, the cards leave one collection and appear in the other by themselves.",
      "Agreed cards are set aside, so the same copy cannot be promised to two people. Calling the trade off frees them again.",
      "Cards you get in a trade count as having cost what you paid for the ones you gave, plus the cash you paid or less the cash you received.",
    ],
    improved: [
      "Did you already move the cards of an agreed trade by hand? Call that trade off instead of pressing We traded, or they would move twice.",
      "The number beside Friends also counts trades your friend says took place and you have not confirmed yet.",
      "Trades that took place stay under Past, marked Traded, and are kept longer than offers that came to nothing.",
    ],
  },
  {
    version: "1.4.1",
    day: "2026-12-29",
    title: "Dashboard periods that show something",
    improved: ["The dashboard remembers the period you chose, also after a refresh."],
    fixed: [
      "Choosing 1M, 3M or 1Y on the dashboard seemed to do nothing, because your history was still shorter than that. Each now appears once it has more days to show than the one before it.",
    ],
  },
  {
    version: "1.4.0",
    day: "2026-12-29",
    title: "A new look, and set releases on a timeline",
    added: [
      "A new look for every page: charcoal and violet, slimmer buttons and smoother movement. Prefer it light? Use the button at the top right.",
      "The home page shows when sets come out: the last three and up to five announced ones, on a timeline drawn to scale. It opens on the next release.",
      "Press a set's name to see its date, how long until it is out, and its most valuable cards, which small arrows leaf through. For a coming set, those are the cards shown so far.",
      "The home page also shows the most played spells and the newest printings, to players as well as visitors.",
      "A search box under the menu finds any card from every page.",
      "Your collection shows which of your cards changed most in price this week.",
      "On the Cards page, every printing can be ordered by newest first, and a set code filter lists just one set's cards.",
      "Search boxes finish card names for you, in gray, as you type. Press Tab to take the name, or tap the marker in the box on a phone.",
      "The up and down arrows show other names that match, and part of a name is enough: \"bolt\" finds Lightning Bolt.",
      "In a collection, yours or a friend's, only cards that are in it are suggested.",
      "Mana value and price filters take a minimum as well as a maximum: exactly 3 mana, or what you own worth $5 and up.",
    ],
    improved: [
      "The dashboard has its own page, in the menu beside Home. Signing in still takes you there.",
      "On a phone, a signed-in player's menu has a line of its own, so its links are easier to press.",
      "Far fewer long waits after a quiet spell: our server now stays awake, and starts faster when it does have to.",
      "Your collection, and a friend's, keep their filters, order and view when you refresh or come back with the back button.",
      "Type and rules text filters look for every word in any order. Put words in \"quotes\" to keep them together.",
    ],
    fixed: [
      "Filtering by type or rules text found nothing unless the words were in the exact order printed on the card: \"legendary elf\" found no cards at all.",
      "The menu jumped to the side on going to or from the dashboard, which was wider than the other pages.",
      "Names with accents could not be found without typing the accent: \"nazgul\" now finds Nazgûl.",
    ],
  },
  {
    version: "1.3.3",
    day: "2026-12-24",
    title: "What you really paid",
    improved: [
      "Importing a file from another app now counts its cards as from packs, at $0.40 each, unless you choose to use the file's prices.",
      "\"Set all to pack price\" on your collection page counts every card you have as from a pack, after showing what that does to your total.",
    ],
    fixed: [
      "Paid prices looked far too high after importing from an app that fills in the market price of the day.",
    ],
  },
  {
    version: "1.3.2",
    day: "2026-12-24",
    title: "Cards from packs",
    improved: [
      "A card now counts as coming from a pack, at $0.40: 1/15 of a $6 pack. Choose \"Bought single\" to enter its own price instead.",
      "This includes the cards you already have and the ones you import without a price, so your paid and gain totals now cover all of them. Prices you entered stay as they are.",
    ],
    fixed: [
      "In the collection and printings tables, headings were out of line with their columns, and Gain was cut off at the right edge.",
      "Choosing several colors mostly showed cards of just one of them. Blue and red now find blue-red cards. Tick \"Also cards with only some of them\" for the others too.",
    ],
  },
  {
    version: "1.3.1",
    day: "2026-12-24",
    title: "A quieter Friends window",
    fixed: [
      "The Friends window could open again at every refresh, even after you had closed it. It now stays closed until you ask for it.",
    ],
  },
  {
    version: "1.3.0",
    day: "2026-12-24",
    title: "Trade offers",
    added: [
      "Offer a friend a trade: pick cards from your collection and from theirs, and see what each side is worth at today's prices as you go.",
      "Note some cash to even it out. It is only written down: you settle it yourselves when you meet.",
      "Accept an offer, decline it, or suggest a change and send it back. You can take back your own at any time.",
      "A Trades page with the offers that wait for you, the ones you sent, what you agreed on and past trades. Open it from the Friends window.",
      "Each offer keeps the prices of the day it was made, and shows today's beside them if they have moved.",
      "Offers close by themselves after 14 days without an answer, and when two players stop being friends.",
      "Private collections stay private: you can offer your own cards to anyone you are friends with, but nobody else can pick from them.",
    ],
    improved: [
      "The dot beside Friends in the header also shows when a trade offer is waiting for you.",
    ],
  },
  {
    version: "1.2.2",
    day: "2026-12-24",
    title: "A window for friends",
    improved: [
      "Friends open in a small window in the corner instead of on a page of their own, so you keep your place. Press Friends at the top to open or close it, and drag it by its title to move it.",
      "More friends fit in view: Remove and Block are behind the three dots beside each name.",
      "The window stays open while you look around the site, and picks up new requests as you go from page to page. On a phone it fills the screen, and steps aside when you open a page.",
    ],
  },
  {
    version: "1.2.1",
    day: "2026-12-24",
    title: "Private collections",
    improved: [
      "Friends without sharing: tick \"Keep my collection private\" on the Friends page, and friends no longer see your cards. It starts unticked, and you can change it whenever you like.",
      "Your friends see that your collection is private. You can still look through theirs.",
    ],
  },
  {
    version: "1.2.0",
    day: "2026-12-24",
    title: "Your friends' collections",
    added: [
      "See a friend's cards: open them from the Friends page, as a wall of cards or as a table.",
      "Search and filter a friend's collection as you do your own, by name, set code, color, format, price and more.",
      "Friends see your cards and what they are worth today, and you see theirs. What you paid, your gains and your value history stay private.",
      "A collection closes at once when you remove or block a friend.",
    ],
    improved: [
      "These update notes say what is new, what works better and what was fixed in each version.",
    ],
  },
  {
    version: "1.1.0",
    day: "2026-12-24",
    title: "Friends",
    added: [
      "A Friends page. Ask another player to be friends by their exact username; there is no public list of players.",
      "Accept or decline requests, take back your own, and remove a friend.",
      "Block a player, so their requests no longer reach you. They are not told.",
      "A dot beside Friends in the header when a request is waiting for you.",
      "A version number at the bottom of every page, and this page of update notes.",
    ],
    improved: [
      "On phones, the header makes room for the Friends link by showing only the ship's wheel while you are signed in.",
    ],
  },
  {
    version: "1.0.0",
    day: "2026-12-24",
    title: "Open to everyone",
    added: [
      "Anyone can create an account.",
      "Usernames. Yours is what other players see; your email address is never shown to them. You can change it once a year.",
      "A check that you are a person when you sign in, create an account or reset your password.",
      "New passwords are checked against known data leaks. The password itself is never sent for that.",
    ],
    improved: [
      "When a card picture or mana symbol cannot be loaded, a plain card or a lettered badge is drawn in its place.",
      "If the check that you are a person fails, the page says why.",
    ],
    fixed: [
      "Filtering by a color also brought up colorless cards. They now show only when you choose colorless.",
      "Signing in could stop at the first hiccup in the check that you are a person. It now tries again by itself.",
    ],
  },
  {
    version: "0.9.0",
    day: "2026-12-23",
    title: "Dashboard and a new look",
    added: [
      "A dashboard as your main page: what your collection is worth against what you paid, recorded every day.",
      "Price changes over a week, a month, three months or a year, with the cards that moved most.",
      "Your collection's value by set, color, type, rarity, finish, condition, price and release year, with your most valuable cards and your best and worst buys.",
      "Filters for your collection: rules text, type, format, color, rarity, mana value, price, finish and condition.",
      "Search by set code (MUL) or by one printing (MUL 33), as well as by name.",
      "Delete chosen cards, or your whole collection.",
      "A light and a dark theme.",
      "A button on every page to report a bug or an idea.",
    ],
    improved: [
      "A new design for every page, with a larger card window.",
      "Filters stay in view instead of behind a button.",
      "One card to a row on phones, so cards can be read.",
      "Signing in brings you back to the page you were on.",
      "Links to the site show a Deckwright picture in chats.",
      "Collections are backed up every day.",
    ],
    fixed: [
      "Links in emails led to the front page instead of confirming your address or resetting your password. They now work, in any browser.",
      "Signing out on a slow connection could send you to the front page from wherever you had gone next.",
      "Closing a card's window lost your place when using a keyboard.",
    ],
  },
  {
    version: "0.8.0",
    day: "2026-12-22",
    title: "The first published site",
    added: [
      "Keep your collection by printing, finish, condition and language, as a wall of cards or a table you can sort by any column.",
      "Record what you paid, and see today's value and the gain.",
      "Import a collection from ManaBox, Moxfield, Deckbox or Archidekt, with a preview before anything is saved, and export it again.",
      "Search every card and every printing, with rules text, prices refreshed daily, and where each card is legal.",
      "Check a decklist against its format's rules, and see its price and mana curve. Decks are saved in your browser.",
    ],
  },
];

/** "1.1", and "1.1.2" once there are fixes. */
export const shown = (version: string) => version.replace(/\.0$/, "");
export const VERSION = shown(RELEASES[0].version);
