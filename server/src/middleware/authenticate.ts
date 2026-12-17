import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import type { AppRole } from "../config/env.js";
import { AuthSession } from "../models/AuthSession.js";
import { User } from "../models/User.js";
import { StaffIdentity } from "../models/StaffIdentity.js";
import { AppError } from "../utils/errors.js";
import { sessionCookieName } from "../config/sessionCookie.js";

const roles: AppRole[] = ["patient", "doctor", "receptionist", "admin"];

export function getSessionToken(request: Parameters<RequestHandler>[0]): string {
  const authorization = request.header("authorization");
  if (authorization?.startsWith("Bearer ")) {
    return authorization.slice(7);
  }

  const cookie = request.header("cookie");
  const prefix = `${sessionCookieName}=`;
  const value = cookie
    ?.split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(prefix))
    ?.slice(prefix.length);
  if (!value) return "";
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}

export const authenticate: RequestHandler = async (request, _response, next) => {
  try {
    const token = getSessionToken(request);
    if (!token) {
      throw new AppError(401, "AUTH_REQUIRED", "Sign in is required.");
    }

    const decoded = jwt.verify(token, env.jwtSecret);
    if (
      typeof decoded === "string" ||
      typeof decoded.sub !== "string" ||
      typeof decoded.jti !== "string" ||
      typeof decoded.role !== "string" ||
      !roles.includes(decoded.role as AppRole)
    ) {
      throw new AppError(401, "INVALID_SESSION", "This session is not valid.");
    }

    const [session, user] = await Promise.all([
      AuthSession.findOne({
        jti: decoded.jti,
        userId: decoded.sub,
        revokedAt: { $exists: false },
        expiresAt: { $gt: new Date() },
      }),
      User.findById(decoded.sub).select("_id role status hospitalId phoneVerifiedAt staffIdentityVerifiedAt email employeeId departmentId specialization medicalRegistrationNumber"),
    ]);

    if (
      !session ||
      !user ||
      user.status !== "active" ||
      user.role !== decoded.role
    ) {
      throw new AppError(401, "INVALID_SESSION", "This session is no longer active.");
    }

    const staffIdentityVerified =
      (user.role === "doctor" || user.role === "receptionist") &&
      Boolean(user.staffIdentityVerifiedAt) &&
      Boolean(user.hospitalId) &&
      Boolean(
        await StaffIdentity.exists({
          email: user.email,
          employeeId: user.employeeId,
          role: user.role,
          hospitalId: user.hospitalId,
          departmentId: user.departmentId,
          isActive: true,
          ...(user.role === "doctor"
            ? {
                specialization: user.specialization,
                medicalRegistrationNumber: user.medicalRegistrationNumber,
              }
            : {}),
        })
      );

    request.auth = {
      userId: user._id.toString(),
      role: user.role,
      sessionId: decoded.jti,
      hospitalId: user.hospitalId?.toString() ?? "",
      phoneVerified: Boolean(user.phoneVerifiedAt),
      staffIdentityVerified,
    };
    next();
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError) {
      next(new AppError(401, "INVALID_SESSION", "This session is no longer valid."));
      return;
    }
    next(error);
  }
};

export const requireProductionStaffIdentity: RequestHandler = (request, _response, next) => {
  if (!request.auth) {
    next(new AppError(401, "AUTH_REQUIRED", "Sign in is required."));
    return;
  }
  if (
    ["doctor", "receptionist"].includes(request.auth.role) &&
    (!request.auth.hospitalId ||
      !request.auth.phoneVerified ||
      (env.nodeEnv === "production" && !request.auth.staffIdentityVerified))
  ) {
    next(new AppError(
      403,
      "STAFF_IDENTITY_VERIFICATION_REQUIRED",
      env.nodeEnv === "production"
        ? "Independent staff identity verification is required before accessing hospital information."
        : "Mobile verification and hospital scope are required for staff access."
    ));
    return;
  }
  next();
};

/*
 * Staff may log in after mobile OTP in all environments. Production hospital
 * data access is separately gated by an active, independently maintained HR record.
 */
export function requireVerifiedStaff(...allowedRoles: AppRole[]): RequestHandler {
  return (request, _response, next) => {
    if (!request.auth) {
      next(new AppError(401, "AUTH_REQUIRED", "Sign in is required."));
      return;
    }
    if (
      !allowedRoles.includes(request.auth.role) ||
      !["doctor", "receptionist"].includes(request.auth.role) ||
      !request.auth.phoneVerified ||
      (env.nodeEnv === "production" && !request.auth.staffIdentityVerified) ||
      !request.auth.hospitalId
    ) {
      next(new AppError(403, "STAFF_IDENTITY_VERIFICATION_REQUIRED", "Independent staff identity verification is required for this hospital data."));
      return;
    }
    next();
  };
}

export function requireRole(...allowedRoles: AppRole[]): RequestHandler {
  return (request, _response, next) => {
    if (!request.auth) {
      next(new AppError(401, "AUTH_REQUIRED", "Sign in is required."));
      return;
    }
    if (!allowedRoles.includes(request.auth.role)) {
      next(new AppError(403, "ROLE_FORBIDDEN", "You do not have permission to access this resource."));
      return;
    }
    next();
  };
}
