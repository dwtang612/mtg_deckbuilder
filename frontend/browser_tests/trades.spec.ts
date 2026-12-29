import type { Page } from "@playwright/test";
import { expect, signIn, test, type StandIns } from "./stand_ins";

const since = "2026-12-20";

/** Ann owns three bolts at $0.70; the player two rings at $1.50 and a card without a price. */
function collections(site: StandIns): void {
  site.own(1, 0, { quantity: 3 });
  site.friendCards = site.owned;
  site.owned = [];
  site.own(0, 0, { quantity: 2, paid_each: "0.77" });
  site.own(2, 0).price_usd = null;
  site.friends.friends = [{ username: "Ann", since }];
}

const offer = (page: Page) => page.getByRole("form", { name: "The offer" });
const cards = (page: Page) => page.getByRole("region", { name: "Choose cards" });

test("a trade is put together from both collections, and sent", async ({ page, site }) => {
  collections(site);
  await signIn(page);
  await page.getByRole("navigation").getByRole("button", { name: "Friends" }).click();
  await page.getByRole("button", { name: "More for Ann" }).click();
  await page.getByRole("link", { name: "Offer Ann a trade" }).click();
  await expect(page).toHaveURL("/trades/offer/?player=Ann");
  await expect(page.getByRole("dialog", { name: "Friends" })).toHaveCount(0); // out of the way
  const send = offer(page).getByRole("button", { name: "Send offer" });
  await expect(send).toBeDisabled();

  const ring = cards(page).getByRole("button", { name: "Add Test Ring, NEW 12" });
  await ring.click();
  await ring.click();
  await expect(ring).toBeDisabled(); // that is all there are
  await cards(page).getByRole("button", { name: /^Add Day Side/ }).click();
  const give = offer(page).getByRole("region", { name: "You give" });
  await expect(give).toContainText("$3.00");
  await expect(give).toContainText("Not counting 1 copy without a price");

  await cards(page).getByRole("button", { name: "Their cards" }).click();
  await cards(page).getByLabel(/^Search /).fill("bolt");
  await cards(page).getByRole("button", { name: /^Add Test Bolt/ }).click();
  const get = offer(page).getByRole("region", { name: "You get" });
  await get.getByRole("button", { name: "One more Test Bolt" }).click();
  await expect(get).toContainText("$1.40");
  await expect(offer(page)).toContainText("Ann gets $1.60 more");

  await offer(page).getByLabel("Who pays the cash").selectOption("from Ann");
  await offer(page).getByLabel("Cash in dollars").fill("lots");
  await send.click();
  await expect(page.getByText("Write the cash as dollars")).toBeVisible();
  await offer(page).getByLabel("Cash in dollars").fill("1.60");
  await expect(offer(page)).toContainText("Even, counting $1.60 in cash from Ann");
  await give.getByRole("button", { name: /^Take out Day Side/ }).click();
  await send.click();

  await expect(page).toHaveURL("/trades/");
  const sent = page.getByRole("region", { name: "Waiting for their answer" });
  await expect(sent.getByRole("article", { name: "Trade with Ann" })).toContainText("open until Jan 6, 2027");
  await expect(sent.getByRole("button", { name: "Accept" })).toHaveCount(0);
  const key = { finish: "nonfoil", condition: "NM", language: "en", quantity: 2 };
  expect(site.offers).toEqual([{ path: "new", body: {
    username: "Ann", cash_usd: "1.60", cash_from_you: false,
    give: [{ ...key, scryfall_id: site.owned[0]!.scryfall_id }],
    get: [{ ...key, scryfall_id: site.friendCards[0]!.scryfall_id }],
  } }]); // no price: those are the server's to say
});

