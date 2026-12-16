export function roundFrameIndex(currentTime: number, fps: number): number {
  return Math.round(currentTime * fps);
}

export function frameStepTime(frameIndex: number, fps: number): number {
  return (frameIndex + 0.5) / fps;
}

export function clampVideoTime(time: number, duration: number): number {
  const end = Number.isFinite(duration) ? Math.max(0, duration - 0.001) : time;
  return Math.max(0, Math.min(time, end));
}

export function nextFrameTime(
  currentTime: number,
  fps: number,
  duration: number,
  direction: -1 | 1,
  count: number,
): number {
  const frameIndex = roundFrameIndex(currentTime, fps) + direction * count;
  const frameTime = Math.max(0, frameStepTime(frameIndex, fps));
  const endTime = Number.isFinite(duration)
    ? Math.max(0, duration - 0.001)
    : frameTime;
  return Math.min(frameTime, endTime);
}
