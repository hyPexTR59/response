const statusCopy = document.querySelector("#status-copy");
const overlayUrl = document.querySelector("#overlay-url");
const copyButton = document.querySelector("#copy-button");
const refreshButton = document.querySelector("#refresh-subscription");
const startButton = document.querySelector("#start-runtime");
const stopButton = document.querySelector("#stop-runtime");
const applyOverlayButton = document.querySelector("#apply-overlay");
const resetOverlayButton = document.querySelector("#reset-overlay");
const spawnButton = document.querySelector("#spawn-test");
const runtimeState = document.querySelector("#runtime-state");
const kickConnectionState = document.querySelector("#kick-connection-state");
const chatroomConnectionState = document.querySelector("#chatroom-state");
const connectedAccountStatus = document.querySelector("#connected-account-status");
const commandStatus = document.querySelector("#command-status");
const messageCountStatus = document.querySelector("#message-count-status");
const lastMessageStatus = document.querySelector("#last-message-status");
const overlayState = document.querySelector("#overlay-state");
const heroRuntime = document.querySelector("#hero-runtime");
const heroRuntimeCopy = document.querySelector("#hero-runtime-copy");
const setupStatus = document.querySelector("#setup-status");
const logoutButton = document.querySelector("#logout-button");
const accountName = document.querySelector("#account-name");
const accountHandle = document.querySelector("#account-handle");
const accountOpenKick = document.querySelector("#account-open-kick");
const form = document.querySelector("#settings-form");
const pageParams = new URLSearchParams(window.location.search);
const isDesktopApp = pageParams.get("desktopApp") === "1";

let statusPoller = null;
let saveTimer = null;
let isHydratingForm = true;

