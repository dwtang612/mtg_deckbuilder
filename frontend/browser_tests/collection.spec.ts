import { expect, signIn, test } from "./stand_ins";

const file = { name: "cards.csv", mimeType: "text/csv", buffer: Buffer.from("Name\nTest Ring\n") };

test("an import is previewed first, and saved only when applied", async ({ page, site }) => {
  await signIn(page);
  await expect(page.getByText("Nothing here yet.")).toBeVisible();
  await page.getByRole("button", { name: "Import a collection" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("CSV file").setInputFiles(file);
  await dialog.getByText("1 row skipped").click();
  await expect(dialog).toContainText("Line 3: Goblin Token");
  expect(site.owned).toEqual([]);

  await dialog.getByRole("button", { name: "Import 3 copies" }).click();
  await expect(dialog.getByRole("heading")).toHaveText("Import finished");
  await dialog.getByRole("button", { name: "See your collection" }).click();
  await expect(page.getByRole("main")).toContainText("3 copies of 1 card");
  await expect(page.getByRole("button", { name: "Test Ring, NEW 12, Nonfoil, 3 copies" })).toBeVisible();
});

test("an import counts cards as from packs, or takes the file's prices when asked", async ({ page }) => {
  await signIn(page);
  for (const [choice, gain] of [[null, "+$3.30"], ["Use the file's prices", "+$1.50"]] as const) {
    await page.getByRole("button", { name: /^Import/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("CSV file").setInputFiles(file);
    await expect(dialog.getByLabel("Count these as from packs")).toBeChecked();
    await expect(dialog).toContainText("0 with a price of their own. The rest count as from a pack, at $0.40 each.");
    if (choice) {
      await dialog.getByLabel(choice).check();
      await expect(dialog).toContainText("3 with a price of their own.");
    }
    await dialog.getByRole("button", { name: "Import 3 copies" }).click();
    await dialog.getByRole("button", { name: "See your collection" }).click();
    await expect(page.getByRole("main")).toContainText(`${gain} against what you paid`);
  }
});

test("every card is set to the pack price only after a look at the total", async ({ page, site }) => {
  site.own(0, 0, { quantity: 2, paid_each: "9.00" });
  site.own(1, 0);
  await signIn(page);
  const open = page.getByRole("button", { name: "Set all to pack price" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Set all to pack price?" });
  await expect(dialog).toContainText("2 copies have a price of their own.");
  await expect(dialog).toContainText("Paid now$18.40");
  await expect(dialog).toContainText("Paid after$1.20");
  await dialog.getByRole("button", { name: "Close" }).click();
  expect(site.owned[0]!.paid_copies).toBe(2); // closing changes nothing
  await open.click();
  await dialog.getByRole("button", { name: "Set all to $0.40" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("main")).toContainText("+$2.50 against what you paid");
  await expect(open).toHaveCount(0); // nothing left to set
  expect(site.owned[0]!.paid_copies).toBe(0);
});

test("copies and prices can be changed, down to the last copy", async ({ page, site }) => {
  site.own(0, 0, { quantity: 2, paid_each: "1.00" });
  site.own(1, 0);
  await signIn(page);
  await page.getByRole("button", { name: "Table" }).click();
  await page.getByRole("button", { name: "Test Ring" }).click();
  const dialog = page.getByRole("dialog", { name: "Test Ring" });
  const save = dialog.getByRole("button", { name: "Save price" });
  await expect(save).toBeDisabled(); // an untouched average must not overwrite the true total

  await dialog.getByLabel(/^What you paid/).fill("0.25");
  await save.click();
  await expect(dialog).toContainText("+$2.50");
  await dialog.getByRole("button", { name: "Remove one copy" }).click();
  await dialog.getByRole("button", { name: "Remove from collection" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Test Ring" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Test Bolt" })).toBeVisible();
  expect(site.owned.map((e) => e.name)).toEqual(["Test Bolt"]);
});

test("a card counts as from a pack until it is given a price of its own", async ({ page, site }) => {
  site.own(0, 0, { quantity: 2 });
  await signIn(page);
  await expect(page.getByRole("main")).toContainText("+$2.20 against what you paid");
  await page.getByRole("button", { name: /^Test Ring/ }).click();
  const dialog = page.getByRole("dialog", { name: "Test Ring" });
  const source = dialog.getByLabel("How you got it");
  const save = dialog.getByRole("button", { name: "Save price" });
  await expect(source).toHaveValue("pack");
  await expect(save).toBeDisabled();
  await source.selectOption("Bought single");
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("Enter a price in dollars");
  await dialog.getByLabel("What you paid for each").fill("1.00");
  await save.click();
  await expect(dialog).toContainText("+$1.00");
  expect(site.owned[0]!.paid_copies).toBe(2);
  await source.selectOption("From a pack");
  await save.click();
  await expect(dialog).toContainText("+$2.20");
  expect(site.owned[0]!.paid_copies).toBe(0);
});

test("the table sorts by any column, and an edited card stays open", async ({ page, site }) => {
  site.own(0, 0, { quantity: 1, paid_each: "1.00" });
  site.own(1, 0, { quantity: 1, paid_each: "3.00" });
  await signIn(page);
  await page.getByRole("button", { name: "Table" }).click();
  const heading = page.getByRole("columnheader", { name: "Paid each" });
  const first = page.getByRole("row").nth(1);
  await expect(page.getByRole("columnheader", { name: "Card" })).toHaveAttribute("aria-sort", "ascending");
  await heading.getByRole("button").click();
  await expect(heading).toHaveAttribute("aria-sort", "ascending");
  await expect(first).toContainText("Test Ring");
  await heading.getByRole("button").click();
  await expect(heading).toHaveAttribute("aria-sort", "descending");
  await expect(first).toContainText("Test Bolt");

  // The new price sends the card to the next page; its dialog stays, with the new numbers.
  site.pageSize = 1;
  await page.getByRole("button", { name: "Test Bolt" }).click();
  const dialog = page.getByRole("dialog", { name: "Test Bolt" });
  await dialog.getByLabel("What you paid").fill("0.50");
  await dialog.getByRole("button", { name: "Save price" }).click();
  await expect(first).toContainText("Test Ring");
  await dialog.getByRole("button", { name: "Add one copy" }).click();
  await expect(dialog.getByRole("button", { name: "Remove one copy" })).toBeVisible();
});

test("the collection can be searched and exported", async ({ page, site }) => {
  site.own(0, 0);
  site.own(1, 0);
  await signIn(page);
  await page.getByLabel("Search your collection by card name").fill("bolt");
  await expect(page.getByRole("button", { name: /^Test Ring/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Test Bolt/ })).toBeVisible();
  await page.getByLabel("card name or set code").fill("new 12");
  await expect(page.getByRole("button", { name: /^Test Ring/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Test Bolt/ })).toHaveCount(0);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  expect((await download).suggestedFilename()).toBe("mtg_collection_2026_01_02.csv");
});

test("the collection is filtered by what describes a card or a copy", async ({ page, site }) => {
  site.own(0, 0, { quantity: 2 });
  site.own(0, 1, { finish: "foil", condition: "LP" });
  site.own(1, 0);
  await signIn(page);
  const main = page.getByRole("main");
  const cards = main.getByRole("listitem");
  await expect(cards).toHaveCount(3);
  await page.getByRole("combobox", { name: "Type", exact: true }).selectOption("Artifact");
  await expect(cards).toHaveCount(2);
  await expect(main).toContainText("3 copies found, worth $12.50");
  await page.getByLabel("Finish").selectOption("Foil");
  await expect(cards).toHaveCount(1);
  await page.getByRole("button", { name: "Red" }).click();
  await expect(page.getByRole("button", { name: "Clear 3 filters" })).toBeVisible();
  await expect(main).toContainText("You own no card that matches all of that.");
  await expect(main).toContainText("$13.20"); // the whole collection's value stays

  await page.getByRole("button", { name: /^Clear/ }).click();
  await expect(cards).toHaveCount(3);
  await expect(page.getByRole("combobox", { name: "Type", exact: true })).toHaveValue("");
  await page.getByRole("button", { name: "Red" }).click();
  await expect(cards).toHaveCount(1); // colorless cards show only when colorless is chosen too
  await expect(cards).toContainText("Test Bolt");
  await page.getByRole("button", { name: "Colorless" }).click();
  await expect(cards).toHaveCount(3);
  await page.getByRole("button", { name: "Red" }).click();
  await expect(cards).toHaveCount(2);
  await page.getByRole("button", { name: "Colorless" }).click();
  await page.getByLabel("Rules text contains").fill("3 damage");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Test Bolt");
});

test("a collection keeps its search in the address, through a refresh and coming back", async ({ page, site }) => {
  site.own(0, 0, { quantity: 2 });
  site.own(1, 0);
  await signIn(page);
  const main = page.getByRole("main");
  await page.getByRole("combobox", { name: "Type", exact: true }).selectOption("Artifact");
  await main.getByRole("button", { name: "Table" }).click();
  await expect(page).toHaveURL("/collection/?type=Artifact&view=table");
  await expect(main.getByRole("row")).toHaveCount(2); // the headings, and one card

  await page.reload();
  await expect(page.getByRole("combobox", { name: "Type", exact: true })).toHaveValue("Artifact");
  await expect(main.getByRole("row")).toHaveCount(2);

  await page.getByRole("link", { name: "Decks" }).first().click();
  await expect(page).toHaveURL("/decks/");
  await page.goBack();
  await expect(page.getByRole("combobox", { name: "Type", exact: true })).toHaveValue("Artifact");
  await page.getByRole("button", { name: /^Clear/ }).click();
  await expect(page).toHaveURL("/collection/?view=table");
  await expect(main.getByRole("row")).toHaveCount(3);
});

test("a collection is filtered from a price, and a range the wrong way round is explained", async ({ page, site }) => {
  site.own(0, 0);
  site.own(0, 1, { finish: "foil" });
  site.own(1, 0);
  await signIn(page);
  const cards = page.getByRole("main").getByRole("listitem");
  await expect(cards).toHaveCount(3);
  await page.getByLabel("Price, at least").fill("5");
  await expect(cards).toHaveCount(1);
  await page.getByLabel("Price, at most").fill("1");
  await expect(page.getByText("The first is higher than the second.")).toBeVisible();
  await page.getByLabel("Price, at least").fill("five");
  await expect(page.getByText("Use dollars, such as 1.50.")).toBeVisible();
});

test("a server that is down is explained, and can be tried again", async ({ page, site }) => {
  site.own(0, 0);
  site.apiIsDown = true;
  await signIn(page);
  await expect(page.getByRole("alert").filter({ hasText: "could not be reached" })).toBeVisible();
  site.apiIsDown = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: /^Test Ring/ })).toBeVisible();
});

test("a whole collection is deleted only after a typed confirmation", async ({ page, site }) => {
  site.own(0, 0, { quantity: 2 });
  site.own(1, 0);
  await signIn(page);
  await page.getByLabel("card name or set code").fill("bolt");
  await expect(page.getByRole("button", { name: /^Test Ring/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Delete all" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete your collection?" });
  await expect(dialog).toContainText("all 3 copies of 2 cards"); // all of it, not the search
  const button = dialog.getByRole("button", { name: "Delete my collection" });
  await expect(button).toBeDisabled();
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export a copy" }).click();
  await download;
  expect(site.owned).toHaveLength(2);

  await dialog.getByLabel(/^Type "delete"/).fill("delete");
  await button.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Nothing here yet.")).toBeVisible();
  expect(site.owned).toEqual([]);
  await page.getByRole("button", { name: "Import a collection" }).click();
  await expect(page.getByRole("dialog")).toContainText("Choose a CSV");
});

test("several cards are chosen across searches and deleted together", async ({ page, site }) => {
  site.own(0, 0, { quantity: 3 });
  site.own(1, 0);
  site.own(2, 0);
  await signIn(page);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  const bar = page.getByRole("group", { name: "Selection" });
  const remove = bar.getByRole("button", { name: "Delete selected" });
  await expect(remove).toBeDisabled();
  await bar.getByRole("button", { name: "Select this page" }).click();
  await expect(bar.getByRole("status")).toHaveText("3 selected");
  await bar.getByRole("button", { name: "Unselect this page" }).click();

  const ring = page.getByRole("button", { name: /^Test Ring/ });
  await ring.click();
  await expect(ring).toHaveAttribute("aria-pressed", "true"); // chosen, not opened
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByLabel("card name or set code").fill("bolt");
  await page.getByLabel("card name or set code").press("Enter"); // puts the suggestions away
  await expect(ring).toHaveCount(0);
  await page.getByRole("button", { name: "Table" }).click();
  const bolt = page.getByRole("button", { name: "Test Bolt" });
  await page.getByRole("row", { name: /Test Bolt/ }).getByRole("cell").last().click();
  await expect(bolt).toHaveAttribute("aria-pressed", "true"); // anywhere on the row will do
  await bolt.click();
  await expect(bar.getByRole("status")).toHaveText("1 selected"); // the name counts once, not twice
  await bolt.press("Enter");
  await expect(bar.getByRole("status")).toHaveText("2 selected");

  await remove.click();
  const dialog = page.getByRole("dialog", { name: "Delete 4 copies?" });
  await expect(dialog.getByRole("listitem")).toHaveCount(2);
  await dialog.getByRole("button", { name: "Keep them" }).click();
  expect(site.owned).toHaveLength(3);
  await remove.click();
  await dialog.getByRole("button", { name: "Delete 4 copies" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(bar).toHaveCount(0);
  await page.getByLabel("card name or set code").fill("");
  await expect(page.getByRole("row")).toHaveCount(2); // the heading, and the card not chosen
  expect(site.owned.map((e) => e.name)).toEqual(["Day Side // Night Side"]);
});

test("cards that changed most in price this week stand above the collection", async ({ page, site }) => {
  site.own(0, 0);
  await signIn(page);
  await page.goto("/collection/");
  await expect(page.getByRole("button", { name: /^Test Ring/ })).toBeVisible();
  const week = page.getByRole("region", { name: "Price changes this week" });
  await expect(week).toHaveCount(0); // nothing changed: nothing is said
  const moved = (name: string, change_usd: number) => ({
    scryfall_id: name, name, code: "NEW 1", finish: "nonfoil" as const, copies: 1,
    since: "2026-12-16", before_usd: 5, price_usd: 5 + change_usd, change_usd,
  });
  site.movers["7"] = {
    days: 7, first_day: "2026-12-01",
    gainers: [moved("Test Ring", 3), moved("Test Bolt", 2), moved("Test Third", 1)],
    losers: [moved("Test Regret", -4)],
  };
  await page.reload();
  await expect(week.getByRole("listitem")).toHaveText([/Ring\+\$3\.00/, /Bolt\+\$2\.00/, /Regret-\$4\.00/]);
});

test("extras are cards you have two or more of, in any printing", async ({ page, site }) => {
  site.own(0, 0);
  site.own(0, 1, { finish: "foil" });
  site.own(1, 0);
  await signIn(page);
  const cards = page.getByRole("main").getByRole("listitem");
  await expect(cards).toHaveCount(3);
  await page.getByRole("button", { name: /^Extras/ }).click();
  await expect(cards).toHaveCount(2);
  await expect(page).toHaveURL("/collection/?extras=1");
  await page.getByRole("button", { name: /^Extras/ }).click();
  await expect(cards).toHaveCount(3);
});

test("the cards of one set, its name completed from the sets you own", async ({ page, site }) => {
  const [ring, bolt] = [site.own(0, 0), site.own(1, 0)];
  bolt.code = "MUL 33";
  bolt.set_name = "Multiverse Legends";
  await signIn(page);
  const main = page.getByRole("main");
  const cards = main.getByRole("listitem");
  await expect(cards).toHaveCount(2);
  const set = main.getByLabel("Set", { exact: true });
  await set.fill("mult");
  await expect(main.getByTestId("rest")).toHaveText("multiverse Legends");
  await page.keyboard.press("Tab");
  await expect(set).toHaveValue("Multiverse Legends");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText(bolt.name);
  await expect(page).toHaveURL("/collection/?set=Multiverse+Legends");
  await page.reload();
  await expect(set).toHaveValue("Multiverse Legends");
  await expect(cards).toHaveCount(1);
  await set.fill(ring.code.split(" ")[0]!.toLowerCase());
  await expect(cards).toContainText(ring.name);
  await main.getByRole("button", { name: "Clear filter" }).click();
  await expect(cards).toHaveCount(2);
});

test("a type that is not on the list can be typed", async ({ page, site }) => {
  site.own(0, 0);
  site.own(1, 0);
  await signIn(page);
  const cards = page.getByRole("main").getByRole("listitem");
  await page.getByRole("combobox", { name: "Type", exact: true }).selectOption("Type your own...");
  const typed = page.getByLabel("Type contains");
  await expect(typed).toBeFocused();
  await typed.fill("inst");
  await expect(cards).toHaveCount(1);
  await typed.fill(""); // still there to type in
  await expect(cards).toHaveCount(2);
  await typed.fill("inst");
  await expect(page).toHaveURL("/collection/?type=inst");
  await page.reload();
  await expect(typed).toHaveValue("inst");
  await page.getByRole("button", { name: "Back to the list of types" }).click();
  await expect(page.getByRole("combobox", { name: "Type", exact: true })).toHaveValue("");
  await expect(cards).toHaveCount(2);
});
