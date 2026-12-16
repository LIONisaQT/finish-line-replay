import { create } from "zustand";
import type { Heat } from "../core/parseTimes";
import type { AppStateFile } from "../../../shared/types";

type State = {
  heats: Heat[];
  selectedHeat: number | null;
  timesPath: string | null;
  operator: boolean;
  firstRun: boolean;
  warnings: string[];
  appState: AppStateFile;
  setHeats: (heats: Heat[], warnings: string[]) => void;
  selectHeat: (number: number) => void;
  setTimesPath: (path: string) => void;
  toggleOperator: () => void;
  setAppState: (state: AppStateFile) => void;
};

export function createDefaultAppState(): AppStateFile {
  return {
    version: 1,
    settings: { slowMoRate: 0.25, leadInSec: 3, tailSec: 2, videoFolder: null },
    heats: {},
  };
}

export const useStore = create<State>((set) => ({
  heats: [],
  selectedHeat: null,
  timesPath: null,
  operator: true,
  firstRun: true,
  warnings: [],
  appState: createDefaultAppState(),
  setHeats: (heats, warnings) =>
    set((state) => ({
      heats,
      warnings,
      selectedHeat:
        state.selectedHeat != null &&
        heats.some((h) => h.number === state.selectedHeat)
          ? state.selectedHeat
          : (heats[0]?.number ?? null),
    })),
  selectHeat: (number) => set({ selectedHeat: number }),
  setTimesPath: (path) => set({ timesPath: path, firstRun: false }),
  toggleOperator: () => set((state) => ({ operator: !state.operator })),
  setAppState: (appState) => set({ appState }),
}));