const defaultSettings = {
  channel: "",
  chatroomId: "",
  command: "!atla",
  altCommand: "",
  cooldown: "1000",
  autoCooldown: true,
  displaySeconds: "8",
  testSpawnCount: "1",
  labelFontSize: "34",
  scoreFontSize: "24",
  starSize: "20",
  soundEnabled: true,
  soundVolume: "70",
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

function applySettingsToForm(settings) {
  for (const [key, value] of Object.entries(settings)) {
    const element = form.elements.namedItem(key);
    if (!element) {
      continue;
    }

    if (element instanceof HTMLInputElement && element.type === "checkbox") {
      element.checked = Boolean(value);
      continue;
    }

    element.value = String(value ?? "");
  }

  updateCooldownFieldState();
}

function getSettingsFromForm() {
  const data = new FormData(form);
  return {
    channel: String(data.get("channel") ?? ""),
    chatroomId: String(data.get("chatroomId") ?? ""),
    command: String(data.get("command") ?? ""),
    altCommand: String(data.get("altCommand") ?? ""),
    cooldown: String(data.get("cooldown") ?? ""),
    autoCooldown: form.elements.namedItem("autoCooldown")?.checked ?? true,
    displaySeconds: String(data.get("displaySeconds") ?? ""),
    testSpawnCount: String(data.get("testSpawnCount") ?? "1"),
    labelFontSize: String(data.get("labelFontSize") ?? defaultSettings.labelFontSize),
    scoreFontSize: String(data.get("scoreFontSize") ?? defaultSettings.scoreFontSize),
    starSize: String(data.get("starSize") ?? defaultSettings.starSize),
    soundEnabled: form.elements.namedItem("soundEnabled")?.checked ?? true,
    soundVolume: String(data.get("soundVolume") ?? defaultSettings.soundVolume),
    scoreChatEnabled: form.elements.namedItem("scoreChatEnabled")?.checked ?? false,
    theme: String(data.get("theme") ?? "christmas"),
    targetMovement: String(data.get("targetMovement") ?? "center"),
    backgroundVisible: false,
    cloudsVisible: false,
    targetVisible: true,
    effectsVisible: true,
    labelsVisible: true,
    pixelPlushUrl: String(data.get("pixelPlushUrl") ?? ""),
    testUser: "MOVA",
    testMessage: String(data.get("testMessage") ?? ""),
  };
}

function updateCooldownFieldState() {
  const autoCooldownInput = form.elements.namedItem("autoCooldown");
  const cooldownInput = form.elements.namedItem("cooldown");

  if (!(autoCooldownInput instanceof HTMLInputElement) || !(cooldownInput instanceof HTMLInputElement)) {
    return;
  }

  cooldownInput.disabled = autoCooldownInput.checked;
  cooldownInput.title = autoCooldownInput.checked
    ? "Otomatik mod acik: kullanici karakteri turunu bitirince tekrar atlayabilir."
    : "";
}

function formatDate(value) {
  if (!value) {
    return "-";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return date.toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function buildAvatarElement(payload) {
  const username = payload.broadcasterUsername ?? "Kick";

  if (payload.connected && payload.broadcasterAvatarUrl) {
    const image = document.createElement("img");
    image.id = "account-avatar";
    image.className = "account-avatar";
    image.alt = `${username} profil resmi`;
    image.src = payload.broadcasterAvatarUrl;
    return image;
  }

  const fallback = document.createElement("div");
  fallback.id = "account-avatar";
  fallback.className = "account-avatar-fallback";
  fallback.textContent = payload.connected
    ? username.slice(0, 1).toUpperCase()
    : "K";
  return fallback;
}

function renderAccountCard(payload) {
  const currentAvatar = document.querySelector("#account-avatar");
  currentAvatar.replaceWith(buildAvatarElement(payload));

  if (!payload.connected) {
    accountName.textContent = "Bagli degil";
    accountHandle.textContent = "Kick login bekleniyor";
    connectedAccountStatus.textContent = "-";
    accountOpenKick.textContent = "Kick Login";
    accountOpenKick.href = isDesktopApp ? "/auth/kick/login?desktop=1" : "/auth/kick/login";
    logoutButton.disabled = true;
    return;
  }

  const username = payload.broadcasterUsername ?? "Kick Hesabi";
  const channelSlug = payload.broadcasterChannelSlug ?? username;
  accountName.textContent = username;
  accountHandle.textContent = `@${channelSlug}`;
  connectedAccountStatus.textContent = username;
  accountOpenKick.textContent = "Kick Profili";
  accountOpenKick.href = `https://kick.com/${channelSlug}`;
  logoutButton.disabled = false;
}

function getAbsoluteUrl(url) {
  try {
    return new URL(url, window.location.origin).toString();
  } catch {
    return "";
  }
}

function openKickLink(url) {
  const absoluteUrl = getAbsoluteUrl(url);

  if (!absoluteUrl) {
    return;
  }

  if (isDesktopApp && window.parent !== window) {
    window.parent.postMessage(
      {
        type: "mova-open-external",
        url: absoluteUrl,
      },
      "*",
    );
    return;
  }

  window.location.href = absoluteUrl;
}

async function saveSettings(options = {}) {
  const { silent = false } = options;
  const settings = getSettingsFromForm();

  await fetch("/api/panel-settings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-cache",
    },
    cache: "no-store",
    body: JSON.stringify(settings),
  });

  commandStatus.textContent = settings.command || "-";

  if (!silent) {
    statusCopy.textContent = "Ayarlar otomatik kaydedildi.";
  }
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  textarea.remove();
}

function scheduleAutoSave() {
  if (isHydratingForm) {
    return;
  }

  if (saveTimer) {
    window.clearTimeout(saveTimer);
  }

  saveTimer = window.setTimeout(() => {
    saveSettings().catch(() => {
      statusCopy.textContent = "Ayarlar kaydedilirken hata oldu.";
    });
  }, 450);
}

async function loadStatus() {
  const response = await fetch("/api/status", {
    cache: "no-store",
    headers: {
      "Cache-Control": "no-cache",
    },
  });
  const payload = await response.json();
  const settings = payload.settings ?? defaultSettings;
  const activeElement = document.activeElement;
  const userEditingForm =
    activeElement instanceof HTMLElement &&
    form.contains(activeElement) &&
    ["INPUT", "SELECT", "TEXTAREA"].includes(activeElement.tagName);

  if (!userEditingForm) {
    isHydratingForm = true;
    applySettingsToForm(settings);
    isHydratingForm = false;
  }

  overlayUrl.textContent = payload.overlayUrl;
  messageCountStatus.textContent = String(payload.messageCount ?? 0);
  lastMessageStatus.textContent = formatDate(payload.lastMessageAt);
  runtimeState.textContent = payload.running ? "Calisiyor" : "Hazir";
  heroRuntime.textContent = payload.running ? "Sohbet Aktif" : "Sohbet Pasif";
  heroRuntimeCopy.textContent = payload.running
    ? `${settings.command} komutu otomatik dinleniyor.`
    : "Kick login sonrasi dinleme otomatik baslar.";
  overlayState.textContent = payload.running ? `V2 ${settings.theme}` : "V2 Beklemede";
  kickConnectionState.textContent = payload.connected ? "Bagli" : "Kapali";
  const chatroom = payload.chatroom ?? {};
  chatroomConnectionState.textContent = chatroom.subscribed
    ? "Bagli"
    : chatroom.connecting
      ? "Baglaniyor"
      : chatroom.lastError
        ? "Hata"
        : settings.chatroomId
          ? "Bekliyor"
          : "ID yok";
  commandStatus.textContent = settings.command || "-";
  renderAccountCard(payload);

  if (payload.connected && payload.publicWebhookConfigured === false) {
    const chatroomCopy = settings.chatroomId
      ? chatroom.subscribed
        ? `Chatrooms ${settings.chatroomId} bagli.`
        : chatroom.lastError
          ? `Chatrooms hata: ${chatroom.lastError}`
          : `Chatrooms ${settings.chatroomId} baglanti bekliyor.`
      : "Chatrooms ID girip Guncelle'ye bas.";
    statusCopy.textContent = `${payload.broadcasterUsername} bagli. Local mod ${chatroomCopy}`;
  } else if (payload.connected) {
    statusCopy.textContent = `${payload.broadcasterUsername} bagli. MOVA v2 ${settings.theme} temasinda ${settings.command} komutu otomatik dinleniyor.`;
  } else {
    statusCopy.textContent = "Once ustteki Kick Login ile baglan. Baglanti tamamlaninca dinleme otomatik acilir.";
  }

  const warning = pageParams.get("warning");
  if (warning) {
    statusCopy.textContent = "Kick baglandi. Local modda public webhook aboneligi kullanilmiyor.";
  }

  if (payload.kickConfigured && payload.publicWebhookConfigured === false) {
    setupStatus.textContent = "Local mod hazir. Chatrooms ID ile ngrok olmadan dinleme yapar.";
  } else if (payload.kickConfigured) {
    setupStatus.textContent = `Kick anahtarlari hazir. ${settings.theme} temasi v2 motoru icin secili.`;
  } else {
    setupStatus.textContent = ".env icinde hala ornek Kick anahtarlari var. Gercek entegrasyon icin bunlari kendi bilgilerinizle degistir.";
  }

  if (pageParams.has("connected") || pageParams.has("warning")) {
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete("connected");
    cleanUrl.searchParams.delete("channel");
    cleanUrl.searchParams.delete("warning");
    window.history.replaceState({}, "", cleanUrl);
  }
}

copyButton.addEventListener("click", async () => {
  const text = overlayUrl.textContent ?? "";
  try {
    await copyTextToClipboard(text);
    copyButton.textContent = "Kopyalandi";
  } catch {
    copyButton.textContent = "Kopyalanamadi";
  }
  window.setTimeout(() => {
    copyButton.textContent = "Kopyala";
  }, 1500);
});

refreshButton.addEventListener("click", async () => {
  refreshButton.disabled = true;
  refreshButton.textContent = "Yenileniyor";

  try {
    const response = await fetch("/api/subscriptions/refresh", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache",
      },
    });
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.message ?? "Baglanti tazelenemedi.");
    }

    refreshButton.textContent = "Baglandi";
    await loadStatus();
  } catch (error) {
    refreshButton.textContent = error instanceof Error ? error.message : "Hata";
  } finally {
    window.setTimeout(() => {
      refreshButton.disabled = false;
      refreshButton.textContent = "Baglantiyi Tazele";
    }, 1800);
  }
});