test("an offer is announced, and accepted", async ({ page, site }) => {
  collections(site);
  site.trade([site.owned[0]!], [site.friendCards[0]!], { get_today_usd: 9 });
  await signIn(page);
  const button = page.getByRole("navigation").getByRole("button", { name: /^Friends/ });
  await expect(button).toHaveAccessibleName("Friends, 1 waiting for your answer");
  await button.click();
  await page.getByRole("link", { name: "Trades 1 for you to answer" }).click();
  const trade = page.getByRole("article", { name: "Trade with Ann" });
  await expect(trade.getByRole("region", { name: "You give" })).toContainText("2 ×$1.50");
  await expect(trade.getByRole("region", { name: "You get" })).toContainText("$9.00 at today's prices");
  await expect(trade).toContainText("Ann gets $0.90 more");
  await trade.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByRole("region", { name: "Agreed" })).toContainText("These cards are set aside");
  await expect(button).toHaveAccessibleName("Friends");
  expect(site.owned[0]!.quantity).toBe(2);
});

test("an agreed trade is finished once both have said they traded", async ({ page, site }) => {
  collections(site);
  const trade = site.trade([site.owned[0]!], [site.friendCards[0]!], {
    status: "accepted", your_turn: false, cash_usd: 2,
  });
  await signIn(page);
  await page.goto("/trades/");
  const card = page.getByRole("article", { name: "Trade with Ann" });
  await card.getByRole("button", { name: "We traded" }).click();
  await expect(card).toContainText("what you paid for the ones you give, plus the $2.00 in cash");
  await card.getByRole("button", { name: "Not yet" }).click();
  await card.getByRole("button", { name: "We traded" }).click();
  await card.getByRole("button", { name: "Yes, we traded" }).click();
  await expect(card).toContainText("Both collections change once Ann says so too");
  await expect(card.getByRole("button", { name: "We traded" })).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Call off" })).toBeVisible();

  // The other way round: Ann said so first, and it waits for the player.
  Object.assign(trade, { you_confirmed: false, they_confirmed: true });
  await page.reload();
  await expect(page.getByRole("navigation").getByRole("button", { name: /^Friends/ })).toHaveAccessibleName(
    "Friends, 1 waiting for your answer",
  );
  const waiting = page.getByRole("region", { name: "For you to answer" });
  await expect(waiting).toContainText("Ann says the two of you have traded");
  await waiting.getByRole("button", { name: "We traded" }).click();
  await waiting.getByRole("button", { name: "Yes, we traded" }).click();
  await expect(page.getByText("You and Ann have traded, and both collections are up to date.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Past" })).toContainText("Ann · Traded Dec 22, 2026");
  await expect(page.getByRole("region", { name: "Agreed" })).toHaveCount(0);
});

test("a swap that cannot be made says why, and stays agreed", async ({ page, site }) => {
  collections(site);
  site.trade([site.owned[0]!], [], { status: "accepted", your_turn: false, they_confirmed: true });
  site.swapRefused = "Ann no longer has enough copies of Test Bolt, so nothing was changed.";
  await signIn(page);
  await page.goto("/trades/");
  await page.getByRole("button", { name: "We traded" }).click();
  await page.getByRole("button", { name: "Yes, we traded" }).click();
  await expect(page.getByText(site.swapRefused)).toBeVisible();
  await expect(page.getByRole("button", { name: "We traded" })).toBeVisible();
});

test("an offer is answered with a change", async ({ page, site }) => {
  collections(site);
  site.trade([site.owned[0]!], [], { cash_usd: 2, cash_from_you: false });
  await signIn(page);
  await page.goto("/trades/");
  await page.getByRole("link", { name: "Suggest a change" }).click();
  await expect(offer(page).getByLabel("Cash in dollars")).toHaveValue("2.00");
  await expect(offer(page).getByLabel("Who pays the cash")).toHaveValue("them");
  await offer(page).getByRole("button", { name: "One Test Ring fewer" }).click();
  await cards(page).getByRole("button", { name: "Their cards" }).click();
  await cards(page).getByRole("button", { name: /^Add Test Bolt/ }).click();
  await offer(page).getByRole("button", { name: "Send the change" }).click();
  const waiting = page.getByRole("region", { name: "Waiting for their answer" });
  await expect(waiting).toContainText("You get $1.20 more, counting $2.00 in cash from Ann");
  expect(site.offers[0]).toMatchObject({ path: "change", body: { revision: 1 } });
  expect(site.trades).toHaveLength(1);
});

