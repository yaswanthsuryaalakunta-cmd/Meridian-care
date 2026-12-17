import { Schema, model, Types } from "mongoose";

export interface MedicalRecordDocument {
  patientId: Types.ObjectId;
  doctorId?: Types.ObjectId;
  appointmentId?: Types.ObjectId;
  title: string;
  category: "lab" | "imaging" | "visit" | "document" | "other";
  description: string;
  recordedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const medicalRecordSchema = new Schema<MedicalRecordDocument>(
  {
    patientId: { type: Schema.Types.ObjectId, ref: "Patient", required: true, index: true },
    doctorId: { type: Schema.Types.ObjectId, ref: "Doctor" },
    appointmentId: { type: Schema.Types.ObjectId, ref: "Appointment" },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: String, enum: ["lab", "imaging", "visit", "document", "other"], default: "other" },
    description: { type: String, trim: true, maxlength: 2000, default: "" },
    recordedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true }
);

export const MedicalRecord = model<MedicalRecordDocument>("MedicalRecord", medicalRecordSchema);
