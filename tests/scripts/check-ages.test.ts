// npm run check:ages, offline: the age rule on a made-up lockfile.
// Sabotage for this group: in scripts/check-ages.ts set MIN_AGE_DAYS to 0.
// "flags a package published less than seven days before the lockfile" goes red.
import { describe, expect, it } from "vitest";
import { lockEntries, youngPackages } from "../../scripts/check-ages";

const lock = {
  packages: {
    "": { name: "x" },
    "node_modules/old": { version: "1.0.0" },
    "node_modules/@scope/young": { version: "2.0.0" },
    "node_modules/a/node_modules/old": { version: "1.0.0" },
    "node_modules/linked": { link: true },
    "node_modules/edge": { version: "3.0.0" },
  },
};
const times: Record<string, Record<string, string>> = {
  old: { "1.0.0": "2026-10-01T00:00:00Z" },
  "@scope/young": { "2.0.0": "2026-11-24T00:00:00Z" },
  edge: { "3.0.0": "2026-11-20T12:00:01Z" },
};
const reference = new Date("2026-11-27T12:00:00Z");

describe("check:ages", () => {
  it("lists each package and version once, skipping links and the root", () => {
    expect(lockEntries(lock)).toEqual([
      { name: "old", version: "1.0.0" },
      { name: "@scope/young", version: "2.0.0" },
      { name: "edge", version: "3.0.0" },
    ]);
  });

  it("flags a package published less than seven days before the lockfile", () => {
    const young = youngPackages(lockEntries(lock), times, reference);
    expect(young.map((y) => y.name)).toEqual(["@scope/young", "edge"]);
  });

  it("reports a package it could not date instead of passing it", () => {
    const young = youngPackages([{ name: "unknown", version: "1.0.0" }], times, reference);
    expect(young).toEqual([{ name: "unknown", version: "1.0.0", published: null }]);
  });
});
