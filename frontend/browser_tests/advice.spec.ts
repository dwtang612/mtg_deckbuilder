import type { Page } from "@playwright/test";
import { ANTHROPIC_KEY, expect, signIn, test } from "./stand_ins";

const stored = (page: Page) => page.evaluate(() => JSON.stringify({ ...localStorage }));

async function openDeck(page: Page) {
  await page.goto("./decks/");
  await page.getByRole("button", { name: /^(Start a|New) deck$/ }).click();
  await page.getByLabel("Decklist").fill("1 Test Ring\n3 Test Bolt");
  await page.getByRole("button", { name: "Check deck" }).click();
  return page.getByRole("region", { name: "Advice from Claude" });
}

test("a review runs on the player's key, and is kept with the deck", async ({ page, site }) => {
  const advice = await openDeck(page);
  await expect(advice).toContainText("never stored there");
  await expect(advice.getByRole("button", { name: "Review this deck" })).toHaveCount(0);
  await advice.getByLabel("Anthropic API key").fill("sk-proj-some-other-company");
  await advice.getByRole("button", { name: "Save key" }).click();
  await expect(advice.getByRole("alert")).toContainText("start with sk-ant-");
  await advice.getByLabel("Anthropic API key").fill(` ${ANTHROPIC_KEY} `);
  await advice.getByRole("button", { name: "Save key" }).click();
  expect(site.aiRequests).toEqual([]); // saving a key spends nothing

  await advice.getByRole("button", { name: "Review this deck" }).click();
  const review = advice.getByRole("region", { name: "Review" });
  await expect(review).toContainText("A small deck with one good ring.");
  await expect(review).toContainText("Imagined Card");
  expect(site.aiRequests).toEqual([
    {
      path: "/deck/analyze",
      key: ANTHROPIC_KEY,
      body: { decklist: "1 Test Ring\n3 Test Bolt", format: "commander" },
    },
  ]);

  await page.reload();
  await expect(review).toContainText("A small deck with one good ring.");
  await page.getByLabel("Decklist").fill("1 Test Ring");
  await expect(advice).toHaveCount(0); // it was about another list
  await page.getByLabel("Decklist").fill("1 Test Ring\n3 Test Bolt");
  await expect(review).toBeVisible();
  expect(site.aiRequests).toHaveLength(1); // the player paid once

  await advice.getByRole("button", { name: "Remove your key" }).click();
  await expect(advice.getByLabel("Anthropic API key")).toHaveValue("");
  expect(await stored(page)).not.toContain(ANTHROPIC_KEY);
});

test("upgrades are shown with reasons, and saved as a new deck", async ({ page, site }) => {
  const advice = await openDeck(page);
  await advice.getByLabel("Anthropic API key").fill(ANTHROPIC_KEY);
  await advice.getByRole("button", { name: "Save key" }).click();
  await advice.getByLabel("What would you like to improve?").fill("more sides");
  await advice.getByLabel("Most per card").fill("cheap");
  await advice.getByRole("button", { name: "Suggest upgrades" }).click();
  await expect(advice.getByRole("alert")).toContainText("in dollars");
  expect(site.aiRequests).toEqual([]);
  await advice.getByLabel("Most per card").fill("$1.50");
  await advice.getByRole("button", { name: "Suggest upgrades" }).click();

  const upgrades = advice.getByRole("region", { name: "Upgrades" });
  await expect(upgrades.getByRole("list", { name: "Add 1" })).toContainText("It has two sides.");
  await expect(upgrades.getByRole("list", { name: "Cut 1" })).toContainText("One bolt too many.");
  await upgrades.getByText("Left out because they failed our check (1)").click();
  await expect(upgrades).toContainText("Add Imagined Card: No such card.");
  await expect(advice.getByRole("region", { name: "Review" })).toBeVisible(); // paid for already
  expect(site.aiRequests.map((r) => r.body)).toEqual([
    {
      decklist: "1 Test Ring\n3 Test Bolt",
      format: "commander",
      goal: "more sides",
      max_price_per_card: 1.5,
    },
  ]);

  await upgrades.getByRole("button", { name: "Save as a new deck" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("Test Ring, upgraded");
  await expect(page.getByLabel("Decklist")).toHaveValue(
    "Deck\n1 Test Ring\n2 Test Bolt\n1 Day Side // Night Side",
  );
  await page.getByRole("link", { name: "All decks" }).click();
  await page.getByRole("button", { name: "Test Ring, Commander, 4 cards" }).click();
  await expect(page.getByLabel("Decklist")).toHaveValue("1 Test Ring\n3 Test Bolt");
});

test.describe("when Claude refuses", () => {
  test.use({ allowErrors: true }); // the browser logs a refused request as an error

  test("the reason is shown, and signing out forgets the key", async ({ page, site }) => {
    await signIn(page);
    const advice = await openDeck(page);
    await advice.getByLabel("Anthropic API key").fill(ANTHROPIC_KEY);
    await advice.getByRole("button", { name: "Save key" }).click();
    site.aiFailure = { status: 401, detail: "Your Anthropic key was rejected." };
    await advice.getByRole("button", { name: "Review this deck" }).click();
    await expect(advice.getByRole("alert")).toHaveText("Your Anthropic key was rejected.");
    await expect(page.getByRole("link", { name: "Account" })).toBeVisible(); // still signed in
    expect(site.aiRequests).toHaveLength(1); // never retried on the player's money
    expect(site.unexpected).toEqual([]);

    await page.getByRole("link", { name: "Account" }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("navigation").getByRole("link", { name: "Sign in" })).toBeVisible();
    expect(await stored(page)).not.toContain(ANTHROPIC_KEY);
  });
});
