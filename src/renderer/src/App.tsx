import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createDefaultAppState, useStore } from "./store/store";
import { parseTimes, type Heat } from "./core/parseTimes";
import {
  resolveSync,
  displayClockCs,
  isRevealed,
  replayWindow,
} from "./core/syncModel";
import { formatClock, relativeVideoPath } from "./core/format";
import { clampVideoTime, nextFrameTime } from "./playback/frameDriver";
import type { PlaybackPhase } from "./playback/playbackReducer";
import { usePlayback } from "./playback/usePlayback";
import { VoiceListener } from "./voice/voiceListener";

declare global {
  interface Window {
    api: any;
    __test: {
      revealLog: Array<{ index: number; mediaTime: number }>;
      currentFrameIndex: () => number;
    };
  }
}

type ToastSeverity = "info" | "success" | "warning" | "error";
type ToastMessage = { message: string; severity: ToastSeverity };

function createToast(
  message: string,
  severity: ToastSeverity = "info",
): ToastMessage {
  return { message, severity };
}

export default function App() {
  const store = useStore();
  const [clockCs, setClockCs] = useState(0);
  const [mediaTime, setMediaTime] = useState(0);
  const [fps, setFps] = useState(30);
  const [duration, setDuration] = useState(0);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const [revealed, setRevealed] = useState<number[]>([]);
  const [toast, setToast] = useState<ToastMessage | null>(() => {
    const message =
      localStorage.getItem("finishline-times") &&
      !localStorage.getItem("finishline-times-path")
        ? "Choose the times file once to reconnect its saved video mappings."
        : null;
    return message ? createToast(message, "warning") : null;
  });
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const [loadedState, setLoadedState] = useState<{
    path: string;
    request: number;
  } | null>(null);
  const [readyVideoPath, setReadyVideoPath] = useState<string | null>(null);
  const [heatPlaybackRequest, setHeatPlaybackRequest] = useState<{
    number: number;
    request: number;
  } | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const startupRestoreStarted = useRef(false);
  const stateLoadRequest = useRef(0);
  const heatPlaybackRequestId = useRef(0);
  const handledHeatPlaybackRequest = useRef(0);
  const expectedVideoPath = useRef<string | null>(null);
  const revealLog = useRef<Array<{ index: number; mediaTime: number }>>([]);
  const frameStepQueue = useRef(Promise.resolve());
  const frameStepVersion = useRef(0);
  const scrubSeekVersion = useRef(0);
  const scrubbing = useRef(false);
  const { state: playback, dispatch } = usePlayback();
  const requestHeatSelection = useCallback(
    (number: number) => {
      const currentStore = useStore.getState();
      if (!currentStore.heats.some((h) => h.number === number)) return false;
      currentStore.selectHeat(number);
      dispatch({ type: "RESTART" });
      setHeatPlaybackRequest({
        number,
        request: ++heatPlaybackRequestId.current,
      });
      return true;
    },
    [dispatch],
  );
  const selectHeatNumber = useCallback((number: number) => {
    if (requestHeatSelection(number)) {
      setToast(createToast(`Heard: heat ${number}`, "success"));
    } else {
      setToast(createToast(`Heat ${number} not found`, "warning"));
    }
  }, [requestHeatSelection]);

  useEffect(() => {
    const listener = new VoiceListener({
      onHeatCommand: selectHeatNumber,
      onUnintelligible: () =>
        setToast(
          createToast(
            "Voice command was inaudible or unintelligible.",
            "warning",
          ),
        ),
      onError: (error) => {
        console.error("Voice listener unavailable", error);
        setToast(
          createToast(
            `Voice listener unavailable: ${error instanceof Error ? error.message : String(error)}`,
            "warning",
          ),
        );
      },
    });
    void listener.start();
    return () => listener.stop();
  }, [selectHeatNumber]);

  const heat = useMemo(
    () => store.heats.find((h) => h.number === store.selectedHeat) ?? null,
    [store.heats, store.selectedHeat],
  );
  const heatState = heat
    ? store.appState.heats[String(heat.number)]
    : undefined;
  const video = heatState?.video;
  const savedAnchorMark = heatState?.marks["0"];
  const anchorMark =
    typeof savedAnchorMark === "number" && Number.isFinite(savedAnchorMark)
      ? savedAnchorMark
      : null;
  const sync = useMemo(
    () =>
      heat
        ? resolveSync(heat, {
            marks: anchorMark === null ? {} : { 0: anchorMark },
          })
        : null,
    [heat, anchorMark],
  );
  const selectedHeatNumber = heat?.number ?? null;
  const leadInSec = store.appState.settings.leadInSec;
  const tailSec = store.appState.settings.tailSec;

  useEffect(() => {
    window.__test = {
      revealLog: revealLog.current,
      currentFrameIndex: () => {
        const video = videoRef.current;
        if (!video) return 0;
        const canvas = document.createElement("canvas");
        canvas.width = 1;
        canvas.height = 1;
        const context = canvas.getContext("2d");
        context?.drawImage(video, 0, 0, 1, 1);
        return Math.round(video.currentTime * fps);
      },
    };
  }, [fps]);

  useEffect(() => {
    if (startupRestoreStarted.current) return;
    startupRestoreStarted.current = true;

    const saved = localStorage.getItem("finishline-times");
    if (saved) {
      const parsed = parseTimes(saved);
      store.setHeats(
        parsed.heats,
        parsed.warnings.map((w) => w.message),
      );
    }

    const savedPath = localStorage.getItem("finishline-times-path");
    if (!savedPath) return;
    store.setTimesPath(savedPath);
    if (!window.api) return;
    window.api
      .watchTimes(savedPath)
      .then(({ text }: { text: string }) => {
        const parsed = parseTimes(text);
        store.setHeats(
          parsed.heats,
          parsed.warnings.map((w) => w.message),
        );
        localStorage.setItem("finishline-times", text);
      })
      .catch((error: unknown) => {
        console.error("Unable to reopen saved times file", error);
        setToast(
          createToast(
            `Unable to reopen saved times file: ${error instanceof Error ? error.message : String(error)}`,
            "error",
          ),
        );
      });
  }, []);

  useEffect(() => {
    const timesPath = store.timesPath;
    const request = ++stateLoadRequest.current;
    if (!timesPath || !window.api) return;
    let active = true;
    window.api
      .loadState(timesPath)
      .then((saved: any) => {
        if (!active) return;
        store.setAppState(
          saved?.version === 1 ? saved : createDefaultAppState(),
        );
        setLoadedState({ path: timesPath, request });
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error("Unable to load saved app state", error);
        store.setAppState(createDefaultAppState());
        setLoadedState({ path: timesPath, request });
        setToast(
          createToast(
            `Unable to load saved app state: ${error instanceof Error ? error.message : String(error)}`,
            "error",
          ),
        );
      });
    return () => {
      active = false;
    };
  }, [store.timesPath]);

  useEffect(() => {
    const element = videoRef.current;
    if (!video?.path) {
      expectedVideoPath.current = null;
      setReadyVideoPath(null);
      setDuration(0);
      setMediaTime(0);
      setScrubTime(null);
      setClockCs(0);
      setRevealed([]);
      if (element) {
        element.pause();
        element.removeAttribute("src");
        element.load();
      }
      return;
    }
    if (!element) return;
    let active = true;
    expectedVideoPath.current = null;
    setReadyVideoPath(null);
    setDuration(0);
    setMediaTime(0);
    const loadVideo = (path: string) => {
      if (!active) return;
      expectedVideoPath.current = video.path;
      element.src = `media://file/${encodeURIComponent(path)}`;
      element.load();
    };
    window.api
      ?.probe(video.path)
      .then((info: any) => {
        if (!active) return;
        setFps(info.avgFrameRate || 30);
        return window.api.ensurePlayable(video.path, info).then((result: any) => {
          if (!active) return;
          loadVideo(result?.path ?? video.path);
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error("Unable to prepare selected video", error);
        loadVideo(video.path);
      });
    return () => {
      active = false;
    };
  }, [video?.path]);

  useEffect(() => {
    if (selectedHeatNumber !== null) dispatch({ type: "READY" });
  }, [selectedHeatNumber, dispatch]);

  useEffect(() => {
    const element = videoRef.current;
    if (
      !heat ||
      !element ||
      playback.phase !== "ready" ||
      element.readyState < HTMLMediaElement.HAVE_METADATA
    )
      return;
    const startTime = sync
      ? replayWindow(sync, duration || element.duration, leadInSec, tailSec)
          .start
      : 0;
    const target = clampVideoTime(startTime, element.duration);
    element.currentTime = target;
    setMediaTime(target);
    setRevealed([]);
    setClockCs(sync ? displayClockCs(heat, sync, target) : 0);
  }, [playback.phase, heat, sync, duration, leadInSec, tailSec]);

  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    const onMetadata = () => {
      const mediaDuration = Number.isFinite(element.duration)
        ? element.duration
        : 0;
      setDuration(mediaDuration);
      if (
        video?.path &&
        expectedVideoPath.current === video.path &&
        element.readyState >= HTMLMediaElement.HAVE_METADATA
      ) {
        setReadyVideoPath(video.path);
      }
      if (!heat || playback.phase !== "ready") return;
      const startTime = sync
        ? replayWindow(sync, mediaDuration, leadInSec, tailSec).start
        : 0;
      const target = clampVideoTime(startTime, mediaDuration);
      element.currentTime = target;
      setMediaTime(target);
      setRevealed([]);
      setClockCs(sync ? displayClockCs(heat, sync, target) : 0);
    };
    element.addEventListener("loadedmetadata", onMetadata);
    if (element.readyState >= HTMLMediaElement.HAVE_METADATA) onMetadata();
    return () => element.removeEventListener("loadedmetadata", onMetadata);
  }, [heat, video?.path, playback.phase, sync, leadInSec, tailSec]);

  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    let frameHandle = 0;
    const callback = () => {
      const v = element.currentTime;
      setMediaTime(v);
      if (heat && sync) {
        setClockCs(displayClockCs(heat, sync, v));
        const next = sync.crossings
          .map((_, i) => i)
          .filter((i) => isRevealed(sync, i, v, fps));
        setRevealed((previous) => {
          for (const i of next)
            if (!previous.includes(i))
              revealLog.current.push({ index: i, mediaTime: v });
          return next;
        });
        const windowSpan = replayWindow(
          sync,
          duration || element.duration || 0,
          store.appState.settings.leadInSec,
          store.appState.settings.tailSec,
        );
        if (
          (playback.phase === "pass1x" || playback.phase === "slowmo") &&
          v >= windowSpan.end - 0.01
        ) {
          dispatch({ type: "WINDOW_END" });
        }
      }
      frameHandle = element.requestVideoFrameCallback(callback);
    };
    if ("requestVideoFrameCallback" in element)
      frameHandle = element.requestVideoFrameCallback(callback);
    return () => {
      if ("cancelVideoFrameCallback" in element)
        element.cancelVideoFrameCallback(frameHandle);
    };
  }, [heat, sync, duration, fps, playback.phase]);

  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    element.playbackRate =
      playback.phase === "slowmo" ? store.appState.settings.slowMoRate : 1;
    element.muted = playback.phase === "slowmo";
    if (!playback.paused) {
      element.play().catch((error: unknown) => {
        console.error("Unable to start video playback", error);
        setToast(
          createToast(
            `Unable to start video playback: ${error instanceof Error ? error.message : String(error)}`,
            "warning",
          ),
        );
      });
    }
    else element.pause();
  }, [playback.phase, playback.paused, store.appState.settings.slowMoRate]);

  useEffect(() => {
    if (playback.phase === "slowmo" && sync && duration) {
      const span = replayWindow(
        sync,
        duration,
        store.appState.settings.leadInSec,
        store.appState.settings.tailSec,
      );
      if (videoRef.current) videoRef.current.currentTime = span.start;
      setRevealed([]);
    }
  }, [playback.phase]);

  useEffect(() => {
    let idleTimer: number;
    const showCursor = () => {
      document.body.classList.remove("cursor-hidden");
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(
        () => document.body.classList.add("cursor-hidden"),
        3000,
      );
    };
    window.addEventListener("mousemove", showCursor);
    showCursor();
    return () => window.removeEventListener("mousemove", showCursor);
  }, []);

  useEffect(() => {
    window.addEventListener("pointerup", finishScrubbing);
    window.addEventListener("pointercancel", finishScrubbing);
    return () => {
      window.removeEventListener("pointerup", finishScrubbing);
      window.removeEventListener("pointercancel", finishScrubbing);
    };
  }, []);

  function stepFrame(direction: -1 | 1, count: number) {
    const element = videoRef.current;
    if (!element) return;
    if (
      element.readyState < HTMLMediaElement.HAVE_METADATA ||
      !Number.isFinite(fps) ||
      fps <= 0
    ) {
      setToast(
        createToast(
          "Wait for the video to finish loading before stepping frames.",
          "warning",
        ),
      );
      return;
    }

    element.pause();
    if (!playback.paused) dispatch({ type: "TOGGLE_PAUSE" });
    scrubSeekVersion.current++;
    setScrubTime(null);
    const requestVersion = frameStepVersion.current;
    frameStepQueue.current = frameStepQueue.current
      .then(async () => {
        if (
          videoRef.current !== element ||
          requestVersion !== frameStepVersion.current
        )
          return;
        const nextTime = nextFrameTime(
          element.currentTime,
          fps,
          element.duration,
          direction,
          count,
        );
        if (Math.abs(element.currentTime - nextTime) < 1e-9) return;

        await new Promise<void>((resolve, reject) => {
          const cleanup = () => {
            element.removeEventListener("seeked", onSeeked);
            element.removeEventListener("error", onError);
          };
          const onSeeked = () => {
            cleanup();
            resolve();
          };
          const onError = () => {
            cleanup();
            reject(
              new Error("The video could not seek to the requested frame."),
            );
          };
          element.addEventListener("seeked", onSeeked, { once: true });
          element.addEventListener("error", onError, { once: true });
          try {
            element.currentTime = nextTime;
          } catch (error) {
            cleanup();
            reject(error);
          }
        });
        setMediaTime(element.currentTime);
      })
      .catch((error: unknown) => {
        console.error("Unable to step video frame", error);
        setToast(
          createToast(
            `Unable to step video frame: ${error instanceof Error ? error.message : String(error)}`,
            "error",
          ),
        );
      });
  }

  function seekVideo(time: number) {
    const element = videoRef.current;
    if (!element || element.readyState < HTMLMediaElement.HAVE_METADATA) {
      setToast(
        createToast(
          "Wait for the video to finish loading before seeking.",
          "warning",
        ),
      );
      return;
    }
    if (!Number.isFinite(time)) return;

    const requestVersion = ++scrubSeekVersion.current;
    frameStepVersion.current++;
    element.pause();
    if (!playback.paused) dispatch({ type: "TOGGLE_PAUSE" });
    const target = clampVideoTime(time, element.duration);
    setScrubTime(target);
    setMediaTime(target);
    const onSeeked = () => {
      if (requestVersion !== scrubSeekVersion.current) {
        element.removeEventListener("seeked", onSeeked);
        return;
      }
      if (element.seeking) return;
      element.removeEventListener("seeked", onSeeked);
      setMediaTime(element.currentTime);
      if (!scrubbing.current) setScrubTime(null);
    };
    element.addEventListener("seeked", onSeeked);
    try {
      element.currentTime = target;
    } catch (error) {
      element.removeEventListener("seeked", onSeeked);
      console.error("Unable to seek video", error);
      setToast(
        createToast(
          `Unable to seek video: ${error instanceof Error ? error.message : String(error)}`,
          "error",
        ),
      );
    }
  }

  function finishScrubbing() {
    if (!scrubbing.current) return;
    scrubbing.current = false;
    const element = videoRef.current;
    if (!element?.seeking) {
      if (element) setMediaTime(element.currentTime);
      setScrubTime(null);
    }
  }

  function startSequence() {
    if (!sync) {
      if (!store.operator) store.toggleOperator();
      setToast(createToast("Calibrate an entry before starting", "warning"));
      return;
    }
    dispatch({ type: "START" });
  }

  function togglePlayback() {
    if (playback.phase === "ready") {
      startSequence();
    } else if (playback.phase === "ended") {
      dispatch({ type: "RESTART" });
    } else if (playback.phase !== "hold") {
      dispatch({ type: "TOGGLE_PAUSE" });
    }
  }

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "o") store.toggleOperator();
      if (event.key === " ") {
        event.preventDefault();
        togglePlayback();
      }
      if (event.key.toLowerCase() === "r") dispatch({ type: "RESTART" });
      if (event.key.toLowerCase() === "s") dispatch({ type: "SKIP" });
      if (
        (event.key === "PageUp" || event.key === "[") &&
        store.selectedHeat != null
      )
        navigateHeat(-1);
      if (
        (event.key === "PageDown" || event.key === "]") &&
        store.selectedHeat != null
      )
        navigateHeat(1);
      if (event.key.toLowerCase() === "m") markFirstPlace();
      if (
        (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
        videoRef.current &&
        (playback.phase === "ready" || playback.paused)
      ) {
        event.preventDefault();
        const direction = event.key === "ArrowLeft" ? -1 : 1;
        stepFrame(direction, event.shiftKey ? 10 : 1);
      }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  function navigateHeat(direction: number) {
    const index = store.heats.findIndex((h) => h.number === store.selectedHeat);
    const next = store.heats[index + direction];
    if (next) requestHeatSelection(next.number);
  }

  function markFirstPlace() {
    if (!heat?.entries[0] || !videoRef.current) return;
    const marks = { 0: videoRef.current.currentTime };
    const appState = {
      ...store.appState,
      heats: {
        ...store.appState.heats,
        [String(heat.number)]: { ...(heatState ?? { marks: {} }), marks },
      },
    };
    store.setAppState(appState);
  }

  function clearCalibration() {
    if (!heat) return;
    const appState = {
      ...store.appState,
      heats: {
        ...store.appState.heats,
        [String(heat.number)]: { ...(heatState ?? { marks: {} }), marks: {} },
      },
    };
    store.setAppState(appState);
  }

  async function chooseTimes() {
    if (!window.api) return;
    const picked = await window.api.openTimesFile();
    if (!picked) return;
    const changedPath = store.timesPath !== picked.path;
    store.setTimesPath(picked.path);
    localStorage.setItem("finishline-times-path", picked.path);
    if (changedPath) store.setAppState(createDefaultAppState());
    const watched = await window.api.watchTimes(picked.path);
    const parsed = parseTimes(watched.text);
    store.setHeats(
      parsed.heats,
      parsed.warnings.map((w) => w.message),
    );
    localStorage.setItem("finishline-times", watched.text);
  }

  async function chooseVideo() {
    if (!window.api) {
      setToast(createToast("Video picker is unavailable.", "error"));
      return;
    }
    if (!store.timesPath) {
      setToast(
        createToast(
          "Choose the times file once to reconnect saved video mappings.",
          "warning",
        ),
      );
      return;
    }
    if (
      loadedState?.path !== store.timesPath ||
      loadedState.request !== stateLoadRequest.current
    ) {
      setToast(
        createToast(
          "Wait for the saved video mappings to finish loading.",
          "warning",
        ),
      );
      return;
    }
    if (!heat) {
      setToast(
        createToast(
          "Load a times file and select a heat before choosing a video.",
          "warning",
        ),
      );
      return;
    }
    try {
      const path = await window.api.pickVideo();
      if (!path) return;
      const info = await window.api.probe(path);
      const appState = {
        ...store.appState,
        heats: {
          ...store.appState.heats,
          [String(heat.number)]: {
            video: { path: info.path, size: info.size, mtimeMs: info.mtimeMs },
            marks: {},
          },
        },
      };
      store.setAppState(appState);
      const videoName = info.path.split(/[\\/]/).pop() ?? info.path;
      setToast(
        createToast(`${videoName} assigned to heat ${heat.number}.`, "success"),
      );
    } catch (error) {
      console.error("Unable to assign video", error);
      setToast(
        createToast(
          `Unable to assign video: ${error instanceof Error ? error.message : String(error)}`,
          "error",
        ),
      );
    }
  }

  useEffect(() => {
    if (
      !store.timesPath ||
      loadedState?.path !== store.timesPath ||
      loadedState.request !== stateLoadRequest.current
    )
      return;
    const timesPath = store.timesPath;
    const timer = window.setTimeout(() => {
      window.api
        ?.saveState(timesPath, store.appState)
        .catch((error: unknown) => {
          console.error("Unable to save app state", error);
          setToast(
            createToast(
              `Unable to save app state: ${error instanceof Error ? error.message : String(error)}`,
              "error",
            ),
          );
        });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [store.appState, store.timesPath, loadedState]);

  useEffect(() => {
    if (!window.api) return;
    const cleanup = window.api.onTimesChanged(({ text }: { text: string }) => {
      const parsed = parseTimes(text);
      store.setHeats(
        parsed.heats,
        parsed.warnings.map((w) => w.message),
      );
      localStorage.setItem("finishline-times", text);
    });
    return cleanup;
  }, []);

  useEffect(() => {
    if (
      !heatPlaybackRequest ||
      heatPlaybackRequest.number !== selectedHeatNumber
    )
      return;
    if (heatPlaybackRequest.request <= handledHeatPlaybackRequest.current)
      return;
    if (
      store.timesPath &&
      (loadedState?.path !== store.timesPath ||
        loadedState.request !== stateLoadRequest.current)
    )
      return;
    if (!video?.path) {
      handledHeatPlaybackRequest.current = heatPlaybackRequest.request;
      return;
    }

    const element = videoRef.current;
    if (
      !element ||
      expectedVideoPath.current !== video.path ||
      readyVideoPath !== video.path ||
      element.readyState < HTMLMediaElement.HAVE_METADATA ||
      playback.phase !== "ready"
    )
      return;

    handledHeatPlaybackRequest.current = heatPlaybackRequest.request;
    dispatch({ type: "START" });
  }, [
    heatPlaybackRequest,
    selectedHeatNumber,
    store.timesPath,
    loadedState,
    video?.path,
    readyVideoPath,
    playback.phase,
    dispatch,
  ]);

  const operatorDrawerProps: OperatorDrawerProps = {
    chooseTimes,
    chooseVideo,
    selectHeat: requestHeatSelection,
    heat,
    markFirstPlace,
    clearCalibration,
    anchorMark,
    mediaTime,
    duration,
    fps,
    canSeek: Boolean(video?.path),
    scrubTime,
    playbackPaused: playback.paused,
    playbackPhase: playback.phase,
    onSeek: seekVideo,
    onScrubStart: () => {
      scrubbing.current = true;
    },
    onSeekEnd: finishScrubbing,
    onStepFrame: stepFrame,
    onTogglePlayback: togglePlayback,
  };

  if (!heat) {
    return (
      <main className="presentation">
        <div className="heat-title">HEAT LIST EMPTY</div>
        {toast && (
          <div
            className={`toast toast-${toast.severity}`}
            role={toast.severity === "error" ? "alert" : "status"}
          >
            {toast.message}
          </div>
        )}
        {store.operator && <OperatorDrawer {...operatorDrawerProps} />}
      </main>
    );
  }

  return (
    <main className="presentation">
      <video
        ref={videoRef}
        className="video"
        playsInline
        onEnded={() => {
          if (!sync && playback.phase === "pass1x")
            dispatch({ type: "VIDEO_END" });
        }}
      />
      <div className="safe-frame">
        <div className="heat-title">HEAT {heat.number}</div>
        <div className="clock">{formatClock(clockCs)}</div>
        {!video && (
          <div className="no-video">
            <b>No video assigned</b>
          </div>
        )}
        <div className="results">
          {heat.entries.map(
            (entry, index) =>
              (!video ||
                revealed.includes(index) ||
                playback.phase === "ended") && (
                <div
                  className={`result-row placement-${entry.place}`}
                  key={`${index}-${entry.place}`}
                >
                  <div className="result-row-content">
                    <b>{entry.place}</b>
                    <span>{entry.team}</span>
                    <time>{formatClock(entry.cs)}</time>
                  </div>
                </div>
              ),
          )}
        </div>
        {playback.phase === "pass1x" && <div className="badge">1x</div>}
        {playback.phase === "slowmo" && (
          <div className="badge">
            SLOW MOTION {store.appState.settings.slowMoRate}x
          </div>
        )}
        {toast && (
          <div
            className={`toast toast-${toast.severity}`}
            role={toast.severity === "error" ? "alert" : "status"}
          >
            {toast.message}
          </div>
        )}
      </div>
      {store.operator && <OperatorDrawer {...operatorDrawerProps} />}
    </main>
  );
}

type OperatorDrawerProps = {
  chooseTimes: () => void;
  chooseVideo: () => void;
  selectHeat: (number: number) => void;
  heat: Heat | null;
  markFirstPlace: () => void;
  clearCalibration: () => void;
  anchorMark: number | null;
  mediaTime: number;
  duration: number;
  fps: number;
  canSeek: boolean;
  scrubTime: number | null;
  playbackPaused: boolean;
  playbackPhase: PlaybackPhase;
  onSeek: (time: number) => void;
  onScrubStart: () => void;
  onSeekEnd: () => void;
  onStepFrame: (direction: -1 | 1, count: number) => void;
  onTogglePlayback: () => void;
};

function OperatorDrawer(props: OperatorDrawerProps) {
  const store = useStore();
  const sliderMax = Math.max(props.duration, 0.001);
  const sliderValue = Math.min(props.scrubTime ?? props.mediaTime, sliderMax);
  const frameStep = props.fps > 0 ? 1 / props.fps : 1 / 30;
  const playLabel = props.playbackPaused ? "Play" : "Pause";
  const playTitle =
    props.playbackPhase === "ready"
      ? "Start sequence"
      : props.playbackPhase === "ended"
        ? "Restart sequence"
        : playLabel;

  return (
    <aside className="drawer">
      <div className="drawer-top">
        <section className="operator-controls">
          <h2>FLR Operator</h2>
          <button onClick={props.chooseTimes}>Choose times file</button>
          <button onClick={props.chooseVideo}>
            {props.heat
              ? `Choose video for heat ${props.heat.number}`
              : "Choose video"}
          </button>
        </section>
        {props.heat && (
          <section className="calibration-controls">
            <h3>Calibration</h3>
            <div>
              First place:{" "}
              {props.heat.entries[0]
                ? props.heat.entries[0].team
                : "No entries"}
            </div>
            <div>
              Current frame:{" "}
              {props.canSeek
                ? `${Math.floor(props.mediaTime * props.fps)} at ${props.mediaTime.toFixed(3)} s`
                : "--:--"}
            </div>
            <div>
              Calibration frame:{" "}
              {props.anchorMark === null ? (
                <span className="calibration-unset">Not set</span>
              ) : (
                `${Math.floor(props.anchorMark * props.fps)} at ${props.anchorMark.toFixed(3)} s`
              )}
            </div>
            <button
              disabled={!props.canSeek || !props.heat.entries[0]}
              onClick={props.markFirstPlace}
            >
              Calibrate heat {props.heat.number}
            </button>
            <button
              disabled={props.anchorMark === null}
              onClick={props.clearCalibration}
            >
              Clear calibration
            </button>
          </section>
        )}
      </div>
      <section className="video-controls">
        <h3>Video playback</h3>
        <input
          className="timeline"
          aria-label="Seek video"
          type="range"
          min={0}
          max={sliderMax}
          step={frameStep}
          value={sliderValue}
          disabled={!props.canSeek || props.duration <= 0}
          onChange={(event) => props.onSeek(event.currentTarget.valueAsNumber)}
          onPointerDown={(event) => {
            props.onScrubStart();
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerUp={props.onSeekEnd}
          onPointerCancel={props.onSeekEnd}
          onLostPointerCapture={props.onSeekEnd}
          onKeyUp={props.onSeekEnd}
        />
        <div className="timeline-labels">
          <span>
            {props.canSeek ? `${props.mediaTime.toFixed(2)} s` : "--:--"}
          </span>
          <span>
            {props.canSeek ? `${props.duration.toFixed(2)} s` : "--:--"}
          </span>
        </div>
        <div className="transport">
          <button
            className="transport-button"
            title="Back 10 frames"
            aria-label="Back 10 frames"
            disabled={!props.canSeek}
            onClick={() => props.onStepFrame(-1, 10)}
          >
            -10
          </button>
          <button
            className="transport-button"
            title="Back 1 frame"
            aria-label="Back 1 frame"
            disabled={!props.canSeek}
            onClick={() => props.onStepFrame(-1, 1)}
          >
            -1
          </button>
          <button
            className="transport-button transport-main"
            title={playTitle}
            aria-label={playTitle}
            disabled={!props.canSeek || props.playbackPhase === "hold"}
            onClick={props.onTogglePlayback}
          >
            {props.playbackPaused ? (
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M8 5v14l11-7z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M6 5h4v14H6zM14 5h4v14h-4z" />
              </svg>
            )}
          </button>
          <button
            className="transport-button"
            title="Forward 1 frame"
            aria-label="Forward 1 frame"
            disabled={!props.canSeek}
            onClick={() => props.onStepFrame(1, 1)}
          >
            +1
          </button>
          <button
            className="transport-button"
            title="Forward 10 frames"
            aria-label="Forward 10 frames"
            disabled={!props.canSeek}
            onClick={() => props.onStepFrame(1, 10)}
          >
            +10
          </button>
        </div>
      </section>
      <section className="heat-list">
        <h3>Heats</h3>
        <div className="heat-options">
          {store.heats.map((heat) => {
            const heatState = store.appState.heats[String(heat.number)];
            const assignedVideo = heatState?.video;
            const calibrated = Boolean(
              assignedVideo && Number.isFinite(heatState?.marks["0"]),
            );
            const calibrationStatus = calibrated
              ? "calibrated"
              : assignedVideo
                ? "needs-calibration"
                : "not-calibrated";
            const videoPath = assignedVideo
              ? relativeVideoPath(
                  store.timesPath,
                  store.appState.settings.videoFolder,
                  assignedVideo.path,
                )
              : "No video assigned";
            return (
              <button
                className={`heat-option ${heat.number === store.selectedHeat ? "selected" : ""}`}
                key={heat.number}
                onClick={() => props.selectHeat(heat.number)}
              >
                <span className="heat-option-heading">
                  HEAT {heat.number} ·{" "}
                  <span className={`heat-option-status ${calibrationStatus}`}>
                    {calibrated ? "Calibrated" : "Not calibrated"}
                  </span>
                </span>
                <span
                  className={`heat-option-path ${assignedVideo ? "assigned" : "unassigned"}`}
                >
                  {videoPath}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </aside>
  );
}
