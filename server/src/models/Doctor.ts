import { Schema, model, Types } from "mongoose";

export interface AvailabilityWindow {
  weekday: number;
  startTime: string;
  endTime: string;
  slotMinutes: number;
}

export interface DoctorDocument {
  userId?: Types.ObjectId;
  name: string;
  departmentId: Types.ObjectId;
  specialization: string;
  medicalRegistrationNumber?: string;
  employeeId?: string;
  credentials: string;
  bio: string;
  consultationFee: number;
  availability: AvailabilityWindow[];
  isActive: boolean;
  isDemo: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const availabilitySchema = new Schema<AvailabilityWindow>(
  {
    weekday: { type: Number, required: true, min: 0, max: 6 },
    startTime: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
    endTime: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
    slotMinutes: { type: Number, required: true, min: 10, max: 120 },
  },
  { _id: false }
);

const doctorSchema = new Schema<DoctorDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", unique: true, sparse: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    departmentId: {
      type: Schema.Types.ObjectId,
      ref: "Department",
      required: true,
      index: true,
    },
    specialization: { type: String, required: true, trim: true, maxlength: 100 },
    medicalRegistrationNumber: { type: String, trim: true, maxlength: 60 },
    employeeId: { type: String, trim: true, maxlength: 40 },
    credentials: { type: String, trim: true, maxlength: 120, default: "" },
    bio: { type: String, trim: true, maxlength: 1000, default: "" },
    consultationFee: { type: Number, required: true, min: 0, default: 0 },
    availability: { type: [availabilitySchema], default: [] },
    isActive: { type: Boolean, default: true, index: true },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

doctorSchema.index({ departmentId: 1, isActive: 1 });

export const Doctor = model<DoctorDocument>("Doctor", doctorSchema);
