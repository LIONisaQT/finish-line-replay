# Dragon Boat Finish Line Replay: Implementation Spec

Version 1.0 · Prepared December 15, 2026 · For the AI agent implementing the app

## 1. Purpose

A desktop app (Windows and macOS required, Linux optional) that plays one finish-line video per heat and overlays a running race clock plus finish-time entries that appear as each boat crosses the line. After a 1x pass it replays the same window at 0.25x. It is internal, offline, and shown fullscreen on a large screen so racers can review their finish. An operator drives it by keyboard and mouse; push-to-talk voice ('heat 21') switches heats.

## 2. Non-goals for v1

Video export, any network feature, DNS/DQ/status handling, auto-update, code signing, accounts, localization, multiple cameras, automatic boat detection, public-facing playback controls.

## 3. Environment

- One computer, fullscreen, mirrored to a large screen. Everything on screen is visible to the audience, so operator UI is hidden by default and toggled by hotkey.
- Videos come from the camera's SD card and are copied onto the computer. Camera, frame rate and codec are unknown: play whatever arrives as well as possible.
- The times file is typed by hand during the event and edited while the app is running.
- Voice is used outdoors under a tent, into a close-talking microphone, by people told to speak clearly.

## 4. Glossary

- **Heat**: one race, identified by a number. One video and one block of times per heat.
- **Entry**: one results line (place, team, time).
- **Crossing**: the video timestamp at which an entry's boat crosses the finish line.
- **Anchor**: an operator-marked frame that pins one entry's crossing (normally the winner's) to its finish time. It links race-clock time to video time, because the race start is never in the video.
- **Window**: the span of video replayed, from shortly before the first crossing to shortly after the last.
- **Sequence**: the 1x pass followed by the 0.25x pass over the same window.

## 5. Inputs

### 5.1 Times file (UTF-8 text, LF or CRLF, optional BOM)

```
heat 21
1. Team Name - 02:14.37
2. Another Team - 02:15.01
3. Some-Hyphenated-Team - 02:15.01
```

Grammar:

- Heat header: `/^\s*heat\s+(\d+)\s*$/i`
- Entry: `/^\s*(\d+)\s*[.)]\s*(.+)\s+[-–—]\s+(\d{1,2}):(\d{2})\.(\d{2})\s*$/`. The team group is greedy, so the split happens at the last separator and hyphens inside team names work.
- Every other line (blank, DNS/DQ notes, comments) is silently ignored.

Rules:

- Time is stored as integer centiseconds: `(min * 60 + sec) * 100 + hundredths`.
- Entries belong to the most recent heat header and keep file order. File order is finishing order, so the Nth entry is the Nth boat to cross. The place number is whatever is typed in the file and is displayed as typed.
- Ties are ordinary entries with equal times, kept in line order.
- A repeated heat number replaces the earlier block and raises an operator warning. A header with no entries is a valid heat with no times yet.
- Warn (operator mode only) when times decrease down a list. Warnings never block anything.
- The file is watched and reparsed on every change (debounce 200 ms), including editors that save by rename.

### 5.2 Video files

- Probe every assigned video with ffprobe: duration, width, height, codec, average and real frame rate, rotation. The app's fps is `avg_frame_rate` as a fraction.
- A video needs a proxy when the codec is not H.264, when average and real frame rates differ (likely variable frame rate), or when the video element fails to load it.
- Proxy command: `ffmpeg -i IN -vf fps=<avg_frame_rate> -c:v libx264 -preset veryfast -crf 18 -pix_fmt yuv420p -c:a aac -movflags +faststart OUT.mp4`. Cache proxies in the app data folder keyed by path, size and mtime. Show progress in operator mode. The heat is not playable until the proxy is done.
- Files can be several GB. Never load a video into memory; serve it through a custom `media://` protocol that supports range requests.

### 5.3 State file

Stored next to the times file as `<times file name>.finishline.json`, written atomically (temp file, then rename) and debounced.
The last-used times-file path is remembered locally so startup can reopen and watch the file, then load its corresponding state file. Cached times text is for immediate startup display and is refreshed from disk on launch and every file change.

