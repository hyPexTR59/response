const chatFeed = document.querySelector("#chat-feed");
let displaySeconds = 8;

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function renderBadge(label) {
  return `<span class="badge">${escapeHtml(label)}</span>`;
}

function renderMessage(message) {
  const item = document.createElement("article");
  item.className = "chat-card";

  const badgeMarkup = (message.badges ?? []).map(renderBadge).join("");
  const usernameStyle = message.color ? `style="color:${escapeHtml(message.color)}"` : "";
  const avatarMarkup = message.avatar
    ? `<img class="avatar" src="${escapeHtml(message.avatar)}" alt="${escapeHtml(message.username)}" />`
    : `<div class="avatar avatar-fallback">${escapeHtml(message.username.slice(0, 1).toUpperCase())}</div>`;

  item.innerHTML = `
    <div class="avatar-wrap">${avatarMarkup}</div>
    <div class="message-copy">
      <div class="message-meta">
        <span class="username" ${usernameStyle}>${escapeHtml(message.username)}</span>
        <span class="badges">${badgeMarkup}</span>
      </div>
      ${message.text ? `<p class="message-text">${escapeHtml(message.text)}</p>` : ""}
    </div>
  `;

  chatFeed.appendChild(item);

  window.setTimeout(() => {
    item.remove();
  }, Math.max(displaySeconds, 1) * 1000);

  while (chatFeed.children.length > 8) {
    chatFeed.removeChild(chatFeed.firstElementChild);
  }
}

async function bootstrap() {
  const statusResponse = await fetch("/api/status", { cache: "no-store" });
  const statusPayload = await statusResponse.json();
  displaySeconds = Number(statusPayload.settings?.displaySeconds ?? 8) || 8;

  const historyResponse = await fetch("/api/messages");
  const historyPayload = await historyResponse.json();

  for (const message of historyPayload.data ?? []) {
    renderMessage(message);
  }

  const source = new EventSource("/api/stream");
  source.onmessage = (event) => {
    const payload = JSON.parse(event.data);

    if (payload.type === "ready") {
      return;
    }

    renderMessage(payload);
  };
}

bootstrap().catch(() => {
  const error = document.createElement("div");
  error.className = "overlay-error";
  error.textContent = "Chat feed baglanamadi.";
  chatFeed.appendChild(error);
});
