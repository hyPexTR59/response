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
const autoFindChatroomButton = document.querySelector("#auto-find-chatroom");
const validateChatroomButton = document.querySelector("#validate-chatroom");
const chatroomBadge = document.querySelector("#chatroom-badge");
const chatroomHelper = document.querySelector("#chatroom-helper");
const toastStack = document.querySelector("#toast-stack");
const chatroomIdInput = document.querySelector("#chatroom-id-input");
const pageParams = new URLSearchParams(window.location.search);
const isDesktopApp = pageParams.get("desktopApp") === "1";

let statusPoller = null;
let saveTimer = null;
let isHydratingForm = true;
let chatroomUiState = "idle";
let chatroomUiMessage =
  "Kick login sonrasi otomatik bulmayi deneyebilir, olmazsa ID'yi manuel girebilirsin.";
let lastStatusPayload = null;

const desktopChatroomRequests = new Map();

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

const chatroomStateMap = {
  idle: {
    label: "Beklemede",
    className: "status-badge-idle",
  },
  pending: {
    label: "Araniyor",
    className: "status-badge-pending",
  },
  found: {
    label: "Bulundu",
    className: "status-badge-found",
  },
  "not-found": {
    label: "Bulunamadi",
    className: "status-badge-invalid",
  },
  valid: {
    label: "Dogrulandi",
    className: "status-badge-valid",
  },
  invalid: {
    label: "Gecersiz ID",
    className: "status-badge-invalid",
  },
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

function createDesktopRequestId() {
  if (typeof crypto?.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return `desktop-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function requestDesktopChatroomAutoDetect(payload) {
  if (!isDesktopApp || window.parent === window) {
    return Promise.resolve(null);
  }

  const requestId = createDesktopRequestId();

  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      desktopChatroomRequests.delete(requestId);
      reject(
        new Error("Arka plandaki Kick popup sohbeti zaman asimina ugradi. Manuel giris yapabilirsin."),
      );
    }, 16_000);

    desktopChatroomRequests.set(requestId, {
      resolve,
      reject,
      timeoutId,
    });

    window.parent.postMessage(
      {
        type: "mova-chatroom-auto-detect",
        requestId,
        channelSlug: String(payload?.channelSlug ?? ""),
        username: String(payload?.username ?? ""),
      },
      "*",
    );
  });
}

function setChatroomFeedback(status, message) {
  const config = chatroomStateMap[status] ?? chatroomStateMap.idle;
  chatroomUiState = status;
  chatroomUiMessage = message;
  chatroomBadge.textContent = config.label;
  chatroomBadge.className = `status-badge ${config.className}`;
  chatroomHelper.textContent = message;
}

function showToast(message, tone = "info") {
  const toast = document.createElement("div");
  toast.className = `toast toast-${tone}`;
  toast.textContent = message;
  toastStack.appendChild(toast);

  requestAnimationFrame(() => {
    toast.classList.add("visible");
  });

  window.setTimeout(() => {
    toast.classList.remove("visible");
    window.setTimeout(() => {
      toast.remove();
    }, 220);
  }, 2600);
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
      showToast("Ayarlar kaydedilemedi.", "error");
    });
  }, 450);
}

function setBusy(button, busyText, idleText) {
  button.disabled = true;
  button.dataset.idleText = idleText;
  button.textContent = busyText;
}

function clearBusy(button) {
  button.disabled = false;
  if (button.dataset.idleText) {
    button.textContent = button.dataset.idleText;
  }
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

async function readJsonResponse(response) {
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.message ?? "Islem basarisiz oldu.");
  }

  return payload;
}

function syncChatroomStatusFromPayload(payload, settings) {
  const chatroom = payload.chatroom ?? {};
  const hasChatroomId = Boolean(settings.chatroomId);

  if (!hasChatroomId) {
    setChatroomFeedback(
      "idle",
      "Kick login sonrasi otomatik bulmayi deneyebilir, olmazsa ID'yi manuel girebilirsin.",
    );
    return;
  }

  if (chatroom.subscribed) {
    setChatroomFeedback(
      "valid",
      `Chatrooms ${settings.chatroomId} dogrulandi ve aktif dinleniyor.`,
    );
    return;
  }

  if (chatroom.lastError) {
    setChatroomFeedback(
      "invalid",
      String(chatroom.lastError),
    );
    return;
  }

  if (chatroomUiState === "found") {
    setChatroomFeedback(
      "found",
      chatroomUiMessage || `Chatrooms ${settings.chatroomId} bulundu. Dilersen dogrula butonuyla test et.`,
    );
    return;
  }

  if (chatroomUiState === "pending") {
    setChatroomFeedback(
      "pending",
      chatroomUiMessage || "Chatrooms ID baglantisi kontrol ediliyor...",
    );
    return;
  }

  setChatroomFeedback(
    "found",
    `Chatrooms ${settings.chatroomId} kayitli. Baglanti kuruldugunda sohbet otomatik dinlenir.`,
  );
}

async function loadStatus() {
  const response = await fetch("/api/status", {
    cache: "no-store",
    headers: {
      "Cache-Control": "no-cache",
    },
  });
  const payload = await response.json();
  lastStatusPayload = payload;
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
  syncChatroomStatusFromPayload(payload, settings);

  if (payload.connected && payload.publicWebhookConfigured === false) {
    const chatroomCopy = settings.chatroomId
      ? chatroom.subscribed
        ? `Chatrooms ${settings.chatroomId} bagli.`
        : chatroom.lastError
          ? `Chatrooms hata: ${chatroom.lastError}`
          : `Chatrooms ${settings.chatroomId} baglanti bekliyor.`
      : "Chatrooms ID girip Otomatik Bul veya Dogrula kullan.";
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

window.addEventListener("message", (event) => {
  if (!isDesktopApp) {
    return;
  }

  const payload = event.data;
  if (!payload || payload.type !== "mova-chatroom-auto-detect-result") {
    return;
  }

  const requestId = String(payload.requestId ?? "");
  const pending = desktopChatroomRequests.get(requestId);
  if (!pending) {
    return;
  }

  desktopChatroomRequests.delete(requestId);
  window.clearTimeout(pending.timeoutId);
  pending.resolve(payload);
});

copyButton.addEventListener("click", async () => {
  const text = overlayUrl.textContent ?? "";
  try {
    await copyTextToClipboard(text);
    copyButton.textContent = "Kopyalandi";
    showToast("OBS URL kopyalandi.", "success");
  } catch {
    copyButton.textContent = "Kopyalanamadi";
    showToast("OBS URL kopyalanamadi.", "error");
  }
  window.setTimeout(() => {
    copyButton.textContent = "Kopyala";
  }, 1500);
});

refreshButton.addEventListener("click", async () => {
  setBusy(refreshButton, "Yenileniyor", "Baglantiyi Tazele");

  try {
    const response = await fetch("/api/subscriptions/refresh", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache",
      },
    });
    const payload = await readJsonResponse(response);

    refreshButton.textContent = "Baglandi";
    statusCopy.textContent = payload.message ?? "Baglanti tazelendi.";
    showToast(payload.message ?? "Baglanti tazelendi.", "success");
    await loadStatus();
  } catch (error) {
    refreshButton.textContent = error instanceof Error ? error.message : "Hata";
    showToast(
      error instanceof Error ? error.message : "Baglanti tazelenemedi.",
      "error",
    );
  } finally {
    window.setTimeout(() => {
      clearBusy(refreshButton);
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
  showToast("Sohbet dinleme baslatildi.", "success");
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
  showToast("Sohbet dinleme durduruldu.", "info");
  await loadStatus();
});

applyOverlayButton.addEventListener("click", async () => {
  setBusy(applyOverlayButton, "Guncelleniyor", "Guncelle");

  try {
    await saveSettings({ silent: true });
    const response = await fetch("/api/overlay/reload", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache",
      },
    });
    await readJsonResponse(response);

    statusCopy.textContent = "Ayarlar kaydedildi ve overlay guncellendi.";
    applyOverlayButton.textContent = "Guncellendi";
    showToast("Overlay guncellendi.", "success");
    await loadStatus();
  } catch (error) {
    applyOverlayButton.textContent = error instanceof Error ? error.message : "Hata";
    showToast(
      error instanceof Error ? error.message : "Overlay guncellenemedi.",
      "error",
    );
  } finally {
    window.setTimeout(() => {
      clearBusy(applyOverlayButton);
    }, 1600);
  }
});

resetOverlayButton.addEventListener("click", async () => {
  setBusy(resetOverlayButton, "Resetleniyor", "Reset");

  try {
    const response = await fetch("/api/overlay/reset", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache",
      },
    });
    await readJsonResponse(response);

    statusCopy.textContent = "Overlay sahnesi temizlendi.";
    resetOverlayButton.textContent = "Resetlendi";
    showToast("Overlay temizlendi.", "success");
    await loadStatus();
  } catch (error) {
    resetOverlayButton.textContent = error instanceof Error ? error.message : "Hata";
    showToast(
      error instanceof Error ? error.message : "Overlay resetlenemedi.",
      "error",
    );
  } finally {
    window.setTimeout(() => {
      clearBusy(resetOverlayButton);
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
    await readJsonResponse(response);

    pageParams.delete("connected");
    pageParams.delete("channel");
    pageParams.delete("warning");
    statusCopy.textContent = "Kick hesabi cikarildi. Yeniden baglanmak icin Kick Login kullan.";
    setChatroomFeedback(
      "idle",
      "Kick baglantisi kaldirildi. Yeni hesapla tekrar otomatik bulma yapabilirsin.",
    );
    showToast("Kick hesabi baglantisi kaldirildi.", "info");
    await loadStatus();
  } catch (error) {
    statusCopy.textContent = error instanceof Error ? error.message : "Cikis sirasinda hata oldu.";
    showToast(
      error instanceof Error ? error.message : "Cikis yapilirken hata olustu.",
      "error",
    );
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
  setBusy(spawnButton, "Gonderiliyor", "Test Spawn");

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
    await readJsonResponse(response);

    spawnButton.textContent = "Test Gonderildi";
    showToast("Test spawn gonderildi.", "success");
    await loadStatus();
  } catch (error) {
    spawnButton.textContent = error instanceof Error ? error.message : "Hata";
    showToast(
      error instanceof Error ? error.message : "Test spawn gonderilemedi.",
      "error",
    );
  } finally {
    window.setTimeout(() => {
      clearBusy(spawnButton);
    }, 1800);
  }
});

autoFindChatroomButton.addEventListener("click", async () => {
  setBusy(autoFindChatroomButton, "Araniyor", "Otomatik Bul");
  setChatroomFeedback("pending", "Bagli Kick hesabi uzerinden Chatrooms ID aranıyor...");

  try {
    let desktopResult = null;

    if (isDesktopApp) {
      setChatroomFeedback(
        "pending",
        "Kick popup sohbeti arka planda analiz ediliyor...",
      );

      try {
        desktopResult = await requestDesktopChatroomAutoDetect({
          channelSlug:
            lastStatusPayload?.broadcasterChannelSlug ??
            getSettingsFromForm().channel ??
            "",
          username: lastStatusPayload?.broadcasterUsername ?? "",
        });
      } catch (error) {
        desktopResult = {
          ok: false,
          status: "not-found",
          message:
            error instanceof Error
              ? error.message
              : "Kick popup sohbetinden Chatrooms ID okunamadi.",
        };
      }
    }

    if (desktopResult?.ok && desktopResult.chatroomId) {
      chatroomIdInput.value = desktopResult.chatroomId;
      await saveSettings({ silent: true });
      setChatroomFeedback(
        "found",
        desktopResult.message ?? "Chatrooms ID bulundu ve alana eklendi.",
      );
      showToast(
        desktopResult.message ?? "Chatrooms ID basariyla bulundu.",
        "success",
      );
      await loadStatus();
      return;
    }

    const response = await fetch("/api/chatroom/auto-detect", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache",
      },
    });
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(
        payload.message ??
          desktopResult?.message ??
          "Chatrooms ID otomatik bulunamadi.",
      );
    }

    chatroomIdInput.value = payload.chatroomId ?? "";
    setChatroomFeedback(
      "found",
      payload.message ?? "Chatrooms ID bulundu ve alana eklendi.",
    );
    showToast(
      payload.message ?? "Chatrooms ID basariyla bulundu.",
      "success",
    );
    await loadStatus();
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Chatrooms ID otomatik bulunamadi. Manuel giris yapabilirsin.";
    setChatroomFeedback("not-found", message);
    showToast(message, "error");
  } finally {
    clearBusy(autoFindChatroomButton);
  }
});

validateChatroomButton.addEventListener("click", async () => {
  const chatroomId = String(chatroomIdInput.value ?? "").trim();

  if (!chatroomId) {
    const message = "Dogrulama icin once bir Chatrooms ID gir veya otomatik bul.";
    setChatroomFeedback("invalid", message);
    showToast(message, "error");
    return;
  }

  setBusy(validateChatroomButton, "Dogrulaniyor", "Dogrula");
  setChatroomFeedback("pending", `Chatrooms ${chatroomId} dogrulaniyor...`);

  try {
    await saveSettings({ silent: true });
    const response = await fetch("/api/chatroom/validate", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-cache",
      },
      body: JSON.stringify({ chatroomId }),
    });
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.message ?? "Chatrooms ID dogrulanamadi.");
    }

    setChatroomFeedback("valid", payload.message ?? "Chatrooms ID dogrulandi.");
    showToast(payload.message ?? "Chatrooms ID dogrulandi.", "success");
    await loadStatus();
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Chatrooms ID gecersiz veya baglanti kurulamadı.";
    setChatroomFeedback("invalid", message);
    showToast(message, "error");
  } finally {
    clearBusy(validateChatroomButton);
  }
});

form.addEventListener("input", (event) => {
  updateCooldownFieldState();

  if (event.target === chatroomIdInput && !isHydratingForm) {
    const hasValue = String(chatroomIdInput.value ?? "").trim().length > 0;
    setChatroomFeedback(
      hasValue ? "found" : "idle",
      hasValue
        ? "Chatrooms ID degisti. Dilersen Dogrula ile tekrar test et."
        : "Kick login sonrasi otomatik bulmayi deneyebilir, olmazsa ID'yi manuel girebilirsin.",
    );
  }

  scheduleAutoSave();
});

form.addEventListener("change", () => {
  updateCooldownFieldState();
  scheduleAutoSave();
});

commandStatus.textContent = "-";
connectedAccountStatus.textContent = "-";
logoutButton.disabled = true;
setChatroomFeedback(
  "idle",
  "Kick login sonrasi otomatik bulmayi deneyebilir, olmazsa ID'yi manuel girebilirsin.",
);

loadStatus().catch(() => {
  runtimeState.textContent = "Hata";
  heroRuntime.textContent = "Sunucu Kapali";
  heroRuntimeCopy.textContent = "CMD baslatici ile sunucuyu tekrar ac.";
  setupStatus.textContent = "Panel API yanit vermiyor. Once MOVA panelini calistir.";
  statusCopy.textContent = "Sunucu cevap vermedi veya ayarlar eksik.";
  showToast("Panel API yanit vermiyor.", "error");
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
