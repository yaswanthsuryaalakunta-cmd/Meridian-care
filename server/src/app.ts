import cors from "cors";
import express from "express";
import type { ErrorRequestHandler } from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import mongoose from "mongoose";
import { ZodError } from "zod";
import { env } from "./config/env.js";
import { authRoutes } from "./routes/authRoutes.js";
import { adminRoutes } from "./routes/adminRoutes.js";
import { hospitalRoutes } from "./routes/hospitalRoutes.js";
import { AppError } from "./utils/errors.js";

export const app = express();

app.disable("x-powered-by");
app.use(helmet());
const allowedOrigins = new Set([env.clientUrl]);
if (env.nodeEnv === "development") {
  allowedOrigins.add("http://localhost:5173");
  allowedOrigins.add("http://127.0.0.1:5173");
}
app.use(
  cors({
    origin: (origin, callback) => {
      callback(null, !origin || allowedOrigins.has(origin));
    },
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  })
);
app.use(express.json({ limit: "10kb" }));

app.get("/api/health", (_request, response) => {
  const databaseConnected = mongoose.connection.readyState === 1;
  const status = databaseConnected ? 200 : 503;

  response.status(status).json({
    status: databaseConnected ? "ok" : "degraded",
    database: databaseConnected ? "connected" : "disconnected",
    otp: {
      provider: env.devOtpEnabled ? "development" : "MSG91 OTP Widget",
      configured: env.msg91Ready,
      sendingEnabled: env.msg91SendEnabled,
      developmentEnabled: env.devOtpEnabled,
      widgetEnabled: env.msg91Ready && env.msg91SendEnabled && !env.devOtpEnabled,
    },
  });
});

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  skip: (request) =>
    ["/api/auth/me", "/api/auth/logout", "/api/auth/widget-config"].includes(
      request.originalUrl.split("?")[0]
    ),
  message: {
    error: {
      code: "RATE_LIMITED",
      message: "Too many authentication requests. Please try again later.",
    },
  },
});

if (env.nodeEnv === "production") {
  app.use("/api/auth", authRateLimit, authRoutes);
} else {
  app.use("/api/auth", authRoutes);
}
app.use("/api/admin", adminRoutes);
app.use("/api", hospitalRoutes);

app.use((_request, _response, next) => {
  next(new AppError(404, "NOT_FOUND", "The requested API endpoint was not found."));
});

const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof AppError) {
    response.status(error.statusCode).json({
      error: {
        code: error.code,
        message: error.message,
        ...error.details,
      },
    });
    return;
  }

  if (error instanceof SyntaxError && "body" in error) {
    response.status(400).json({
      error: { code: "INVALID_JSON", message: "Request body must be valid JSON." },
    });
    return;
  }

  if (error instanceof mongoose.Error.ValidationError) {
    response.status(400).json({
      error: { code: "VALIDATION_FAILED", message: "One or more fields are invalid." },
    });
    return;
  }

  if (error instanceof ZodError) {
    response.status(400).json({
      error: { code: "VALIDATION_FAILED", message: "One or more fields are invalid." },
    });
    return;
  }

  response.status(500).json({
    error: { code: "INTERNAL_ERROR", message: "An unexpected server error occurred." },
  });
};

app.use(errorHandler);
