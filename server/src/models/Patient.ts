import { Schema, model, Types } from "mongoose";

export interface PatientDocument {
  userId: Types.ObjectId;
  assignedDoctorIds: Types.ObjectId[];
  dateOfBirth?: Date;
  sex?: "female" | "male" | "other" | "prefer-not-to-say";
  bloodGroup?: string;
  address?: string;
  emergencyContact?: string;
  createdAt: Date;
  updatedAt: Date;
}

const patientSchema = new Schema<PatientDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    assignedDoctorIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "Doctor" }],
      default: [],
      index: true,
    },
    dateOfBirth: { type: Date },
    sex: {
      type: String,
      enum: ["female", "male", "other", "prefer-not-to-say"],
    },
    bloodGroup: { type: String, maxlength: 4 },
    address: { type: String, maxlength: 500 },
    emergencyContact: { type: String, maxlength: 40 },
  },
  { timestamps: true }
);

export const Patient = model<PatientDocument>("Patient", patientSchema);