test("declining and taking back are asked about first, and end up under past trades", async ({ page, site }) => {
  collections(site);
  site.trade([site.owned[0]!], []);
  site.trade([], [site.friendCards[0]!], { username: "Ben", your_turn: false });
  await signIn(page);
  await page.goto("/trades/");
  for (const [who, what] of [["Ann", "Decline"], ["Ben", "Take back"]] as const) {
    const trade = page.getByRole("article", { name: `Trade with ${who}` });
    await trade.getByRole("button", { name: what }).click();
    await trade.getByRole("button", { name: "Keep" }).click();
    await trade.getByRole("button", { name: what }).click();
    await trade.getByRole("button", { name: `${what} for good` }).click();
    await expect(trade).toHaveCount(0);
  }
  const past = page.getByRole("region", { name: "Past" });
  await expect(past).toContainText("Ann · Declined Dec 22, 2026");
  await past.getByText("Ben").click();
  await expect(past.getByText("Test Bolt")).toBeVisible();
  await expect(past.getByText("Called off")).toBeVisible();
});

test("an offer that changed meanwhile is shown again, not accepted", async ({ page, site }) => {
  collections(site);
  const trade = site.trade([], [site.friendCards[0]!]);
  await signIn(page);
  await page.goto("/trades/");
  await expect(page.getByText("3 ×")).toBeVisible();
  Object.assign(trade, { revision: 2 }); // Ann changed it while the page was open
  trade.get[0]!.quantity = 2;
  trade.get[0]!.available = false;
  await page.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText("This offer has changed since you opened it.")).toBeVisible();
  await expect(page.getByText("2 ×")).toBeVisible();
  await expect(page.getByText("Not enough copies to spare any more")).toBeVisible();
  expect(trade.status).toBe("open");
});

test("nothing can be picked from a private collection, only what its owner put in", async ({ page, site }) => {
  collections(site);
  site.friends.friends[0]!.private = true;
  await signIn(page);
  await page.goto("/friends/");
  await page.getByRole("link", { name: "Offer Ann a trade" }).click();
  await cards(page).getByRole("button", { name: "Their cards" }).click();
  await expect(cards(page)).toContainText("Ann keeps their collection private, so only they can add");
  await expect(cards(page).getByLabel(/^Search /)).toHaveCount(0);

  const trade = site.trade([], [site.friendCards[0]!], { private: true });
  await page.goto(`/trades/offer/?trade=${trade.id}`);
  const get = offer(page).getByRole("region", { name: "You get" });
  await expect(get.getByRole("button", { name: "One more Test Bolt" })).toBeDisabled();
  await get.getByRole("button", { name: "One Test Bolt fewer" }).click();
  await get.getByRole("button", { name: "One more Test Bolt" }).click(); // back to what was offered
  await expect(get.getByRole("button", { name: "One more Test Bolt" })).toBeDisabled();
});

test("an offer needs a friend, or to be open still", async ({ page, site }) => {
  collections(site);
  const closed = site.trade([], [site.friendCards[0]!], { status: "expired", your_turn: false });
  await signIn(page);
  await page.goto("/trades/offer/?player=Cat");
  await expect(page.getByRole("heading", { name: "Friends only" })).toBeVisible();
  await page.goto(`/trades/offer/?trade=${closed.id}`);
  await expect(page.getByRole("heading", { name: "No longer open" })).toBeVisible();
  await page.getByRole("link", { name: "Your trades" }).click();
  await expect(page.getByText("Expired Jan 5, 2027")).toBeVisible();
});
