import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { Readable } from "node:stream";
import { app, protocol } from "electron";
import { parseByteRange } from "./range.js";

const voiceModelName = "vosk-model-small-en-us-0.15.tar.gz";

const videoMimeTypes: Record<string, string> = {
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
  ".wmv": "video/x-ms-wmv",
};

export function registerMediaProtocol(): void {
  protocol.handle("media", async (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
    }

    const filePath = decodeURIComponent(new URL(request.url).pathname.slice(1));
    const fileInfo = await stat(filePath);
    const rangeHeader = request.headers.get("range");
    const range = rangeHeader
      ? parseByteRange(rangeHeader, fileInfo.size)
      : null;
    if (rangeHeader && !range) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${fileInfo.size}` },
      });
    }

    const start = range?.start ?? 0;
    const end = range?.end ?? fileInfo.size - 1;
    const contentLength = range ? end - start + 1 : fileInfo.size;
    const headers = new Headers({
      "Accept-Ranges": "bytes",
      "Content-Length": String(contentLength),
      "Content-Type":
        videoMimeTypes[extname(filePath).toLowerCase()] ??
        "application/octet-stream",
    });
    let status = 200;
    if (range) {
      status = 206;
      headers.set("Content-Range", `bytes ${start}-${end}/${fileInfo.size}`);
    }

    if (request.method === "HEAD" || fileInfo.size === 0) {
      return new Response(null, { status, headers });
    }
    const body = Readable.toWeb(
      createReadStream(filePath, { start, end }),
    ) as unknown as ConstructorParameters<typeof Response>[0];
    return new Response(body, { status, headers });
  });
}

export function registerVoiceModelProtocol(): void {
  protocol.handle("voice-model", async (request) => {
    const url = new URL(request.url);
    if (
      url.hostname !== "model" ||
      url.pathname !== `/${voiceModelName}` ||
      (request.method !== "GET" && request.method !== "HEAD")
    ) {
      return new Response(null, {
        status: request.method === "GET" || request.method === "HEAD" ? 404 : 405,
      });
    }

    const modelPath = app.isPackaged
      ? join(process.resourcesPath, voiceModelName)
      : join(process.cwd(), "public", voiceModelName);
    const fileInfo = await stat(modelPath);
    const headers = new Headers({
      "Access-Control-Allow-Origin": "*",
      "Content-Length": String(fileInfo.size),
      "Content-Type": "application/gzip",
    });
    if (request.method === "HEAD") return new Response(null, { headers });

    const body = Readable.toWeb(createReadStream(modelPath)) as unknown as
      ConstructorParameters<typeof Response>[0];
    return new Response(body, { headers });
  });
}
