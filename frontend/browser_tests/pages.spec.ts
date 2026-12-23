import { SITE } from "./addresses";
import { expect, signIn, test } from "./stand_ins";

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 } });
  const spill = "document.documentElement.scrollWidth - window.innerWidth";

  test("every page fits the screen", async ({ page, site }) => {
    site.own(0, 1, { quantity: 1000, finish: "foil", paid_each: "1.00" });
    for (const path of ["/", "/cards/?view=printings", "/decks/", "/sign_in/", "/collection/"]) {
      await page.goto(path);
      await expect(page.getByRole("heading").first()).toBeVisible();
      expect(await page.evaluate(spill), path).toBeLessThanOrEqual(0);
    }
    await page.goto("/decks/?deck=new");
    await page.getByLabel("Decklist").fill("1 Test Ring\n12 Day Side // Night Side\n1 A name nobody knows");
    await page.getByRole("button", { name: "Check deck" }).click();
    const verdict = page.getByRole("region", { name: "Verdict" });
    await expect(verdict).toBeInViewport();
    const header = (await page.getByRole("banner").boundingBox())!;
    expect((await verdict.boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height);
    for (const view of ["Wall", "List"]) {
      await page.getByRole("button", { name: view, exact: true }).click();
      expect(await page.evaluate(spill), `deck, ${view}`).toBeLessThanOrEqual(0);
    }
    await signIn(page);
    for (const path of ["/", "/cards/", "/decks/", "/collection/", "/account/"]) {
      await page.goto(path);
      await expect(page.getByRole("link", { name: "Account" })).toBeVisible();
      expect(await page.evaluate(spill), `${path} signed in`).toBeLessThanOrEqual(0);
    }
  });

  test("cards stand one to a row, under filters that need no button", async ({ page }) => {
    await page.goto("/cards/?format=vintage");
    await expect(page.getByLabel("Playable in")).toHaveValue("vintage");
    const cards = page.getByRole("main").getByRole("listitem");
    const [first, second] = [(await cards.nth(0).boundingBox())!, (await cards.nth(1).boundingBox())!];
    expect(second.y).toBeGreaterThan(first.y + first.height);
    expect(second.x).toBe(first.x);
  });
});

test("light at first; a choice of dark is kept, from the first paint", async ({ page }) => {
  const background = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  await page.goto("/");
  await expect.poll(background).toBe("rgb(246, 244, 239)");
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  await expect.poll(background).toBe("rgb(19, 21, 23)");

  // With the site's own files made empty, only the page itself runs: what is painted first.
  await page.route("**/*.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: "" }),
  );
  await page.goto("/decks/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.unroute("**/*.js");

  await page.goto("/cards/");
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  await expect.poll(background).toBe("rgb(246, 244, 239)");
  await page.reload();
  await expect.poll(background).toBe("rgb(246, 244, 239)");
});

test.describe("the security policy", () => {
  test.use({ allowErrors: true }); // breaking the rules is the point here

  test("comes with headers that keep other sites from framing this one", async ({ page }) => {
    const headers = (await page.goto("/sign_in/"))!.headers();
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    await expect(page.getByLabel("Email")).toBeVisible(); // and the site still works with them
  });

  test("stops added scripts and requests to other sites", async ({ page, site }) => {
    await page.goto("/");
    await expect(page.getByRole("heading").first()).toBeVisible();
    const result = await page.evaluate(async () => {
      const script = document.createElement("script");
      script.textContent = "document.title = 'broken into'";
      document.body.append(script);
      const sent = await fetch("https://elsewhere.test/").then(
        () => true,
        () => false,
      );
      return { title: document.title, sent };
    });
    expect(result.sent).toBe(false);
    expect(result.title).not.toBe("broken into");
    expect(site.unexpected).toEqual([]); // refused by the browser before it was ever sent
  });
});

test("every page offers a way to report a bug or an idea", async ({ page }) => {
  for (const path of ["/", "/cards/", "/sign_in/"]) {
    await page.goto(path);
    const report = page.getByRole("contentinfo").getByRole("link", { name: "Report a bug or idea" });
    await expect(report).toHaveAttribute("href", /^https:\/\/github\.com\/dwtang612\/mtg_deckbuilder\/issues\/new\?/);
  }
});

test("a shared link shows our own picture, not a card", async ({ page }) => {
  for (const [path, title] of [["/", "Deckwright"], ["/cards/", "Cards | Deckwright"]] as const) {
    await page.goto(path);
    const tag = (name: string) => page.locator(`meta[property="${name}"], meta[name="${name}"]`);
    await expect(tag("og:title")).toHaveAttribute("content", title);
    await expect(tag("og:image")).toHaveAttribute("content", "https://mtgdeckwright.com/link_preview.png");
    await expect(tag("twitter:image")).toHaveAttribute("content", "https://mtgdeckwright.com/link_preview.png");
    await expect(tag("twitter:card")).toHaveAttribute("content", "summary_large_image");
  }
  const picture = await page.request.get("/link_preview.png");
  expect(picture.headers()["content-type"]).toBe("image/png");
  const bytes = await picture.body();
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
});

test("the logo is in the browser tab, and in the header without crowding it", async ({ page }) => {
  await signIn(page);
  const icon = await page.locator('link[rel="icon"]').getAttribute("href");
  const picture = await page.request.get(icon ?? "missing");
  expect(picture.headers()["content-type"]).toBe("image/svg+xml");
  const nav = page.getByRole("navigation", { name: "Main" });
  const logo = nav.getByRole("link", { name: "Deckwright" });
  for (const width of [360, 389, 390, 639, 640, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    const [left, right] = [await logo.boundingBox(), await nav.getByRole("link", { name: "Cards" }).boundingBox()];
    expect(left && right && left.x + left.width <= right.x, `room at ${width}`).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});

test("turning the phone while the page is fading is not an error", async ({ page }) => {
  await page.goto("/cards/");
  await page.getByRole("button", { name: /^Test Ring/ }).waitFor();
  for (const width of [900, 700, 900, 700]) {
    await page.evaluate(() => document.querySelector<HTMLButtonElement>('[aria-label^="Switch between"]')!.click());
    await page.setViewportSize({ width, height: 740 });
  }
});

test("the home page opens with our own drawing, in both themes", async ({ page }) => {
  await page.goto("/");
  const opening = page.getByRole("region", { name: "Deckwright", exact: true });
  await expect(opening.getByRole("heading", { level: 1, name: "Deckwright" })).toBeVisible();
  await expect(opening.getByRole("link", { name: "Search cards" })).toBeVisible();
  await expect(opening).toHaveCSS("background-color", "rgb(237, 234, 226)");
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  await expect(opening).toHaveCSS("background-color", "rgb(19, 21, 23)");
  await expect(page.locator('img[src*="scryfall"]')).toHaveCount(0);
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});

test("visits are counted by page, without searches or sign-in codes", async ({ page, site }) => {
  await page.goto("/cards/?q=ring");
  await expect.poll(() => site.visits).toContain(`${SITE}/cards/`);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Decks" }).click();
  await expect.poll(() => site.visits).toContain(`${SITE}/decks/`);
  await page.goto("/decks/?deck=new&code=one_time_code#part");
  await expect.poll(() => site.visits.length).toBeGreaterThan(2);
  expect(site.visits.join()).not.toMatch(/[?#]|ring|code/);
  await expect(page.getByText("Vercel counts visits for us, without cookies")).toBeVisible();
});
