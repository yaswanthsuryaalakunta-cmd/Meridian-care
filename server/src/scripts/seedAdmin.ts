import bcrypt from "bcrypt";
import mongoose from "mongoose";
import { connectDatabase } from "../db/connect.js";
import { env } from "../config/env.js";
import { User } from "../models/User.js";
import { Hospital } from "../models/Hospital.js";
import { normalizeIndianMobile } from "../services/authService.js";

async function seedAdmin() {
  const bootstrap = env.bootstrapAdmin;
  if (
    !bootstrap.name ||
    !bootstrap.email ||
    !bootstrap.mobile ||
    bootstrap.password.length < 14 ||
    Buffer.byteLength(bootstrap.password, "utf8") > 72
  ) {
    throw new Error(
      "Set BOOTSTRAP_ADMIN_NAME, EMAIL, MOBILE and a unique 14+ character PASSWORD in server/.env first."
    );
  }

  await connectDatabase();
  const hospital = await Hospital.findOne({ slug: "meridian-care" }).select("_id");
  if (!hospital) throw new Error("Meridian Care hospital scope was not initialized.");
  if (await User.exists({ role: "admin" })) {
    throw new Error("An admin account already exists; bootstrap is one-time only.");
  }
  if (await User.exists({ email: bootstrap.email })) {
    throw new Error("A user already exists for the bootstrap admin email.");
  }

  await User.create({
    name: bootstrap.name.trim(),
    email: bootstrap.email,
    mobile: normalizeIndianMobile(bootstrap.mobile),
    passwordHash: await bcrypt.hash(bootstrap.password, 12),
    role: "admin",
    status: "active",
    hospitalId: hospital._id,
  });
  console.info("Initial admin account created. Remove bootstrap values from server/.env.");
}

void seedAdmin()
  .catch(() => {
    console.error("Could not provision the initial admin. Check setup values and MongoDB connectivity.");
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
