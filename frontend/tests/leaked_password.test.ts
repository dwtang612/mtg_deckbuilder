import { afterEach, expect, it, vi } from "vitest";
import { isLeaked } from "@/lib/leaked_password";

// The SHA-1 of "password" is 5BAA6 followed by this.
const REST = "1E4C9B93F3F0682250B6CF8331B7EE68FD8";
const OTHER = "0018A45C4D1DEF81644B54AB7F969B88D65:12";
const answer = (body: string, status = 200) => {
  const lookup = vi.fn<typeof fetch>(async () => new Response(body, { status }));
  vi.stubGlobal("fetch", lookup);
  return lookup;
};
afterEach(() => vi.unstubAllGlobals());

it("finds a leaked password, sending only five characters of its hash", async () => {
  const lookup = answer(`${OTHER}\r\n${REST}:52373976\r\n`);
  expect(await isLeaked("password")).toBe(true);
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(lookup.mock.calls[0]![0]).toBe("https://api.pwnedpasswords.com/range/5BAA6");
  expect(JSON.stringify(lookup.mock.calls)).not.toContain(REST);
});
it.each([
  ["is not in the list", OTHER, 200],
  ["is only there as padding", `${REST}:0`, 200],
  ["cannot be looked up", "busy", 503],
])("lets a password through that %s", async (_why, body, status) => {
  answer(body, status);
  expect(await isLeaked("password")).toBe(false);
});
it("lets a password through when the lookup cannot be reached", async () => {
  vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("offline")));
  expect(await isLeaked("password")).toBe(false);
});
