import { Router } from "express";
import { z } from "zod";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { authenticate } from "../middleware/authenticate.js";
import { getSessionToken } from "../middleware/authenticate.js";
import { env } from "../config/env.js";
import {
  sessionCookieClearOptions,
  sessionCookieName,
  sessionCookieOptions,
} from "../config/sessionCookie.js";
import { AuthSession } from "../models/AuthSession.js";
import { User } from "../models/User.js";
import { authService, toPublicUser } from "../services/authService.js";
import type { VerificationResult } from "../services/authService.js";
import { AppError } from "../utils/errors.js";
import { loginSchema, registrationSchema } from "../services/authValidation.js";
import jwt from "jsonwebtoken";

const challengeSchema = z.object({
  challengeId: z.string().regex(/^[a-f\d]{24}$/i),
});
const verificationSchema = challengeSchema.extend({
  code: z.string().regex(/^\d{6}$/),
});
const widgetVerificationSchema = challengeSchema.extend({
  accessToken: z.string().min(1).max(8192),
});
const providerRequestSchema = challengeSchema.extend({
  providerRequestId: z.string().min(1).max(300),
});

export const authRoutes = Router();

function sendVerificationResult(response: Response, result: VerificationResult) {
  const { accessToken, ...publicResult } = result;
  if (accessToken) {
    response.cookie(sessionCookieName, accessToken, sessionCookieOptions);
  }
  response.json(publicResult);
}

authRoutes.get("/widget-config", (_request, response, next) => {
  try {
    if (!env.msg91SendEnabled || !env.msg91Ready || env.devOtpEnabled) {
      throw new AppError(
        503,
        "SMS_DELIVERY_DISABLED",
        "MSG91 Widget SMS sending is disabled or not fully configured."
      );
    }
    response.json({
      widgetId: env.msg91WidgetId,
      tokenAuth: env.msg91WidgetPublicToken,
    });
  } catch (error) {
    next(error);
  }
});

const asyncRoute = (
  handler: (
    request: Request,
    response: Response,
    next: NextFunction
  ) => Promise<void>
): RequestHandler => (request, response, next) => {
  void handler(request, response, next);
};

authRoutes.post(
  "/register",
  asyncRoute(async (request, response, next) => {
    try {
      const input = registrationSchema.parse(request.body);
      const challenge = await authService.register(input);
      response.status(202).json({
        challengeId: challenge.challengeId,
        maskedMobile: challenge.maskedMobile,
        providerRequestId: challenge.providerRequestId,
        mode: challenge.mode,
        expiresAt: challenge.expiresAt,
        resendAvailableAt: challenge.resendAvailableAt,
        attemptsRemaining: challenge.attemptsRemaining,
        message: challenge.message,
      });
    } catch (error) {
      next(error);
    }
  })
);

authRoutes.post(
  "/login",
  asyncRoute(async (request, response, next) => {
    try {
      const input = loginSchema.parse(request.body);
      const challenge = await authService.login(input);
      response.status(202).json({
        challengeId: challenge.challengeId,
        maskedMobile: challenge.maskedMobile,
        providerRequestId: challenge.providerRequestId,
        mode: challenge.mode,
        expiresAt: challenge.expiresAt,
        resendAvailableAt: challenge.resendAvailableAt,
        attemptsRemaining: challenge.attemptsRemaining,
        message: challenge.message,
      });
    } catch (error) {
      next(error);
    }
  })
);

authRoutes.post(
  "/provider-request",
  asyncRoute(async (request, response, next) => {
    try {
      const { challengeId, providerRequestId } = providerRequestSchema.parse(
        request.body
      );
      const challenge = await authService.recordProviderRequest(
        challengeId,
        providerRequestId
      );
      response.json({
        challengeId: challenge.challengeId,
        maskedMobile: challenge.maskedMobile,
        providerRequestId: challenge.providerRequestId,
        mode: challenge.mode,
        expiresAt: challenge.expiresAt,
        resendAvailableAt: challenge.resendAvailableAt,
        attemptsRemaining: challenge.attemptsRemaining,
        message: challenge.message,
      });
    } catch (error) {
      next(error);
    }
  })
);

authRoutes.post(
  "/provider-failure",
  asyncRoute(async (request, response, next) => {
    try {
      const { challengeId } = challengeSchema.parse(request.body);
      await authService.failProviderRequest(challengeId);
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  })
);

authRoutes.post(
  "/otp-attempt",
  asyncRoute(async (request, response, next) => {
    try {
      const { challengeId } = challengeSchema.parse(request.body);
      const attemptsRemaining = await authService.recordOtpAttempt(challengeId);
      response.json({ attemptsRemaining });
    } catch (error) {
      next(error);
    }
  })
);

authRoutes.post(
  "/verify-otp",
  asyncRoute(async (request, response, next) => {
    try {
      const { challengeId, code } = verificationSchema.parse(request.body);
      const result = await authService.verify(challengeId, code);
      sendVerificationResult(response, result);
    } catch (error) {
      next(error);
    }
  })
);

authRoutes.post(
  "/verify-widget",
  asyncRoute(async (request, response, next) => {
    try {
      const { challengeId, accessToken } = widgetVerificationSchema.parse(
        request.body
      );
      const result = await authService.verifyWidget(challengeId, accessToken);
      sendVerificationResult(response, result);
    } catch (error) {
      next(error);
    }
  })
);

authRoutes.post(
  "/resend-otp",
  asyncRoute(async (request, response, next) => {
    try {
      const { challengeId } = challengeSchema.parse(request.body);
      const challenge = await authService.resend(challengeId);
      response.json(challenge);
    } catch (error) {
      next(error);
    }
  })
);

authRoutes.post(
  "/cancel-otp",
  asyncRoute(async (request, response, next) => {
    try {
      const { challengeId } = challengeSchema.parse(request.body);
      await authService.cancel(challengeId);
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  })
);

authRoutes.get("/me", authenticate, async (request, response, next) => {
  try {
    const user = await User.findById(request.auth?.userId);
    if (!user || user.status !== "active") {
      throw new AppError(401, "INVALID_SESSION", "This session is no longer active.");
    }
    response.json({ user: toPublicUser(user) });
  } catch (error) {
    next(error);
  }
});

authRoutes.post("/logout", async (request, response, next) => {
  try {
    const token = getSessionToken(request);
    if (token) {
      try {
        const decoded = jwt.verify(token, env.jwtSecret);
        if (typeof decoded !== "string" && typeof decoded.jti === "string") {
          await AuthSession.updateOne(
            { jti: decoded.jti, revokedAt: { $exists: false } },
            { $set: { revokedAt: new Date() } }
          );
        }
      } catch (error) {
        if (!(error instanceof jwt.JsonWebTokenError)) {
          throw error;
        }
      }
    }
    response.clearCookie(sessionCookieName, sessionCookieClearOptions);
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});
