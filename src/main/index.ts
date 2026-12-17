import {
  app,
  BrowserWindow,
  protocol,
  session,
  powerSaveBlocker,
} from "electron";
import { join } from "node:path";
import { registerIpc } from "./ipc.js";
import { registerMediaProtocol } from "./protocol.js";

protocol.registerSchemesAsPrivileged([
  {
    scheme: "media",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: true,
    },
  },
]);

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1600,
    height: 900,
    fullscreen: false,
    backgroundColor: "#000000",
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  if (process.env.ELECTRON_RENDERER_URL) {
    window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    window.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(() => {
  registerMediaProtocol();
  session.defaultSession.setPermissionRequestHandler((_, permission, cb) =>
    cb(permission === "media"),
  );
  powerSaveBlocker.start("prevent-display-sleep");
  registerIpc();
  createWindow();
});

app.on("window-all-closed", () => app.quit());
