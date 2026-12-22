import type { Page } from "@playwright/test";
import { expect, PLAYER, signIn, test } from "./stand_ins";

const signedOut = (page: Page) =>
  page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Sign in" });
const saved = "Object.keys(localStorage).length";

test("a wrong password is refused in plain words", async ({ page }) => {
  await page.goto("./sign_in/");
  await page.getByLabel("Email").fill(PLAYER.email);
  await page.getByLabel("Password").fill("not the password");
  await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("That email and password do not match an account.")).toBeVisible();
  await expect(page.getByText("raw provider text")).toHaveCount(0);
});

test("creating an account says what is kept", async ({ page }) => {
  await page.goto("./sign_in/");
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
  await expect(signedOut(page)).toBeVisible();
  expect(await page.evaluate(saved)).toBe(0);
  await page.goto("./collection/");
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
  await expect(signedOut(page)).toBeVisible();
  expect(site.accountDeleted).toBe(true);
  expect(await page.evaluate(saved)).toBe(0);
});
