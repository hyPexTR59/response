import { spawn } from "node:child_process";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const electron = require("electron");

if (typeof electron === "string") {
  const cleanEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;

  const child = spawn(process.execPath, [], {
    detached: true,
    env: cleanEnv,
    stdio: "ignore",
    windowsHide: false,
  });

  child.unref();
  process.exit(0);
}

const { app, BrowserWindow, ipcMain, shell, dialog, Tray, Menu, nativeImage } = electron;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const localPanelUrl = "http://127.0.0.1:3010";
const cloudPanelUrl = "";
const desktopLogDir = path.join(
  process.env.LOCALAPPDATA ?? process.env.TEMP ?? projectRoot,
  "MOVA Chaos Drop",
  "logs",
);
const desktopLogFile = path.join(desktopLogDir, "desktop.log");

let mainWindow = null;
let serverProcess = null;
let tray = null;
let isQuitting = false;
let chatroomProbeWindow = null;

const standardKickUserAgent =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36";

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
}

function writeDesktopLog(message, error = null) {
  try {
    fs.mkdirSync(desktopLogDir, { recursive: true });
    const details = error
      ? ` ${error instanceof Error ? `${error.stack ?? error.message}` : String(error)}`
      : "";
    fs.appendFileSync(
      desktopLogFile,
      `[${new Date().toISOString()}] ${message}${details}\n`,
      "utf8",
    );
  } catch {
    // Logging must never prevent the desktop shell from opening.
  }
}

process.on("uncaughtException", (error) => {
  writeDesktopLog("uncaughtException", error);
  dialog.showErrorBox("MOVA Chaos Drop", error instanceof Error ? error.message : String(error));
});

process.on("unhandledRejection", (error) => {
  writeDesktopLog("unhandledRejection", error);
});

function revealMainWindow() {
  if (!mainWindow) {
    return;
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }

  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }

  mainWindow.setSkipTaskbar(false);
  mainWindow.moveTop();
  mainWindow.focus();
}