startButton.addEventListener("click", async () => {
  await saveSettings({ silent: true });
  await fetch("/api/runtime/start", {
    method: "POST",
    cache: "no-store",
    headers: {
      "Cache-Control": "no-cache",
    },
  });
  await loadStatus();
});

stopButton.addEventListener("click", async () => {
  await fetch("/api/runtime/stop", {
    method: "POST",
    cache: "no-store",
    headers: {
      "Cache-Control": "no-cache",
    },
  });
  await loadStatus();
});

applyOverlayButton.addEventListener("click", async () => {
  applyOverlayButton.disabled = true;
  applyOverlayButton.textContent = "Guncelleniyor";

  try {
    await saveSettings({ silent: true });
    const response = await fetch("/api/overlay/reload", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache",
      },
    });
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.message ?? "Overlay guncellenemedi.");
    }

    statusCopy.textContent = "Ayarlar kaydedildi ve overlay guncellendi.";
    applyOverlayButton.textContent = "Guncellendi";
    await loadStatus();
  } catch (error) {
    applyOverlayButton.textContent = error instanceof Error ? error.message : "Hata";
  } finally {
    window.setTimeout(() => {
      applyOverlayButton.disabled = false;
      applyOverlayButton.textContent = "Guncelle";
    }, 1600);
  }
});

