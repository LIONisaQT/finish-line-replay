import { contextBridge, ipcRenderer } from "electron";

const api = {
  openTimesFile: () => ipcRenderer.invoke("times:open"),
  watchTimes: (path: string) => ipcRenderer.invoke("times:watch", path),
  onTimesChanged: (cb: (payload: { path: string; text: string }) => void) => {
    const listener = (_: unknown, payload: { path: string; text: string }) =>
      cb(payload);
    ipcRenderer.on("times:changed", listener);
    return () => ipcRenderer.removeListener("times:changed", listener);
  },
  pickVideo: () => ipcRenderer.invoke("video:pick"),
  pickFolder: () => ipcRenderer.invoke("folder:pick"),
  listVideos: (folder: string) => ipcRenderer.invoke("videos:list", folder),
  probe: (path: string) => ipcRenderer.invoke("video:probe", path),
  ensurePlayable: (path: string, info: unknown) =>
    ipcRenderer.invoke("video:ensurePlayable", path, info),
  onProxyProgress: (cb: (payload: { percent: number }) => void) => {
    const listener = (_: unknown, payload: { percent: number }) => cb(payload);
    ipcRenderer.on("proxy:progress", listener);
    return () => ipcRenderer.removeListener("proxy:progress", listener);
  },
  loadState: (timesPath: string) => ipcRenderer.invoke("state:load", timesPath),
  saveState: (timesPath: string, state: unknown) =>
    ipcRenderer.invoke("state:save", timesPath, state),
};

contextBridge.exposeInMainWorld("api", api);
