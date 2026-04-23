const appVersion = document.querySelector("#app-version");
const serverState = document.querySelector("#server-state");
const obsUrl = document.querySelector("#obs-url");
const copyObsButton = document.querySelector("#copy-obs-button");
const openKickButton = document.querySelector("#open-kick-button");
const minimizeTrayButton = document.querySelector("#minimize-tray-button");
const studioFrame = document.querySelector("#studio-frame");
const logoNodes = document.querySelectorAll("[data-logo]");

let desktopMeta = null;

function normalizeLocalPanelUrl(baseUrl) {
  if (!baseUrl) {
    return "";
  }

  try {
    const url = new URL(baseUrl);
    url.searchParams.set("desktopApp", "1");
    return url.toString();
  } catch {
    return baseUrl;
  }
}

function getAllowedOrigin() {
  if (!desktopMeta?.localPanelUrl) {
    return "";
  }

  try {
    return new URL(desktopMeta.localPanelUrl).origin;
  } catch {
    return "";
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

async function refreshStatus() {
  if (!desktopMeta?.localPanelUrl) {
    return;
  }

  try {
    const response = await fetch(`${desktopMeta.localPanelUrl}/api/status`, {
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache",
      },
    });

    if (!response.ok) {
      throw new Error("Yerel servis cevap vermedi.");
    }

    const status = await response.json();
    serverState.textContent = status.connected
      ? `Kick bagli: ${status.broadcasterUsername ?? "kanal"}`
      : "Kick baglantisi bekleniyor";
    obsUrl.value = status.overlayUrl ?? `${desktopMeta.localPanelUrl}/overlay-v2.html`;
  } catch (error) {
    serverState.textContent =
      error instanceof Error ? error.message : "Yerel servis okunamadi";
  }
}

async function bootDesktopMeta() {
  desktopMeta = await window.movaDesktop.getAppInfo();
  appVersion.textContent = desktopMeta.version;
  obsUrl.value = `${desktopMeta.localPanelUrl}/overlay-v2.html`;
  studioFrame.src = normalizeLocalPanelUrl(desktopMeta.localPanelUrl);

  if (desktopMeta.logoUrl) {
    logoNodes.forEach((node) => {
      node.src = desktopMeta.logoUrl;
    });
  }

  await refreshStatus();
  window.setInterval(refreshStatus, 3000);
}

copyObsButton.addEventListener("click", async () => {
  const ok = await copyText(obsUrl.value);
  copyObsButton.textContent = ok ? "Kopyalandi" : "Kopyalanamadi";
  window.setTimeout(() => {
    copyObsButton.textContent = "OBS URL Kopyala";
  }, 1400);
});

openKickButton.addEventListener("click", async () => {
  if (!desktopMeta?.localPanelUrl) {
    return;
  }

  await window.movaDesktop.openExternal(`${desktopMeta.localPanelUrl}/auth/kick/login?desktop=1`);
});

minimizeTrayButton.addEventListener("click", async () => {
  await window.movaDesktop.minimizeToTray();
});

window.addEventListener("message", async (event) => {
  if (!desktopMeta?.localPanelUrl) {
    return;
  }

  const allowedOrigin = getAllowedOrigin();
  if (event.origin !== allowedOrigin) {
    return;
  }

  const payload = event.data;
  if (!payload || typeof payload.type !== "string") {
    return;
  }

  if (payload.type === "mova-open-external" && typeof payload.url === "string") {
    try {
      const targetUrl = new URL(payload.url);
      if (!/^https?:$/.test(targetUrl.protocol)) {
        return;
      }

      await window.movaDesktop.openExternal(targetUrl.toString());
    } catch {
      return;
    }
    return;
  }

  if (payload.type !== "mova-chatroom-auto-detect" || typeof payload.requestId !== "string") {
    return;
  }

  try {
    const result = await window.movaDesktop.autoDetectChatroom({
      channelSlug: typeof payload.channelSlug === "string" ? payload.channelSlug : "",
      username: typeof payload.username === "string" ? payload.username : "",
    });

    studioFrame.contentWindow?.postMessage(
      {
        type: "mova-chatroom-auto-detect-result",
        requestId: payload.requestId,
        ...result,
      },
      allowedOrigin,
    );
  } catch (error) {
    studioFrame.contentWindow?.postMessage(
      {
        type: "mova-chatroom-auto-detect-result",
        requestId: payload.requestId,
        ok: false,
        status: "not-found",
        message:
          error instanceof Error
            ? error.message
            : "Chatrooms ID otomatik bulunamadi. Manuel giris yapabilirsin.",
      },
      allowedOrigin,
    );
  }
});

await bootDesktopMeta();
