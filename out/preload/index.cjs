let electron = require("electron");
// src/preload/index.ts
electron.contextBridge.exposeInMainWorld("api", {
	openTimesFile: () => electron.ipcRenderer.invoke("times:open"),
	watchTimes: (path) => electron.ipcRenderer.invoke("times:watch", path),
	onTimesChanged: (cb) => {
		const listener = (_, payload) => cb(payload);
		electron.ipcRenderer.on("times:changed", listener);
		return () => electron.ipcRenderer.removeListener("times:changed", listener);
	},
	pickVideo: () => electron.ipcRenderer.invoke("video:pick"),
	pickFolder: () => electron.ipcRenderer.invoke("folder:pick"),
	listVideos: (folder) => electron.ipcRenderer.invoke("videos:list", folder),
	probe: (path) => electron.ipcRenderer.invoke("video:probe", path),
	ensurePlayable: (path, info) => electron.ipcRenderer.invoke("video:ensurePlayable", path, info),
	onProxyProgress: (cb) => {
		const listener = (_, payload) => cb(payload);
		electron.ipcRenderer.on("proxy:progress", listener);
		return () => electron.ipcRenderer.removeListener("proxy:progress", listener);
	},
	loadState: (timesPath) => electron.ipcRenderer.invoke("state:load", timesPath),
	saveState: (timesPath, state) => electron.ipcRenderer.invoke("state:save", timesPath, state)
});
