import { expect, test, type Browser, type Page } from "@playwright/test";
import { API, AUTH } from "../browser_tests/addresses";
import { StandIns } from "../browser_tests/stand_ins";
import { REAL_API } from "./address";

/** What went wrong in either browser or the API. Said after every test, also one that failed already. */
const errors: string[] = [];
test.afterEach(() => expect(errors, "errors in the browsers or the API").toEqual([]));

/** A player in a browser of their own. Sign-in and every request of the site go to the real API code;
 *  only pictures, Cloudflare's check and the visit counter are stand-ins. */
async function player(browser: Browser, name: "Ann" | "Ben") {
  const context = await browser.newContext();
  const page = await context.newPage();
  const others = new StandIns();
  let signIn = "";
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== API && url.origin !== AUTH) return others.answer(route);
    if (url.origin === API) signIn = route.request().headers()["authorization"] ?? signIn;
    const asked = `${name}: ${route.request().method()} ${url.pathname}`;
    try {
      const response = await route.fetch({ url: `${REAL_API}${url.pathname}${url.search}` });
      if (response.status() >= 500) errors.push(`${asked} ${response.status()}`);
      await route.fulfill({ response });
    } catch (e) {
      if (page.isClosed()) return;
      errors.push(`${asked} ${String(e).split("\n")[0]}`);
      await route.abort();
    }
  });
  await page.goto("/sign_in/?next=%2Fcollection%2F");
  await page.getByLabel("Email").fill(`${name.toLowerCase()}@example.test`);
  await page.getByLabel("Password").fill("made up password");
  await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Collection" })).toBeVisible();
  const friends = page.getByRole("navigation").getByRole("button", { name: /^Friends/ });
  /** Their cards, asked of the API beside the page: name -> copies and what those cost. */
  const owned = async (): Promise<Record<string, [number, number]>> => {
    const answer = await context.request.get(`${REAL_API}/api/inventory`, { headers: { authorization: signIn } });
    expect(answer.status()).toBe(200);
    const { items } = (await answer.json()) as { items: { name: string; quantity: number; paid_usd: number }[] };
    return Object.fromEntries(items.map((i) => [i.name, [i.quantity, i.paid_usd]]));
  };
  return { page, friends, context, others, owned };
}

test("two players become friends, trade, and both collections change", async ({ browser }) => {
  test.setTimeout(60_000);
  const [ann, ben] = await Promise.all([player(browser, "Ann"), player(browser, "Ben")]);
  expect(await ann.owned()).toEqual({ "Sol Ring": [2, 2.5] });
  expect(await ben.owned()).toEqual({ "Lightning Bolt": [3, 1.5] });

  // Friends.
  await ann.friends.click();
  await ann.page.getByLabel("Username").fill("Ben");
  await ann.page.getByRole("button", { name: "Send request" }).click();
  await expect(ann.page.getByText("Request sent to Ben.")).toBeVisible();
  await ben.page.reload();
  await expect(ben.friends).toHaveAccessibleName("Friends, 1 waiting for your answer");
  await ben.friends.click();
  await ben.page.getByRole("button", { name: "Accept Ann" }).click();
  await expect(ben.page.getByRole("region", { name: "Your friends" })).toContainText("Ann");

  // Ann offers one of her two rings and $1 for two of his bolts.
  await ann.page.goto("/trades/offer/?player=Ben");
  const cards = ann.page.getByRole("region", { name: "Choose cards" });
  const offer = ann.page.getByRole("form", { name: "The offer" });
  await cards.getByRole("button", { name: /^Add Sol Ring/ }).click();
  await cards.getByRole("button", { name: "Their cards" }).click();
  await cards.getByRole("button", { name: /^Add Lightning Bolt/ }).click();
  await offer.getByRole("button", { name: "One more Lightning Bolt" }).click();
  await offer.getByLabel("Cash in dollars").fill("1");
  await expect(offer).toContainText("Even, counting $1.00 in cash from you");
  await offer.getByRole("button", { name: "Send offer" }).click();
  await expect(ann.page.getByRole("region", { name: "Waiting for their answer" })).toContainText("Ben");

  // Ben accepts. Nothing has moved yet.
  await ben.page.goto("/trades/");
  await ben.page.getByRole("button", { name: "Accept" }).click();
  await expect(ben.page.getByRole("region", { name: "Agreed" })).toContainText("These cards are set aside");
  expect(await ben.owned()).toEqual({ "Lightning Bolt": [3, 1.5] });

  // They meet. Ann says so first; the cards move when Ben does.
  const weTraded = async (page: Page) => {
    await page.goto("/trades/");
    await page.getByRole("button", { name: "We traded" }).click();
    await page.getByRole("button", { name: "Yes, we traded" }).click();
  };
  await weTraded(ann.page);
  await expect(ann.page.getByText("Both collections change once Ben says so too")).toBeVisible();
  expect(await ann.owned()).toEqual({ "Sol Ring": [2, 2.5] });
  await weTraded(ben.page);
  await expect(ben.page.getByText("You and Ann have traded, and both collections are up to date.")).toBeVisible();

  // Ann's ring cost $1.25 and she added $1; Ben's two bolts cost $1 and he received $1.
  expect(await ann.owned()).toEqual({ "Lightning Bolt": [2, 2.25], "Sol Ring": [1, 1.25] });
  expect(await ben.owned()).toEqual({ "Lightning Bolt": [1, 0.5], "Sol Ring": [1, 0] });
  await ann.page.goto("/collection/");
  await expect(ann.page.getByText("Lightning Bolt").first()).toBeVisible();
  await ann.page.goto("/trades/");
  await expect(ann.page.getByRole("region", { name: "Past" })).toContainText("Ben · Traded");

  for (const { others, context } of [ann, ben]) {
    expect(others.unexpected, "requests nobody planned for").toEqual([]);
    await context.close();
  }
});
