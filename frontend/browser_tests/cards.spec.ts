import { expect, signIn, test } from "./stand_ins";

const status = "main [role=status]";

test("a visitor searches, filters, reloads and clears", async ({ page, site }) => {
  await page.goto("/cards/");
  await expect(page.locator(status)).toHaveText("3 cards");

  await page.getByLabel("Card name").fill("test");
  await expect(page.locator(status)).toHaveText("2 cards");
  await page.getByLabel("Playable in").selectOption("Vintage");
  await page.getByRole("button", { name: "Colorless" }).click();
  await expect(page.locator(status)).toHaveText("1 card");
  await page.getByRole("button", { name: "Red" }).click(); // colorless and red together
  await expect(page.locator(status)).toHaveText("2 cards");
  await page.getByRole("button", { name: "Colorless" }).click();
  await expect(page.locator(status)).toHaveText("1 card");
  await expect.poll(() => Object.fromEntries(site.searches.at(-1)!)).toMatchObject({
    q: "test", format: "vintage", identity: "R", offset: "0",
  });
  await expect(page).toHaveURL("/cards/?q=test&format=vintage&colors=R");

  await page.reload();
  await expect(page.locator(status)).toHaveText("1 card");
  await expect(page.getByLabel("Card name")).toHaveValue("test");
  await expect(page.getByRole("button", { name: "Red" })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: /^Clear/ }).click();
  await expect(page.locator(status)).toHaveText("3 cards");
  await expect(page).toHaveURL("/cards/");
});

