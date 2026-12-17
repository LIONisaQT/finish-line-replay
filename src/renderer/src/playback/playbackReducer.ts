export type PlaybackPhase =
  "idle" | "ready" | "pass1x" | "hold" | "slowmo" | "ended";
export type PlaybackState = { phase: PlaybackPhase; paused: boolean };
export type PlaybackEvent =
  | { type: "LOAD" }
  | { type: "START" }
  | { type: "TOGGLE_PAUSE" }
  | { type: "WINDOW_END" }
  | { type: "HOLD_DONE" }
  | { type: "SKIP" }
  | { type: "RESTART" }
  | { type: "VIDEO_END" }
  | { type: "READY" };

export function playbackReducer(
  state: PlaybackState,
  event: PlaybackEvent,
): PlaybackState {
  switch (event.type) {
    case "LOAD":
      return { phase: "ready", paused: true };
    case "START":
      return state.phase === "ready"
        ? { phase: "pass1x", paused: false }
        : state;
    case "TOGGLE_PAUSE":
      return { ...state, paused: !state.paused };
    case "WINDOW_END":
      if (state.phase === "pass1x") return { phase: "hold", paused: true };
      if (state.phase === "slowmo") return { phase: "ended", paused: true };
      return state;
    case "HOLD_DONE":
      return state.phase === "hold"
        ? { phase: "slowmo", paused: false }
        : state;
    case "SKIP":
      if (state.phase === "pass1x") return { phase: "hold", paused: true };
      if (state.phase === "slowmo") return { phase: "ended", paused: true };
      return state;
    case "RESTART":
      return { phase: "ready", paused: true };
    case "VIDEO_END":
      return { phase: "ended", paused: true };
    case "READY":
      return { phase: "ready", paused: true };
  }
}
