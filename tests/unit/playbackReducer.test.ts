import { describe, expect, it } from "vitest";
import { playbackReducer } from "../../src/renderer/src/playback/playbackReducer";

describe("playbackReducer", () => {
  it("allows the video to play and pause while idle for operator preview", () => {
    const playing = playbackReducer(
      { phase: "idle", paused: true },
      { type: "TOGGLE_PAUSE" },
    );
    expect(playing).toEqual({ phase: "idle", paused: false });
    expect(playbackReducer(playing, { type: "TOGGLE_PAUSE" })).toEqual({
      phase: "idle",
      paused: true,
    });
  });
});
