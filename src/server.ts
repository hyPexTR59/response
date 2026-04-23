import express from "express";
import cors from "cors";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { config, configFlags } from "./config.js";
import {
  createKickLoginUrl,
  ensureFreshAuth,
  exchangeCodeForToken,
  getCurrentKickUser,
  matchesOverlayCommand,
  oauthStateStore,
  resolveKickChatroomId,
  sendKickChatMessage,
  subscribeToChatMessages,
  transformKickMessage,
  verifyKickSignature,
} from "./kick.js";
import {
  clearAuth,
  readAuth,
  readPanelSettings,
  writeAuth,
  writePanelSettings,
} from "./store.js";
import type {
  KickChatMessageEvent,
  OverlayMessage,
  PanelSettings,
  StoredAuth,
} from "./types.js";
import { getV2ThemeById, getV2ThemeCatalog } from "./v2-themes.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const runtimeDataDir = process.env.MOVA_DATA_DIR ?? path.join(process.cwd(), "data");
const bundledDataDir = process.env.MOVA_ASSET_ROOT ?? path.join(process.cwd(), "data");

const app = express();

app.use(cors());
app.use((req, res, next) => {
  if (
    req.path === "/pixelplush-bridge.html" ||
    req.path === "/overlay-v2.html" ||
    req.path === "/overlay-v2.js" ||
    req.path === "/styles.css" ||
    req.path === "/api/status" ||
    req.path === "/api/overlay-config" ||
    req.path === "/api/v2/config" ||
    req.path === "/api/v2/themes"
  ) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
  }

  next();
});
app.use("/api/kick/webhook", express.raw({ type: "application/json" }));
app.use("/api", express.json());
app.use("/theme-assets", express.static(path.join(bundledDataDir, "theme-assets")));
app.use(
  "/local-fonts",
  express.static("C:\\Program Files\\hyPex Parachute Studio\\_internal\\assets"),
);
app.use(express.static(path.resolve(__dirname, "../public")));

const sseClients = new Set<express.Response>();
const messageBuffer: OverlayMessage[] = [];
const assetCacheDir = path.join(runtimeDataDir, "asset-cache");
const runtimeState = {
  running: false,
  lastMessageAt: null as string | null,
};
const userCooldowns = new Map<
  string,
  {
    acceptedAt: number;
    messageId: string;
  }
>();
const chatroomState = {
  chatroomId: "",
  connected: false,
  connecting: false,
  subscribed: false,
  lastEventAt: null as string | null,
  lastError: null as string | null,
  reconnectAttempt: 0,
};
let panelSettings = readPanelSettings();
let chatroomSocket: WebSocket | null = null;
let chatroomReconnectTimer: NodeJS.Timeout | null = null;
let chatroomPingTimer: NodeJS.Timeout | null = null;
let overlayConfigCache:
  | {
      url: string;
      title: string;
      config: Record<string, unknown>;
    }
  | null = null;

function normalizeTargetMovement(value: unknown) {
  const mode = String(value ?? "center").trim();
  return ["left", "center", "right", "random"].includes(mode) ? mode : "center";
}

panelSettings = {
  ...panelSettings,
  targetMovement: normalizeTargetMovement(panelSettings.targetMovement),
};

function normalizeCooldownKey(username: string) {
  return username.trim().toLocaleLowerCase("tr-TR");
}

function resetCooldowns() {
  userCooldowns.clear();
}

function releaseUserCooldown(username: string) {
  const key = normalizeCooldownKey(username);

  if (key) {
    userCooldowns.delete(key);
  }
}

function canAcceptOverlayCommand(username: string, messageId: string) {
  const key = normalizeCooldownKey(username);

  if (!key) {
    return false;
  }

  const current = userCooldowns.get(key);

  if (panelSettings.autoCooldown) {
    if (current) {
      return false;
    }

    userCooldowns.set(key, { acceptedAt: Date.now(), messageId });
    return true;
  }

  const cooldownMs = Math.max(0, Number(panelSettings.cooldown) || 0);
  const now = Date.now();

  if (current && now - current.acceptedAt < cooldownMs) {
    return false;
  }

  userCooldowns.set(key, { acceptedAt: now, messageId });
  return true;
}

function parseQuotedString(input: string, startIndex: number) {
  const quote = input[startIndex];

  if (quote !== `"` && quote !== `'`) {
    throw new Error("Beklenen metin alani bulunamadi.");
  }

  let index = startIndex + 1;
  let value = "";

  while (index < input.length) {
    const current = input[index];

    if (current === "\\" && index + 1 < input.length) {
      value += current + input[index + 1];
      index += 2;
      continue;
    }

    if (current === quote) {
      return {
        value: JSON.parse(`${quote}${value}${quote}`),
        endIndex: index,
      };
    }

    value += current;
    index += 1;
  }

  throw new Error("Metin alani tamamlanamadi.");
}

