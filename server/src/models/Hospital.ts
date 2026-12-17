import { Schema, model } from "mongoose";

export interface HospitalDocument {
  name: string;
  slug: string;
  createdAt: Date;
  updatedAt: Date;
}

const hospitalSchema = new Schema<HospitalDocument>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, trim: true },
  },
  { timestamps: true }
);

export const Hospital = model<HospitalDocument>("Hospital", hospitalSchema);