resetOverlayButton.addEventListener("click", async () => {
  resetOverlayButton.disabled = true;
  resetOverlayButton.textContent = "Resetleniyor";

  try {
    const response = await fetch("/api/overlay/reset", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache",
      },
    });
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.message ?? "Overlay resetlenemedi.");
    }

    statusCopy.textContent = "Overlay sahnesi temizlendi.";
    resetOverlayButton.textContent = "Resetlendi";
    await loadStatus();
  } catch (error) {
    resetOverlayButton.textContent = error instanceof Error ? error.message : "Hata";
  } finally {
    window.setTimeout(() => {
      resetOverlayButton.disabled = false;
      resetOverlayButton.textContent = "Reset";
    }, 1600);
  }
});

logoutButton.addEventListener("click", async () => {
  logoutButton.disabled = true;
  logoutButton.textContent = "Cikis yapiliyor";

  try {
    const response = await fetch("/api/auth/logout", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache",
      },
    });
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.message ?? "Cikis yapilamadi.");
    }

    pageParams.delete("connected");
    pageParams.delete("channel");
    pageParams.delete("warning");
    statusCopy.textContent = "Kick hesabi cikarildi. Yeniden baglanmak icin Kick Login kullan.";
    await loadStatus();
  } catch (error) {
    statusCopy.textContent = error instanceof Error ? error.message : "Cikis sirasinda hata oldu.";
  } finally {
    logoutButton.textContent = "Cikis Yap";
  }
});

accountOpenKick.addEventListener("click", (event) => {
  if (!isDesktopApp) {
    return;
  }

  event.preventDefault();
  openKickLink(accountOpenKick.getAttribute("href") ?? accountOpenKick.href);
});

spawnButton.addEventListener("click", async () => {
  await saveSettings({ silent: true });

  const settings = getSettingsFromForm();
  spawnButton.disabled = true;
  spawnButton.textContent = "Gonderiliyor";

  try {
    const response = await fetch("/api/test-message", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-cache",
      },
      cache: "no-store",
        body: JSON.stringify({
          username: settings.testUser,
          text: settings.testMessage,
          count: Number(settings.testSpawnCount ?? 1) || 1,
        }),
      });

    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.message ?? "Test mesaji gonderilemedi.");
    }

    spawnButton.textContent = "Test Gonderildi";
    await loadStatus();
  } catch (error) {
    spawnButton.textContent = error instanceof Error ? error.message : "Hata";
  } finally {
    window.setTimeout(() => {
      spawnButton.disabled = false;
      spawnButton.textContent = "Test Spawn";
    }, 1800);
  }
});

form.addEventListener("input", () => {
  updateCooldownFieldState();
  scheduleAutoSave();
});

form.addEventListener("change", () => {
  updateCooldownFieldState();
  scheduleAutoSave();
});

commandStatus.textContent = "-";
connectedAccountStatus.textContent = "-";
logoutButton.disabled = true;

loadStatus().catch(() => {
  runtimeState.textContent = "Hata";
  heroRuntime.textContent = "Sunucu Kapali";
  heroRuntimeCopy.textContent = "CMD baslatici ile sunucuyu tekrar ac.";
  setupStatus.textContent = "Panel API yanit vermiyor. Once MOVA panelini calistir.";
  statusCopy.textContent = "Sunucu cevap vermedi veya ayarlar eksik.";
});

function startStatusPolling() {
  if (statusPoller) {
    window.clearInterval(statusPoller);
  }

  statusPoller = window.setInterval(() => {
    loadStatus().catch(() => {
      return;
    });
  }, 2000);
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    loadStatus().catch(() => {
      return;
    });
  }
});

window.addEventListener("focus", () => {
  loadStatus().catch(() => {
    return;
  });
});

startStatusPolling();
