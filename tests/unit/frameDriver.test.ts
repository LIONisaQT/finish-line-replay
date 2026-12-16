import { describe, expect, it } from "vitest";
import {
  clampVideoTime,
  nextFrameTime,
} from "../../src/renderer/src/playback/frameDriver";

describe("nextFrameTime", () => {
  it("steps one frame and clamps at the beginning of the video", () => {
    expect(nextFrameTime(3, 30, 10, 1, 1)).toBeCloseTo(3.05);
    expect(nextFrameTime(0, 30, 10, -1, 1)).toBe(0);
  });

  it("clamps a seek before the video end", () => {
    expect(nextFrameTime(9.99, 30, 10, 1, 1)).toBe(9.999);
  });
});

describe("clampVideoTime", () => {
  it("clamps video seeks to the seekable duration", () => {
    expect(clampVideoTime(-2, 10)).toBe(0);
    expect(clampVideoTime(12, 10)).toBe(9.999);
    expect(clampVideoTime(12, Number.NaN)).toBe(12);
  });
});
