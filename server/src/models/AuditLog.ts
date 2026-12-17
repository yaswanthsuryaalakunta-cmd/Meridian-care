import { Schema, model, Types } from "mongoose";
import type { AppRole } from "../config/env.js";

export interface AuditLogDocument {
  actorId: Types.ObjectId;
  actorRole: AppRole;
  action: string;
  entity: string;
  entityId?: string;
  metadata?: Record<string, string | number | boolean>;
  createdAt: Date;
}

const auditLogSchema = new Schema<AuditLogDocument>(
  {
    actorId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    actorRole: { type: String, enum: ["patient", "doctor", "receptionist", "admin"], required: true },
    action: { type: String, required: true, maxlength: 80 },
    entity: { type: String, required: true, maxlength: 80 },
    entityId: { type: String, maxlength: 80 },
    metadata: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

auditLogSchema.index({ createdAt: -1 });

export const AuditLog = model<AuditLogDocument>("AuditLog", auditLogSchema);
