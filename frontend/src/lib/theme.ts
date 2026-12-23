const STORED = "deckwright_theme";

/** Runs in <head> before anything is drawn, so a dark page never flashes light first. */
export const THEME_SCRIPT = `try{if(localStorage.getItem("${STORED}")==="dark")document.documentElement.dataset.theme="dark"}catch{}`;

/** Light unless the player chose dark; the choice is kept in this browser. */
export function switchTheme() {
  const root = document.documentElement;
  const dark = root.dataset.theme !== "dark";
  if (dark) root.dataset.theme = "dark";
  else delete root.dataset.theme;
  try {
    if (dark) localStorage.setItem(STORED, "dark");
    else localStorage.removeItem(STORED);
  } catch {
    // Storage is blocked: the choice lasts until the page is reloaded.
  }
}
