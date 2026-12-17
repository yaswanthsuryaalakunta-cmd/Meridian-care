import mongoose from "mongoose";
import { env } from "../config/env.js";
import { connectDatabase } from "../db/connect.js";
import { Department } from "../models/Department.js";
import { Doctor } from "../models/Doctor.js";

const departments = [
  ["General Medicine", "Primary care and general health consultations."],
  ["Cardiology", "Heart and cardiovascular care."],
  ["Neurology", "Brain, spine and nervous system care."],
  ["Orthopedics", "Bone, joint and musculoskeletal care."],
  ["Pediatrics", "Healthcare for infants, children and adolescents."],
  ["Dermatology", "Skin, hair and nail care."],
  ["Gynecology", "Women's reproductive and wellness care."],
  ["ENT", "Ear, nose and throat care."],
  ["Ophthalmology", "Eye health and vision care."],
  ["Dentistry", "Oral health and dental care."],
];

const demos = [
  ["Dr. Asha Menon - DEMO", "General Medicine", "Internal Medicine", 700],
  ["Dr. Kabir Shah - DEMO", "Cardiology", "Cardiology", 1100],
  ["Dr. Mira Nair - DEMO", "Neurology", "Neurology", 1200],
  ["Dr. Rohan Das - DEMO", "Orthopedics", "Orthopedics", 1000],
  ["Dr. Leela Iyer - DEMO", "Pediatrics", "Pediatrics", 800],
  ["Dr. Zoya Khan - DEMO", "Dermatology", "Dermatology", 900],
  ["Dr. Neha Rao - DEMO", "Gynecology", "Obstetrics and Gynecology", 1000],
  ["Dr. Arjun Bose - DEMO", "ENT", "Otorhinolaryngology", 850],
  ["Dr. Tara Joshi - DEMO", "Ophthalmology", "Ophthalmology", 900],
  ["Dr. Dev Patel - DEMO", "Dentistry", "Dental Surgery", 750],
] as const;

async function seedDemoData() {
  if (env.nodeEnv !== "development") {
    throw new Error("Demo data can only be seeded when NODE_ENV=development.");
  }

  await connectDatabase();
  const departmentIds = new Map<string, mongoose.Types.ObjectId>();
  for (const [name, description] of departments) {
    const department = await Department.findOneAndUpdate(
      { name },
      { $setOnInsert: { name, description, isActive: true } },
      { upsert: true, returnDocument: "after" }
    );
    departmentIds.set(name, department._id);
  }

  for (const [name, departmentName, specialization, consultationFee] of demos) {
    await Doctor.updateOne(
      { name, isDemo: true },
      {
        $setOnInsert: {
          name,
          departmentId: departmentIds.get(departmentName),
          specialization,
          credentials: "Fictional development profile",
          bio: "Clearly labelled sample profile. Not a real clinician.",
          consultationFee,
          availability: [
            { weekday: 1, startTime: "09:00", endTime: "13:00", slotMinutes: 30 },
            { weekday: 2, startTime: "09:00", endTime: "13:00", slotMinutes: 30 },
            { weekday: 3, startTime: "09:00", endTime: "13:00", slotMinutes: 30 },
            { weekday: 4, startTime: "09:00", endTime: "13:00", slotMinutes: 30 },
            { weekday: 5, startTime: "09:00", endTime: "13:00", slotMinutes: 30 },
          ],
          isActive: true,
          isDemo: true,
        },
      },
      { upsert: true }
    );
  }

  console.info("Development departments and clearly labelled demo doctors are ready.");
}

void seedDemoData()
  .catch(() => {
    console.error("Could not seed development data. Check NODE_ENV and MongoDB connectivity.");
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
