export const ORIGIN = "http://127.0.0.1:43117";
// In a folder, as on GitHub Pages, so an address that forgets the folder fails here first.
export const FOLDER = "/mtg_deckbuilder";
export const SITE = `${ORIGIN}${FOLDER}/`;
// Names under .test never exist on the internet, so a request that slips past fails.
export const API = "https://api.deckwright.test";
export const AUTH = "https://auth.deckwright.test";
