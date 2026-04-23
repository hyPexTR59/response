"use strict";

const MAX_CAPTURE_LENGTH = 200_000;
const probeStore = {
  createdAt: Date.now(),
  lastUpdatedAt: Date.now(),
  candidates: [],
  resources: [],
};

const seenCandidateKeys = new Set();

function trimCapture(value) {
  return String(value ?? "").slice(0, MAX_CAPTURE_LENGTH);
}

function touch() {
  probeStore.lastUpdatedAt = Date.now();
}

function pushCandidate(value, source, match) {
  const normalized = String(value ?? "").trim();
  if (!/^\d{3,}$/.test(normalized)) {
    return;
  }

  const key = `${source}:${normalized}`;
  if (seenCandidateKeys.has(key)) {
    return;
  }

  seenCandidateKeys.add(key);
  probeStore.candidates.push({
    value: normalized,
    source,
    match: trimCapture(match),
    capturedAt: Date.now(),
  });
  touch();
}

function scanText(text, source) {
  const value = String(text ?? "");
  if (!value) {
    return;
  }

  const patterns = [
    /chatrooms\.(\d+)\.v2/gi,
    /"chatroom_id"\s*:\s*"?(\d+)"?/gi,
    /"chatroomId"\s*:\s*"?(\d+)"?/gi,
    /"chatroom"\s*:\s*\{[^{}]*"id"\s*:\s*"?(\d+)"?/gi,
  ];

  for (const pattern of patterns) {
    let match = pattern.exec(value);
    while (match?.[1]) {
      pushCandidate(match[1], source, match[0]);
      match = pattern.exec(value);
    }
    pattern.lastIndex = 0;
  }
}

function scanUnknown(value, source, depth = 0) {
  if (depth > 4 || value == null) {
    return;
  }

  if (typeof value === "string") {
    scanText(value, source);
    return;
  }

  if (typeof value !== "object") {
    return;
  }

  const record = value;
  const directCandidates = [
    record.chatroom_id,
    record.chatroomId,
    record?.chatroom?.id,
  ];

  for (const candidate of directCandidates) {
    if (candidate != null) {
      pushCandidate(candidate, `${source}:json`, JSON.stringify({ candidate }));
    }
  }

  if (Array.isArray(record)) {
    for (const entry of record) {
      scanUnknown(entry, source, depth + 1);
    }
    return;
  }

  for (const [key, entry] of Object.entries(record)) {
    if (key.toLowerCase().includes("chatroom")) {
      scanText(`${key}:${JSON.stringify(entry)}`, `${source}:key`);
    }
    scanUnknown(entry, source, depth + 1);
  }
}

function addResource(url, source) {
  const normalized = String(url ?? "").trim();
  if (!normalized) {
    return;
  }

  probeStore.resources.push({
    url: trimCapture(normalized),
    source,
    capturedAt: Date.now(),
  });
  scanText(normalized, `${source}:url`);
  touch();
}

function scanDom(source) {
  try {
    scanText(document.documentElement?.outerHTML ?? "", `${source}:html`);
  } catch {
    // noop
  }

  try {
    for (const script of document.scripts) {
      scanText(script.textContent ?? "", `${source}:script`);
    }
  } catch {
    // noop
  }

  try {
    for (const entry of performance.getEntriesByType("resource")) {
      addResource(entry.name, `${source}:performance`);
    }
  } catch {
    // noop
  }
}

function patchFetch() {
  if (typeof window.fetch !== "function") {
    return;
  }

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const target = args[0];
    if (typeof target === "string") {
      addResource(target, "fetch");
    } else if (target?.url) {
      addResource(target.url, "fetch");
    }

    const response = await originalFetch(...args);

    try {
      const clone = response.clone();
      const contentType = clone.headers.get("content-type") ?? "";
      if (contentType.includes("json")) {
        const json = await clone.json();
        scanUnknown(json, "fetch:json");
      } else {
        const text = await clone.text();
        scanText(text, "fetch:text");
      }
    } catch {
      // noop
    }

    return response;
  };
}

function patchXhr() {
  if (typeof window.XMLHttpRequest !== "function") {
    return;
  }

  const OriginalXHR = window.XMLHttpRequest;

  function PatchedXHR() {
    const xhr = new OriginalXHR();
    let requestUrl = "";

    const originalOpen = xhr.open;
    xhr.open = function patchedOpen(method, url, ...rest) {
      requestUrl = typeof url === "string" ? url : "";
      addResource(requestUrl, "xhr");
      return originalOpen.call(this, method, url, ...rest);
    };

    xhr.addEventListener("loadend", () => {
      try {
        scanText(xhr.responseText ?? "", "xhr:text");
      } catch {
        // noop
      }
    });

    return xhr;
  }

  PatchedXHR.prototype = OriginalXHR.prototype;
  window.XMLHttpRequest = PatchedXHR;
}

function patchWebSocket() {
  if (typeof window.WebSocket !== "function") {
    return;
  }

  const OriginalWebSocket = window.WebSocket;

  function PatchedWebSocket(url, protocols) {
    const socket = protocols
      ? new OriginalWebSocket(url, protocols)
      : new OriginalWebSocket(url);
    addResource(url, "websocket");

    const originalSend = socket.send;
    socket.send = function patchedSend(data) {
      try {
        if (typeof data === "string") {
          scanText(data, "websocket:send");
        }
      } catch {
        // noop
      }
      return originalSend.call(this, data);
    };

    socket.addEventListener("message", (event) => {
      try {
        if (typeof event.data === "string") {
          scanText(event.data, "websocket:message");
        }
      } catch {
        // noop
      }
    });

    return socket;
  }

  PatchedWebSocket.prototype = OriginalWebSocket.prototype;
  Object.setPrototypeOf(PatchedWebSocket, OriginalWebSocket);
  window.WebSocket = PatchedWebSocket;
}

window.__MOVA_CHATROOM_PROBE = probeStore;

patchFetch();
patchXhr();
patchWebSocket();

document.addEventListener("DOMContentLoaded", () => {
  scanDom("domcontentloaded");
});

window.addEventListener("load", () => {
  scanDom("load");
});

const mutationObserver = new MutationObserver(() => {
  scanDom("mutation");
});

function startMutationObserver() {
  if (!document.documentElement) {
    return;
  }

  mutationObserver.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
}

if (document.documentElement) {
  startMutationObserver();
} else {
  document.addEventListener("DOMContentLoaded", startMutationObserver, { once: true });
}
