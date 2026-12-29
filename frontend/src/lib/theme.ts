const STORED = "deckwright_theme";

/** Runs in <head> before anything is drawn, so a light page never flashes dark first. */
export const THEME_SCRIPT = `try{if(localStorage.getItem("${STORED}")==="light")document.documentElement.dataset.theme="light"}catch{}`;

/** Dark unless the player chose light; the choice is kept in this browser. */
export function switchTheme() {
  const root = document.documentElement;
  const light = root.dataset.theme !== "light";
  if (light) root.dataset.theme = "light";
  else delete root.dataset.theme;
  try {
    if (light) localStorage.setItem(STORED, "light");
    else localStorage.removeItem(STORED);
  } catch {
    // Storage is blocked: the choice lasts until the page is reloaded.
  }
}
