export type VideoInfo = {
  path: string;
  size: number;
  mtimeMs: number;
  duration: number;
  width: number;
  height: number;
  codec: string;
  avgFrameRate: number;
  realFrameRate: number;
  rotation: number;
};

export type TimesUpdate = { path: string; text: string };

export type HeatState = {
  video?: { path: string; size: number; mtimeMs: number };
  marks: Record<string, number>;
};

export type AppStateFile = {
  version: 1;
  settings: {
    slowMoRate: number;
    leadInSec: number;
    tailSec: number;
    videoFolder: string | null;
  };
  heats: Record<string, HeatState>;
};
