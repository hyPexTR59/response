(function () {
  const NativeWebSocket = window.WebSocket;
  const sockets = new Set();

  function dispatchSyntheticMessage(socket, rawLine) {
    const event = new MessageEvent("message", { data: rawLine });
    try {
      socket.dispatchEvent(event);
    } catch (_error) {
      if (typeof socket.onmessage === "function") {
        socket.onmessage(event);
      }
    }
  }

  function BridgeWebSocket(url, protocols) {
    const socket = protocols
      ? new NativeWebSocket(url, protocols)
      : new NativeWebSocket(url);

    sockets.add(socket);
    socket.addEventListener("close", () => sockets.delete(socket));
    return socket;
  }

  BridgeWebSocket.prototype = NativeWebSocket.prototype;
  Object.setPrototypeOf(BridgeWebSocket, NativeWebSocket);

  window.WebSocket = BridgeWebSocket;
  window.pixelPlushKickBridge = {
    sockets,
    emitPrivmsg({ username, message, channel, color = "#5d88ff" }) {
      const safeName = String(username || "viewer")
        .trim()
        .replace(/\s+/g, "_")
        .replace(/[^a-zA-Z0-9_]/g, "")
        .toLowerCase() || "viewer";

      const displayName = String(username || "viewer").trim() || "viewer";
      const room = String(channel || "pixelplush").replace(/^#/, "");
      const payload =
        `@badge-info=;badges=;color=${color};display-name=${displayName};emotes=;first-msg=0;flags=;id=${crypto.randomUUID()};mod=0;returning-chatter=0;room-id=1;subscriber=0;tmi-sent-ts=${Date.now()};turbo=0;user-id=${Math.floor(Math.random() * 1000000000)};user-type= ` +
        `:${safeName}!${safeName}@${safeName}.tmi.twitch.tv PRIVMSG #${room} :${message}`;

      sockets.forEach((socket) => {
        dispatchSyntheticMessage(socket, payload);
      });
    },
  };
})();
