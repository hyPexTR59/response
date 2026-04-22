import crypto from "node:crypto";
import type { Request } from "express";
import { config } from "./config.js";
import type {
  KickChatMessageEvent,
  OverlayMessage,
  PanelSettings,
  StoredAuth,
} from "./types.js";

const kickPublicKeyPem = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAq/+l1WnlRrGSolDMA+A8
6rAhMbQGmQ2SapVcGM3zq8ANXjnhDWocMqfWcTd95btDydITa10kDvHzw9WQOqp2
MZI7ZyrfzJuz5nhTPCiJwTwnEtWft7nV14BYRDHvlfqPUaZ+1KR4OCaO/wWIk/rQ
L/TjY0M70gse8rlBkbo2a8rKhu69RQTRsoaf4DVhDPEeSeI5jVrRDGAMGL3cGuyY
6CLKGdjVEM78g3JfYOvDU/RvfqD7L89TZ3iN94jrmWdGz34JNlEI5hqK8dd7C5EF
BEbZ5jgB8s8ReQV8H+MkuffjdAj3ajDDX3DOJMIut1lBrUVD1AaSrGCKHooWoL2e
twIDAQAB
-----END PUBLIC KEY-----`;

export const oauthStateStore = new Map<
  string,
  {
    verifier: string;
    createdAt: number;
    desktop?: boolean;
  }
>();

function base64UrlEncode(buffer: Buffer) {
  return buffer
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function createPkcePair() {
  const verifier = base64UrlEncode(crypto.randomBytes(48));
  const challenge = base64UrlEncode(
    crypto.createHash("sha256").update(verifier).digest(),
  );

  return { verifier, challenge };
}

export function createKickLoginUrl(options: { desktop?: boolean } = {}) {
  const state = crypto.randomUUID();
  const { verifier, challenge } = createPkcePair();

  oauthStateStore.set(state, {
    verifier,
    createdAt: Date.now(),
    desktop: Boolean(options.desktop),
  });

  const params = new URLSearchParams({
    response_type: "code",
    client_id: config.KICK_CLIENT_ID,
    redirect_uri: config.KICK_REDIRECT_URI,
    scope: config.KICK_SCOPES,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  });

  return `https://id.kick.com/oauth/authorize?${params.toString()}`;
}

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
};

async function kickRequest<T>(
  input: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(input, init);
  const text = await response.text();

  if (!response.ok) {
    throw new Error(`Kick API error ${response.status}: ${text}`);
  }

  return JSON.parse(text) as T;
}

export async function exchangeCodeForToken(code: string, verifier: string) {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: config.KICK_CLIENT_ID,
    client_secret: config.KICK_CLIENT_SECRET,
    redirect_uri: config.KICK_REDIRECT_URI,
    code_verifier: verifier,
    code,
  });

  return kickRequest<TokenResponse>("https://id.kick.com/oauth/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
}

export async function refreshUserToken(refreshToken: string) {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: config.KICK_CLIENT_ID,
    client_secret: config.KICK_CLIENT_SECRET,
    refresh_token: refreshToken,
  });

  return kickRequest<TokenResponse>("https://id.kick.com/oauth/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
}

export async function getCurrentKickUser(accessToken: string) {
  const response = await kickRequest<{
    data: Array<{
      user_id: number;
      name: string;
      profile_picture?: string;
      channel_slug?: string | null;
    }>;
  }>("https://api.kick.com/public/v1/users", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  const user = response.data[0];

  if (!user) {
    throw new Error("Kick kullanicisi alinamadi.");
  }

  return user;
}

export async function subscribeToChatMessages(
  accessToken: string,
  broadcasterUserId: number,
) {
  return kickRequest<{
    data: Array<{ subscription_id?: string; error?: string }>;
  }>("https://api.kick.com/public/v1/events/subscriptions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      broadcaster_user_id: broadcasterUserId,
      method: "webhook",
      events: [
        {
          name: "chat.message.sent",
          version: 1,
        },
      ],
    }),
  });
}

export async function sendKickChatMessage(
  accessToken: string,
  broadcasterUserId: number,
  content: string,
) {
  return kickRequest<{ data?: unknown }>("https://api.kick.com/public/v1/chat", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      broadcaster_user_id: broadcasterUserId,
      content,
      type: "user",
    }),
  });
}

export async function ensureFreshAuth(auth: StoredAuth): Promise<StoredAuth> {
  const expiresSoon =
    typeof auth.expiresAt === "number" && auth.expiresAt < Date.now() + 60_000;

  if (!expiresSoon || !auth.refreshToken) {
    return auth;
  }

  const refreshed = await refreshUserToken(auth.refreshToken);

  return {
    ...auth,
    accessToken: refreshed.access_token,
    refreshToken: refreshed.refresh_token ?? auth.refreshToken,
    expiresAt: refreshed.expires_in
      ? Date.now() + refreshed.expires_in * 1000
      : auth.expiresAt,
    scope: refreshed.scope ?? auth.scope,
  };
}

export function verifyKickSignature(req: Request, rawBody: Buffer) {
  const signatureHeader = req.header("Kick-Event-Signature");
  const messageId = req.header("Kick-Event-Message-Id");
  const timestamp = req.header("Kick-Event-Message-Timestamp");

  if (!signatureHeader || !messageId || !timestamp) {
    return false;
  }

  const payload = Buffer.from(
    `${messageId}.${timestamp}.${rawBody.toString("utf8")}`,
    "utf8",
  );

  const signature = Buffer.from(signatureHeader, "base64");

  return crypto.verify("sha256", payload, kickPublicKeyPem, signature);
}

export function sanitizeChatContent(content: string) {
  return content.replace(/\[emote:\d+:([^\]]+)\]/g, ":$1:").trim();
}

export function matchesOverlayCommand(content: string, settings: PanelSettings) {
  const normalized = sanitizeChatContent(content).toLocaleLowerCase("tr-TR");
  const commands = [settings.command, settings.altCommand]
    .map((value) => value.trim().toLocaleLowerCase("tr-TR"))
    .filter(Boolean);

  return commands.some((command) => normalized === command);
}

export function transformKickMessage(
  event: KickChatMessageEvent,
): OverlayMessage {
  return {
    id: event.message_id,
    username: event.sender.username,
    avatar: event.sender.profile_picture ?? null,
    text: "",
    color: event.sender.identity?.username_color ?? null,
    badges: (event.sender.identity?.badges ?? [])
      .map((badge) => badge.text?.trim())
      .filter((value): value is string => Boolean(value)),
    createdAt: event.created_at ?? new Date().toISOString(),
  };
}
