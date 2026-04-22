(async function () {
  const MIN_EMIT_GAP_MS = 900;
  const HISTORY_MAX_AGE_MS = 20000;
  const queue = [];
  let isProcessingQueue = false;
  let lastEmitAt = 0;

  function delay(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  function loadHistory() {
    return fetch("/api/messages", {
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache",
      },
    }).then((response) => response.json());
  }

  function getBridgeState() {
    return fetch("/api/status", {
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache",
      },
    }).then((response) => response.json());
  }

  async function waitForBridgeReady() {
    const deadline = Date.now() + 15000;

    while (Date.now() < deadline) {
      if (
        window.pixelPlushKickBridge &&
        typeof window.pixelPlushKickBridge.emitPrivmsg === "function" &&
        window.pixelPlushKickBridge.sockets &&
        window.pixelPlushKickBridge.sockets.size > 0
      ) {
        return;
      }

      await delay(200);
    }

    throw new Error("Overlay bridge websocket hazir olmadi.");
  }

  async function emitUser(message) {
    const status = await getBridgeState();
    const command = status.settings?.command || "!atla";
    const channel =
      new URL(status.settings?.pixelPlushUrl || "https://example.com").searchParams.get("channel") ||
      status.settings?.channel ||
      "pixelplush";

    window.pixelPlushKickBridge.emitPrivmsg({
      username: message.username,
      message: command,
      channel,
      color: message.color || "#5d88ff",
    });
  }

  async function processQueue() {
    if (isProcessingQueue) {
      return;
    }

    isProcessingQueue = true;

    try {
      while (queue.length > 0) {
        const item = queue.shift();
        const now = Date.now();
        const waitMs = Math.max(0, lastEmitAt + (item.delayMs ?? MIN_EMIT_GAP_MS) - now);

        if (waitMs > 0) {
          await delay(waitMs);
        }

        await emitUser(item.message);
        lastEmitAt = Date.now();
      }
    } finally {
      isProcessingQueue = false;
    }
  }

  function enqueueMessage(message, delayMs = MIN_EMIT_GAP_MS) {
    queue.push({ message, delayMs });
    processQueue().catch(() => {
      return;
    });
  }

  function getHistoryDelay(current, previous) {
    if (!previous?.createdAt || !current?.createdAt) {
      return MIN_EMIT_GAP_MS;
    }

    const diff = new Date(current.createdAt).getTime() - new Date(previous.createdAt).getTime();

    if (!Number.isFinite(diff) || diff <= 0) {
      return MIN_EMIT_GAP_MS;
    }

    return Math.max(450, Math.min(diff, 1800));
  }

  await waitForBridgeReady();

  const history = await loadHistory();
  const recentHistory = (history.data || []).filter((item) => {
    if (!item.createdAt) {
      return true;
    }

    const age = Date.now() - new Date(item.createdAt).getTime();
    return Number.isFinite(age) ? age <= HISTORY_MAX_AGE_MS : true;
  });

  let previousHistoryItem = null;
  for (const item of recentHistory) {
    enqueueMessage(item, getHistoryDelay(item, previousHistoryItem));
    previousHistoryItem = item;
  }

  const source = new EventSource("/api/stream");
  source.onmessage = async (event) => {
    const payload = JSON.parse(event.data);
    if (payload.type === "ready") {
      return;
    }

    enqueueMessage(payload, MIN_EMIT_GAP_MS);
  };
})();
