import type { Page } from "@playwright/test";
import { SITE } from "./addresses";
import { expect, LEAKED_PASSWORD, PLAYER, signedOut, signIn, signOut, test } from "./stand_ins";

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

test("signing in before the page has started never puts the password in the address", async ({ page }) => {
  let start = () => {};
  const started = new Promise<void>((done) => (start = done));
  await page.route("**/_next/static/chunks/*.js", async (route) => {
    await started;
    await route.fallback();
  });
  const asked: string[] = [];
  page.on("request", (r) => r.isNavigationRequest() && r.frame() === page.mainFrame() && asked.push(r.url()));
  await page.goto("/sign_in/?next=%2Fcollection%2F", { waitUntil: "commit" });
  await page.getByLabel("Email").fill(PLAYER.email);
  await page.getByLabel("Password").fill(PLAYER.password);
  const button = page.getByRole("main").getByRole("button", { name: "Sign in" });
  await expect(button).toBeDisabled();
  await page.getByLabel("Password").press("Enter");
  start();
  await button.click(); // with what was typed before
  await expect(page.getByRole("heading", { name: "Collection" })).toBeVisible();
  expect(asked).toHaveLength(1); // the page was never sent off by the browser itself
});

test("creating an account says what is kept", async ({ page }) => {
  await page.goto("/sign_in/");
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page.getByRole("main")).toContainText("We keep your email address, your username, the collection");
  await expect(page.getByRole("main")).toContainText("Resend delivers our emails");
  await expect(page.getByRole("main")).toContainText("Other players never see it");
});

test("every form passes the check that you are a person, each time anew", async ({ page, site }) => {
  await page.goto("/sign_in/");
  const main = page.getByRole("main");
  await expect(main).toContainText("Cloudflare checks this form using your IP address");
  await page.getByLabel("Email").fill(PLAYER.email);
  await page.getByLabel("Password").fill("not the password");
  const submit = main.getByRole("button", { name: "Sign in", exact: true });
  await submit.click();
  await expect(main).toContainText("do not match an account");
  await page.getByRole("button", { name: "Forgot your password?" }).click();
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(main).toContainText("a reset link is on its way");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Password").fill(PLAYER.password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(main).toContainText("Check your email and open the link we sent");
  expect(site.humans).toEqual(["token", "recover", "signup"].map((p) => `POST /auth/v1/${p}`));

  site.checkRefuses = true;
  await page.getByRole("button", { name: "Sign in instead" }).click();
  await page.getByLabel("Password").fill(PLAYER.password);
  await submit.click();
  await expect(main).toContainText("The check that you are a person did not pass.");
  site.checkRefuses = false;
  await submit.click();
  await expect(page).toHaveURL("/dashboard/");
});

test("a blocked check is explained, and can be tried again", async ({ page, site }) => {
  site.checkIsBlocked = true;
  await page.goto("/sign_in/");
  await page.getByLabel("Email").fill(PLAYER.email);
  await page.getByLabel("Password").fill(PLAYER.password);
  const submit = page.getByRole("main").getByRole("button", { name: "Sign in" });
  await submit.click();
  await expect(page.getByText("Cloudflare could not check that you are a person.")).toBeVisible();
  site.checkIsBlocked = false;
  await submit.click();
  await expect(page).toHaveURL("/dashboard/");
});

for (const [code, words] of [
  ["110200", "Signing in works at mtgdeckwright.com, not at this address."],
  ["600010", "Cloudflare could not check that you are a person (code 600010)."],
] as const)
  test(`a check that fails with code ${code} says what is wrong`, async ({ page, site }) => {
    site.checkError = code;
    await page.goto("/sign_in/");
    await page.getByLabel("Email").fill(PLAYER.email);
    await page.getByLabel("Password").fill(PLAYER.password);
    await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText(words)).toBeVisible();
    expect(site.humans).toEqual([]);
  });

test("a check that stumbles at first is waited for", async ({ page, site }) => {
  site.checkError = "600010";
  site.checkErrors = 2;
  await signIn(page);
  expect(site.humans).toEqual(["POST /auth/v1/token"]);
});

