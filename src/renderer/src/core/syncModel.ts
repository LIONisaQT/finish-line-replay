export type Entry = { place: number; team: string; cs: number };
export type Heat = { number: number; entries: Entry[] };
export type Calibration = { marks: Record<number, number> };
export type Sync = {
  anchorIndex: number;
  anchorVideoTime: number;
  crossings: number[];
};

export function resolveSync(heat: Heat, cal: Calibration): Sync | null {
  const anchorVideoTime = cal.marks[0];
  if (!heat.entries.length || !Number.isFinite(anchorVideoTime)) return null;
  const anchorIndex = 0;
  const anchorCs = heat.entries[anchorIndex].cs;
  const crossings = heat.entries.map(
    (e) => anchorVideoTime + (e.cs - anchorCs) / 100,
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
