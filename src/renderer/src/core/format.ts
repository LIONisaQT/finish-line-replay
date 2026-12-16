export function formatClock(cs: number): string {
  const safe = Math.max(0, Math.round(cs));
  const hundredths = safe % 100;
  const totalSeconds = Math.floor(safe / 100);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60);
  return `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}.${hundredths.toString().padStart(2, "0")}`;
}

export function relativeVideoPath(
  timesFilePath: string | null,
  videoFolder: string | null,
  videoPath: string,
): string {
  const normalize = (path: string) =>
    path.replace(/\\/g, "/").replace(/\/+/g, "/");
  const normalizedVideo = normalize(videoPath);
  let base = videoFolder;
  if (!base && timesFilePath) {
    const normalizedTimes = normalize(timesFilePath);
    const separator = normalizedTimes.lastIndexOf("/");
    if (separator >= 0) base = normalizedTimes.slice(0, separator) || "/";
  }
  if (!base) return normalizedVideo.split("/").pop() ?? normalizedVideo;

  const normalizedBase = normalize(base).replace(/\/$/, "");
  const root = (path: string) =>
    path.startsWith("/")
      ? "/"
      : /^[A-Za-z]:\//.test(path)
        ? path.slice(0, 2).toLowerCase()
        : "";
  const baseRoot = root(normalizedBase);
  const videoRoot = root(normalizedVideo);
  if (baseRoot !== videoRoot) return normalizedVideo;

  const partsAfterRoot = (path: string, pathRoot: string) =>
    (pathRoot === "/" ? path.slice(1) : pathRoot ? path.slice(3) : path)
      .split("/")
      .filter(Boolean);
  const baseParts = partsAfterRoot(normalizedBase, baseRoot);
  const videoParts = partsAfterRoot(normalizedVideo, videoRoot);
  const caseInsensitive = Boolean(baseRoot && baseRoot !== "/");
  let common = 0;
  while (common < baseParts.length && common < videoParts.length) {
    const left = caseInsensitive
      ? baseParts[common].toLowerCase()
      : baseParts[common];
    const right = caseInsensitive
      ? videoParts[common].toLowerCase()
      : videoParts[common];
    if (left !== right) break;
    common++;
  }
  return (
    [
      ...Array(baseParts.length - common).fill(".."),
      ...videoParts.slice(common),
    ].join("/") || "."
  );
}
