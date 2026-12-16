import { useEffect, useReducer, useRef } from "react";
import { playbackReducer, type PlaybackState } from "./playbackReducer";

export function usePlayback() {
  const [state, dispatch] = useReducer(playbackReducer, {
    phase: "idle",
    paused: true,
  } as PlaybackState);
  const holdTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (holdTimer.current != null) window.clearTimeout(holdTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (state.phase === "hold") {
      holdTimer.current = window.setTimeout(
        () => dispatch({ type: "HOLD_DONE" }),
        600,
      );
    }
  }, [state.phase]);

  return { state, dispatch };
}
