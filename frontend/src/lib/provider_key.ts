/** The player's own Anthropic key. It lives in this browser, and leaves it only as a header on
 *  the two AI requests (`api.ts`), which our server uses once and does not store. */
const KEY = "deckwright_anthropic_key";
const listeners = new Set<() => void>();
let unsaved = ""; // where the browser refuses storage: kept until the page is closed

export function subscribeToKey(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function providerKey(): string {
  try {
    return localStorage.getItem(KEY) ?? unsaved;
  } catch {
    return unsaved;
  }
}

/** Why this cannot be a key, or null if it could be. Never repeats what was typed. */
export function keyProblem(text: string): string | null {
  const key = text.trim();
  if (!key) return "Paste your Anthropic API key first.";
  return /^sk-ant-[\x21-\x7e]{13,249}$/.test(key)
    ? null
    : "That does not look like an Anthropic API key. They start with sk-ant-.";
}

export function saveKey(text: string): void {
  unsaved = text.trim();
  try {
    localStorage.setItem(KEY, unsaved);
    unsaved = "";
  } catch {
    // `unsaved` holds it
  }
  listeners.forEach((listener) => listener());
}

export function forgetKey(): void {
  unsaved = "";
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing was stored
  }
  listeners.forEach((listener) => listener());
}
