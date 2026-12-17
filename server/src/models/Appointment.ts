import { Schema, model, Types } from "mongoose";

export type AppointmentStatus =
  | "pending"
  | "confirmed"
  | "accepted"
  | "checked_in"
  | "in_consultation"
  | "completed"
  | "cancelled"
  | "rejected"
  | "rescheduled";

export interface AppointmentDocument {
  patientId: Types.ObjectId;
  doctorId: Types.ObjectId;
  departmentId: Types.ObjectId;
  startsAt: Date;
  endsAt: Date;
  slotKeys: string[];
  reason: string;
  status: AppointmentStatus;
  slotReserved: boolean;
  tokenNumber?: number;
  queueDay?: string;
  createdBy: Types.ObjectId;
  cancellationReason?: string;
  rejectionReason?: string;
  reviewedBy?: Types.ObjectId;
  reviewedRole?: "doctor" | "receptionist" | "admin";
  reviewedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const appointmentSchema = new Schema<AppointmentDocument>(
  {
    patientId: { type: Schema.Types.ObjectId, ref: "Patient", required: true, index: true },
    doctorId: { type: Schema.Types.ObjectId, ref: "Doctor", required: true },
    departmentId: { type: Schema.Types.ObjectId, ref: "Department", required: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    slotKeys: { type: [String], required: true },
    reason: { type: String, trim: true, maxlength: 500, default: "" },
    status: {
      type: String,
      enum: ["pending", "confirmed", "accepted", "checked_in", "in_consultation", "completed", "cancelled", "rejected", "rescheduled"],
      default: "confirmed",
      index: true,
    },
    slotReserved: { type: Boolean, default: true },
    tokenNumber: { type: Number, min: 1 },
    queueDay: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    cancellationReason: { type: String, trim: true, maxlength: 300 },
    rejectionReason: { type: String, trim: true, maxlength: 300 },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reviewedRole: { type: String, enum: ["doctor", "receptionist", "admin"] },
    reviewedAt: { type: Date },
  },
  { timestamps: true }
);

appointmentSchema.index(
  { doctorId: 1, slotKeys: 1 },
  { unique: true, partialFilterExpression: { slotReserved: true } }
);
appointmentSchema.index({ patientId: 1, startsAt: -1 });
appointmentSchema.index({ doctorId: 1, startsAt: 1, status: 1 });
appointmentSchema.index(
  { queueDay: 1, tokenNumber: 1 },
  { unique: true, partialFilterExpression: { tokenNumber: { $exists: true } } }
);

export const Appointment = model<AppointmentDocument>("Appointment", appointmentSchema);
