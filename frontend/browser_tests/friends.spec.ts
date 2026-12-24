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

test("a friend's cards are shown with today's prices, and nothing of what was paid", async ({ page, site }) => {
  site.own(0, 0, { quantity: 2, paid_each: "0.77" });
  site.own(1, 0);
  site.friendCards = site.owned;
  site.owned = [];
  site.friends.friends = [{ username: "Ann", since }];
  await signIn(page);
  await page.goto("/friends/");
  await page.getByRole("link", { name: "See the collection of Ann" }).click();
  await expect(page).toHaveURL("/friends/collection/?player=Ann");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Ann");
  await expect(main).toContainText("3 copies of 2 cards, worth");
  await main.getByRole("button", { name: /^Test Ring/ }).click();
  const dialog = page.getByRole("dialog", { name: "Test Ring" });
  await expect(dialog).toContainText("Copies2");
  await expect(dialog.getByRole("button")).toHaveCount(1); // only the one that closes it
  await dialog.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Table" }).click();
  await expect(main.getByRole("columnheader").last()).toContainText("Value");
  await expect(main.getByRole("columnheader")).toHaveCount(7);
  await expect(main).not.toContainText(/paid|gain|0\.77/i);
  for (const name of ["Select", "Import", "Export", "Delete all"])
    await expect(main.getByRole("button", { name })).toHaveCount(0);

  await page.getByLabel("Search this collection").fill("bolt");
  await expect(main).toContainText("1 copy found");
  await expect(main.getByRole("button", { name: "Test Ring" })).toHaveCount(0);
  await page.getByRole("button", { name: "Clear all" }).click();
  await expect(main.getByRole("button", { name: "Test Ring" })).toBeVisible();
});

test("a collection closes as soon as two players are no longer friends", async ({ page, site }) => {
  site.friendCards = [site.own(0, 0)];
  site.friends.friends = [{ username: "Ann", since }];
  await signIn(page);
  await page.goto("/friends/collection/?player=Ann");
  await expect(page.getByRole("button", { name: /^Test Ring/ })).toBeVisible();
  site.friends.friends = []; // Ann ended it while the page was open
  await page.getByLabel("Finish").selectOption("nonfoil");
  await expect(page.getByRole("heading", { name: "Not open to you" })).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("Test Ring");
});

test("a friend with no cards, and a collection that needs a sign-in", async ({ page, site }) => {
  site.friends.friends = [{ username: "Ann", since }];
  await page.goto("/friends/collection/?player=Ann");
  await page.getByRole("main").getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/sign_in/?next=%2Ffriends%2Fcollection%2F%3Fplayer%3DAnn");
  await signIn(page);
  await page.goto("/friends/collection/?player=Ann");
  await expect(page.getByText("Ann has no cards in their collection yet.")).toBeVisible();
});

test("a collection is made private and opened again", async ({ page, site }) => {
  await signIn(page);
  await page.goto("/friends/");
  const box = page.getByRole("checkbox", { name: "Keep my collection private" });
  await expect(box).not.toBeChecked(); // open to friends unless the player says otherwise
  await expect(box).toHaveAccessibleDescription("Now, every friend can see your cards.");
  await box.click();
  await expect(box).toBeChecked();
  await expect(box).toHaveAccessibleDescription(/none of your cards/);
  expect(site.collectionPrivate).toBe(true);
  await page.reload();
  await expect(box).toBeChecked();
  await page.getByLabel("Username").fill("Ann"); // other changes leave it as it is
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("Request sent to Ann.")).toBeVisible();
  await expect(box).toBeChecked();
  await box.click();
  await expect(box).not.toBeChecked();
  expect(site.collectionPrivate).toBe(false);
});

test("a friend's private collection says so, and closes while it is open", async ({ page, site }) => {
  site.friendCards = [site.own(0, 0)];
  site.friends.friends = [{ username: "Ann", since, private: true }, { username: "Ben", since }];
  await signIn(page);
  await page.goto("/friends/");
  await expect(page.getByText("Their collection is private.")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "See the collection of Ann" })).toHaveCount(0);
  await page.getByRole("link", { name: "See the collection of Ben" }).click();
  await expect(page.getByRole("button", { name: /^Test Ring/ })).toBeVisible();
  site.friends.friends[1]!.private = true; // Ben closes it while the page is open
  await page.getByLabel("Finish").selectOption("nonfoil");
  await expect(page.getByRole("heading", { name: "Private" })).toBeVisible();
  await expect(page.getByText("Ben keeps their collection private. You are still friends.")).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("Test Ring");
});

test("no switch is offered until the server has one", async ({ page, site }) => {
  site.collectionPrivate = undefined;
  await signIn(page);
  await page.goto("/friends/");
  await expect(page.getByText("Nobody yet.")).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
});
