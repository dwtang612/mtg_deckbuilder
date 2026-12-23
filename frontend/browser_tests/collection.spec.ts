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

test("a server that is down is explained, and can be tried again", async ({ page, site }) => {
  site.own(0, 0);
  site.apiIsDown = true;
  await signIn(page);
  await expect(page.getByRole("alert").filter({ hasText: "could not be reached" })).toBeVisible();
  site.apiIsDown = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: /^Test Ring/ })).toBeVisible();
});