function findMatchingBrace(input: string, startIndex: number) {
  let depth = 0;
  let index = startIndex;
  let inString: '"' | "'" | null = null;

  while (index < input.length) {
    const current = input[index];

    if (inString) {
      if (current === "\\") {
        index += 2;
        continue;
      }

      if (current === inString) {
        inString = null;
      }

      index += 1;
      continue;
    }

    if (current === `"` || current === `'`) {
      inString = current;
      index += 1;
      continue;
    }

    if (current === "{") {
      depth += 1;
    } else if (current === "}") {
      depth -= 1;

      if (depth === 0) {
        return index;
      }
    }

    index += 1;
  }

  throw new Error("Config blogu tamamlanamadi.");
}

function extractSetupGameDefinition(html: string) {
  const setupIndex = html.indexOf("setupGame(");

  if (setupIndex === -1) {
    throw new Error("setupGame cagrisi bulunamadi.");
  }

  const titleStart = html.indexOf(`"`, setupIndex);
  const titleResult = parseQuotedString(html, titleStart);
  const configStart = html.indexOf("{", titleResult.endIndex);

  if (configStart === -1) {
    throw new Error("Tema config blogu bulunamadi.");
  }

  const configEnd = findMatchingBrace(html, configStart);
  const configLiteral = html.slice(configStart, configEnd + 1);
  const config = Function(`"use strict"; return (${configLiteral});`)() as Record<
    string,
    unknown
  >;

  return {
    title: titleResult.value as string,
    config,
  };
}

