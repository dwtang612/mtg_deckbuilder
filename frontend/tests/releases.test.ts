import { describe, expect, it } from "vitest";
import project from "../package.json";
import lock from "../package-lock.json";
import { GROUPS, RELEASES, shown, VERSION } from "@/lib/releases";

const size = (version: string) =>
  version.split(".").reduce((total, part) => total * 1000 + Number(part), 0);

describe("releases", () => {
  it("has one version number everywhere", () => {
    expect(project.version).toBe(RELEASES[0].version);
    expect(lock.version).toBe(project.version);
    expect(VERSION).toBe(shown(project.version));
  });

  it("lists them newest first, each with a day and something to say", () => {
    for (const [i, { version, day, title, ...changes }] of RELEASES.entries()) {
      expect(version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10)).toBe(day);
      expect(title).toBeTruthy();
      const groups = GROUPS.map(([group]) => changes[group]).filter((group) => group !== undefined);
      expect(groups.length).toBeGreaterThan(0);
      for (const group of groups) expect(group.length).toBeGreaterThan(0); // no empty heading
      const [, , fix] = version.split(".");
      if (fix !== "0") expect(changes.added).toBeUndefined(); // something new is a middle number
      const older = RELEASES[i + 1];
      if (older) {
        expect(size(version)).toBeGreaterThan(size(older.version));
        expect(day >= older.day).toBe(true);
      }
    }
  });

  it("shows the last number only for fixes", () => {
    expect([shown("1.1.0"), shown("1.0.0"), shown("1.1.2"), shown("1.10.0")]).toEqual([
      "1.1", "1.0", "1.1.2", "1.10",
    ]);
  });
});
