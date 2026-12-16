import { describe, expect, it } from "vitest";
import {
  resolveSync,
  displayClockCs,
  isRevealed,
  replayWindow,
} from "../../src/renderer/src/core/syncModel";

const heat = {
  number: 1,
  entries: [
    { place: 1, team: "A", cs: 12000 },
    { place: 2, team: "B", cs: 12064 },
    { place: 3, team: "C", cs: 12100 },
  ],
};

describe("syncModel", () => {
  it("derives crossings from an anchor", () => {
    expect(resolveSync(heat, { marks: { 0: 50 } })?.crossings).toEqual([
      50, 50.64, 51,
    ]);
  });
  it("uses only the first-place mark and ignores other entry marks", () => {
    expect(resolveSync(heat, { marks: { 0: 50, 1: 50.5 } })?.crossings).toEqual(
      [50, 50.64, 51],
    );
    expect(resolveSync(heat, { marks: { 1: 50.5 } })).toBeNull();
  });
  it("clamps clock and reveals nearest frame", () => {
    const sync = resolveSync(heat, { marks: { 0: 50 } })!;
    expect(displayClockCs(heat, sync, 50)).toBe(12000);
    expect(displayClockCs(heat, sync, -70)).toBe(0);
    expect(isRevealed(sync, 1, 50.64, 60)).toBe(true);
  });
  it("clamps replay window", () => {
    const sync = resolveSync(heat, { marks: { 0: 50 } })!;
    expect(replayWindow(sync, 60, 3, 2)).toEqual({ start: 47, end: 53 });
  });
});
