import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { env } from "../config/env.js";
import type { AppRole } from "../config/env.js";
import { AuthChallenge } from "../models/AuthChallenge.js";
import type {
  AuthChallengeDocument,
  ChallengePurpose,
} from "../models/AuthChallenge.js";
import { AuthSession } from "../models/AuthSession.js";
import { User } from "../models/User.js";
import type { UserDocument } from "../models/User.js";
import { Patient } from "../models/Patient.js";
import { Doctor } from "../models/Doctor.js";
import { Department } from "../models/Department.js";
import { Hospital } from "../models/Hospital.js";
import { StaffIdentity } from "../models/StaffIdentity.js";
import { AppError } from "../utils/errors.js";
import { developmentOtpService } from "./developmentOtp.js";
import { msg91WidgetService } from "./msg91Widget.js";
import type { RegisterInput } from "./authValidation.js";

export interface LoginInput {
  email: string;
  mobile: string;
  password: string;
}

export interface ChallengeResponse {
  challengeId: string;
  maskedMobile: string;
  providerRequestId?: string;
  mode: "development" | "msg91-widget";
  expiresAt: number;
  resendAvailableAt: number;
  attemptsRemaining: number;
  message: string;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  mobileMasked: string;
  role: AppRole;
  status: string;
}

export interface VerificationResult {
  registrationComplete: boolean;
  accessToken?: string;
  user?: PublicUser;
}

function normalizeIndianMobile(value: string) {
  const digits = value.replace(/\D/g, "");
  const nationalNumber =
    digits.length === 12 && digits.startsWith("91")
      ? digits.slice(2)
      : digits;

  if (!/^[6-9]\d{9}$/.test(nationalNumber)) {
    throw new AppError(400, "INVALID_MOBILE", "Enter a valid Indian mobile number.");
  }

  return `91${nationalNumber}`;
}

function maskMobile(mobile: string) {
  return `+91 ••••• ${mobile.slice(-4)}`;
}

function toPublicUser(user: UserDocument & { _id: Types.ObjectId }): PublicUser {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    mobileMasked: maskMobile(user.mobile),
    role: user.role,
    status: user.status,
  };
}

function challengeResponse(
  challenge: AuthChallengeDocument & { _id: Types.ObjectId }
): ChallengeResponse {
  return {
    challengeId: challenge._id.toString(),
    maskedMobile: maskMobile(challenge.mobile),
    providerRequestId: challenge.providerRequestId,
    mode: env.devOtpEnabled ? "development" : "msg91-widget",
    expiresAt: challenge.expiresAt.getTime(),
    resendAvailableAt: challenge.resendAfter.getTime(),
    attemptsRemaining: Math.max(0, env.otpMaxAttempts - challenge.attempts),
    message: env.devOtpEnabled
      ? "Development OTP is available in the local backend terminal. No SMS was sent."
      : "MSG91 OTP Widget is ready. Mobile delivery depends on your MSG91 configuration and carrier.",
  };
}

function ensureObjectId(id: string) {
  if (!Types.ObjectId.isValid(id)) {
    throw new AppError(404, "CHALLENGE_NOT_FOUND", "Verification request was not found.");
  }
}

function ensureRegistrationStatus(user: UserDocument) {
  if (user.status === "unverified" || user.status === "inactive") {
    throw new AppError(
      403,
      user.status === "inactive" ? "ACCOUNT_INACTIVE" : "PHONE_VERIFICATION_REQUIRED",
      user.status === "inactive"
        ? "This account is currently inactive."
        : "Complete registration and phone verification before signing in."
    );
  }
}

