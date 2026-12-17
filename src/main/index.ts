import {
  app,
  BrowserWindow,
  nativeImage,
  protocol,
  session,
  powerSaveBlocker,
} from "electron";
import { join } from "node:path";
import { registerIpc } from "./ipc.js";
import {
  registerMediaProtocol,
  registerVoiceModelProtocol,
} from "./protocol.js";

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
  {
    scheme: "voice-model",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

function getAppIconPath(): string {
  return join(
    app.isPackaged ? process.resourcesPath : process.cwd(),
    app.isPackaged ? "flr.png" : "build/icons/flr.png",
  );
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1600,
    height: 900,
    fullscreen: false,
    backgroundColor: "#000000",
    autoHideMenuBar: true,
    icon: getAppIconPath(),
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
  if (process.platform === "darwin") {
    app.dock?.setIcon(nativeImage.createFromPath(getAppIconPath()));
  }
  registerMediaProtocol();
  registerVoiceModelProtocol();
  session.defaultSession.setPermissionRequestHandler((_, permission, cb) =>
    cb(permission === "media"),
  );
  powerSaveBlocker.start("prevent-display-sleep");
  registerIpc();
  createWindow();
});

app.on("window-all-closed", () => app.quit());