app.on("second-instance", () => {
  revealMainWindow();
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeKickSlug(value) {
  return String(value ?? "")
    .trim()
    .replace(/^@+/, "")
    .replace(/^https?:\/\/kick\.com\//i, "")
    .replace(/^popout\//i, "")
    .replace(/\/chat$/i, "")
    .replace(/\/+$/, "");
}

function extractChatroomIdFromText(text) {
  const value = String(text ?? "");
  if (!value) {
    return null;
  }

  const patterns = [
    /chatrooms\.(\d+)\.v2/i,
    /"chatroom_id"\s*:\s*"?(\d+)"?/i,
    /"chatroomId"\s*:\s*"?(\d+)"?/i,
    /"chatroom"\s*:\s*\{[^{}]*"id"\s*:\s*"?(\d+)"?/i,
  ];

  for (const pattern of patterns) {
    const match = value.match(pattern);
    if (match?.[1]) {
      return match[1];
    }
  }

  return null;
}

function pickChatroomCandidate(snapshot) {
  const candidates = Array.isArray(snapshot?.candidates) ? snapshot.candidates : [];
  if (candidates.length === 0) {
    return null;
  }

  const weighted = candidates
    .filter((candidate) => /^\d{3,}$/.test(String(candidate?.value ?? "")))
    .map((candidate) => {
      const source = String(candidate?.source ?? "");
      let score = 0;

      if (source.includes("websocket")) {
        score += 120;
      }
      if (source.includes("chatrooms.")) {
        score += 110;
      }
      if (source.includes("json")) {
        score += 80;
      }
      if (source.includes("html") || source.includes("script")) {
        score += 60;
      }
      if (source.includes("fetch") || source.includes("xhr")) {
        score += 50;
      }

      return {
        ...candidate,
        score,
      };
    })
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }

      return Number(left.capturedAt ?? 0) - Number(right.capturedAt ?? 0);
    });

  return weighted[0] ?? null;
}

function closeChatroomProbeWindow() {
  if (!chatroomProbeWindow || chatroomProbeWindow.isDestroyed()) {
    chatroomProbeWindow = null;
    return;
  }

  chatroomProbeWindow.destroy();
  chatroomProbeWindow = null;
}

async function runHiddenKickChatProbe({ channelSlug, username }) {
  const slug = normalizeKickSlug(channelSlug || username);
  if (!slug) {
    return {
      ok: false,
      status: "not-found",
      message: "Kick kanal adi bulunamadi. Once Kick hesabini bagla veya ID'yi manuel gir.",
    };
  }

  closeChatroomProbeWindow();

  const probeUrl = `https://kick.com/popout/${slug}/chat`;
  const probeWindow = new BrowserWindow({
    show: false,
    width: 1280,
    height: 800,
    skipTaskbar: true,
    autoHideMenuBar: true,
    backgroundColor: "#081127",
    webPreferences: {
      preload: path.join(__dirname, "chatroom-probe-preload.cjs"),
      contextIsolation: false,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      devTools: false,
    },
  });

  chatroomProbeWindow = probeWindow;
  probeWindow.webContents.setUserAgent(standardKickUserAgent);

  try {
    await probeWindow.loadURL(probeUrl, {
      userAgent: standardKickUserAgent,
    });
  } catch (error) {
    closeChatroomProbeWindow();
    return {
      ok: false,
      status: "not-found",
      message:
        error instanceof Error
          ? error.message
          : "Kick popup sohbeti acilamadi. Manuel Chatrooms ID kullanabilirsin.",
    };
  }

  const timeoutMs = 12_000;
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    await sleep(900);

    if (probeWindow.isDestroyed()) {
      break;
    }

    try {
      const snapshot = await probeWindow.webContents.executeJavaScript(
        `(() => {
          const probe = window.__MOVA_CHATROOM_PROBE ?? null;
          const html = document?.documentElement?.outerHTML ?? "";
          return JSON.parse(JSON.stringify({
            candidates: probe?.candidates ?? [],
            resources: probe?.resources ?? [],
            html: html.slice(0, 200000),
          }));
        })()`,
        true,
      );

      const directHtmlId = extractChatroomIdFromText(snapshot?.html ?? "");
      if (directHtmlId) {
        closeChatroomProbeWindow();
        return {
          ok: true,
          status: "found",
          chatroomId: directHtmlId,
          source: "kick-popout-html",
          message: "Chatrooms ID Kick popup sohbeti uzerinden bulundu.",
        };
      }

      const candidate = pickChatroomCandidate(snapshot);
      if (candidate?.value) {
        closeChatroomProbeWindow();
        return {
          ok: true,
          status: "found",
          chatroomId: String(candidate.value),
          source: candidate.source || "kick-popout-probe",
          message: "Chatrooms ID Kick popup sohbeti uzerinden bulundu.",
        };
      }
    } catch {
      // noop
    }
  }

  closeChatroomProbeWindow();
  return {
    ok: false,
    status: "not-found",
    message: "Kick popup sohbetinden Chatrooms ID bulunamadi. Manuel giris yapabilirsin.",
  };
}

function getAppRoot() {
  if (app.isPackaged) {
    const resourcesRoot = process.resourcesPath;
    const unpackedRoot = path.join(process.resourcesPath, "app.asar.unpacked");

    if (fs.existsSync(path.join(resourcesRoot, "dist", "server.js"))) {
      return resourcesRoot;
    }

    return unpackedRoot;
  }

  return projectRoot;
}

function getUserDataDir() {
  return path.join(app.getPath("userData"), "data");
}

function getServerEntry() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "app.asar", "dist", "server.js");
  }

  return path.join(getAppRoot(), "dist", "server.js");
}

function getServerCwd() {
  return getAppRoot();
}

function getLogoPath() {
  return path.join(getAppRoot(), "Logo.png");
}

function getIconPath() {
  const iconPath = path.join(getAppRoot(), "icon.ico");
  return fs.existsSync(iconPath) ? iconPath : getLogoPath();
}

async function waitForServer(url, timeoutMs = 30000) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(`${url}/api/health`, { cache: "no-store" });
      if (response.ok) {
        return true;
      }
    } catch {
      // noop
    }

    await sleep(500);
  }

  return false;
}

async function ensureLocalServer() {
  if (serverProcess && !serverProcess.killed) {
    return;
  }

  if (await waitForServer(localPanelUrl, 1500)) {
    return;
  }

  const serverEntry = getServerEntry();
  const serverCwd = getServerCwd();
  const userDataDir = getUserDataDir();
  const assetRoot = path.join(getAppRoot(), "data");

  writeDesktopLog(
    `ensureLocalServer packaged=${app.isPackaged} exec=${process.execPath} resources=${process.resourcesPath} root=${getAppRoot()} entry=${serverEntry} cwd=${serverCwd} userData=${userDataDir}`,
  );

  if (!fs.existsSync(serverEntry)) {
    throw new Error(`Yerel MOVA servisi bulunamadi: ${serverEntry}`);
  }

  if (!fs.existsSync(serverCwd)) {
    throw new Error(`Yerel MOVA calisma klasoru bulunamadi: ${serverCwd}`);
  }

  fs.mkdirSync(userDataDir, { recursive: true });

  const serverLogFile = path.join(desktopLogDir, "server.log");
  fs.mkdirSync(desktopLogDir, { recursive: true });
  const serverLog = fs.openSync(serverLogFile, "a");

  serverProcess = spawn(process.execPath, [serverEntry], {
    cwd: serverCwd,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      APP_DESKTOP: "1",
      MOVA_APP_ROOT: getAppRoot(),
      MOVA_DATA_DIR: userDataDir,
      MOVA_ASSET_ROOT: assetRoot,
    },
    stdio: ["ignore", serverLog, serverLog],
    windowsHide: true,
  });

  serverProcess.on("exit", (code, signal) => {
    writeDesktopLog(`local server exited code=${code ?? "null"} signal=${signal ?? "null"}`);
    serverProcess = null;
  });

  serverProcess.on("error", (error) => {
    writeDesktopLog("local server spawn error", error);
    serverProcess = null;
    dialog.showErrorBox("MOVA Chaos Drop", `Yerel servis baslatilamadi:\n${error.message}`);
  });

  const online = await waitForServer(localPanelUrl);

  if (!online) {
    writeDesktopLog("local server did not become healthy");
    throw new Error("Yerel MOVA servisi acilamadi.");
  }

  writeDesktopLog("local server is healthy");
}

