import type { Page } from "@playwright/test";
import { SITE } from "./addresses";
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
  await expect(page.getByRole("main")).toContainText("Resend delivers our emails");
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

const CODE = "pkce_made_up_code_for_browser_tests";

test("a reset link works in another browser, and only once the button is pressed", async ({ page, site }) => {
  site.emailCode = CODE;
  await page.goto(`/confirm/#token_hash=${CODE}&type=recovery`);
  const button = page.getByRole("button", { name: "Continue" });
  await expect(button).toBeVisible();
  await expect.poll(() => site.visits).toEqual([`${SITE}/confirm/`]); // counted without the code
  expect(site.linksUsed).toEqual([]); // a mail scanner that opens it uses nothing up
  await button.click();
  await expect(page).toHaveURL("/account/");
  await expect(page.getByRole("heading", { name: "Set a new password" })).toBeVisible();
  expect(site.linksUsed).toEqual(["recovery"]);
});

test("confirming an email signs the player in", async ({ page, site }) => {
  site.emailCode = CODE;
  await page.goto(`/confirm/#token_hash=${CODE}&type=email`);
  await page.getByRole("button", { name: "Confirm my email" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("link", { name: "Account" })).toBeVisible();
});

test.describe("a link that cannot be used", () => {
  test.use({ allowErrors: true }); // the browser logs a refused request as an error

  test("is explained, with a way on", async ({ page }) => {
    await page.goto("/confirm/");
    await expect(page.getByRole("heading", { name: "This link does not work" })).toBeVisible();
    await page.goto(`/confirm/#token_hash=${CODE}&type=email`);
    await page.getByRole("button", { name: "Confirm my email" }).click();
    await expect(page.getByText("That link has expired or was already used.")).toBeVisible();
    await expect(page.getByText("raw provider text")).toHaveCount(0);
    await page.getByRole("main").getByRole("link", { name: "Go to sign in" }).click();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });
});
