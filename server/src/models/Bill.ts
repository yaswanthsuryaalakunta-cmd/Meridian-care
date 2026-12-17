import { Schema, model, Types } from "mongoose";

export interface BillDocument {
  patientId: Types.ObjectId;
  appointmentId?: Types.ObjectId;
  invoiceNumber: string;
  description: string;
  amount: number;
  paidAmount: number;
  status: "unpaid" | "partial" | "paid";
  paymentMethod?: "cash" | "card" | "upi" | "insurance" | "other";
  paidAt?: Date;
  recordedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const billSchema = new Schema<BillDocument>(
  {
    patientId: { type: Schema.Types.ObjectId, ref: "Patient", required: true, index: true },
    appointmentId: { type: Schema.Types.ObjectId, ref: "Appointment" },
    invoiceNumber: { type: String, required: true, unique: true },
    description: { type: String, required: true, trim: true, maxlength: 240 },
    amount: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, required: true, min: 0, default: 0 },
    status: { type: String, enum: ["unpaid", "partial", "paid"], default: "unpaid", index: true },
    paymentMethod: { type: String, enum: ["cash", "card", "upi", "insurance", "other"] },
    paidAt: { type: Date },
    recordedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

billSchema.index({ patientId: 1, createdAt: -1 });

export const Bill = model<BillDocument>("Bill", billSchema);