class AuthService {
  async register(input: RegisterInput): Promise<ChallengeResponse> {
    this.ensureOtpAvailable();
    const email = input.email.trim().toLowerCase();
    const mobile = normalizeIndianMobile(input.mobile);
    const hospital = await Hospital.findOne({ slug: "meridian-care" }).select("_id");
    if (!hospital) {
      throw new AppError(503, "HOSPITAL_NOT_READY", "The hospital registration service is not ready.");
    }

    let employeeId: string | undefined;
    let departmentId: Types.ObjectId | undefined;
    if (input.role === "doctor") {
      employeeId = input.employeeId?.trim();
      if (env.nodeEnv === "production" && !employeeId) {
        throw new AppError(400, "STAFF_ID_REQUIRED", "A verified hospital employee ID is required.");
      }
      const department = await Department.findOne({
        _id: input.departmentId,
        isActive: true,
      }).select("_id");
      if (!department) {
        throw new AppError(400, "DEPARTMENT_UNAVAILABLE", "Select an active hospital department.");
      }
      departmentId = department._id;
      if (env.nodeEnv === "production") {
        const identity = await StaffIdentity.exists({
          email,
          employeeId,
          role: "doctor",
          hospitalId: hospital._id,
          departmentId,
          specialization: input.specialization,
          medicalRegistrationNumber: input.medicalRegistrationNumber,
          isActive: true,
        });
        if (!identity) {
          throw new AppError(403, "STAFF_IDENTITY_REQUIRED", "A verified hospital staff identity is required for production registration.");
        }
      }
    } else if (input.role === "receptionist" && env.nodeEnv === "production") {
      const identity = await StaffIdentity.findOne({
        email,
        role: "receptionist",
        hospitalId: hospital._id,
        isActive: true,
      }).select("employeeId departmentId");
      if (!identity) {
        throw new AppError(403, "STAFF_IDENTITY_REQUIRED", "A verified hospital staff identity is required for production registration.");
      }
      const department = await Department.findOne({
        _id: identity.departmentId,
        isActive: true,
      }).select("_id");
      if (!department) {
        throw new AppError(400, "DEPARTMENT_UNAVAILABLE", "The verified staff department is not active.");
      }
      employeeId = identity.employeeId;
      departmentId = department._id;
    }

    let user = await User.findOne({ email }).select("+passwordHash");
    let createdUser = false;

    if (user) {
      if (
        user.status !== "unverified" ||
        user.role !== input.role ||
        user.mobile !== mobile ||
        user.employeeId !== employeeId ||
        user.medicalRegistrationNumber !== (input.role === "doctor" ? input.medicalRegistrationNumber : undefined) ||
        user.specialization !== (input.role === "doctor" ? input.specialization : undefined) ||
        (user.departmentId?.toString() ?? "") !== (departmentId?.toString() ?? "") ||
        !(await bcrypt.compare(input.password, user.passwordHash))
      ) {
        throw new AppError(409, "ACCOUNT_EXISTS", "An account with these details already exists.");
      }
    } else {
      const passwordHash = await bcrypt.hash(input.password, 12);
      try {
        user = await User.create({
          name: input.name.trim(),
          email,
          mobile,
          passwordHash,
          role: input.role,
          status: "unverified",
          hospitalId: hospital._id,
          ...(employeeId ? { employeeId } : {}),
          ...(input.role === "doctor"
            ? {
                medicalRegistrationNumber: input.medicalRegistrationNumber.trim(),
                specialization: input.specialization.trim(),
              }
            : {}),
          ...(departmentId ? { departmentId } : {}),
        });
        createdUser = true;
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          throw new AppError(
            409,
            "ACCOUNT_EXISTS",
            "An account with these details already exists."
          );
        }
        throw error;
      }
    }

