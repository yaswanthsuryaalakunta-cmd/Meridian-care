import { config as loadDotenv } from "dotenv";
import { isIP } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const envFile = resolve(dirname(fileURLToPath(import.meta.url)), "../../.env");
loadDotenv({ path: envFile });

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_URL: z.string().url(),
  MONGO_URI: z
    .string()
    .min(1)
    .refine((value) => /^mongodb(?:\+srv)?:\/\//.test(value), {
      message: "Must be a MongoDB connection URI",
    }),
  MONGO_DNS_SERVERS: z.string().default(""),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().regex(/^[1-9]\d*[smhd]$/),
  DEV_OTP_ENABLED: z.enum(["true", "false"]).default("false"),
  MSG91_SEND_ENABLED: z.enum(["true", "false"]).default("false"),
  MSG91_AUTH_KEY: z.string().default(""),
  MSG91_WIDGET_ID: z.string().default(""),
  MSG91_WIDGET_PUBLIC_TOKEN: z.string().default(""),
  OTP_EXPIRES_SECONDS: z.coerce.number().int().min(60).max(604800).default(120),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(30).max(3600).default(30),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  OTP_MAX_RESENDS: z.coerce.number().int().min(0).max(2).default(2),
  BOOTSTRAP_RECEPTIONIST_NAME: z.string().default(""),
  BOOTSTRAP_RECEPTIONIST_EMAIL: z.string().default(""),
  BOOTSTRAP_RECEPTIONIST_MOBILE: z.string().default(""),
  BOOTSTRAP_RECEPTIONIST_PASSWORD: z.string().default(""),
  BOOTSTRAP_ADMIN_NAME: z.string().default(""),
  BOOTSTRAP_ADMIN_EMAIL: z.string().default(""),
  BOOTSTRAP_ADMIN_MOBILE: z.string().default(""),
  BOOTSTRAP_ADMIN_PASSWORD: z.string().default(""),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const invalidKeys = parsed.error.issues
    .map((issue) => issue.path.join("."))
    .join(", ");
  throw new Error(`Invalid server environment configuration: ${invalidKeys}`);
}

const values = parsed.data;
const developmentOtpEnabled =
  values.NODE_ENV === "development" && values.DEV_OTP_ENABLED === "true";

if (values.DEV_OTP_ENABLED === "true" && values.NODE_ENV !== "development") {
  throw new Error("DEV_OTP_ENABLED may only be enabled when NODE_ENV=development");
}

if (developmentOtpEnabled && values.MSG91_SEND_ENABLED === "true") {
  throw new Error(
    "Disable MSG91_SEND_ENABLED before using development OTP mode."
  );
}

const dnsServers = values.MONGO_DNS_SERVERS
  .split(",")
  .map((server) => server.trim())
  .filter(Boolean);

if (dnsServers.some((server) => isIP(server) === 0)) {
  throw new Error("Invalid server environment configuration: MONGO_DNS_SERVERS");
}

const expiresIn = values.JWT_EXPIRES_IN.match(/^([1-9]\d*)([smhd])$/);
if (!expiresIn) {
  throw new Error("Invalid server environment configuration: JWT_EXPIRES_IN");
}

const durationMultipliers: Record<string, number> = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86400,
};
const jwtExpiresInSeconds =
  Number(expiresIn[1]) * durationMultipliers[expiresIn[2]];

if (values.OTP_EXPIRES_SECONDS % 60 !== 0) {
  throw new Error(
    "Invalid server environment configuration: OTP_EXPIRES_SECONDS must be whole minutes for MSG91"
  );
}

const looksLikePlaceholder = (value: string) =>
  !value ||
  /^(?:your[_ -]|replace|placeholder|example|official[_ -]|<)/i.test(value);

const msg91AuthKeyIsPlaceholder = looksLikePlaceholder(values.MSG91_AUTH_KEY);
const msg91Ready =
  !msg91AuthKeyIsPlaceholder &&
  !looksLikePlaceholder(values.MSG91_WIDGET_ID) &&
  !looksLikePlaceholder(values.MSG91_WIDGET_PUBLIC_TOKEN) &&
  !(values.MSG91_WIDGET_PUBLIC_TOKEN &&
    values.MSG91_AUTH_KEY &&
    values.MSG91_WIDGET_PUBLIC_TOKEN === values.MSG91_AUTH_KEY);

if (values.MSG91_SEND_ENABLED === "true" && !msg91Ready) {
  throw new Error(
    "MSG91_SEND_ENABLED requires a server auth key, widget ID, and distinct widget token"
  );
}

if (!msg91Ready) {
  const missingSettings = [
    msg91AuthKeyIsPlaceholder ? "MSG91_AUTH_KEY missing or placeholder" : "",
    looksLikePlaceholder(values.MSG91_WIDGET_ID)
      ? "MSG91_WIDGET_ID missing or placeholder"
      : "",
    looksLikePlaceholder(values.MSG91_WIDGET_PUBLIC_TOKEN)
      ? "MSG91_WIDGET_PUBLIC_TOKEN missing or placeholder"
      : "",
    values.MSG91_WIDGET_PUBLIC_TOKEN &&
    values.MSG91_AUTH_KEY &&
    values.MSG91_WIDGET_PUBLIC_TOKEN === values.MSG91_AUTH_KEY
      ? "widget token must not equal MSG91_AUTH_KEY"
      : "",
  ].filter(Boolean);
  console.warn(
    `MSG91 OTP Widget is not ready (${missingSettings.join("; ")}); SMS delivery remains disabled.`
  );
}

if (developmentOtpEnabled) {
  console.warn(
    "Development OTP mode is enabled. OTP codes will be written only to this backend terminal; no SMS is sent."
  );
}

export const env = {
  nodeEnv: values.NODE_ENV,
  port: values.PORT,
  clientUrl: values.CLIENT_URL,
  mongoUri: values.MONGO_URI,
  mongoDnsServers: dnsServers,
  jwtSecret: values.JWT_SECRET,
  jwtExpiresIn: values.JWT_EXPIRES_IN,
  jwtExpiresInSeconds,
  devOtpEnabled: developmentOtpEnabled,
  msg91SendEnabled: values.MSG91_SEND_ENABLED === "true",
  msg91Ready,
  msg91AuthKey: values.MSG91_AUTH_KEY,
  msg91WidgetId: values.MSG91_WIDGET_ID,
  msg91WidgetPublicToken: values.MSG91_WIDGET_PUBLIC_TOKEN,
  otpExpiresSeconds: values.OTP_EXPIRES_SECONDS,
  otpResendCooldownSeconds: values.OTP_RESEND_COOLDOWN_SECONDS,
  otpMaxAttempts: values.OTP_MAX_ATTEMPTS,
  otpMaxResends: values.OTP_MAX_RESENDS,
  bootstrapReceptionist: {
    name: values.BOOTSTRAP_RECEPTIONIST_NAME,
    email: values.BOOTSTRAP_RECEPTIONIST_EMAIL.toLowerCase(),
    mobile: values.BOOTSTRAP_RECEPTIONIST_MOBILE,
    password: values.BOOTSTRAP_RECEPTIONIST_PASSWORD,
  },
  bootstrapAdmin: {
    name: values.BOOTSTRAP_ADMIN_NAME,
    email: values.BOOTSTRAP_ADMIN_EMAIL.toLowerCase(),
    mobile: values.BOOTSTRAP_ADMIN_MOBILE,
    password: values.BOOTSTRAP_ADMIN_PASSWORD,
  },
};

export type AppRole = "patient" | "doctor" | "receptionist" | "admin";
