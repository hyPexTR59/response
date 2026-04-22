import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3010),
  APP_BASE_URL: z.string().url(),
  KICK_CLIENT_ID: z.string().min(1),
  KICK_CLIENT_SECRET: z.string().min(1),
  KICK_REDIRECT_URI: z.string().url(),
  KICK_SCOPES: z.string().default("events:subscribe user:read chat:write"),
});

export const config = envSchema.parse({
  PORT: process.env.PORT,
  APP_BASE_URL: process.env.APP_BASE_URL,
  KICK_CLIENT_ID: process.env.KICK_CLIENT_ID,
  KICK_CLIENT_SECRET: process.env.KICK_CLIENT_SECRET,
  KICK_REDIRECT_URI: process.env.KICK_REDIRECT_URI,
  KICK_SCOPES: process.env.KICK_SCOPES,
});

export const configFlags = {
  kickConfigured:
    !config.KICK_CLIENT_ID.includes("your_kick_client_id") &&
    !config.KICK_CLIENT_SECRET.includes("your_kick_client_secret"),
  publicWebhookConfigured: !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(
    config.APP_BASE_URL,
  ),
};
