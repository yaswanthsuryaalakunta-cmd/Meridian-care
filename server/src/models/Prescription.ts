import { Schema, model, Types } from "mongoose";

export interface PrescriptionItem {
  medication: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
}

export interface PrescriptionDocument {
  patientId: Types.ObjectId;
  doctorId: Types.ObjectId;
  appointmentId: Types.ObjectId;
  items: PrescriptionItem[];
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const itemSchema = new Schema<PrescriptionItem>(
  {
    medication: { type: String, required: true, trim: true, maxlength: 120 },
    dosage: { type: String, required: true, trim: true, maxlength: 80 },
    frequency: { type: String, required: true, trim: true, maxlength: 80 },
    duration: { type: String, required: true, trim: true, maxlength: 80 },
    instructions: { type: String, trim: true, maxlength: 300, default: "" },
  },
  { _id: false }
);

const prescriptionSchema = new Schema<PrescriptionDocument>(
  {
    patientId: { type: Schema.Types.ObjectId, ref: "Patient", required: true, index: true },
    doctorId: { type: Schema.Types.ObjectId, ref: "Doctor", required: true, index: true },
    appointmentId: { type: Schema.Types.ObjectId, ref: "Appointment", required: true },
    items: { type: [itemSchema], required: true, validate: [(items: PrescriptionItem[]) => items.length > 0, "Add at least one medication."] },
    notes: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { timestamps: true }
);

export const Prescription = model<PrescriptionDocument>("Prescription", prescriptionSchema);
