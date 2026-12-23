import { expect, signIn, test } from "./stand_ins";

const LIST = "Commander\n1 Day Side // Night Side\n\nDeck\n1 Test Ring\n3 Test Bolt";

test("a visitor pastes a deck, fixes it, and finds it again later", async ({ page, site }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Decks" }).click();
  await page.getByRole("button", { name: "Start a deck" }).click();
  const list = page.getByLabel("Decklist");
  const check = page.getByRole("button", { name: "Check deck" });
  await check.click();
  await expect(page.getByRole("alert").filter({ hasText: "Paste a decklist first" })).toBeVisible();
  expect(site.decklists).toEqual([]);

  await expect(page).toHaveURL("/decks/?deck=new");
  await list.fill(`${LIST}\n1 Tset Ring`);
  await expect(page).toHaveURL(/\/decks\/\?deck=[0-9a-f-]{36}$/); // saved, so it has its own address
  await check.click();
  const verdict = page.getByRole("region", { name: "Verdict" });
  await expect(verdict).toContainText("1 thing to fix for Commander");
  await expect(verdict).toContainText("No card named 'Tset Ring'.");
  await list.fill(LIST);
  await expect(page.getByText("The list has changed since this check.")).toBeVisible();
  await check.click();
  await expect(verdict).toHaveText("Ready to play in Commander");
  await expect(page.getByRole("region", { name: "Numbers" })).toContainText("$3.60");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Day Side // Night Side");
  await expect(page.getByRole("region", { name: "Instants" })).toContainText("Test Bolt");

  // Leaving at once must not lose what was typed last.
  await page.getByLabel("Name").fill("Night shift");
  await page.getByRole("link", { name: "All decks" }).click();
  await page.getByRole("button", { name: "Night shift, Commander, 5 cards" }).click();
  await expect(list).toHaveValue(LIST);
  await expect(verdict).toBeVisible(); // checked again on opening, unasked
  await page.reload();
  await expect(verdict).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("Night shift");
});

test("changing the format is checked again, and marks the cards at fault", async ({ page }) => {
  await page.goto("/decks/");
  await page.getByRole("button", { name: "Start a deck" }).click();
  await page.getByLabel("Decklist").fill("4 Test Bolt");
  await page.getByLabel("Format").selectOption("modern");
  await page.getByRole("button", { name: "Check deck" }).click();
  await expect(page.getByText("1 thing to fix for Modern")).toBeVisible();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await page.getByRole("button", { name: "Test Bolt, 4 copies, Not legal" }).click();
  await expect(page.getByRole("dialog", { name: "Test Bolt" })).toContainText("deals 3 damage");
});

test("a deck outlives signing out, and goes only when deleted", async ({ page }) => {
  await signIn(page);
  await page.goto("/decks/");
  await page.getByRole("button", { name: "Start a deck" }).click();
  await page.getByLabel("Decklist").fill("1 Test Ring");
  await page.getByRole("button", { name: "Check deck" }).click();
  await expect(page.getByText("Ready to play in Commander")).toBeVisible();
  await page.getByLabel("Decklist").fill("2 Test Ring");
  await page.getByRole("link", { name: "Account" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("link", { name: "Decks" }).click();
  await page.getByRole("button", { name: "Test Ring, Commander, Not checked" }).click();
  await page.getByRole("button", { name: "Delete deck" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete deck" }).click();
  await expect(page.getByRole("button", { name: "Start a deck" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Start a deck" })).toBeVisible();
});

test("a check that cannot reach the server keeps the list", async ({ page, site }) => {
  await page.goto("/decks/");
  await page.getByRole("button", { name: "Start a deck" }).click();
  await page.getByLabel("Decklist").fill("1 Test Ring");
  site.apiIsDown = true;
  await page.getByRole("button", { name: "Check deck" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "could not be reached" })).toBeVisible();
  site.apiIsDown = false;
  await page.getByRole("button", { name: "Check deck" }).click();
  await expect(page.getByText("Ready to play in Commander")).toBeVisible();
});
