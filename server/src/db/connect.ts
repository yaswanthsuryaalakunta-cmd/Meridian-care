import { setServers } from "node:dns";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { Department } from "../models/Department.js";
import { Hospital } from "../models/Hospital.js";
import { User } from "../models/User.js";

const departments = [
  "General Medicine",
  "Cardiology",
  "Neurology",
  "Orthopedics",
  "Pediatrics",
  "Dermatology",
  "Gynecology",
  "ENT",
  "Ophthalmology",
  "Dentistry",
];

export async function connectDatabase() {
  if (env.mongoDnsServers.length > 0) {
    setServers(env.mongoDnsServers);
  }

  await mongoose.connect(env.mongoUri, {
    serverSelectionTimeoutMS: 10000,
  });
  const hospital = await Hospital.findOneAndUpdate(
    { slug: "meridian-care" },
    { $setOnInsert: { name: "Meridian Care", slug: "meridian-care" } },
    { upsert: true, returnDocument: "after" }
  );
  await User.updateMany(
    { hospitalId: { $exists: false } },
    { $set: { hospitalId: hospital._id } }
  );
  await Department.bulkWrite(
    departments.map((name) => ({
      updateOne: {
        filter: { name },
        update: { $setOnInsert: { name, description: "", isActive: true } },
        upsert: true,
      },
    }))
  );
}
