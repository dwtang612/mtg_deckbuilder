import { afterEach, describe, expect, it, vi } from "vitest";
import { errorMessage } from "@/lib/api";
import { forgetKey, keyProblem, providerKey, saveKey } from "@/lib/provider_key";

const KEY = "sk-ant-made-up-key-for-tests";
afterEach(() => vi.unstubAllGlobals());

describe("the player's Anthropic key", () => {
  it.each([KEY, `  ${KEY}\n`])("is accepted: %j", (text) => expect(keyProblem(text)).toBeNull());
  it.each(["", "sk-proj-1234567890123456", "sk-ant-short", `${KEY} extra`, `sk-ant-${"x".repeat(300)}`])(
    "is refused without being repeated: %j",
    (text) => {
      const problem = keyProblem(text);
      expect(problem).toMatch(/Anthropic API key/);
      if (text) expect(problem).not.toContain(text);
    },
  );
  it("is held until the page closes when the browser refuses storage", () => {
    const refuse = () => {
      throw new Error("refused");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
    saveKey(` ${KEY} `);
    expect(providerKey()).toBe(KEY);
    forgetKey();
    expect(providerKey()).toBe("");
  });
  it("hears when Anthropic is the one rate limiting it", () => {
    const detail = "Anthropic is rate limiting your key. Wait a moment and try again.";
    expect(errorMessage(429, { detail }, "5")).toBe(detail);
    expect(errorMessage(429, { detail: "Too many requests." }, "5")).toMatch(/5 seconds/);
  });
});
