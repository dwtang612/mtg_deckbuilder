import type { Page } from "@playwright/test";
import { expect, PLAYER, signedOut, signIn, signOut, test } from "./stand_ins";

const expectNothingSaved = (page: Page) =>
  expect.poll(() => page.evaluate(() => Object.keys(localStorage).length)).toBe(0);

test("a wrong password is refused in plain words", async ({ page }) => {
  await page.goto("/sign_in/");
  await page.getByLabel("Email").fill(PLAYER.email);
  await page.getByLabel("Password").fill("not the password");
  await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("That email and password do not match an account.")).toBeVisible();
  await expect(page.getByText("raw provider text")).toHaveCount(0);
});

test("creating an account says what is kept", async ({ page }) => {
  await page.goto("/sign_in/");
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page.getByRole("main")).toContainText("We keep your email address and the collection");
});

test("signing out leaves nothing behind", async ({ page, site }) => {
  site.own(0, 0);
  await signIn(page);
  await page.reload();
  await expect(page.getByRole("button", { name: /^Test Ring/ })).toBeVisible(); // still signed in
  await page.getByRole("link", { name: "Account" }).click();
  await expect(page.getByText(PLAYER.email)).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await signedOut(page);
  await expectNothingSaved(page);
  await page.goto("/collection/");
  await expect(page.getByRole("heading", { name: "Sign in first" })).toBeVisible();
  await expect(page.getByText("Test Ring")).toHaveCount(0);
});

test("deleting an account takes a typed confirmation", async ({ page, site }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Account" }).click();
  const button = page.getByRole("button", { name: "Delete my account" });
  await expect(button).toBeDisabled();
  expect(site.accountDeleted).toBe(false);
  await page.getByLabel(/^Type "delete"/).fill("delete");
  await button.click();
  await signedOut(page);
  expect(site.accountDeleted).toBe(true);
  await expectNothingSaved(page);
});

test("signing in goes back to the page it was asked from", async ({ page }) => {
  const signInHere = async () => {
    await page.getByLabel("Email").fill(PLAYER.email);
    await page.getByLabel("Password").fill(PLAYER.password);
    await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();
  };
  await page.goto("/cards/");
  await page.getByLabel("Card name or set code").fill("ring");
  await expect(page).toHaveURL("/cards/?q=ring");
  await page.getByRole("button", { name: /^Test Ring/ }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Sign in" }).click();
  await signInHere();
  await expect(page).toHaveURL("/cards/?q=ring");

  await signOut(page);
  await page.goto("/sign_in/?next=https://elsewhere.test/"); // someone else's link
  await signInHere();
  await expect(page).toHaveURL("/");
});

test("a slow sign-out leaves a player who has moved on where they are", async ({ page }) => {
  await signIn(page);
  let finish = () => {};
  const held = new Promise<void>((done) => (finish = done));
  await page.route("**/auth/v1/logout**", async (route) => {
    await held;
    await route.fallback();
  });
  await page.getByRole("link", { name: "Account" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("link", { name: "Decks" }).click();
  await page.getByRole("button", { name: "Start a deck" }).click();
  await page.getByLabel("Decklist").fill("1 Test Ring");
  finish();
  await expect(page.getByRole("navigation").getByRole("link", { name: "Sign in" })).toBeVisible();
  await page.getByRole("button", { name: "Check deck" }).click();
  await expect(page.getByText("Ready to play in Commander")).toBeVisible();
  await expect(page).toHaveURL(/^[^?]*\/decks\//);
});
