import fs from "node:fs";
import path from "node:path";
import type { PanelSettings, StoredAuth } from "./types.js";

const dataDir = process.env.MOVA_DATA_DIR ?? path.join(process.cwd(), "data");
const authFile = path.join(dataDir, "auth.json");
const settingsFile = path.join(dataDir, "panel-settings.json");

const defaultPanelSettings: PanelSettings = {
  channel: "",
  chatroomId: "",
  command: "!atla",
  altCommand: "",
  cooldown: 1000,
  autoCooldown: true,
  displaySeconds: 8,
  testSpawnCount: 1,
  labelFontSize: 34,
  scoreFontSize: 24,
  starSize: 20,
  soundEnabled: true,
  soundVolume: 70,
  scoreChatEnabled: false,
  theme: "christmas",
  targetMovement: "center",
  backgroundVisible: false,
  cloudsVisible: false,
  targetVisible: true,
  effectsVisible: true,
  labelsVisible: true,
  pixelPlushUrl: "",
  testUser: "MOVA",
  testMessage: "",
};

function ensureDataDir() {
  fs.mkdirSync(dataDir, { recursive: true });
}

export function readAuth(): StoredAuth | null {
  try {
    return JSON.parse(fs.readFileSync(authFile, "utf8")) as StoredAuth;
  } catch {
    return null;
  }
}

export function writeAuth(auth: StoredAuth) {
  ensureDataDir();
  fs.writeFileSync(authFile, JSON.stringify(auth, null, 2), "utf8");
}

export function clearAuth() {
  try {
    fs.unlinkSync(authFile);
  } catch {
    return;
  }
}

export function readPanelSettings(): PanelSettings {
  try {
    return {
      ...defaultPanelSettings,
      ...(JSON.parse(fs.readFileSync(settingsFile, "utf8")) as Partial<PanelSettings>),
    };
  } catch {
    return { ...defaultPanelSettings };
  }
}

export function writePanelSettings(settings: PanelSettings) {
  ensureDataDir();
  fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2), "utf8");
}