async function createMainWindow() {
  await ensureLocalServer();
  writeDesktopLog("creating main window");

  mainWindow = new BrowserWindow({
    width: 1720,
    height: 1040,
    minWidth: 1440,
    minHeight: 900,
    backgroundColor: "#081127",
    autoHideMenuBar: true,
    title: "MOVA Chaos Drop",
    icon: fs.existsSync(getIconPath()) ? nativeImage.createFromPath(getIconPath()) : undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription) => {
    writeDesktopLog(`renderer did-fail-load ${errorCode}: ${errorDescription}`);
  });

  await mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
  mainWindow.maximize();
  revealMainWindow();

  mainWindow.once("ready-to-show", () => {
    revealMainWindow();
  });

  setTimeout(() => {
    revealMainWindow();
  }, 750);

  mainWindow.on("close", (event) => {
    if (isQuitting) {
      return;
    }

    event.preventDefault();
    mainWindow.hide();
  });
}

function stopLocalServer() {
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill();
  }
}

ipcMain.handle("desktop:get-app-info", () => {
  const logoPath = getLogoPath();
  return {
    name: app.getName(),
    version: app.getVersion(),
    localPanelUrl,
    cloudPanelUrl,
    logoUrl: fs.existsSync(logoPath) ? pathToFileURL(logoPath).href : null,
  };
});

ipcMain.handle("desktop:open-external", async (_event, url) => {
  if (typeof url === "string" && url.length > 0) {
    await shell.openExternal(url);
  }
});

ipcMain.handle("desktop:show-error", async (_event, payload) => {
  const title = payload?.title ?? "MOVA Chaos Drop";
  const message = payload?.message ?? "Bilinmeyen hata";
  await dialog.showErrorBox(title, message);
});

ipcMain.handle("desktop:minimize-to-tray", () => {
  mainWindow?.hide();
});

ipcMain.handle("desktop:auto-detect-chatroom", async (_event, payload) => {
  return runHiddenKickChatProbe({
    channelSlug: payload?.channelSlug,
    username: payload?.username,
  });
});

function createTray() {
  if (tray) {
    return;
  }

  const image = nativeImage.createFromPath(getLogoPath());
  tray = new Tray(image.isEmpty() ? getLogoPath() : image);
  tray.setToolTip("MOVA Chaos Drop");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: "Paneli Ac",
        click: () => {
          revealMainWindow();
        },
      },
      {
        label: "Simge Durumuna Kucult",
        click: () => {
          mainWindow?.hide();
        },
      },
      { type: "separator" },
      {
        label: "Cikis",
        click: () => {
          isQuitting = true;
          stopLocalServer();
          app.quit();
        },
      },
    ]),
  );

  tray.on("double-click", () => {
    revealMainWindow();
  });
}

app.whenReady().then(async () => {
  writeDesktopLog("app ready");
  app.setName("MOVA Chaos Drop");
  app.setAppUserModelId("com.mova.chaosdrop.local");
  await createMainWindow();
  createTray();

  app.on("activate", async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createMainWindow();
      return;
    }

    revealMainWindow();
  });
}).catch((error) => {
  writeDesktopLog("app startup failed", error);
  dialog.showErrorBox(
    "MOVA Chaos Drop",
    error instanceof Error ? error.message : "Uygulama baslatilamadi.",
  );
});

app.on("window-all-closed", () => {
  closeChatroomProbeWindow();
  stopLocalServer();
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("before-quit", () => {
  isQuitting = true;
  closeChatroomProbeWindow();
  stopLocalServer();
});
