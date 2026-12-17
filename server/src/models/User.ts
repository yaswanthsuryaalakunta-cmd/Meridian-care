import { Schema, model } from "mongoose";
import { Types } from "mongoose";
import type { AppRole } from "../config/env.js";

export type UserStatus = "unverified" | "active" | "pending" | "rejected" | "inactive";
export type ApprovalStatus = "pending" | "approved" | "rejected";

export interface ApprovalHistoryEntry {
  status: ApprovalStatus;
  actorId: Types.ObjectId;
  actorRole: AppRole;
  at: Date;
  reason?: string;
}

export interface UserDocument {
  name: string;
  email: string;
  mobile: string;
  passwordHash: string;
  role: AppRole;
  status: UserStatus;
  hospitalId?: Types.ObjectId;
  approvalStatus?: ApprovalStatus;
  approvedBy?: Types.ObjectId;
  approvedAt?: Date;
  rejectionReason?: string;
  approvalHistory: ApprovalHistoryEntry[];
  employeeId?: string;
  medicalRegistrationNumber?: string;
  specialization?: string;
  departmentId?: Types.ObjectId;
  staffIdentityVerifiedAt?: Date;
  phoneVerifiedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDocument>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    mobile: { type: String, required: true, unique: true },
    passwordHash: { type: String, required: true, select: false },
    role: {
      type: String,
      enum: ["patient", "doctor", "receptionist", "admin"],
      required: true,
    },
    status: {
      type: String,
      enum: ["unverified", "active", "pending", "rejected", "inactive"],
      required: true,
      default: "unverified",
    },
    hospitalId: { type: Schema.Types.ObjectId, ref: "Hospital", index: true },
    approvalStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
    },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User" },
    approvedAt: { type: Date },
    rejectionReason: { type: String, trim: true, maxlength: 300 },
    approvalHistory: {
      type: [
        new Schema<ApprovalHistoryEntry>(
          {
            status: {
              type: String,
              enum: ["pending", "approved", "rejected"],
              required: true,
            },
            actorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
            actorRole: {
              type: String,
              enum: ["patient", "doctor", "receptionist", "admin"],
              required: true,
            },
            at: { type: Date, required: true },
            reason: { type: String, trim: true, maxlength: 300 },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    employeeId: { type: String, trim: true, maxlength: 40 },
    medicalRegistrationNumber: { type: String, trim: true, maxlength: 60 },
    specialization: { type: String, trim: true, maxlength: 100 },
    departmentId: { type: Schema.Types.ObjectId, ref: "Department" },
    staffIdentityVerifiedAt: { type: Date },
    phoneVerifiedAt: { type: Date },
  },
  { timestamps: true }
);

userSchema.index({ role: 1, status: 1 });
userSchema.index(
  { employeeId: 1 },
  { unique: true, partialFilterExpression: { employeeId: { $type: "string" } } }
);
userSchema.index(
  { medicalRegistrationNumber: 1 },
  {
    unique: true,
    partialFilterExpression: {
      medicalRegistrationNumber: { $type: "string" },
    },
  }
);

export const User = model<UserDocument>("User", userSchema);