```ts
type StateFile = {
  version: 1;
  settings: {
    slowMoRate: number;
    leadInSec: number;
    tailSec: number;
    videoFolder: string | null;
  };
  heats: Record<
    string,
    {
      video?: { path: string; size: number; mtimeMs: number };
      marks: Record<string, number>;
    }
  >;
};
```

- `marks` stores the first-place crossing time in video seconds at key `0`; other crossings are derived from times-file differences.
- Assigning a different video to a heat clears its crossing mark.
- If a video path no longer exists, show 'video missing' in the heat list.
- Defaults: slowMoRate 0.25, leadInSec 3, tailSec 2.

## 6. Sync model

Only relative differences between finish times matter. A first-place anchor mark pins the video timeline to the race clock; every other crossing is derived from it.

Implement as pure functions in `renderer/src/core/syncModel.ts`, with no DOM, Electron or React imports:

```ts
export type Entry = { place: number; team: string; cs: number };
export type Heat = { number: number; entries: Entry[] };
export type Calibration = { marks: Record<number, number> };
export type Sync = {
  anchorIndex: number;
  anchorVideoTime: number;
  crossings: number[];
};

export function resolveSync(heat: Heat, cal: Calibration): Sync | null {
  const marked = Object.keys(cal.marks)
    .map(Number)
    .filter((i) => i < heat.entries.length)
    .sort((a, b) => a - b);
  if (marked.length === 0) return null;
  const anchorIndex = marked[0];
  const anchorVideoTime = cal.marks[anchorIndex];
  const anchorCs = heat.entries[anchorIndex].cs;
  const crossings = heat.entries.map(
    (e, i) => cal.marks[i] ?? anchorVideoTime + (e.cs - anchorCs) / 100,
  );
  return { anchorIndex, anchorVideoTime, crossings };
}

export const displayClockCs = (heat: Heat, s: Sync, v: number) => {
  const raw = heat.entries[s.anchorIndex].cs + (v - s.anchorVideoTime) * 100;
  return Math.min(Math.max(raw, 0), heat.entries[heat.entries.length - 1].cs);
};

export const isRevealed = (s: Sync, i: number, v: number, fps: number) =>
  v + 0.5 / fps >= s.crossings[i];

export const replayWindow = (
  s: Sync,
  duration: number,
  leadIn: number,
  tail: number,
) => ({
  start: Math.max(0, Math.min(...s.crossings) - leadIn),
  end: Math.min(duration, Math.max(...s.crossings) + tail),
});
```

Behavior:

- The clock follows video time, not wall time, so it runs at 0.25x during slow motion and stays in step with the entries.
- The clock shows race time at the current frame: at the anchor frame it equals the anchor entry's time. It is clamped at 0 and freezes at the last entry's time.
- An entry is revealed on the presented frame nearest its crossing (`isRevealed`, where `v` is the frame's `mediaTime`). Entries with equal times reveal on the same frame.
- Times have 0.01 s resolution but frames are 0.017 to 0.033 s, so boats finishing within one frame can appear together. That is expected, not a bug.
- Mark storage and the heat's Entry list are independent: edits to the times file recompute crossings immediately.

## 7. Playback sequence

| Phase  | Behavior                                                                                      | Exit                        |
| ------ | --------------------------------------------------------------------------------------------- | --------------------------- |
| idle   | No heat loaded                                                                                | Load heat                   |
| ready  | Video paused on the window's first frame, entries hidden, clock shows race time at that frame | START                       |
| pass1x | Plays at 1x with audio, entries appear at crossings                                           | Reaches window end          |
| hold   | Freeze the last frame for 600 ms, badge changes to slow motion                                | Timer                       |
| slowmo | Seek to window start, clear entries, play at slowMoRate, video muted, entries re-appear       | Reaches window end, or SKIP |
| ended  | Hold the last frame with every entry visible                                                  | RESTART, next/previous heat |

Pause is a separate flag that applies to any playing phase.

- Drive the clock and reveals from `video.requestVideoFrameCallback` using `metadata.mediaTime`. Do not use `timeupdate` or timers for sync.
- Frame step: pause, then set `currentTime = (frameIndex + 0.5) / fps` with `frameIndex = round(currentTime * fps) ± 1`, and wait for `seeked`.
- SKIP jumps pass1x to hold to slowmo, and slowmo to ended. RESTART returns to ready and starts pass1x.
- A heat with no calibration cannot START: open operator mode on the calibration controls with a notice.
- Implement the phase logic as a pure reducer `(state, event) => state` with side effects (seek, play, rate) in a hook that reacts to state.
- Mute during slow motion because Chromium garbles audio at low playback rates.

## 8. UI

### 8.1 Presentation mode (default)

Black background, video `object-fit: contain`. All sizes in `vh`/`vw` so the layout scales from 1080p to 4K; keep a 5% safe margin on every side for TV overscan.

- Heat title top-left ('HEAT 21').
- Race clock top-right, `mm:ss.hh`, tabular numerals, at least 8vh tall.
- Results panel on the right (about 30vw): one row per revealed entry with place, team and time, in file order. Row text at least 3.2vh; shrink via a CSS variable when more than 6 rows. Support up to 10 rows.
- New rows enter with a CSS keyframe animation (translate plus fade, 400 ms) and a 2 s highlight. Animation is CSS only: keyframes and transitions, no animation libraries.
- Phase badge bottom-left: '1×' or 'SLOW MOTION 0.25×' (uses the configured rate).
- Dark translucent panels, text contrast at least 7:1, system font stack.
- Hide the cursor after 3 s idle. Show voice feedback as a toast ('Heard: heat 21').
- No operator UI is visible in this mode.
- A heat with no assigned video shows the title and its full results list over a black background with 'No video assigned'.

### 8.2 Operator mode (toggle with O)

A left drawer (about 28vw) over the video containing:

- Times file picker and video folder picker; parse warnings.
- Heat list: number, entry count, assigned video name, calibration status. Actions: choose video, auto-assign in order.
- Calibration: mark or clear the first-place crossing; show the current and saved crossing frames with times.
- Settings: slow-mo rate, lead-in, tail.
- Microphone selector, voice status, last heard text and confidence.
- Proxy progress.

First run opens in operator mode with 'Choose times file'.

### 8.3 Keyboard

| Key                          | Action                                                          |
| ---------------------------- | --------------------------------------------------------------- |
| Space                        | Start sequence when ready; otherwise pause/resume               |
| R                            | Restart sequence                                                |
| S                            | Skip to next phase                                              |
| Left / Right                 | Previous / next frame (when paused or ready); Shift = 10 frames |
| PageUp / PageDown or \[ / \] | Previous / next heat                                            |
| 0-9 then Enter               | Go to heat number                                               |
| O                            | Toggle operator mode                                            |
| M                            | Mark first-place crossing at the current frame                  |
| V (hold)                     | Push-to-talk                                                    |
| Enter / Esc                  | Confirm / cancel a low-confidence voice result                  |

The app starts fullscreen and stays fullscreen. A `--windowed` command-line flag exists for development only.

## 9. Heat library

- The list of heats comes from the times file. Selecting a heat loads it; a heat's calibration and video come from the state file.
- **Assign video**: choose a file, or drag a file onto a heat row. **Auto-assign in order**: sort files in the video folder by modification time and unassigned heats by number, preview the pairing, and apply only after operator confirmation.
- Calibration workflow: step to the frame where first place crosses and mark it with M.
- Live reload: when the times file changes, entries and the clock update without interrupting playback, and calibration is kept.

## 10. Voice control

- Push-to-talk only: record while V is held, finalize on release. No always-on listening.
- Recognizer: `vosk-browser` (WASM) in a Web Worker, small English model bundled with the app. Constrain with a grammar of: heat, zero, oh, one through nineteen, twenty through ninety, hundred, and an unknown token. If grammar support turns out to be unavailable, use unconstrained recognition and rely on the command parser.
- Capture with `getUserMedia` and an AudioWorklet, mono, resampled to the model's sample rate.
- Command parser, a pure function `parseHeatCommand(text: string): number | null`:
  - 'heat twenty one' gives 21, 'heat two one' gives 21, 'heat five' gives 5, 'heat zero five' gives 5, 'heat one oh five' gives 105, 'heat one hundred five' gives 105.
  - 'heat', 'hello', 'heat twenty twenty' give null.
- Result handling: show 'Heard: heat N' as a toast. If the heat exists, switch immediately. If not, show 'Heat N not found' and do not switch. If word confidence is below the threshold (default 0.6, configurable), show the candidate and require Enter to confirm or Esc to cancel.
- Keyboard and mouse remain a complete alternative for every voice action.
- Provide `scripts/transcribe-wav.ts` to run recorded WAV files through the recognizer and print the parsed command, so real recordings from the tent can be added as a regression set later.

## 11. Architecture

### 11.1 Stack

| Layer         | Choice                                                                       |
| ------------- | ---------------------------------------------------------------------------- |
| Shell         | Electron with electron-vite                                                  |
| UI            | React and TypeScript (strict), Vite                                          |
| State         | Zustand store (serializable, so a second audience window can be added later) |
| Video         | HTML5 `<video>` with `requestVideoFrameCallback`                             |
| Media tools   | `ffmpeg-static`, `ffprobe-static`                                            |
| File watching | `chokidar`                                                                   |
| Voice         | `vosk-browser`                                                               |
| Unit tests    | Vitest                                                                       |
| End-to-end    | Playwright (Electron)                                                        |
| Packaging     | electron-builder                                                             |

Pin exact dependency versions, commit the lockfile, and prefer releases at least 14 days old.

### 11.2 Layout

```
src/
  main/        index.ts  ipc.ts  ffmpeg.ts  timesWatcher.ts  stateFile.ts  protocol.ts
  preload/     index.ts            (typed window.api bridge)
  shared/      types.ts            (types used on both sides of IPC)
  renderer/src/
    core/      parseTimes.ts  syncModel.ts  commandParser.ts  format.ts   (pure, unit-tested)
    playback/  playbackReducer.ts  usePlayback.ts  frameDriver.ts
    store/     store.ts
    ui/presentation/  VideoStage  Overlay  Clock  ResultRow  Badge  Toast
    ui/operator/      Drawer  HeatList  Calibrator  Settings  VoicePanel
    voice/     recognizer.worker.ts  voiceController.ts
scripts/       make-fixtures.ts  transcribe-wav.ts
fixtures/      (generated; gitignored except manifest)
tests/         unit/  e2e/
docs/          ARCHITECTURE.md  DECISIONS.md
```

### 11.3 Rules

- `core/` imports nothing from Electron, the DOM or React.
- The renderer never touches the filesystem or ffmpeg. It talks to main only through `window.api`.
- The times file text is read by main and sent to the renderer, which parses it with the shared pure parser.
- Main-process setup:

```ts
protocol.registerSchemesAsPrivileged([
  {
    scheme: "media",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: true,
    },
  },
]);

app.whenReady().then(() => {
  protocol.handle("media", (req) => {
    const p = decodeURIComponent(new URL(req.url).pathname.slice(1));
    return net.fetch(pathToFileURL(p).toString(), { headers: req.headers });
  });
  session.defaultSession.setPermissionRequestHandler((_, permission, cb) =>
    cb(permission === "media"),
  );
  powerSaveBlocker.start("prevent-display-sleep");
  // BrowserWindow: fullscreen unless --windowed, backgroundColor '#000000', autoHideMenuBar,
  // contextIsolation true, nodeIntegration false
});
```

- The renderer builds video URLs as `media://file/` plus `encodeURIComponent(absolutePath)`. Verify that seeking works on a multi-GB file; if `net.fetch` does not honor Range requests correctly, write a range-aware handler.
- Set the autoplay policy so playback can start without a user gesture.
- Bridge API (`window.api`): `openTimesFile`, `watchTimes`, `onTimesChanged`, `pickVideo`, `pickFolder`, `listVideos`, `probe`, `ensurePlayable` (with progress events), `loadState`, `saveState`.

## 12. Scaffold

```bash
node --version   # use Node 26
npm create @quick-start/electron@latest finish-line-replay -- --template react-ts
# prompts: TypeScript yes, ESLint yes, Prettier yes
cd finish-line-replay
npm install
npm install ffmpeg-static ffprobe-static chokidar zustand vosk-browser
npm install -D vitest @playwright/test tsx @types/ffprobe-static
```

Scripts to have in `package.json`: `dev`, `build`, `typecheck`, `lint`, `test` (Vitest), `fixtures` (`tsx scripts/make-fixtures.ts`), `test:e2e` (Playwright), `dist:win`, `dist:mac`, `dist:linux` (each runs the build, then `electron-builder` for that platform).

First commit contents: strict `tsconfig`, ESLint and Prettier config, the folder layout above with empty modules, `docs/ARCHITECTURE.md` (one page: modules and the rules in 11.3), `docs/DECISIONS.md` (assumptions made, one line each), and the CI workflow from section 14. Confirm that `npm run dev` opens a fullscreen black window and that `npm run build` succeeds before writing features.

## 13. Testing

### 13.1 Fixtures

`scripts/make-fixtures.ts` generates test media with no external assets: render frames in Node as raw RGB and pipe them to ffmpeg (`-f rawvideo -pix_fmt rgb24 -s WxH -r FPS -i -`). Every frame carries a 16-block black/white barcode of its frame index in the top-left corner, plus a moving block that crosses a vertical finish line at known frames. Write `fixtures/manifest.json` with the crossing frame of each boat.

Fixtures: 30 fps CFR, 60 fps CFR, 30000/1001 fps CFR, variable frame rate (irregular timestamps), HEVC (skip with a logged notice if the bundled ffmpeg lacks an HEVC encoder), and a long-window clip where the last boat trails the first by 25 s. Also times files: basic, hyphenated team names, ties, CRLF with BOM, garbage and DNS lines, and a repeated heat header.

### 13.2 Test hooks

When `FINISHLINE_TEST=1`, the renderer exposes `window.__test` with `revealLog` (entry index and `mediaTime` at each reveal) and `currentFrameIndex()` (draws the video to a canvas and decodes the barcode).

### 13.3 Acceptance criteria

Unit (Vitest):

- P1: the sample in 5.1 parses to the expected heats, places, teams and centiseconds.
- P2: hyphenated team names parse correctly; ignored lines produce no entries and no errors.
- P3: BOM and CRLF files parse identically to the plain file.
- P4: ties keep line order; a repeated heat replaces the earlier block and returns a warning.
- S1: with the anchor on entry 0 at video time A, entry i crosses at A + (T_i − T_0)/100 exactly.
- S2: only a first-place mark anchors the race clock; legacy marks for other entries do not override derived crossings.
- S3: `displayClockCs` equals the anchor entry's time at the anchor, is never below 0, and never exceeds the last entry's time.
- S4: `isRevealed` flips on the frame nearest the crossing for 30, 60 and 29.97 fps; equal times flip on the same frame.
- S5: `replayWindow` clamps to \[0, duration\] and uses the configured lead-in and tail.
- V1: `parseHeatCommand` returns the values listed in section 10.

End-to-end (Playwright, Electron; use `xvfb-run` on Linux):

- B1: the sequence runs 1x and then slow motion over the same window; slow-motion duration is within 5% of 4x the 1x duration at rate 0.25; the video is muted during slow motion.
- B2: on every CFR fixture, each entry's reveal `mediaTime` is within 1 frame of its manifest crossing, and the decoded barcode frame at reveal is within 1 frame of it.
- B3: frame stepping changes the decoded frame index by exactly 1 on CFR fixtures.
- B4: the ended phase holds the last frame with all entries visible; the long-window fixture completes both passes.
- B5: the VFR and HEVC fixtures trigger the proxy path and then pass B2.
- H1: editing the times file while a heat is shown updates its entries within 1 s with no restart and no interruption.
- H2: assignments and the first-place calibration survive an app restart; reassigning a video clears the calibration mark.
- H3: starting an uncalibrated heat is refused and opens the calibration controls.
- H4: auto-assign proposes the expected pairing and applies nothing until confirmed.
- V2: push-to-talk records only while the key is held; a recognized 'heat 21' shows the toast and switches heat; an unknown heat shows 'not found' and does not switch.
- D1: the app starts fullscreen; presentation mode shows no operator UI; layout checks pass at 1920x1080 and 3840x2160 (clock at least 8vh, rows at least 3.2vh, 5% safe margins respected).

Manual (human verifies): sync on real footage, overlay legibility on the actual screen, voice in real tent conditions.

## 14. CI and packaging

- GitHub Actions matrix: `ubuntu-latest`, `windows-latest`, `macos-latest`. Steps: checkout, set up Node LTS, `npm ci`, typecheck, lint, unit tests, `npm run fixtures`, build, e2e (`xvfb-run` on Linux), package, upload artifacts.
- electron-builder targets: Windows NSIS plus portable; macOS DMG for arm64 and x64; Linux AppImage.
- `asarUnpack` the ffmpeg and ffprobe binaries; ship the voice model via `extraResources` or renderer public assets.
- No code signing. On macOS set `mac.identity: null`, and make sure the arm64 app carries an ad-hoc signature so it launches. Add `NSMicrophoneUsageDescription` via `extendInfo`. Write the first-launch steps for each OS (macOS: right-click Open or allow in Privacy & Security; Windows: SmartScreen 'More info', then 'Run anyway') in `docs/INSTALL.md`.

## 15. Milestones

Build in vertical slices. After each milestone: commit, run all tests, and write a short checklist of what the human should verify. Stop and wait before starting the next.

| #   | Milestone             | Done when                                                                                                          |
| --- | --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| M0  | Scaffold and CI       | Section 12 confirmations pass; CI is green on all three OSes                                                       |
| M1  | Pure core             | `parseTimes`, `syncModel`, `commandParser`, `format` exist; P1-P4, S1-S5, V1 pass                                  |
| M2  | Playback slice        | Load one fixture, ffprobe, `media://` streaming, frame driver, phase reducer, frame stepping; B1, B3, B4 pass      |
| M3  | Overlay               | Clock, entries, badge, animations, fullscreen layout; B2 and D1 pass. Human reviews the look on the real screen    |
| M4  | Calibration and state | Operator drawer, marks, state file, live reload; H1-H3 pass. Human calibrates a real heat                          |
| M5  | Heat library          | Heat list, video assignment, auto-assign, go-to-heat, proxy transcoding; B5, H4 pass                               |
| M6  | Voice                 | Push-to-talk, recognizer, confirmation flow; V2 passes. Human tests with the real microphone under tent conditions |
| M7  | Packaging             | Installers from CI; `docs/INSTALL.md`. Human installs on clean Windows and macOS machines                          |

## 16. Assumptions (defaults unless the product owner changes them)

- One window; mirrored display. Dual-window (separate operator and audience windows) is a later option, and the serializable store keeps it cheap.
- Finishing order in the file equals crossing order in the video.
- Place numbers are displayed as typed in the file.
- Lead-in 3 s, tail 2 s, slow-motion rate 0.25x, all adjustable in operator mode.
- The race clock freezes at the last entry's time.
- Slow-motion pass clears the results list and rebuilds it as boats cross.
- Operator hotkeys are not shown on the audience screen.

## 17. Conventions for the implementing AI

- TypeScript strict. Small files, one responsibility each. Keep the code minimal and clean: no speculative abstractions.
- No defensive programming inside trusted code. Validate only at system boundaries: file contents, JSON state, IPC payloads, media decoding, microphone input.
- Animation is CSS-native (keyframes and transitions). No animation libraries.
- When showing code in chat, show complete files rather than diffs.
- Do not invent requirements. Record every assumption you make in `docs/DECISIONS.md`.
- Keep `docs/ARCHITECTURE.md` accurate whenever module boundaries change.
- Prefer fixing root causes found by the tests over loosening the tests.
