/** Where to go after signing in. The address is anyone's to write, so only this site's own
 *  pages count: a link cannot send a player who has just signed in to somewhere else. */
const OWN_PAGE = /^\/(cards|decks|collection|friends|friends\/collection|trades|trades\/offer|account)\/(\?[^#\\]*)?$/;
const HOME = "/"; // a signed-in player's dashboard

export function returnPath(search: string): string {
  const next = new URLSearchParams(search).get("next") ?? "";
  return OWN_PAGE.test(next) ? next : HOME;
}

/** The sign-in page's address, remembering the page it is asked for from. */
export const signInPath = (here: string): string =>
  OWN_PAGE.test(here) ? `/sign_in/?next=${encodeURIComponent(here)}` : "/sign_in/";
