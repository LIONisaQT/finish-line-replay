# Dragon Boat Finish Line Replay

A fullscreen desktop application for reviewing dragon boat finish-line videos against manually entered race results. Assign a video to each heat, calibrate the frame where first place crosses the finish line, and the app synchronizes the race clock and results to the video. Each sequence plays once at normal speed, then replays the finish window in slow motion.

The app works with local files and does not require a network connection.

## Requirements

- Node.js 26 and npm to run or build from source. With nvm, run `nvm use` in the project directory to select the version in `.nvmrc`.
- Windows or macOS for supported desktop use; Linux packaging is also available.

## Install and run from source

```sh
npm ci
npm run dev
```

The app opens in a 1600×900 window. The operator panel is shown on launch; press **O** to toggle it.

## Prepare a times file

Create a UTF-8 plain-text file with one heat header followed by its results. Repeat the pattern for each heat:

```text
heat 21
1. Team Name - 02:14.37
2. Another Team - 02:15.01
3. Some-Hyphenated-Team - 02:15.01
```

Use `heat` followed by the heat number, then one result per line in file order. A result line has a place number, a period or closing parenthesis, a team name, a hyphen separator, and a time in `minutes:seconds.hundredths` format. Blank lines and other non-matching lines are ignored.

### Sample files

- [Sample times file](https://dragon-boat.ryanshee.com/times.txt)
- [Sample race footage](https://dragon-boat.ryanshee.com/race-1.mp4)

## Use the application

1. In the operator panel, choose the times file. Its heats appear in the list; select a heat.
2. Choose a video for that heat. The picker accepts common formats including MP4, MOV, MKV, AVI, M4V, TS/MTS/M2TS, MXF, MPG/MPEG, WMV, WebM, 3GP, VOB, and OGV.
3. Find the frame where the first-place boat crosses the finish line. Use the timeline scrubber or frame-step buttons, then select **Mark first place**. The other finish crossings are calculated from the times in the file. A heat must be calibrated before its sequence can start.
4. Start with the center playback button or **Space**. The app plays the finish window at 1×, pauses briefly, then replays it at 0.25×. The default window includes 3 seconds before the first crossing and 2 seconds after the last.
5. Select another heat from the heat list when needed. Its assigned video starts automatically; calibrated heats use the finish sequence, while uncalibrated videos play from the beginning. The list scrolls independently of the controls above it.

The microphone listens continuously for **“Heat” followed by a number** (for example, “Heat 99”). A recognized, available heat is selected and its video starts just as it does when clicking the heat. Voice recognition runs offline; the first microphone use may prompt for permission. Unclear speech and unavailable heat numbers show a warning, and commands have a one-second cooldown. The bundled Vosk `vosk-model-small-en-us-0.15` model is Apache 2.0 licensed and copyright 2020 Alpha Cephei Inc. ([model details](https://alphacephei.com/vosk/models); [license](public/VOSK-MODEL-LICENSE.txt)).

The timeline can be dragged to seek. The playback buttons step back 10 frames, back 1 frame, play/pause, forward 1 frame, and forward 10 frames. Frame stepping is also available from the keyboard when the video is paused or ready.

### Keyboard controls

| Key                      | Action                                                    |
| ------------------------ | --------------------------------------------------------- |
| **O**                    | Show or hide the operator panel                           |
| **Space**                | Start when ready; otherwise pause or resume               |
| **R**                    | Return the selected heat's sequence to its ready position |
| **S**                    | Skip to the next playback phase                           |
| **Left / Right**         | Step backward or forward one frame when paused or ready   |
| **Shift + Left / Right** | Step backward or forward 10 frames                        |
| **Page Up / [**          | Select the previous heat                                  |
| **Page Down / ]**        | Select the next heat                                      |
| **M**                    | Mark the current frame as the first-place crossing        |

## Saved data and video loading

Video assignments and calibration marks are saved beside the times file in a file named `<times-file>.finishline.json`. The app remembers the last-used times-file path and reloads the file and its saved mappings on later launches. Keep the times file and its sidecar together when moving or backing up an event.

The times file is watched while the app is running, so edits are reloaded automatically. Videos that need conversion for playback are prepared with the bundled FFmpeg tools and cached in the app's data folder.

## Build, test, and package

```sh
npm run build       # Build the Electron app into out/
npm test            # Run unit tests
npm run typecheck   # Check TypeScript
npm run lint        # Lint source, tests, and scripts
```

Create platform packages with:

```sh
npm run dist:mac    # macOS DMGs (arm64 and x64)
npm run dist:win    # Windows NSIS installer and portable build
npm run dist:linux  # Linux AppImage
```

Code signing is not configured in this project, so packaged apps may prompt for confirmation when opened.

## GitHub releases

For a release PR targeting `main`, include exactly one line in its description:

```text
Release-Version: 1.2.3
```

Run `npm run version:bump` and enter the intended version; it updates both `package.json` and `package-lock.json`. Include that same version in the PR description. The `validate-release-version` check rejects a missing, invalid, or mismatched version. After merge, the workflow runs CI on `main`, builds the Windows, macOS, and Linux packages, and publishes them as assets on the `v1.2.3` GitHub release. The workflow does not push commits to `main`.

To prevent merges without a valid release version, configure a ruleset for `main` under **Settings → Rules → Rulesets** and require the `validate-release-version` status check. Also require the CI test checks to pass.
