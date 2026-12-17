import { Schema, model, Types } from "mongoose";

export type ChallengePurpose = "login" | "registration";
export type ChallengeStatus =
  | "pending"
  | "verifying"
  | "resending"
  | "verified"
  | "failed"
  | "cancelled";

export interface AuthChallengeDocument {
  userId: Types.ObjectId;
  purpose: ChallengePurpose;
  mobile: string;
  providerRequestId?: string;
  devOtpHash?: string;
  status: ChallengeStatus;
  attempts: number;
  resendCount: number;
  expiresAt: Date;
  resendAfter: Date;
  createdAt: Date;
  updatedAt: Date;
}

const challengeSchema = new Schema<AuthChallengeDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    purpose: {
      type: String,
      enum: ["login", "registration"],
      required: true,
    },
    mobile: { type: String, required: true },
    providerRequestId: { type: String },
    devOtpHash: { type: String, select: false },
    status: {
      type: String,
      enum: ["pending", "verifying", "resending", "verified", "failed", "cancelled"],
      required: true,
      default: "pending",
    },
    attempts: { type: Number, required: true, default: 0 },
    resendCount: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
    resendAfter: { type: Date, required: true },
  },
  { timestamps: true }
);

challengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AuthChallenge = model<AuthChallengeDocument>(
  "AuthChallenge",
  challengeSchema
);
