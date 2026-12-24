import { expect, signIn, signOut, test } from "./stand_ins";

const since = "2026-12-20";

test("a request is sent, taken back, and refused for a name nobody has", async ({ page, site }) => {
  await signIn(page);
  await page.getByRole("navigation").getByRole("link", { name: "Friends" }).click();
  await expect(page.getByText("Nobody yet.")).toBeVisible();
  const field = page.getByLabel("Username");
  const send = page.getByRole("button", { name: "Send request" });
  await field.fill("Nobody_Here");
  await send.click();
  await expect(page.getByText("No player has that username.")).toBeVisible();
  await expect(field).toHaveValue("Nobody_Here"); // to be corrected, not typed again
  await field.fill("Ann");
  await send.click();
  await expect(page.getByText("Request sent to Ann.")).toBeVisible();
  await expect(field).toHaveValue("");
  await page.getByRole("button", { name: "Cancel Ann" }).click();
  await expect(page.getByRole("region", { name: "Waiting for an answer" })).toHaveCount(0);
  expect(site.friends.sent).toEqual([]);
});

test("requests are announced, and accepted or declined", async ({ page, site }) => {
  site.friends.received = [{ username: "Ann", since }, { username: "Ben", since }];
  await signIn(page);
  const link = page.getByRole("navigation").getByRole("link", { name: /^Friends/ });
  await expect(link).toHaveAccessibleName("Friends, 2 waiting for your answer");
  await link.click();
  await expect(page.getByText("Asked Dec 20, 2026").first()).toBeVisible();
  await page.getByRole("button", { name: "Accept Ann" }).click();
  await expect(page.getByRole("region", { name: "Your friends" })).toContainText("Ann");
  await expect(link).toHaveAccessibleName("Friends, 1 waiting for your answer");
  await page.getByRole("button", { name: "Decline Ben" }).click();
  await expect(page.getByRole("region", { name: "Requests for you" })).toHaveCount(0);
  await expect(link).toHaveAccessibleName("Friends");
  expect(site.friends).toMatchObject({ friends: [{ username: "Ann" }], received: [] });
});

test("asking someone who has asked already makes friends", async ({ page, site }) => {
  await signIn(page);
  await page.goto("/friends/");
  await expect(page.getByText("Nobody yet.")).toBeVisible();
  site.friends.received = [{ username: "Ann", since }]; // while the page was open
  await page.getByLabel("Username").fill("Ann");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("You and Ann are friends.")).toBeVisible();
});

test("removing and blocking a friend are asked about first", async ({ page, site }) => {
  site.friends.friends = [{ username: "Ann", since }, { username: "Ben", since }];
  await signIn(page);
  await page.goto("/friends/");
  await page.getByRole("button", { name: "Remove Ann" }).click();
  await expect(page.getByText("You will not be friends any more. They are not told.")).toBeVisible();
  await page.getByRole("button", { name: "Keep" }).click();
  expect(site.friends.friends).toHaveLength(2);
  for (const what of ["Remove Ann", "Block Ben"]) {
    await page.getByRole("button", { name: what }).click();
    await expect(page.getByRole("button", { name: "Keep" })).toBeVisible();
    await page.getByRole("button", { name: what }).click();
    await expect(page.getByRole("button", { name: "Keep" })).toHaveCount(0);
  }
  await expect(page.getByText("Nobody yet.")).toBeVisible();
  await page.getByRole("button", { name: "Unblock Ben" }).click();
  await expect(page.getByRole("region", { name: "Blocked" })).toHaveCount(0);
  expect(site.friends).toEqual({ friends: [], received: [], sent: [], blocked: [] });
});

test("the page needs a sign-in, and returns to itself", async ({ page, site }) => {
  site.friends.friends = [{ username: "Ann", since }];
  await page.goto("/friends/");
  await expect(page.getByRole("heading", { name: "Sign in first" })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/sign_in/?next=%2Ffriends%2F");
  await signIn(page);
  await page.goto("/friends/");
  await expect(page.getByText("Ann", { exact: true })).toBeVisible();
  await signOut(page);
  await expect(page.getByText("Ann", { exact: true })).toHaveCount(0);
});
