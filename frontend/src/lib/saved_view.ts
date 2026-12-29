/** Remembers in this browser how the player likes to see a page: "collection" (a friend's too) or
 *  "cards". */
const key = (page: string) => `deckwright_view_${page}`;

export function savedView(page: string): string | null {
  try {
    return localStorage.getItem(key(page));
  } catch {
    return null; // storage is blocked
  }
}

export function saveView(page: string, view: string): void {
  try {
    localStorage.setItem(key(page), view);
  } catch {
    // The choice lasts until the page is left.
  }
}