async function resolveOverlayConfig(url: string) {
  if (overlayConfigCache?.url === url) {
    return overlayConfigCache;
  }

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Overlay sayfasi alinamadi: ${response.status}`);
  }

  const html = await response.text();
  const definition = extractSetupGameDefinition(html);
  const rewrittenConfig = {
    ...definition.config,
    path: `${config.APP_BASE_URL}/vendor/pixelplush/gh`,
  };

  overlayConfigCache = {
    url,
    title: definition.title,
    config: rewrittenConfig,
  };

  return overlayConfigCache;
}

function getMimeType(filePath: string) {
  const ext = path.extname(filePath).toLowerCase();
  const mimeTypes: Record<string, string> = {
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".json": "application/json; charset=utf-8",
  };

  return mimeTypes[ext] ?? "application/octet-stream";
}

function buildCachedAssetPath(remoteUrl: string) {
  const parsed = new URL(remoteUrl);
  const pathname = parsed.pathname.replace(/^\/+/, "");
  return path.join(assetCacheDir, parsed.hostname, pathname);
}

async function sendCachedRemoteAsset(res: express.Response, remoteUrl: string) {
  const targetPath = buildCachedAssetPath(remoteUrl);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });

  if (!fs.existsSync(targetPath)) {
    const response = await fetch(remoteUrl);

    if (!response.ok) {
      throw new Error(`Asset alinamadi: ${response.status} ${remoteUrl}`);
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    fs.writeFileSync(targetPath, buffer);
  }

  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.type(getMimeType(targetPath));
  res.sendFile(targetPath);
}

function pushMessage(message: OverlayMessage) {
  messageBuffer.push(message);
  runtimeState.lastMessageAt = message.createdAt;

  while (messageBuffer.length > 40) {
    messageBuffer.shift();
  }

  const payload = `data: ${JSON.stringify(message)}\n\n`;
  for (const client of sseClients) {
    client.write(payload);
  }
}

function pushControl(type: "reset" | "reload") {
  const payload = `data: ${JSON.stringify({ type })}\n\n`;
  for (const client of sseClients) {
    client.write(payload);
  }
}

function colorFromUsername(username: string) {
  let hash = 0;
  for (let index = 0; index < username.length; index += 1) {
    hash = username.charCodeAt(index) + ((hash << 5) - hash);
  }

  const hue = Math.abs(hash) % 360;
  return `hsl(${hue} 88% 72%)`;
}

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }

  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function normalizeChatroomMessage(rawPayload: unknown): OverlayMessage | null {
  const payload = parseMaybeJson(rawPayload) as Record<string, unknown>;

  if (!payload || typeof payload !== "object") {
    return null;
  }

  const sender = (payload.sender ?? payload.user) as Record<string, unknown> | undefined;
  const identity = sender?.identity as Record<string, unknown> | undefined;
  const content = String(payload.content ?? payload.message ?? "").trim();
  const username = String(
    sender?.username ?? sender?.name ?? sender?.slug ?? payload.username ?? "",
  ).trim();

  if (!username || !content || !matchesOverlayCommand(content, panelSettings)) {
    return null;
  }

  const messageId = String(payload.message_id ?? payload.id ?? crypto.randomUUID());

  if (!canAcceptOverlayCommand(username, messageId)) {
    return null;
  }

  const badgesSource = Array.isArray(identity?.badges) ? identity.badges : [];
  const badges = badgesSource
    .map((badge) => {
      if (typeof badge === "string") {
        return badge.trim();
      }

      if (badge && typeof badge === "object") {
        return String((badge as { text?: unknown }).text ?? "").trim();
      }

      return "";
    })
    .filter(Boolean);

  return {
    id: messageId,
    username,
    avatar: typeof sender?.profile_picture === "string" ? sender.profile_picture : null,
    text: "",
    color:
      typeof identity?.username_color === "string"
        ? identity.username_color
        : colorFromUsername(username),
    badges,
    createdAt: String(payload.created_at ?? new Date().toISOString()),
  };
}

function updateChatroomState(update: Partial<typeof chatroomState>) {
  Object.assign(chatroomState, update);
}

function clearChatroomTimers() {
  if (chatroomReconnectTimer) {
    clearTimeout(chatroomReconnectTimer);
    chatroomReconnectTimer = null;
  }

  if (chatroomPingTimer) {
    clearInterval(chatroomPingTimer);
    chatroomPingTimer = null;
  }
}

function stopChatroomListener() {
  clearChatroomTimers();

  if (chatroomSocket) {
    const socket = chatroomSocket;
    chatroomSocket = null;
    socket.removeAllListeners();
    socket.close();
  }

  updateChatroomState({
    connected: false,
    connecting: false,
    subscribed: false,
  });
}

function scheduleChatroomReconnect() {
  if (!runtimeState.running || !chatroomState.chatroomId || chatroomReconnectTimer) {
    return;
  }

  const delay = Math.min(15_000, 1_000 + chatroomState.reconnectAttempt * 1_500);
  updateChatroomState({ reconnectAttempt: chatroomState.reconnectAttempt + 1 });
  chatroomReconnectTimer = setTimeout(() => {
    chatroomReconnectTimer = null;
    startChatroomListener(chatroomState.chatroomId);
  }, delay);
}

function startChatroomListener(chatroomId: string) {
  const normalizedId = chatroomId.trim();

  stopChatroomListener();

  updateChatroomState({
    chatroomId: normalizedId,
    connected: false,
    connecting: false,
    subscribed: false,
    lastError: null,
    reconnectAttempt: 0,
  });

  if (!normalizedId || !runtimeState.running) {
    return;
  }

  updateChatroomState({ connecting: true });

  const socket = new WebSocket(
    "wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679?protocol=7&client=js&version=8.4.0&flash=false",
  );
  chatroomSocket = socket;

  socket.on("open", () => {
    updateChatroomState({ connected: true, connecting: false, lastError: null });
    socket.send(
      JSON.stringify({
        event: "pusher:subscribe",
        data: {
          auth: "",
          channel: `chatrooms.${normalizedId}.v2`,
        },
      }),
    );

    chatroomPingTimer = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ event: "pusher:ping", data: {} }));
      }
    }, 30_000);
  });

  socket.on("message", (raw) => {
    let eventPacket: Record<string, unknown>;

    try {
      eventPacket = JSON.parse(raw.toString()) as Record<string, unknown>;
    } catch {
      return;
    }

    const eventName = String(eventPacket.event ?? "");

    if (eventName === "pusher_internal:subscription_succeeded") {
      updateChatroomState({ subscribed: true, lastError: null });
      return;
    }

    if (eventName === "pusher:error") {
      const errorData = parseMaybeJson(eventPacket.data) as Record<string, unknown>;
      updateChatroomState({
        lastError: String(errorData?.message ?? "Chatroom baglantisi hata verdi."),
      });
      return;
    }

    if (!eventName.includes("ChatMessageEvent")) {
      return;
    }

    updateChatroomState({ lastEventAt: new Date().toISOString() });

    if (!runtimeState.running) {
      return;
    }

    const message = normalizeChatroomMessage(eventPacket.data);
    if (message) {
      pushMessage(message);
    }
  });

  socket.on("close", () => {
    if (chatroomSocket === socket) {
      chatroomSocket = null;
    }

    clearChatroomTimers();
    updateChatroomState({
      connected: false,
      connecting: false,
      subscribed: false,
    });
    scheduleChatroomReconnect();
  });

  socket.on("error", (error) => {
    updateChatroomState({
      lastError: error instanceof Error ? error.message : "Chatroom websocket hatasi.",
    });
  });
}

function syncChatroomListener() {
  const chatroomId = panelSettings.chatroomId.trim();

  if (!runtimeState.running || !chatroomId) {
    stopChatroomListener();
    updateChatroomState({ chatroomId });
    return;
  }

  if (chatroomSocket && chatroomState.chatroomId === chatroomId) {
    return;
  }

  startChatroomListener(chatroomId);
}

async function probeChatroomSubscription(chatroomId: string) {
  const normalizedId = chatroomId.trim();

  if (!normalizedId) {
    return {
      ok: false,
      status: "invalid" as const,
      message: "Chatrooms ID bos olamaz.",
    };
  }

  return new Promise<{
    ok: boolean;
    status: "validated" | "invalid";
    message: string;
  }>((resolve) => {
    let settled = false;
    let pingTimer: NodeJS.Timeout | null = null;
    let timeout: NodeJS.Timeout | null = null;

    const finish = (
      payload: {
        ok: boolean;
        status: "validated" | "invalid";
        message: string;
      },
    ) => {
      if (settled) {
        return;
      }

      settled = true;

      if (timeout) {
        clearTimeout(timeout);
      }

      if (pingTimer) {
        clearInterval(pingTimer);
      }

      socket.removeAllListeners();
      socket.close();
      resolve(payload);
    };

    const socket = new WebSocket(
      "wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679?protocol=7&client=js&version=8.4.0&flash=false",
    );

    timeout = setTimeout(() => {
      finish({
        ok: false,
        status: "invalid",
        message: "Chatrooms ID zaman asimina ugradi. Deger gecersiz olabilir.",
      });
    }, 5_500);

    socket.on("open", () => {
      socket.send(
        JSON.stringify({
          event: "pusher:subscribe",
          data: {
            auth: "",
            channel: `chatrooms.${normalizedId}.v2`,
          },
        }),
      );

      pingTimer = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ event: "pusher:ping", data: {} }));
        }
      }, 25_000);
    });

    socket.on("message", (raw) => {
      try {
        const payload = JSON.parse(raw.toString()) as Record<string, unknown>;
        const eventName = String(payload.event ?? "");

        if (eventName === "pusher_internal:subscription_succeeded") {
          finish({
            ok: true,
            status: "validated",
            message: `Chatrooms ${normalizedId} dogrulandi ve dinlemeye hazir.`,
          });
          return;
        }

        if (eventName === "pusher:error") {
          const errorData = parseMaybeJson(payload.data) as Record<string, unknown>;
          finish({
            ok: false,
            status: "invalid",
            message: String(
              errorData?.message ?? "Chatrooms ID gecersiz veya baglanti reddedildi.",
            ),
          });
        }
      } catch {
        return;
      }
    });

    socket.on("error", () => {
      finish({
        ok: false,
        status: "invalid",
        message: "Chatrooms websocket dogrulamasi sirasinda hata olustu.",
      });
    });

    socket.on("close", () => {
      if (!settled) {
        finish({
          ok: false,
          status: "invalid",
          message: "Chatrooms baglantisi kapanarak sonlandi. ID tekrar kontrol edilmeli.",
        });
      }
    });
  });
}

async function getLiveAuth(): Promise<StoredAuth | null> {
  const current = readAuth();

  if (!current) {
    return null;
  }

  const fresh = await ensureFreshAuth(current);

  if (fresh.accessToken !== current.accessToken) {
    writeAuth(fresh);
  }

  return fresh;
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/status", async (_req, res) => {
  const auth = readAuth();

  res.json({
    connected: Boolean(auth),
    running: runtimeState.running,
    broadcasterUsername: auth?.broadcasterUsername ?? null,
    broadcasterUserId: auth?.broadcasterUserId ?? null,
    broadcasterAvatarUrl: auth?.broadcasterAvatarUrl ?? null,
    broadcasterChannelSlug: auth?.broadcasterChannelSlug ?? null,
    overlayUrl: `${config.APP_BASE_URL}/overlay-v2.html`,
    legacyOverlayUrl: `${config.APP_BASE_URL}/pixelplush-bridge.html`,
    messageCount: messageBuffer.length,
    lastMessageAt: runtimeState.lastMessageAt,
    kickConfigured: configFlags.kickConfigured,
    publicWebhookConfigured: configFlags.publicWebhookConfigured,
    chatroom: { ...chatroomState },
    settings: panelSettings,
  });
});

app.get("/api/panel-settings", (_req, res) => {
  res.json({ data: panelSettings });
});

app.post("/api/panel-settings", (req, res) => {
  const body = req.body as Partial<PanelSettings>;

  panelSettings = {
    channel: String(body.channel ?? "").trim(),
    chatroomId: String(body.chatroomId ?? "").trim(),
    command: String(body.command ?? "!atla").trim() || "!atla",
    altCommand: String(body.altCommand ?? "").trim(),
      cooldown: Math.max(0, Number(body.cooldown ?? 1000) || 0),
      autoCooldown: Boolean(body.autoCooldown ?? true),
      displaySeconds: Number(body.displaySeconds ?? 8) || 8,
      testSpawnCount: Math.min(25, Math.max(1, Number(body.testSpawnCount ?? 1) || 1)),
      labelFontSize: Math.min(48, Math.max(12, Number(body.labelFontSize ?? 34) || 34)),
      scoreFontSize: Math.min(40, Math.max(12, Number(body.scoreFontSize ?? 24) || 24)),
      starSize: Math.min(40, Math.max(10, Number(body.starSize ?? 20) || 20)),
      soundEnabled: Boolean(body.soundEnabled ?? true),
      soundVolume: Math.min(100, Math.max(0, Number(body.soundVolume ?? 70) || 0)),
      scoreChatEnabled: Boolean(body.scoreChatEnabled ?? false),
      theme: String(body.theme ?? "christmas").trim() || "christmas",
    targetMovement: normalizeTargetMovement(body.targetMovement),
    backgroundVisible: false,
    cloudsVisible: false,
    targetVisible: true,
    effectsVisible: true,
    labelsVisible: true,
    pixelPlushUrl: String(body.pixelPlushUrl ?? "").trim(),
    testUser: "MOVA",
    testMessage: String(body.testMessage ?? "").trim(),
  };

  overlayConfigCache = null;
  writePanelSettings(panelSettings);
  syncChatroomListener();
  res.json({ ok: true, data: panelSettings });
});

app.post("/api/chatroom/auto-detect", async (_req, res) => {
  try {
    const auth = await getLiveAuth();

    if (!auth) {
      res.status(400).json({
        ok: false,
        status: "not-found",
        message: "Otomatik bulma icin once Kick hesabini baglamalisin.",
      });
      return;
    }

    const resolved = await resolveKickChatroomId({
      accessToken: auth.accessToken,
      channelSlug: auth.broadcasterChannelSlug,
      username: auth.broadcasterUsername,
    });

    if (!resolved) {
      res.status(422).json({
        ok: false,
        status: "not-found",
        message:
          "Chatrooms ID otomatik bulunamadi. Kick guvenlik politikasi nedeniyle manuel giris gerekebilir.",
      });
      return;
    }

    panelSettings = {
      ...panelSettings,
      chatroomId: resolved.chatroomId,
    };
    writePanelSettings(panelSettings);
    syncChatroomListener();

    res.json({
      ok: true,
      status: "found",
      chatroomId: resolved.chatroomId,
      source: resolved.source,
      message: `Chatrooms ID bulundu ve alana eklendi. Kaynak: ${resolved.source}`,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Chatrooms ID otomatik bulunamadi.";
    res.status(500).json({
      ok: false,
      status: "not-found",
      message,
    });
  }
});

app.post("/api/chatroom/validate", async (req, res) => {
  try {
    const chatroomId = String(req.body?.chatroomId ?? "").trim();
    const probe = await probeChatroomSubscription(chatroomId);

    if (!probe.ok) {
      res.status(422).json(probe);
      return;
    }

    panelSettings = {
      ...panelSettings,
      chatroomId,
    };
    writePanelSettings(panelSettings);
    syncChatroomListener();

    res.json(probe);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Chatrooms ID dogrulanamadi.";
    res.status(500).json({
      ok: false,
      status: "invalid",
      message,
    });
  }
});

app.get("/api/v2/themes", async (_req, res) => {
  try {
    const catalog = await getV2ThemeCatalog();
    res.json({
      ok: true,
      data: catalog.map((theme) => ({
        id: theme.id,
        label: theme.label,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bilinmeyen hata";
    res.status(500).json({ message });
  }
});

app.get("/api/v2/config", async (_req, res) => {
  try {
    const theme = await getV2ThemeById(panelSettings.theme);
    res.json({
      ok: true,
      data: {
        theme,
        settings: panelSettings,
        overlayUrl: `${config.APP_BASE_URL}/overlay-v2.html`,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bilinmeyen hata";
    res.status(500).json({ message });
  }
});

app.get("/api/overlay-config", async (_req, res) => {
  try {
    const savedUrl = panelSettings.pixelPlushUrl.trim();

    if (!savedUrl) {
      res.status(400).json({ message: "Overlay URL ayarlanmamis." });
      return;
    }

    const payload = await resolveOverlayConfig(savedUrl);
    res.json({ ok: true, data: payload });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bilinmeyen hata";
    res.status(500).json({ message });
  }
});

app.get("/vendor/pixelplush/fonts.css", async (_req, res) => {
  try {
    await sendCachedRemoteAsset(res, "https://www.pixelplush.dev/parachute/css/fonts.css");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bilinmeyen hata";
    res.status(500).send(message);
  }
});

app.get("/vendor/pixelplush/pinkfluffyunicorn.min.js", async (_req, res) => {
  try {
    await sendCachedRemoteAsset(res, "https://www.pixelplush.dev/assets/pinkfluffyunicorn.min.js");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bilinmeyen hata";
    res.status(500).send(message);
  }
});

app.get("/vendor/pixelplush/parachute.min.js", async (_req, res) => {
  try {
    await sendCachedRemoteAsset(res, "https://www.pixelplush.dev/parachute/js/parachute.min.js");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bilinmeyen hata";
    res.status(500).send(message);
  }
});

app.get(/^\/vendor\/pixelplush\/gh\/(.+)$/, async (req, res) => {
  try {
    const assetPath = String(req.params[0] ?? "").replace(/^\/+/, "");

    if (!assetPath) {
      res.status(400).send("Asset yolu gecersiz.");
      return;
    }

    await sendCachedRemoteAsset(res, `https://cdn.jsdelivr.net/gh/pixelplush/${assetPath}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bilinmeyen hata";
    res.status(500).send(message);
  }
});

