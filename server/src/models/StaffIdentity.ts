import { Schema, model, Types } from "mongoose";

export interface StaffIdentityDocument {
  email: string;
  employeeId: string;
  role: "doctor" | "receptionist";
  hospitalId: Types.ObjectId;
  departmentId: Types.ObjectId;
  specialization?: string;
  medicalRegistrationNumber?: string;
  isActive: boolean;
  verifiedBy: Types.ObjectId;
  verifiedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const staffIdentitySchema = new Schema<StaffIdentityDocument>(
  {
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    employeeId: { type: String, required: true, trim: true, maxlength: 40 },
    role: { type: String, enum: ["doctor", "receptionist"], required: true },
    hospitalId: { type: Schema.Types.ObjectId, ref: "Hospital", required: true, index: true },
    departmentId: { type: Schema.Types.ObjectId, ref: "Department", required: true },
    specialization: { type: String, trim: true, maxlength: 100 },
    medicalRegistrationNumber: { type: String, trim: true, maxlength: 60 },
    isActive: { type: Boolean, default: true, required: true },
    verifiedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    verifiedAt: { type: Date, required: true },
  },
  { timestamps: true }
);

staffIdentitySchema.index({ hospitalId: 1, employeeId: 1 }, { unique: true });
staffIdentitySchema.index({ hospitalId: 1, email: 1 }, { unique: true });

export const StaffIdentity = model<StaffIdentityDocument>(
  "StaffIdentity",
  staffIdentitySchema
);
