import { Schema, model, Types } from "mongoose";

export interface AuthSessionDocument {
  jti: string;
  userId: Types.ObjectId;
  expiresAt: Date;
  revokedAt?: Date;
  createdAt: Date;
}

const sessionSchema = new Schema<AuthSessionDocument>(
  {
    jti: { type: String, required: true, unique: true },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AuthSession = model<AuthSessionDocument>(
  "AuthSession",
  sessionSchema
);