test("a leaked password is refused, for a new account and for a new password", async ({ page, site }) => {
  const refusal = page.getByText("That password has appeared in a data leak");
  await page.goto("/sign_in/");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Email").fill(PLAYER.email);
  await page.getByLabel("Password").fill(LEAKED_PASSWORD);
  const create = page.getByRole("button", { name: "Create account", exact: true });
  await create.click();
  await expect(refusal).toBeVisible();
  expect(site.humans).toEqual([]); // nothing was sent to Supabase
  await page.getByLabel("Password").fill(PLAYER.password);
  await create.click();
  await expect(page.getByText("Check your email and open the link we sent")).toBeVisible();

  await signIn(page);
  await page.getByRole("link", { name: "Account" }).click();
  await page.getByLabel("New password").fill(LEAKED_PASSWORD);
  const change = page.getByRole("button", { name: "Change password" });
  await change.click();
  await expect(refusal).toBeVisible();
  expect(site.passwordChanges).toBe(0);
  site.leakListIsDown = true; // nobody is kept out because the list cannot be reached
  await change.click();
  await expect(page.getByText("Your password is changed.")).toBeVisible();
  expect(site.passwordChanges).toBe(1);
});

test("a player without a username chooses one first, and it stands in for the email", async ({ page, site }) => {
  site.username = null;
  await page.goto("/sign_in/?next=%2Fcollection%2F");
  await page.getByLabel("Email").fill(PLAYER.email);
  await page.getByLabel("Password").fill(PLAYER.password);
  await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Choose a username" })).toBeVisible();
  const field = page.getByLabel("Username");
  const save = page.getByRole("button", { name: "Save username" });
  await field.fill("no spaces");
  await save.click();
  expect(await field.evaluate((e: HTMLInputElement) => e.validity.patternMismatch)).toBe(true);
  await field.fill("Taken_Name");
  await save.click();
  await expect(page.getByText("That username is not available. Try another.")).toBeVisible();
  expect(site.username).toBeNull();
  await field.fill("New_Name");
  await save.click();
  await expect(page.getByRole("heading", { name: "Collection" })).toBeVisible();
  const account = page.getByRole("navigation").getByRole("link", { name: "New_Name, Account" });
  await expect(account).toHaveText(/New_Name/);
  await expect(page.locator("body")).not.toContainText(PLAYER.email);
  await account.click();
  await expect(page.getByRole("heading", { name: "New_Name" })).toBeVisible();
  await expect(page.getByText(PLAYER.email)).toBeVisible(); // the one page that shows it
  await page.goto("/dashboard/");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible(); // asked only once
  await expect(page.locator("body")).not.toContainText(PLAYER.email);
});

test("a username can be changed, then not again for a year", async ({ page, site }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Account" }).click();
  const field = page.getByLabel("New username");
  const change = page.getByRole("button", { name: "Change username" });
  await field.fill(PLAYER.username);
  await expect(change).toBeDisabled(); // nothing to change, so nothing is used up
  await field.fill("Taken_Name");
  await change.click();
  await expect(page.getByText("That username is not available. Try another.")).toBeVisible();
  await field.fill("New_Name");
  await change.click();
  await expect(page.getByText("Your username is changed.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "New_Name" })).toBeVisible();
  await expect(page.getByRole("navigation").getByRole("link", { name: "New_Name" })).toBeVisible();
  expect(site.username).toBe("New_Name");
  await page.reload();
  await expect(page.getByText("You can change it again on Dec 23, 2027.")).toBeVisible();
  await expect(field).toHaveCount(0);
});

test("a player without a username can still sign out or delete the account", async ({ page, site }) => {
  site.username = null;
  await page.goto("/sign_in/");
  await page.getByLabel("Email").fill(PLAYER.email);
  await page.getByLabel("Password").fill(PLAYER.password);
  await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Choose a username" })).toBeVisible();
  await page.getByRole("link", { name: "Account" }).click();
  await expect(page.getByRole("button", { name: "Delete my account" })).toBeVisible();
  await expect(page.getByLabel("Username")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await signedOut(page);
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
  await expect(page).toHaveURL("/dashboard/");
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
  await expect(page).toHaveURL("/dashboard/");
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