app.get("/api/messages", (_req, res) => {
  res.json({ data: messageBuffer });
});

app.get("/api/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  res.write(`data: ${JSON.stringify({ type: "ready" })}\n\n`);
  sseClients.add(res);

  req.on("close", () => {
    sseClients.delete(res);
  });
});

app.get("/auth/kick/login", (req, res) => {
  const desktop = String(req.query.desktop ?? "") === "1";
  res.redirect(createKickLoginUrl({ desktop }));
});

app.get("/auth/kick/callback", async (req, res) => {
  try {
    const code = String(req.query.code ?? "");
    const state = String(req.query.state ?? "");
    const stateData = oauthStateStore.get(state);

    if (!code || !stateData) {
      res.status(400).send("Gecersiz OAuth callback.");
      return;
    }

    oauthStateStore.delete(state);

    const token = await exchangeCodeForToken(code, stateData.verifier);
    const user = await getCurrentKickUser(token.access_token);

    const auth: StoredAuth = {
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      expiresAt: token.expires_in
        ? Date.now() + token.expires_in * 1000
        : undefined,
      scope: token.scope ?? config.KICK_SCOPES,
      broadcasterUserId: user.user_id,
      broadcasterUsername: user.name,
      broadcasterAvatarUrl: user.profile_picture ?? null,
      broadcasterChannelSlug: user.channel_slug ?? null,
    };

    writeAuth(auth);
    runtimeState.running = true;
    try {
      if (configFlags.publicWebhookConfigured) {
        await subscribeToChatMessages(auth.accessToken, auth.broadcasterUserId);
      }

      if (stateData.desktop) {
        res
          .status(200)
          .type("html")
          .send(`<!doctype html>
<html lang="tr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>MOVA Chaos Drop - Kick Baglandi</title>
    <style>
      :root { color-scheme: dark; }
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: radial-gradient(circle at top, #31499d 0%, #0a1538 50%, #071029 100%);
        color: #eef4ff;
        font-family: Segoe UI, Arial, sans-serif;
      }
      .card {
        width: min(560px, calc(100vw - 32px));
        padding: 28px;
        border-radius: 24px;
        background: rgba(32, 50, 115, 0.88);
        border: 1px solid rgba(124, 156, 255, 0.28);
        box-shadow: 0 24px 80px rgba(0, 0, 0, 0.34);
      }
      h1 {
        margin: 0 0 12px;
        font-size: clamp(28px, 4vw, 42px);
      }
      p {
        margin: 0 0 10px;
        line-height: 1.55;
        color: #d7e2ff;
      }
      .muted {
        color: #9fb2e8;
        font-size: 14px;
      }
      strong {
        color: #ffffff;
      }
    </style>
  </head>
  <body>
    <main class="card">
      <h1>Kick girisi tamamlandi</h1>
      <p><strong>${auth.broadcasterUsername}</strong> hesabi MOVA Chaos Drop ile baglandi.</p>
      <p>Masaustu uygulamasina geri donebilirsin. Panel baglantiyi otomatik olarak dogrulayacak.</p>
      <p class="muted">Local-only modda ek program gerekmez; Kick yetkisi varsayilan tarayicinda tamamlandi.</p>
    </main>
  </body>
</html>`);
        return;
      }

      res.redirect(`/?connected=1&channel=${encodeURIComponent(auth.broadcasterUsername)}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Bilinmeyen hata";

      if (stateData.desktop) {
        res
          .status(200)
          .type("html")
          .send(`<!doctype html>
<html lang="tr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>MOVA Chaos Drop - Kick Uyarisi</title>
    <style>
      :root { color-scheme: dark; }
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: radial-gradient(circle at top, #31499d 0%, #0a1538 50%, #071029 100%);
        color: #eef4ff;
        font-family: Segoe UI, Arial, sans-serif;
      }
      .card {
        width: min(640px, calc(100vw - 32px));
        padding: 28px;
        border-radius: 24px;
        background: rgba(32, 50, 115, 0.88);
        border: 1px solid rgba(124, 156, 255, 0.28);
        box-shadow: 0 24px 80px rgba(0, 0, 0, 0.34);
      }
      h1 {
        margin: 0 0 12px;
        font-size: clamp(28px, 4vw, 42px);
      }
      p {
        margin: 0 0 10px;
        line-height: 1.55;
        color: #d7e2ff;
      }
      .warning {
        color: #ffd6a0;
      }
    </style>
  </head>
  <body>
    <main class="card">
      <h1>Kick girisi tamamlandi</h1>
      <p><strong>${auth.broadcasterUsername}</strong> hesabi baglandi fakat webhook aboneliginde bir uyari olustu.</p>
      <p class="warning">${message}</p>
      <p>Masaustu uygulamasina donup panelde <strong>Baglantiyi Tazele</strong> ile tekrar kontrol edebilirsin.</p>
    </main>
  </body>
</html>`);
        return;
      }

      res.redirect(
        `/?connected=1&channel=${encodeURIComponent(auth.broadcasterUsername)}&warning=${encodeURIComponent(message)}`,
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bilinmeyen hata";
    res.status(500).send(`Kick baglantisi tamamlanamadi: ${message}`);
  }
});

app.post("/api/kick/webhook", (req, res) => {
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");

  if (!verifyKickSignature(req, rawBody)) {
    res.status(401).json({ message: "Invalid signature" });
    return;
  }

  const eventType = req.header("Kick-Event-Type");

  if (eventType === "chat.message.sent" && runtimeState.running) {
    const payload = JSON.parse(rawBody.toString("utf8")) as KickChatMessageEvent;
    if (
      matchesOverlayCommand(payload.content, panelSettings) &&
      canAcceptOverlayCommand(payload.sender.username, payload.message_id)
    ) {
      pushMessage(transformKickMessage(payload));
    }
  }

  res.status(204).end();
});

app.post("/api/relay/message", (req, res) => {
  if (!runtimeState.running) {
    res.json({ ok: true, skipped: "runtime-stopped" });
    return;
  }

  const body = req.body as Partial<OverlayMessage>;
  const username = String(body.username ?? "").trim();

  if (!body.id || !username) {
    res.status(400).json({ message: "Gecersiz relay mesaji." });
    return;
  }

  pushMessage({
    id: String(body.id),
    username,
    avatar: typeof body.avatar === "string" ? body.avatar : null,
    text: typeof body.text === "string" ? body.text : "",
    color: typeof body.color === "string" ? body.color : colorFromUsername(username),
    badges: Array.isArray(body.badges)
      ? body.badges.map((badge) => String(badge)).filter(Boolean)
      : [],
    createdAt:
      typeof body.createdAt === "string" && body.createdAt
        ? body.createdAt
        : new Date().toISOString(),
  });

  res.json({ ok: true });
});

app.post("/api/runtime/start", (_req, res) => {
  runtimeState.running = true;
  syncChatroomListener();
  res.json({ ok: true, running: true });
});

app.post("/api/runtime/stop", (_req, res) => {
  runtimeState.running = false;
  stopChatroomListener();
  resetCooldowns();
  res.json({ ok: true, running: false });
});

app.post("/api/overlay/reset", (_req, res) => {
  resetCooldowns();
  pushControl("reset");
  res.json({ ok: true });
});

app.post("/api/overlay/reload", (_req, res) => {
  overlayConfigCache = null;
  pushControl("reload");
  res.json({ ok: true });
});

app.post("/api/auth/logout", (_req, res) => {
  runtimeState.running = false;
  stopChatroomListener();
  resetCooldowns();
  clearAuth();
  res.json({ ok: true });
});

app.post("/api/test-message", (req, res) => {
  if (!runtimeState.running) {
    res.status(409).json({ message: "Overlay su an kapali. Once Baslat'a bas." });
    return;
  }

  const username =
    typeof req.body?.username === "string" && req.body.username.trim().length > 0
      ? req.body.username.trim()
      : "MOVA Chaos Drop";
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  const count = Math.min(25, Math.max(1, Number(req.body?.count ?? 1) || 1));
  const createdAt = new Date().toISOString();

  for (let index = 0; index < count; index += 1) {
    const suffix = count > 1 ? ` ${index + 1}` : "";
    const testUsername = `${username}${suffix}`;
    pushMessage({
      id: crypto.randomUUID(),
      username: testUsername,
      avatar: null,
      text,
      color: colorFromUsername(testUsername),
      badges: count > 1 ? ["Test", "Burst"] : ["Test"],
      createdAt,
    });
  }

  res.json({ ok: true, count });
});

app.post("/api/overlay/complete", (req, res) => {
  const username = String(req.body?.username ?? "").trim();

  if (!username) {
    res.status(400).json({ message: "Kullanici adi eksik." });
    return;
  }

  releaseUserCooldown(username);
  res.json({ ok: true });
});

app.post("/api/chat/score", async (req, res) => {
  try {
    if (!panelSettings.scoreChatEnabled) {
      res.json({ ok: true, skipped: "disabled" });
      return;
    }

    const username = String(req.body?.username ?? "").trim().replace(/^@+/, "");
    const score = Number(req.body?.score ?? 0);

    if (!username || !Number.isFinite(score) || score <= 0) {
      res.status(400).json({ message: "Gecersiz puan bildirimi." });
      return;
    }

    const auth = await getLiveAuth();

    if (!auth) {
      res.status(401).json({ message: "Kick hesabi bagli degil." });
      return;
    }

    if (!auth.scope.split(/\s+/).includes("chat:write")) {
      res.status(412).json({
        message:
          "Kick chat yazma izni eksik. .env icinde KICK_SCOPES degerine chat:write ekleyip Kick hesabi yeniden baglanmali.",
      });
      return;
    }

    const roundedScore = Math.max(0, score).toFixed(2);
    const message = `MOVA : "@${username}" "${roundedScore}"`;
    await sendKickChatMessage(auth.accessToken, auth.broadcasterUserId, message);
    res.json({ ok: true, message });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Puan mesaji gonderilemedi.";
    res.status(500).json({ message });
  }
});

app.post("/api/subscriptions/refresh", async (_req, res) => {
  try {
    const auth = await getLiveAuth();

    if (!auth) {
      res.status(400).json({ message: "Kick hesabı bagli degil." });
      return;
    }

    if (!configFlags.publicWebhookConfigured) {
      writeAuth(auth);
      syncChatroomListener();
      res.json({
        ok: true,
        skipped: "local-only",
        chatroom: { ...chatroomState },
        message: "Local modda public webhook aboneligi atlandi; chatrooms dinleyicisi tazelendi.",
      });
      return;
    }

    const result = await subscribeToChatMessages(
      auth.accessToken,
      auth.broadcasterUserId,
    );

    writeAuth(auth);
    res.json({ ok: true, data: result.data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bilinmeyen hata";
    res.status(500).json({ message });
  }
});

app.use((_req, res) => {
  res.sendFile(path.resolve(__dirname, "../public/index.html"));
});

const server = app.listen(config.PORT, async () => {
  const auth = await getLiveAuth().catch(() => null);

  if (auth) {
    runtimeState.running = true;
    syncChatroomListener();
    if (configFlags.publicWebhookConfigured) {
      await subscribeToChatMessages(auth.accessToken, auth.broadcasterUserId).catch(() => {
        return null;
      });
    }
  }

  console.log(`MOVA Chaos Drop is running at ${config.APP_BASE_URL}`);
});

server.keepAliveTimeout = 61_000;
