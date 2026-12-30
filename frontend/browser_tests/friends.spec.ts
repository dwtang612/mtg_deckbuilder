import { expect, signIn, signOut, test } from "./stand_ins";

const since = "2026-12-20";

test("a request is sent, taken back, and refused for a name nobody has", async ({ page, site }) => {
  await signIn(page);
  await page.getByRole("navigation").getByRole("button", { name: "Friends" }).click();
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
  const button = page.getByRole("navigation").getByRole("button", { name: /^Friends/ });
  await expect(button).toHaveAccessibleName("Friends, 2 waiting for your answer");
  await button.click();
  await expect(page.getByText("Asked Dec 20, 2026").first()).toBeVisible();
  await page.getByRole("button", { name: "Accept Ann" }).click();
  await expect(page.getByRole("region", { name: "Your friends" })).toContainText("Ann");
  await expect(button).toHaveAccessibleName("Friends, 1 waiting for your answer");
  await page.getByRole("button", { name: "Decline Ben" }).click();
  await expect(page.getByRole("region", { name: "Requests for you" })).toHaveCount(0);
  await expect(button).toHaveAccessibleName("Friends");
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
  await page.getByRole("button", { name: "More for Ann" }).click();
  await page.getByRole("button", { name: "Remove Ann" }).click();
  await expect(page.getByText("You will not be friends any more. They are not told.")).toBeVisible();
  await page.getByRole("button", { name: "Keep" }).click();
  expect(site.friends.friends).toHaveLength(2);
  await page.getByRole("button", { name: "More for Ben" }).click();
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

test("the address needs a sign-in, and opens the window", async ({ page, site }) => {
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
  await page.getByRole("button", { name: "Close friends" }).click();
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
  await page.getByLabel("Search this collection").press("Enter"); // puts the suggestions away
  await expect(main).toContainText("1 copy found");
  await expect(main.getByRole("button", { name: "Test Ring" })).toHaveCount(0);
  await page.getByRole("button", { name: /^Clear/ }).click();
  await expect(main.getByRole("button", { name: "Test Ring" })).toBeVisible();
});

test("a friend's collection can show only what you do not own", async ({ page, site }) => {
  site.friendCards = [site.own(0, 0), site.own(1, 0)];
  site.owned = site.owned.slice(0, 1);
  site.friends.friends = [{ username: "Ann", since }];
  await signIn(page);
  await page.goto("/friends/collection/?player=Ann");
  const cards = page.getByRole("main").getByRole("listitem");
  await expect(cards).toHaveCount(2);
  await page.getByRole("button", { name: "I don't own" }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Test Bolt");
  const set = page.getByLabel("Set", { exact: true });
  await set.fill("tes"); // the names of their sets, not of ours
  await expect(page.getByTestId("rest")).toHaveText("test Set");
  await page.keyboard.press("Tab");
  await expect(page).toHaveURL(/missing=1/);
  await expect(page).toHaveURL(/set=Test\+Set/);
  await expect(cards).toHaveCount(1);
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
  await expect(box).toHaveAccessibleDescription(/^Now, every friend can see your cards/);
  await box.click();
  await expect(box).toBeChecked();
  await expect(box).toHaveAccessibleDescription(/none of your cards/);
  expect(site.collectionPrivate).toBe(true);
  await page.goto("/friends/");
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
  await expect(page.getByText("Private collection")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "See the collection of Ann" })).toHaveCount(0);
  await page.getByRole("link", { name: "See the collection of Ben" }).click();
  await expect(page.getByRole("button", { name: /^Test Ring/ })).toBeVisible();
  site.friends.friends[1]!.private = true; // Ben closes it while the page is open
  await page.getByLabel("Finish").selectOption("nonfoil");
  await expect(page.getByRole("heading", { name: "Private" })).toBeVisible();
  await expect(page.getByText("Ben keeps their collection private. You are still friends.")).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("Test Ring");
});

test("no switch and no trades are offered until the server has them", async ({ page, site }) => {
  site.collectionPrivate = undefined;
  site.trades = undefined;
  site.friends.friends = [{ username: "Ann", since }];
  await signIn(page);
  await page.goto("/friends/");
  await page.getByRole("button", { name: "More for Ann" }).click();
  await expect(page.getByRole("button", { name: "Remove Ann" })).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /trade/i })).toHaveCount(0);
});