    try {
      return await this.createChallenge(user._id, user.mobile, "registration");
    } catch (error) {
      if (createdUser) {
        await User.deleteOne({ _id: user._id });
      }
      throw error;
    }
  }

  async login(input: LoginInput): Promise<ChallengeResponse> {
    this.ensureOtpAvailable();
    const email = input.email.trim().toLowerCase();
    const mobile = normalizeIndianMobile(input.mobile);
    const user = await User.findOne({ email }).select("+passwordHash");

    if (
      !user ||
      user.mobile !== mobile ||
      !(await bcrypt.compare(input.password, user.passwordHash))
    ) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Email, phone, password or role is incorrect.");
    }

    ensureRegistrationStatus(user);
    return this.createChallenge(user._id, user.mobile, "login");
  }

  async resend(challengeId: string): Promise<ChallengeResponse> {
    ensureObjectId(challengeId);
    const now = new Date();
    const nextResendAt = new Date(
      now.getTime() + env.otpResendCooldownSeconds * 1000
    );
    const challenge = await AuthChallenge.findOneAndUpdate(
      {
        _id: challengeId,
        status: "pending",
        expiresAt: { $gt: now },
        resendAfter: { $lte: now },
        resendCount: { $lt: env.otpMaxResends },
        attempts: { $lt: env.otpMaxAttempts },
      },
      {
        $set: {
          status: "resending",
          resendAfter: nextResendAt,
          attempts: 0,
        },
        $inc: { resendCount: 1 },
      },
      { returnDocument: "after" }
    );

    if (!challenge) {
      return this.throwChallengeStateError(challengeId, now, "resend");
    }

    if (!env.devOtpEnabled) {
      challenge.expiresAt = new Date(now.getTime() + env.otpExpiresSeconds * 1000);
      await challenge.save();
      return challengeResponse(challenge);
    }

    try {
      const issued = developmentOtpService.issue(challenge._id.toString());
      const resumedChallenge = await AuthChallenge.findOneAndUpdate(
        { _id: challenge._id, status: "resending" },
        {
          $set: {
            status: "pending",
            expiresAt: new Date(
              now.getTime() + env.otpExpiresSeconds * 1000
            ),
            attempts: 0,
            devOtpHash: issued.hash,
          },
        },
        { returnDocument: "after" }
      ).select("+devOtpHash");
      if (!resumedChallenge) {
        throw new AppError(
          409,
          "CHALLENGE_NOT_ACTIVE",
          "This verification request is no longer active."
        );
      }
      developmentOtpService.log(
        resumedChallenge._id.toString(),
        resumedChallenge.mobile,
        issued.code
      );
      return challengeResponse(resumedChallenge);
    } catch (error) {
      await AuthChallenge.updateOne(
        { _id: challenge._id, status: "resending" },
        { $set: { status: "pending" } }
      );
      throw error;
    }
  }

  async verify(challengeId: string, code: string): Promise<VerificationResult> {
    if (!env.devOtpEnabled) {
      throw new AppError(
        400,
        "MSG91_TOKEN_REQUIRED",
        "Verify the code with the MSG91 Widget before continuing."
      );
    }
    ensureObjectId(challengeId);
    const now = new Date();
    const challenge = await AuthChallenge.findOneAndUpdate(
      {
        _id: challengeId,
        status: "pending",
        expiresAt: { $gt: now },
        attempts: { $lt: env.otpMaxAttempts },
      },
      { $set: { status: "verifying" } },
      { returnDocument: "after" }
    ).select("+devOtpHash");

    if (!challenge) {
      const completedRegistration = await this.completedRegistration(challengeId);
      if (completedRegistration) return completedRegistration;
      return this.throwChallengeStateError(challengeId, now, "verify");
    }

    let isValid: boolean;
    try {
      isValid = developmentOtpService.verify(
        challenge._id.toString(),
        code,
        challenge.devOtpHash
      );
    } catch (error) {
      await AuthChallenge.updateOne(
        { _id: challenge._id, status: "verifying" },
        { $set: { status: "pending" } }
      );
      throw error;
    }

    if (!isValid) {
      const attempts = challenge.attempts + 1;
      const update = await AuthChallenge.updateOne(
        {
          _id: challenge._id,
          status: "verifying",
          attempts: challenge.attempts,
        },
        {
          $inc: { attempts: 1 },
          $set: {
            status: attempts >= env.otpMaxAttempts ? "failed" : "pending",
          },
        }
      );
      if (update.modifiedCount === 0) {
        throw new AppError(
          409,
          "CHALLENGE_NOT_ACTIVE",
          "This verification request is no longer active."
        );
      }
      if (attempts >= env.otpMaxAttempts) {
        await AuthChallenge.updateOne(
          { _id: challenge._id, status: "failed" },
          { $unset: { devOtpHash: 1 } }
        );
      }
      const attemptsRemaining = Math.max(
        0,
        env.otpMaxAttempts - attempts
      );
      throw new AppError(
        attemptsRemaining === 0 ? 429 : 400,
        attemptsRemaining === 0 ? "OTP_ATTEMPTS_EXHAUSTED" : "OTP_INVALID",
        attemptsRemaining === 0
          ? "Maximum OTP attempts reached. Request another code."
          : "The OTP is incorrect.",
        { attemptsRemaining }
      );
    }

    const claimedChallenge = await AuthChallenge.findOneAndUpdate(
      { _id: challenge._id, status: "verifying" },
      {
        $set: { status: "verified" },
        $unset: { devOtpHash: 1 },
      },
      { returnDocument: "after" }
    );
    if (!claimedChallenge) {
      throw new AppError(409, "CHALLENGE_CANCELLED", "This verification request is no longer active.");
    }

    return this.completeVerification(challenge, now);
  }

  async recordProviderRequest(
    challengeId: string,
    providerRequestId: string
  ): Promise<ChallengeResponse> {
    ensureObjectId(challengeId);
    if (env.devOtpEnabled) {
      throw new AppError(400, "INVALID_OTP_MODE", "Provider request IDs are not used in development OTP mode.");
    }
    const challenge = await AuthChallenge.findOneAndUpdate(
      {
        _id: challengeId,
        status: { $in: ["pending", "resending"] },
        expiresAt: { $gt: new Date() },
      },
      {
        $set: { status: "pending", providerRequestId },
      },
      { returnDocument: "after" }
    );
    if (!challenge) {
      throw new AppError(409, "CHALLENGE_NOT_ACTIVE", "This verification request is no longer active.");
    }
    return challengeResponse(challenge);
  }

  async failProviderRequest(challengeId: string) {
    ensureObjectId(challengeId);
    const challenge = await AuthChallenge.findById(challengeId);
    if (!challenge || !["pending", "resending"].includes(challenge.status)) {
      return;
    }
    if (challenge.status === "resending" && challenge.providerRequestId) {
      challenge.status = "pending";
      await challenge.save();
      return;
    }
    if (!challenge.providerRequestId) {
      challenge.status = "cancelled";
      await challenge.save();
    }
  }

  async recordOtpAttempt(challengeId: string): Promise<number> {
    ensureObjectId(challengeId);
    const challenge = await AuthChallenge.findOneAndUpdate(
      {
        _id: challengeId,
        status: "pending",
        providerRequestId: { $exists: true },
        expiresAt: { $gt: new Date() },
        attempts: { $lt: env.otpMaxAttempts },
      },
      { $inc: { attempts: 1 } },
      { returnDocument: "after" }
    );
    if (!challenge) {
      return this.throwChallengeStateError(challengeId, new Date(), "verify");
    }
    const attemptsRemaining = Math.max(0, env.otpMaxAttempts - challenge.attempts);
    if (attemptsRemaining === 0) {
      await AuthChallenge.updateOne(
        { _id: challenge._id, status: "pending" },
        { $set: { status: "failed" }, $unset: { providerRequestId: 1 } }
      );
    }
    return attemptsRemaining;
  }

  async verifyWidget(
    challengeId: string,
    accessToken: string
  ): Promise<VerificationResult> {
    ensureObjectId(challengeId);
    if (env.devOtpEnabled) {
      throw new AppError(400, "INVALID_OTP_MODE", "MSG91 tokens are not used in development OTP mode.");
    }
    const now = new Date();
    const challenge = await AuthChallenge.findOneAndUpdate(
      {
        _id: challengeId,
        status: "pending",
        providerRequestId: { $exists: true },
        expiresAt: { $gt: now },
        attempts: { $lt: env.otpMaxAttempts },
      },
      { $set: { status: "verifying" } },
      { returnDocument: "after" }
    );
    if (!challenge) {
      const completedRegistration = await this.completedRegistration(challengeId);
      if (completedRegistration) return completedRegistration;
      return this.throwChallengeStateError(challengeId, now, "verify");
    }

    try {
      const verifiedMobile = await msg91WidgetService.verifyAccessToken(accessToken);
      if (normalizeIndianMobile(verifiedMobile) !== challenge.mobile) {
        throw new AppError(
          401,
          "MSG91_MOBILE_MISMATCH",
          "The verified mobile number does not match this account."
        );
      }
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 401) {
        const nextAttempts = challenge.attempts + 1;
        const remaining = Math.max(0, env.otpMaxAttempts - nextAttempts);
        const updated = await AuthChallenge.updateOne(
          {
            _id: challenge._id,
            status: "verifying",
            attempts: challenge.attempts,
          },
          {
            $inc: { attempts: 1 },
            $set: {
              status: remaining === 0 ? "failed" : "pending",
            },
            ...(remaining === 0
              ? { $unset: { providerRequestId: 1 } }
              : {}),
          }
        );
        if (updated.modifiedCount === 0) {
          throw new AppError(409, "CHALLENGE_NOT_ACTIVE", "This verification request is no longer active.");
        }
        throw new AppError(
          remaining === 0 ? 429 : 401,
          remaining === 0 ? "OTP_ATTEMPTS_EXHAUSTED" : "MSG91_ACCESS_TOKEN_INVALID",
          remaining === 0
            ? "Maximum OTP attempts reached. Request another code."
            : error.message,
          { attemptsRemaining: remaining }
        );
      }
      await AuthChallenge.updateOne(
        { _id: challenge._id, status: "verifying" },
        { $set: { status: "pending" } }
      );
      throw error;
    }

    const claimedChallenge = await AuthChallenge.findOneAndUpdate(
      { _id: challenge._id, status: "verifying" },
      {
        $set: { status: "verified" },
        $unset: { providerRequestId: 1, devOtpHash: 1 },
      },
      { returnDocument: "after" }
    );
    if (!claimedChallenge) {
      throw new AppError(409, "CHALLENGE_CANCELLED", "This verification request is no longer active.");
    }
    return this.completeVerification(challenge, now);
  }

  private async completeVerification(
    challenge: AuthChallengeDocument & { _id: Types.ObjectId },
    now: Date
  ): Promise<VerificationResult> {
    const user = await User.findById(challenge.userId);
    if (!user) {
      throw new AppError(404, "ACCOUNT_NOT_FOUND", "The account for this verification request no longer exists.");
    }

    if (challenge.purpose === "registration") {
      user.phoneVerifiedAt = now;
      user.status = "active";
      if (user.role === "patient") user.approvalStatus = "pending";
      let staffIdentity = null;
      if (user.role === "doctor" || user.role === "receptionist") {
        staffIdentity = await this.findStaffIdentity(user);
        user.staffIdentityVerifiedAt = staffIdentity ? now : undefined;
      }
      await user.save();
      await this.ensureRegistrationProfile(
        user,
        user.role === "patient" ||
          env.nodeEnv !== "production" ||
          Boolean(staffIdentity)
      );
      return {
        registrationComplete: true,
        user: toPublicUser(user),
      };
    }

    ensureRegistrationStatus(user);
    if (user.status !== "active") user.status = "active";
    user.phoneVerifiedAt = now;
    let staffIdentity = null;
    if (user.role === "doctor" || user.role === "receptionist") {
      staffIdentity = await this.findStaffIdentity(user);
      user.staffIdentityVerifiedAt = staffIdentity ? now : undefined;
    }
    if (user.isModified()) {
      await user.save();
    }
    await this.ensureRegistrationProfile(
      user,
      user.role === "patient" ||
        env.nodeEnv !== "production" ||
        Boolean(staffIdentity)
    );
    const accessToken = await this.issueSession(user);
    return {
      registrationComplete: false,
      accessToken,
      user: toPublicUser(user),
    };
  }

  private async completedRegistration(
    challengeId: string
  ): Promise<VerificationResult | null> {
    const challenge = await AuthChallenge.findOne({
      _id: challengeId,
      purpose: "registration",
      status: "verified",
    });
    if (!challenge) return null;

    const user = await User.findById(challenge.userId);
    if (
      !user ||
      user.mobile !== challenge.mobile
    ) {
      return null;
    }

    if (user.status !== "active" && user.status !== "inactive") {
      user.status = "active";
      user.phoneVerifiedAt = challenge.updatedAt;
      if (user.role === "patient") user.approvalStatus = "pending";
      if (user.role === "doctor" || user.role === "receptionist") {
        user.staffIdentityVerifiedAt = (await this.findStaffIdentity(user))
          ? challenge.updatedAt
          : undefined;
      }
      await user.save();
    }
    const identity =
      user.role === "doctor" || user.role === "receptionist"
        ? await this.findStaffIdentity(user)
        : null;
    await this.ensureRegistrationProfile(
      user,
      user.role === "patient" ||
        env.nodeEnv !== "production" ||
        Boolean(identity)
    );
    return {
      registrationComplete: true,
      user: toPublicUser(user),
    };
  }

  private async findStaffIdentity(
    user: UserDocument & { _id: Types.ObjectId }
  ) {
    if (
      (user.role !== "doctor" && user.role !== "receptionist") ||
      !user.hospitalId ||
      !user.employeeId ||
      !user.departmentId
    ) {
      return null;
    }
    const role = user.role;
    return StaffIdentity.findOne({
      email: user.email,
      employeeId: user.employeeId,
      role,
      hospitalId: user.hospitalId,
      departmentId: user.departmentId,
      isActive: true,
      ...(role === "doctor"
        ? {
            specialization: user.specialization,
            medicalRegistrationNumber: user.medicalRegistrationNumber,
          }
        : {}),
    }).select("_id");
  }

  private async ensureRegistrationProfile(
    user: UserDocument & { _id: Types.ObjectId },
    activateDoctor = false
  ) {
    if (user.role === "patient") {
      await Patient.updateOne(
        { userId: user._id },
        { $setOnInsert: { userId: user._id } },
        { upsert: true }
      );
      return;
    }

    if (user.role !== "doctor" || !user.departmentId || !user.specialization) {
      return;
    }
    const department = await Department.findOne({
      _id: user.departmentId,
      isActive: true,
    }).select("_id");
    if (!department) {
      throw new AppError(400, "DEPARTMENT_UNAVAILABLE", "The selected department is no longer active.");
    }
    await Doctor.updateOne(
      { userId: user._id },
      {
        ...(activateDoctor ? { $set: { isActive: true } } : {}),
        $setOnInsert: {
          userId: user._id,
          name: user.name,
          departmentId: department._id,
          specialization: user.specialization,
          medicalRegistrationNumber: user.medicalRegistrationNumber,
          employeeId: user.employeeId,
          ...(!activateDoctor ? { isActive: false } : {}),
          isDemo: false,
          availability: [],
        },
      },
      { upsert: true }
    );
  }

  async cancel(challengeId: string) {
    ensureObjectId(challengeId);
    await AuthChallenge.updateOne(
      {
        _id: challengeId,
        status: { $in: ["pending", "verifying", "resending"] },
      },
      {
        $set: { status: "cancelled" },
        $unset: { devOtpHash: 1, providerRequestId: 1 },
      }
    );
  }

  async revokeSession(jti: string) {
    await AuthSession.updateOne(
      { jti, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } }
    );
  }

  private async createChallenge(
    userId: Types.ObjectId,
    mobile: string,
    purpose: ChallengePurpose
  ) {
    await AuthChallenge.updateMany(
      {
        userId,
        purpose,
        status: { $in: ["pending", "verifying", "resending"] },
      },
      {
        $set: { status: "cancelled" },
        $unset: { devOtpHash: 1 },
      }
    );

    const now = new Date();
    const challenge = await AuthChallenge.create({
      userId,
      purpose,
      mobile,
      status: "pending",
      attempts: 0,
      resendCount: 0,
      expiresAt: new Date(now.getTime() + env.otpExpiresSeconds * 1000),
      resendAfter: new Date(
        now.getTime() + env.otpResendCooldownSeconds * 1000
      ),
    });

    try {
      if (env.devOtpEnabled) {
        const issued = developmentOtpService.issue(challenge._id.toString());
        challenge.devOtpHash = issued.hash;
        await challenge.save();
        developmentOtpService.log(
          challenge._id.toString(),
          mobile,
          issued.code
        );
      }
      return challengeResponse(challenge);
    } catch (error) {
      challenge.status = "failed";
      await challenge.save();
      throw error;
    }
  }

  private async throwChallengeStateError(
    challengeId: string,
    now: Date,
    action: "verify" | "resend"
  ): Promise<never> {
    const challenge = await AuthChallenge.findById(challengeId);
    if (!challenge) {
      throw new AppError(404, "CHALLENGE_NOT_FOUND", "Verification request was not found.");
    }
    if (challenge.expiresAt <= now) {
      throw new AppError(410, "OTP_EXPIRED", "This OTP has expired.");
    }
    if (challenge.attempts >= env.otpMaxAttempts || challenge.status === "failed") {
      throw new AppError(429, "OTP_ATTEMPTS_EXHAUSTED", "Maximum OTP attempts reached.");
    }
    if (action === "resend" && challenge.resendCount >= env.otpMaxResends) {
      throw new AppError(429, "OTP_RESENDS_EXHAUSTED", "Maximum OTP resend requests reached.");
    }
    if (action === "resend" && challenge.resendAfter > now) {
      const retryAfterSeconds = Math.ceil(
        (challenge.resendAfter.getTime() - now.getTime()) / 1000
      );
      throw new AppError(
        429,
        "OTP_RESEND_COOLDOWN",
        "Please wait before requesting another OTP.",
        { retryAfterSeconds }
      );
    }
    if (challenge.status !== "pending") {
      throw new AppError(409, "CHALLENGE_NOT_ACTIVE", "This verification request is no longer active.");
    }
    throw new AppError(409, "CHALLENGE_NOT_ACTIVE", "This verification request is no longer active.");
  }

  private async issueSession(user: UserDocument & { _id: Types.ObjectId }) {
    const jti = randomUUID();
    const expiresAt = new Date(Date.now() + env.jwtExpiresInSeconds * 1000);
    const token = jwt.sign(
      { role: user.role, email: user.email },
      env.jwtSecret,
      {
        subject: user._id.toString(),
        jwtid: jti,
        expiresIn: env.jwtExpiresInSeconds,
      }
    );

    await AuthSession.create({
      jti,
      userId: user._id,
      expiresAt,
    });
    return token;
  }

  private ensureOtpAvailable() {
    if (!env.devOtpEnabled) {
      msg91WidgetService.ensureEnabled();
    }
  }
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

export const authService = new AuthService();
export { maskMobile, normalizeIndianMobile, toPublicUser };