test("without Scryfall's pictures, cards and symbols are drawn plainly", async ({ page, site }) => {
  site.picturesAreDown = true;
  await page.goto("/cards/");
  const bolt = page.getByRole("button", { name: /^Test Bolt/ });
  await expect(bolt.locator(".plain_card")).toContainText("Test Bolt deals 3 damage to any target.");
  await expect(page.getByRole("button", { name: "Red" }).locator(".plain_symbol")).toHaveText("R");
  await expect(page.locator("main img")).toHaveCount(0);

  await page.getByRole("button", { name: /^Day Side/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("img", { name: "Day Side // Night Side", exact: true })).toHaveText("Day SideCreature");
  await expect(dialog.getByRole("img", { name: "Day Side // Night Side, other side" })).toHaveText("Night SideCreature");
});

test("a set code finds that set's cards", async ({ page }) => {
  await page.goto("/cards/?view=printings");
  await page.getByLabel("Card name or set code").fill("old 7");
  await expect(page.locator(status)).toHaveText("1 printing");
  await expect(page.getByRole("row").nth(1)).toContainText("OLD 7");
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await expect(page.locator(status)).toHaveText("1 card");
});

test("every printing is listed with its set code, and opens on that printing", async ({ page }) => {
  await page.goto("/cards/");
  await page.getByRole("button", { name: "Every printing" }).click();
  const row = page.getByRole("row").filter({ hasText: "OLD 7" });
  await expect(row).toContainText("$2.00");
  await row.getByRole("button", { name: "Test Ring" }).click();
  const dialog = page.getByRole("dialog", { name: "Test Ring" });
  await expect(dialog.getByLabel(/^Printing/).locator("option:checked")).toContainText("OLD 7");
});

test("clicking a column's name sorts by it, and again flips it", async ({ page, site }) => {
  await page.goto("/cards/?view=printings&page=2");
  const heading = page.getByRole("columnheader", { name: "Price" });
  const first = page.getByRole("row").nth(1);
  await expect(heading).not.toHaveAttribute("aria-sort");

  await heading.getByRole("button").click();
  await expect(heading).toHaveAttribute("aria-sort", "ascending");
  await expect(first).toContainText("$0.70");
  await expect.poll(() => Object.fromEntries(site.searches.at(-1)!)).toMatchObject({ sort: "price_asc", offset: "0" });
  await heading.getByRole("button").click();
  await expect(heading).toHaveAttribute("aria-sort", "descending");
  await expect(first).toContainText("$2.00");
  await expect(page.getByLabel("Order")).toHaveValue("price_desc");

  await page.reload();
  await expect(heading).toHaveAttribute("aria-sort", "descending");
  await page.getByRole("columnheader", { name: "Set code" }).getByRole("button").click();
  await expect(heading).not.toHaveAttribute("aria-sort");
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await expect(page.getByLabel("Order")).toHaveValue("popular"); // a card has no set code
});

test("a visitor sees rules, symbols and legality, but cannot add", async ({ page }) => {
  await page.goto("/cards/?q=ring");
  await page.getByRole("button", { name: /^Test Ring/ }).click();
  const dialog = page.getByRole("dialog", { name: "Test Ring" });
  await expect(dialog.getByRole("img", { name: "{T}" })).toBeVisible();
  await expect(dialog).toContainText(": Add");
  await expect(dialog).not.toContainText("{C}"); // drawn, not spelled out
  await dialog.getByText("Playable in 2 of 3 formats").click();
  await expect(dialog).toContainText("Restricted");
  await expect(dialog.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Add to collection" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  const card = page.getByRole("button", { name: /^Test Ring/ });
  await expect(card).toBeFocused(); // back where the visitor was
  await card.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(5, 5); // the backdrop
  await expect(dialog).toHaveCount(0);
});

test("copies of other printings are not mistaken for the one shown", async ({ page, site }) => {
  site.own(0, 1, { quantity: 2 });
  await signIn(page);
  await page.goto("/cards/");
  await page.getByRole("button", { name: /^Test Ring/ }).click();
  const dialog = page.getByRole("dialog", { name: "Test Ring" });
  await expect(dialog).toContainText("You own 2 copies of Test Ring");
  await expect(dialog).toContainText("None of them is the printing shown here, NEW 12.");
  await dialog.getByLabel("Printing").selectOption({ index: 1 });
  await expect(dialog).not.toContainText("None of them is the printing");
});

test("the rest of a name is written in gray, and taken with Tab or a click", async ({ page }) => {
  await page.goto("/cards/");
  const box = page.getByLabel("Card name or set code");
  const rest = page.getByTestId("rest"); // the typed part is in it too, unseen
  await box.pressSequentially("te");
  await expect(rest).toHaveText("test Ring");
  await box.press("Tab");
  await expect(box).toHaveValue("Test Ring");
  await expect(box).toBeFocused();
  await expect(rest).toHaveCount(0);
  await expect(page.locator(status)).toHaveText("1 card");
  await box.press("Tab"); // with nothing to take, Tab moves on as everywhere
  await expect(box).not.toBeFocused();

  await box.fill("test");
  await expect(rest).toHaveText("test Ring");
  await box.press("ArrowDown");
  await expect(rest).toHaveText("test Bolt");
  await box.press("ArrowDown"); // round to the first
  await expect(rest).toHaveText("test Ring");
  await box.press("ArrowUp");
  await expect(rest).toHaveText("test Bolt");
  await box.press("Enter"); // picked with an arrow
  await expect(box).toHaveValue("Test Bolt");

  await box.fill("test");
  await page.getByRole("button", { name: "Tab: Test Ring" }).click();
  await expect(box).toHaveValue("Test Ring");
  await expect(box).toBeFocused();

  await box.fill("test");
  await expect(rest).toHaveText("test Ring");
  await box.press("Escape"); // puts it away and keeps the text
  await expect(rest).toHaveCount(0);
  await expect(box).toHaveValue("test");
  await box.press("End");
  await box.press("Backspace");
  await expect(rest).toHaveText("test Ring");
  await box.press("Enter"); // the text as typed
  await expect(rest).toHaveCount(0);
  await expect(box).toHaveValue("tes");
});

test("in a collection only its own cards are offered", async ({ page, site }) => {
  site.own(1, 0);
  await signIn(page);
  await page.getByLabel("Search your collection").pressSequentially("test");
  await expect(page.getByTestId("rest")).toHaveText("test Bolt");
});

test("several colors find cards that are all of them, or only some when asked", async ({ page, site }) => {
  await page.goto("/cards/");
  const some = page.getByLabel("Also cards with only some of them");
  await page.getByRole("button", { name: "Colorless" }).click();
  await page.getByRole("button", { name: "Red" }).click();
  await expect(page.locator(status)).toHaveText("3 cards");
  await expect(some).toHaveCount(0); // one color: nothing to choose
  await page.getByRole("button", { name: "Colorless" }).click();
  await page.getByRole("button", { name: "Blue" }).click();
  await expect(page.locator(status)).toHaveText("0 cards"); // the bolt is red, not blue and red
  await some.check();
  await expect(page.locator(status)).toHaveText("1 card");
  await expect(page).toHaveURL("/cards/?colors=UR&some=1");
  await page.reload();
  await expect(some).toBeChecked();
  await expect(page.locator(status)).toHaveText("1 card");
  expect(site.searches.at(-1)!.has("identity_all")).toBe(false);
});

test("a card with two sides shows both", async ({ page }) => {
  await page.goto("/cards/?q=night");
  await page.getByRole("button", { name: /^Day Side/ }).click();
  await expect(page.getByRole("img", { name: "Day Side // Night Side, other side" })).toBeVisible();
});

test("a player adds copies, and they reach the collection", async ({ page, site }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Add cards one by one" }).click();
  await page.getByRole("button", { name: /^Test Ring/ }).click();
  const dialog = page.getByRole("dialog", { name: "Test Ring" });
  await expect(dialog).toContainText("You do not own this card yet.");

  await dialog.getByLabel(/^Printing/).selectOption({ label: "OLD 7, Test Set (2026)" });
  await dialog.getByLabel("Finish").selectOption("Foil");
  await dialog.getByLabel("Condition").selectOption("Lightly played");
  await dialog.getByLabel("Copies").fill("2");
  await expect(dialog).toContainText("Counts as $0.40 paid for each: 1/15 of a $6 pack.");
  await dialog.getByLabel("How you got it").selectOption("Bought single");
  await dialog.getByRole("button", { name: "Add to collection" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Enter a price in dollars"); // none yet
  await dialog.getByLabel("What you paid for each").fill("cheap");
  await dialog.getByRole("button", { name: "Add to collection" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Enter a price in dollars");
  expect(site.owned).toEqual([]);

  await dialog.getByLabel("What you paid for each").fill("$4.50");
  await dialog.getByRole("button", { name: "Add to collection" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Added 2 copies. You now own 2 of this version.");
  await expect(dialog).toContainText("2 × OLD 7, foil, lightly played");
  // The next copies never take over a price unnoticed.
  await expect(dialog.getByLabel("How you got it")).toHaveValue("pack");
  await dialog.getByRole("button", { name: "Add to collection" }).click();
  await expect(dialog.getByRole("status")).toContainText("Added 1 copy.");

  await dialog.getByRole("button", { name: "Close" }).click();
  await page.getByRole("link", { name: "Collection" }).click();
  await expect(page.getByRole("main")).toContainText("$28.50");
  await expect(page.getByRole("main")).toContainText("+$19.10 against what you paid");
});

test("a set code with a number names its card, and works as a set filter too", async ({ page, site }) => {
  await page.goto("/cards/");
  const search = page.getByLabel("Card name or set code");
  const rest = page.getByTestId("rest");
  await search.fill("new 34");
  await expect(page.getByRole("status")).toHaveText("1 card");
  await expect(rest).toHaveText("new 34  →  Test Bolt");
  await page.keyboard.press("Enter"); // keeps the code, and so this one printing
  await expect(search).toHaveValue("new 34");
  await search.fill("new 3");
  await expect(rest).toHaveCount(0);
  await search.fill("new 34");
  await expect(rest).toHaveText("new 34  →  Test Bolt");
  await page.keyboard.press("Tab");
  await expect(search).toHaveValue("Test Bolt");

  await search.fill("");
  const set = page.getByLabel("Set", { exact: true });
  await set.fill("new 34");
  await expect(page.getByRole("status")).toHaveText("1 card");
  await expect.poll(() => site.searches.at(-1)?.get("set")).toBe("new 34");
  await set.fill("new"); // a code that is not in the set's name
  await expect(rest).toHaveText("new  →  Test Set");
});

test("a set is found by its name, and a player's own cards can be left out", async ({ page, site }) => {
  site.own(0, 0);
  await page.goto("/cards/?owned=yes");
  await expect(page.getByRole("status")).toHaveText("3 cards"); // means nothing for a visitor
  await expect(page.getByLabel("In your collection")).toHaveCount(0);
  await page.getByLabel("Set", { exact: true }).fill("tes");
  await expect(page.getByTestId("rest")).toHaveText("test Set");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Set", { exact: true })).toHaveValue("Test Set");
  await expect.poll(() => site.searches.at(-1)?.get("set")).toBe("Test Set");

  await signIn(page);
  await page.goto("/cards/?owned=yes");
  await expect(page.getByRole("status")).toHaveText("1 card");
  await page.getByLabel("In your collection").selectOption("Not owned");
  await expect(page.getByRole("status")).toHaveText("2 cards");
  await expect(page.getByRole("button", { name: /^Test Ring/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Clear filter" }).click();
  await expect(page.getByRole("status")).toHaveText("3 cards");
});