test("the window stays open from page to page, and closes when asked", async ({ page, site }) => {
  site.friends.friends = [{ username: "Ann", since }];
  await signIn(page);
  const button = page.getByRole("navigation").getByRole("button", { name: /^Friends/ });
  const friends = page.getByRole("dialog", { name: "Friends" });
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await button.click();
  await expect(page).toHaveURL("/collection/"); // over the page, not in place of it
  await expect(friends.getByText("Ann", { exact: true })).toBeVisible();
  await friends.getByLabel("Add a friend").fill("half_typed");
  site.friends.received = [{ username: "Ben", since }]; // asked while the window was open
  await page.getByRole("navigation").getByRole("link", { name: "Cards" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Cards" })).toBeVisible();
  await expect(friends.getByLabel("Add a friend")).toHaveValue("half_typed");
  await expect(friends.getByRole("button", { name: "Accept Ben" })).toBeVisible();
  // The page beside it still works.
  await page.getByLabel("Card name or set code").fill("bolt");
  await expect(page).toHaveURL(/q=bolt/);

  await friends.getByLabel("Add a friend").press("Escape");
  await expect(friends).toHaveCount(0);
  await button.click();
  await friends.getByRole("button", { name: "Close friends" }).click();
  await expect(friends).toHaveCount(0);
  await expect(button).toBeFocused();
  await button.click();
  await expect(friends).toBeVisible();
  await button.click();
  await expect(friends).toHaveCount(0);
});

for (const [size, width] of [["a wide screen", 1280], ["a phone", 360]] as const)
  test(`its old address opens the window once, not at every refresh, on ${size}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await signIn(page);
    await page.goto("/friends/");
    const friends = page.getByRole("dialog", { name: "Friends" });
    await expect(friends.getByText("Nobody yet.")).toBeVisible();
    await expect(page).toHaveURL("/dashboard/");
    await expect(friends).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    await expect(friends).toHaveCount(0);
  });

test("the window is moved by its title, and never out of reach", async ({ page }) => {
  await signIn(page);
  await page.getByRole("navigation").getByRole("button", { name: "Friends" }).click();
  const friends = page.getByRole("dialog", { name: "Friends" });
  const box = async () => (await friends.boundingBox())!;
  const header = (await page.getByRole("banner").boundingBox())!;
  const { width, height } = page.viewportSize()!;
  const start = await box();
  const drag = async (x: number, y: number) => {
    const from = await box();
    await page.mouse.move(from.x + 150, from.y + 20);
    await page.mouse.down();
    await page.mouse.move(from.x + 150 + x, from.y + 20 + y, { steps: 4 });
    await page.mouse.up();
  };
  await drag(-200, 0);
  await expect.poll(async () => (await box()).x).toBeCloseTo(start.x - 200, 0);
  await page.mouse.move(5, 300); // let go of: it no longer follows
  expect((await box()).x).toBeCloseTo(start.x - 200, 0);
  await drag(-5000, -5000);
  await expect.poll(async () => (await box()).x).toBeCloseTo(0, 0);
  expect((await box()).y).toBeCloseTo(header.height, 0);
  await drag(5000, 5000);
  await expect.poll(async () => (await box()).x).toBeGreaterThan(start.x);
  expect((await box()).x + start.width).toBeLessThanOrEqual(width + 1);
  expect((await box()).y + start.height).toBeCloseTo(height, 0);
  await page.setViewportSize({ width: 900, height: 700 });
  await expect.poll(async () => 900 - (await box()).x - (await box()).width).toBeLessThan(40);
});

test("the window closes with the sign-in", async ({ page, site }) => {
  site.friends.friends = [{ username: "Ann", since }];
  await signIn(page);
  await page.getByRole("navigation").getByRole("button", { name: "Friends" }).click();
  await expect(page.getByText("Ann", { exact: true })).toBeVisible();
  await signOut(page);
  const friends = page.getByRole("dialog", { name: "Friends" });
  await expect(friends).toHaveCount(0);
  await signIn(page);
  await expect(page.getByRole("navigation").getByRole("button", { name: "Friends" })).toBeVisible();
  await expect(friends).toHaveCount(0); // the next player opens their own
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test("the window gives way to the page that is asked for", async ({ page, site }) => {
    site.friendCards = [site.own(0, 0)];
    site.friends.friends = [{ username: "Ann", since }];
    await signIn(page);
    const nav = page.getByRole("navigation");
    const friends = page.getByRole("dialog", { name: "Friends" });
    await nav.getByRole("button", { name: "Friends" }).click();
    await friends.getByRole("link", { name: "See the collection of Ann" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Ann" })).toBeVisible();
    await expect(friends).toHaveCount(0);
    await nav.getByRole("link", { name: "Collection" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Collection" })).toBeVisible();
    await nav.getByRole("button", { name: "Friends" }).click();
    await expect(friends).toBeVisible();
    await nav.getByRole("link", { name: "Collection" }).click(); // the page right behind it
    await expect(friends).toHaveCount(0);
  });
});
