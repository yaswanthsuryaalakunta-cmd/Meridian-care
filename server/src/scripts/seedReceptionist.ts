import bcrypt from "bcrypt";
import { connectDatabase } from "../db/connect.js";
import { env } from "../config/env.js";
import { User } from "../models/User.js";
import { Hospital } from "../models/Hospital.js";
import { normalizeIndianMobile } from "../services/authService.js";

async function seedReceptionist() {
  const bootstrap = env.bootstrapReceptionist;
  if (
    !bootstrap.name ||
    !bootstrap.email ||
    !bootstrap.mobile ||
    bootstrap.password.length < 12 ||
    Buffer.byteLength(bootstrap.password, "utf8") > 72
  ) {
    throw new Error(
      "Set BOOTSTRAP_RECEPTIONIST_NAME, EMAIL, MOBILE, and a 12+ character PASSWORD in server/.env first."
    );
  }

  await connectDatabase();
  const hospital = await Hospital.findOne({ slug: "meridian-care" }).select("_id");
  if (!hospital) throw new Error("Meridian Care hospital scope was not initialized.");
  const existing = await User.findOne({ email: bootstrap.email });
  if (existing) {
    throw new Error("A user already exists for the bootstrap receptionist email.");
  }

  await User.create({
    name: bootstrap.name.trim(),
    email: bootstrap.email,
    mobile: normalizeIndianMobile(bootstrap.mobile),
    passwordHash: await bcrypt.hash(bootstrap.password, 12),
    role: "receptionist",
    status: "active",
    hospitalId: hospital._id,
    phoneVerifiedAt: new Date(),
  });
  console.info("Initial receptionist account created. Remove bootstrap values from server/.env.");
}

void seedReceptionist()
  .catch(() => {
    console.error("Could not provision the initial receptionist. Check the setup values and MongoDB connection.");
    process.exitCode = 1;
  })
  .finally(async () => {
    const mongoose = await import("mongoose");
    await mongoose.default.disconnect();
  });
