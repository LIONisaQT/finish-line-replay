import { app, dialog, ipcMain, BrowserWindow } from "electron";
import {
  readFile,
  readdir,
  stat,
  mkdir,
  rename,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { watch } from "chokidar";
import ffprobe from "ffprobe-static";
import ffmpeg from "ffmpeg-static";
import { createHash } from "node:crypto";

let watcher: ReturnType<typeof watch> | null = null;
let saveTimer: NodeJS.Timeout | null = null;

export function registerIpc(): void {
  ipcMain.handle("times:open", async () => {
    const result = await dialog.showOpenDialog({
      properties: ["openFile"],
      filters: [{ name: "Text", extensions: ["txt", "text"] }],
    });
    if (result.canceled || result.filePaths[0] == null) return null;
    const path = result.filePaths[0];
    return { path, text: await readFile(path, "utf8") };
  });

  ipcMain.handle("times:watch", async (_event, path: string) => {
    watcher?.close();
    watcher = watch(path, {
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 },
    });
    watcher.on("change", async () => {
      BrowserWindow.getAllWindows()[0]?.webContents.send("times:changed", {
        path,
        text: await readFile(path, "utf8"),
      });
    });
    return { path, text: await readFile(path, "utf8") };
  });

  ipcMain.handle("video:pick", async () => {
    const result = await dialog.showOpenDialog({
      properties: ["openFile"],
      filters: [
        {
          name: "Video",
          extensions: [
            "mp4",
            "mov",
            "mkv",
            "avi",
            "m4v",
            "ts",
            "mts",
            "m2ts",
            "mxf",
            "mpg",
            "mpeg",
            "wmv",
            "webm",
            "3gp",
            "vob",
            "ogv",
          ],
        },
      ],
    });
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle("folder:pick", async () => {
    const result = await dialog.showOpenDialog({
      properties: ["openDirectory"],
    });
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle("videos:list", async (_event, folder: string) => {
    const names = await readdir(folder);
    const entries = await Promise.all(
      names.map(async (name) => {
        const path = join(folder, name);
        const s = await stat(path);
        return s.isFile()
          ? { path, name, size: s.size, mtimeMs: s.mtimeMs }
          : null;
      }),
    );
    return entries.filter(
      (entry): entry is NonNullable<typeof entry> => entry !== null,
    );
  });

  ipcMain.handle("video:probe", async (_event, path: string) => {
    const s = await stat(path);
    const output = await runJson(ffprobe.path, [
      "-v",
      "quiet",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      path,
    ]);
    const video = output.streams.find(
      (stream: { codec_type?: string }) => stream.codec_type === "video",
    );
    const frameRate = (value: string): number => {
      if (!value) return 0;
      const [a, b] = value.split("/").map(Number);
      return b ? a / b : a;
    };
    return {
      path,
      size: s.size,
      mtimeMs: s.mtimeMs,
      duration: Number(output.format?.duration ?? 0),
      width: video?.width ?? 0,
      height: video?.height ?? 0,
      codec: video?.codec_name ?? "",
      avgFrameRate: frameRate(video?.avg_frame_rate),
      realFrameRate: frameRate(video?.r_frame_rate),
      rotation: Number(video?.tags?.rotate ?? 0),
    };
  });

  ipcMain.handle(
    "video:ensurePlayable",
    async (event, path: string, info: any) => {
      const needsProxy =
        info?.codec !== "h264" || info?.avgFrameRate !== info?.realFrameRate;
      if (!needsProxy) return { playable: true, path };
      const key = createHash("sha256")
        .update(`${path}:${info.size}:${info.mtimeMs}`)
        .digest("hex");
      const cacheDir = join(app.getPath("userData"), "proxies");
      await mkdir(cacheDir, { recursive: true });
      const out = join(cacheDir, `${key}.mp4`);
      try {
        await stat(out);
        return { playable: true, path: out };
      } catch {}
      await new Promise<void>((resolve, reject) => {
        const args = [
          "-i",
          path,
          "-vf",
          `fps=${info.avgFrameRate}`,
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "18",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-movflags",
          "+faststart",
          "-y",
          out,
        ];
        const process = spawn(ffmpeg as unknown as string, args);
        process.stderr.on("data", (chunk: Buffer) => {
          const text = chunk.toString();
          const match = text.match(/time=(\d+:\d+:\d+\.\d+)/);
          if (match && info.duration) {
            const [h, m, s] = match[1].split(":").map(Number);
            const percent = Math.min(
              100,
              Math.round(((h * 3600 + m * 60 + s) / info.duration) * 100),
            );
            event.sender.send("proxy:progress", { percent });
          }
        });
        process.on("exit", (code) =>
          code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`)),
        );
        process.on("error", reject);
      });
      return { playable: true, path: out };
    },
  );

  ipcMain.handle("state:load", async (_event, timesPath: string) => {
    try {
      return JSON.parse(await readFile(`${timesPath}.finishline.json`, "utf8"));
    } catch {
      return null;
    }
  });

  ipcMain.handle(
    "state:save",
    async (_event, timesPath: string, state: unknown) => {
      if (saveTimer) clearTimeout(saveTimer);
      await new Promise<void>((resolve) => {
        saveTimer = setTimeout(resolve, 200);
      });
      const target = `${timesPath}.finishline.json`;
      const temp = `${target}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify(state, null, 2), "utf8");
      await rename(temp, target);
    },
  );
}

async function runJson(binary: string, args: string[]): Promise<any> {
  const { execFile } = await import("node:child_process");
  return await new Promise((resolve, reject) => {
    execFile(binary, args, { maxBuffer: 20 * 1024 * 1024 }, (error, stdout) => {
      if (error) reject(error);
      else resolve(JSON.parse(stdout));
    });
  });
}
