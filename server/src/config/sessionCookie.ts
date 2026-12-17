import { env } from "./env.js";

export const sessionCookieName = "meridian_session";

export const sessionCookieOptions = {
  httpOnly: true,
  secure: env.nodeEnv === "production",
  sameSite: "lax" as const,
  path: "/api",
  maxAge: env.jwtExpiresInSeconds * 1000,
};

export const sessionCookieClearOptions = {
  httpOnly: sessionCookieOptions.httpOnly,
  secure: sessionCookieOptions.secure,
  sameSite: sessionCookieOptions.sameSite,
  path: sessionCookieOptions.path,
};
