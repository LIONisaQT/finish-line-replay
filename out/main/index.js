import { BrowserWindow, app, dialog, ipcMain, powerSaveBlocker, protocol, session } from "electron";
import { extname, join } from "node:path";
import { mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { watch } from "chokidar";
import ffprobe from "ffprobe-static";
import ffmpeg from "ffmpeg-static";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
// -- CommonJS Shims --
import __shims_module__ from "node:module";
import.meta.filename;
const __dirname = import.meta.dirname;
__shims_module__.createRequire(import.meta.url);
// src/main/ipc.ts
var watcher = null;
var saveTimer = null;
function registerIpc() {
	ipcMain.handle("times:open", async () => {
		const result = await dialog.showOpenDialog({
			properties: ["openFile"],
			filters: [{
				name: "Text",
				extensions: ["txt", "text"]
			}]
		});
		if (result.canceled || result.filePaths[0] == null) return null;
		const path = result.filePaths[0];
		return {
			path,
			text: await readFile(path, "utf8")
		};
	});
	ipcMain.handle("times:watch", async (_event, path) => {
		watcher?.close();
		watcher = watch(path, {
			ignoreInitial: true,
			awaitWriteFinish: {
				stabilityThreshold: 200,
				pollInterval: 50
			}
		});
		watcher.on("change", async () => {
			BrowserWindow.getAllWindows()[0]?.webContents.send("times:changed", {
				path,
				text: await readFile(path, "utf8")
			});
		});
		return {
			path,
			text: await readFile(path, "utf8")
		};
	});
	ipcMain.handle("video:pick", async () => {
		const result = await dialog.showOpenDialog({
			properties: ["openFile"],
			filters: [{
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
					"ogv"
				]
			}]
		});
		return result.canceled ? null : result.filePaths[0];
	});
	ipcMain.handle("folder:pick", async () => {
		const result = await dialog.showOpenDialog({ properties: ["openDirectory"] });
		return result.canceled ? null : result.filePaths[0];
	});
	ipcMain.handle("videos:list", async (_event, folder) => {
		const names = await readdir(folder);
		return (await Promise.all(names.map(async (name) => {
			const path = join(folder, name);
			const s = await stat(path);
			return s.isFile() ? {
				path,
				name,
				size: s.size,
				mtimeMs: s.mtimeMs
			} : null;
		}))).filter((entry) => entry !== null);
	});
	ipcMain.handle("video:probe", async (_event, path) => {
		const s = await stat(path);
		const output = await runJson(ffprobe.path, [
			"-v",
			"quiet",
			"-print_format",
			"json",
			"-show_format",
			"-show_streams",
			path
		]);
		const video = output.streams.find((stream) => stream.codec_type === "video");
		const frameRate = (value) => {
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
			rotation: Number(video?.tags?.rotate ?? 0)
		};
	});
	ipcMain.handle("video:ensurePlayable", async (event, path, info) => {
		if (!(info?.codec !== "h264" || info?.avgFrameRate !== info?.realFrameRate)) return {
			playable: true,
			path
		};
		const key = createHash("sha256").update(`${path}:${info.size}:${info.mtimeMs}`).digest("hex");
		const cacheDir = join(app.getPath("userData"), "proxies");
		await mkdir(cacheDir, { recursive: true });
		const out = join(cacheDir, `${key}.mp4`);
		try {
			await stat(out);
			return {
				playable: true,
				path: out
			};
		} catch {}
		await new Promise((resolve, reject) => {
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
				out
			];
			const process = spawn(ffmpeg, args);
			process.stderr.on("data", (chunk) => {
				const match = chunk.toString().match(/time=(\d+:\d+:\d+\.\d+)/);
				if (match && info.duration) {
					const [h, m, s] = match[1].split(":").map(Number);
					const percent = Math.min(100, Math.round((h * 3600 + m * 60 + s) / info.duration * 100));
					event.sender.send("proxy:progress", { percent });
				}
			});
			process.on("exit", (code) => code === 0 ? resolve() : reject(/* @__PURE__ */ new Error(`ffmpeg exited ${code}`)));
			process.on("error", reject);
		});
		return {
			playable: true,
			path: out
		};
	});
	ipcMain.handle("state:load", async (_event, timesPath) => {
		try {
			return JSON.parse(await readFile(`${timesPath}.finishline.json`, "utf8"));
		} catch {
			return null;
		}
	});
	ipcMain.handle("state:save", async (_event, timesPath, state) => {
		if (saveTimer) clearTimeout(saveTimer);
		await new Promise((resolve) => {
			saveTimer = setTimeout(resolve, 200);
		});
		const target = `${timesPath}.finishline.json`;
		const temp = `${target}.${process.pid}.tmp`;
		await writeFile(temp, JSON.stringify(state, null, 2), "utf8");
		await rename(temp, target);
	});
}
async function runJson(binary, args) {
	const { execFile } = await import("node:child_process");
	return await new Promise((resolve, reject) => {
		execFile(binary, args, { maxBuffer: 20971520 }, (error, stdout) => {
			if (error) reject(error);
			else resolve(JSON.parse(stdout));
		});
	});
}
// src/main/range.ts
function parseByteRange(header, size) {
	if (size <= 0) return null;
	const match = /^bytes=(\d*)-(\d*)$/.exec(header);
	if (!match || !match[1] && !match[2]) return null;
	if (!match[1]) {
		const suffixLength = Number(match[2]);
		if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return null;
		return {
			start: Math.max(0, size - suffixLength),
			end: size - 1
		};
	}
	const start = Number(match[1]);
	const end = match[2] ? Number(match[2]) : size - 1;
	if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) return null;
	return {
		start,
		end: Math.min(end, size - 1)
	};
}
// src/main/protocol.ts
var videoMimeTypes = {
	".avi": "video/x-msvideo",
	".m2ts": "video/mp2t",
	".m4v": "video/mp4",
	".mkv": "video/x-matroska",
	".mov": "video/quicktime",
	".mp4": "video/mp4",
	".mpeg": "video/mpeg",
	".mpg": "video/mpeg",
	".mxf": "application/mxf",
	".mts": "video/mp2t",
	".ogv": "video/ogg",
	".ts": "video/mp2t",
	".webm": "video/webm",
	".wmv": "video/x-ms-wmv"
};
function registerMediaProtocol() {
	protocol.handle("media", async (request) => {
		if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, {
			status: 405,
			headers: { Allow: "GET, HEAD" }
		});
		const filePath = decodeURIComponent(new URL(request.url).pathname.slice(1));
		const fileInfo = await stat(filePath);
		const rangeHeader = request.headers.get("range");
		const range = rangeHeader ? parseByteRange(rangeHeader, fileInfo.size) : null;
		if (rangeHeader && !range) return new Response(null, {
			status: 416,
			headers: { "Content-Range": `bytes */${fileInfo.size}` }
		});
		const start = range?.start ?? 0;
		const end = range?.end ?? fileInfo.size - 1;
		const contentLength = range ? end - start + 1 : fileInfo.size;
		const headers = new Headers({
			"Accept-Ranges": "bytes",
			"Content-Length": String(contentLength),
			"Content-Type": videoMimeTypes[extname(filePath).toLowerCase()] ?? "application/octet-stream"
		});
		let status = 200;
		if (range) {
			status = 206;
			headers.set("Content-Range", `bytes ${start}-${end}/${fileInfo.size}`);
		}
		if (request.method === "HEAD" || fileInfo.size === 0) return new Response(null, {
			status,
			headers
		});
		const body = Readable.toWeb(createReadStream(filePath, {
			start,
			end
		}));
		return new Response(body, {
			status,
			headers
		});
	});
}
// src/main/index.ts
protocol.registerSchemesAsPrivileged([{
	scheme: "media",
	privileges: {
		standard: true,
		secure: true,
		supportFetchAPI: true,
		stream: true,
		bypassCSP: true
	}
}]);
function createWindow() {
	const window = new BrowserWindow({
		fullscreen: !process.argv.includes("--windowed"),
		backgroundColor: "#000000",
		autoHideMenuBar: true,
		webPreferences: {
			preload: join(__dirname, "../preload/index.cjs"),
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true
		}
	});
	if (process.env.ELECTRON_RENDERER_URL) window.loadURL(process.env.ELECTRON_RENDERER_URL);
	else window.loadFile(join(__dirname, "../renderer/index.html"));
}
app.whenReady().then(() => {
	registerMediaProtocol();
	session.defaultSession.setPermissionRequestHandler((_, permission, cb) => cb(permission === "media"));
	powerSaveBlocker.start("prevent-display-sleep");
	registerIpc();
	createWindow();
});
app.on("window-all-closed", () => app.quit());
export {};
