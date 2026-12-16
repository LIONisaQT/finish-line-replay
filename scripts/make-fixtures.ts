import { mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import ffmpegPath from "ffmpeg-static";
import { join } from "node:path";

mkdirSync("fixtures", { recursive: true });

const fixtureSpecs = [
  { name: "fixture-30fps.mp4", fps: 30, height: 240, crossings: [30, 60, 90] },
  {
    name: "fixture-60fps.mp4",
    fps: 60,
    height: 240,
    crossings: [60, 120, 180],
  },
  {
    name: "fixture-2997.mp4",
    fps: 30000 / 1001,
    height: 240,
    crossings: [30, 60, 90],
  },
];

function render(spec: (typeof fixtureSpecs)[number]): void {
  const frameCount = 180;
  const width = 320;
  const args = [
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgb24",
    "-s",
    `${width}x${spec.height}`,
    "-r",
    String(spec.fps),
    "-i",
    "-",
    "-y",
    "-pix_fmt",
    "yuv420p",
    join("fixtures", spec.name),
  ];
  const child = spawn(ffmpegPath as string, args, {
    stdio: ["pipe", "ignore", "ignore"],
  });
  for (let frame = 0; frame < frameCount; frame++) {
    const bytes = Buffer.alloc(width * spec.height * 3);
    for (let y = 0; y < spec.height; y++)
      for (let x = 0; x < width; x++) {
        const index = (y * width + x) * 3;
        const white = x < (frame * width) / frameCount;
        bytes[index] = bytes[index + 1] = bytes[index + 2] = white ? 255 : 0;
      }
    child.stdin.write(bytes);
  }
  child.stdin.end();
}

for (const spec of fixtureSpecs) render(spec);
writeFileSync(
  join("fixtures", "manifest.json"),
  JSON.stringify({ fixtures: fixtureSpecs }, null, 2),
);
