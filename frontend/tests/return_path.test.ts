import { expect, test } from "vitest";
import { returnPath, signInPath } from "../src/lib/return_path";

test("signing in returns to a page of this site, search included", () => {
  for (const page of ["/dashboard/", "/cards/", "/cards/?q=sol%20ring&page=2", "/decks/?deck=new", "/collection/", "/friends/", "/friends/collection/?player=Ann", "/trades/", "/trades/offer/?player=Ann", "/account/"]) {
    expect(returnPath(signInPath(page).slice("/sign_in/".length))).toBe(page);
  }
});

test("anything else leads to the dashboard", () => {
  for (const next of [
    "", "/", "/sign_in/", "https://elsewhere.test/", "//elsewhere.test/cards/", "/\\elsewhere.test/",
    "/cards/../../elsewhere", "/cards//elsewhere.test", "javascript:alert(1)", "/cards/\n//elsewhere.test",
  ]) {
    expect(returnPath(`?next=${encodeURIComponent(next)}`), next).toBe("/dashboard/");
  }
});

test("pages with nothing to return to use the plain address", () => {
  for (const page of ["/", "/sign_in/"]) expect(signInPath(page)).toBe("/sign_in/");
});
