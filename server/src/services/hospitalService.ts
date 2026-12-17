import { randomUUID } from "node:crypto";
import type { Request } from "express";
import { Types } from "mongoose";
import { Appointment } from "../models/Appointment.js";
import { AuditLog } from "../models/AuditLog.js";
import { Doctor } from "../models/Doctor.js";
import { Notification } from "../models/Notification.js";
import { Patient } from "../models/Patient.js";
import { QueueCounter } from "../models/QueueCounter.js";
import { User } from "../models/User.js";
import type { AppRole } from "../config/env.js";
import { AppError } from "../utils/errors.js";

export function getActor(request: Request) {
  if (!request.auth) {
    throw new AppError(401, "AUTH_REQUIRED", "Sign in is required.");
  }
  if (!request.auth.hospitalId) {
    throw new AppError(403, "HOSPITAL_SCOPE_REQUIRED", "This account is not assigned to a hospital.");
  }
  return {
    userId: new Types.ObjectId(request.auth.userId),
    role: request.auth.role,
    hospitalId: new Types.ObjectId(request.auth.hospitalId),
  };
}

export async function patientForUser(userId: Types.ObjectId) {
  const patient = await Patient.findOne({ userId });
  if (!patient) {
    throw new AppError(404, "PATIENT_PROFILE_NOT_FOUND", "The patient profile was not found.");
  }
  return patient;
}

export async function doctorForUser(userId: Types.ObjectId) {
  const doctor = await Doctor.findOne({ userId, isActive: true });
  if (!doctor) {
    throw new AppError(404, "DOCTOR_PROFILE_NOT_FOUND", "The doctor profile was not found.");
  }
  return doctor;
}

export async function appointmentSlot(
  doctorId: Types.ObjectId,
  date: string,
  time: string
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
    throw new AppError(400, "INVALID_APPOINTMENT_TIME", "Select a valid appointment date and time.");
  }

  const doctor = await Doctor.findOne({ _id: doctorId, isActive: true });
  if (!doctor) {
    throw new AppError(404, "DOCTOR_NOT_FOUND", "The selected doctor is unavailable.");
  }

  const day = new Date(`${date}T12:00:00Z`);
  if (
    Number.isNaN(day.getTime()) ||
    day.toISOString().slice(0, 10) !== date
  ) {
    throw new AppError(400, "INVALID_APPOINTMENT_DATE", "Select a valid appointment date.");
  }
  const weekday = day.getUTCDay();
  const minutes = timeToMinutes(time);
  const window = doctor.availability.find(
    (item) =>
      item.weekday === weekday &&
      minutes >= timeToMinutes(item.startTime) &&
      minutes < timeToMinutes(item.endTime) &&
      (minutes - timeToMinutes(item.startTime)) % item.slotMinutes === 0 &&
      minutes + item.slotMinutes <= timeToMinutes(item.endTime)
  );
  if (!window) {
    throw new AppError(409, "SLOT_UNAVAILABLE", "The selected time is outside this doctor's availability.");
  }

  const startsAt = new Date(`${date}T${time}:00+05:30`);
  if (startsAt <= new Date()) {
    throw new AppError(400, "APPOINTMENT_IN_PAST", "Choose a future appointment time.");
  }

  const endsAt = new Date(startsAt.getTime() + window.slotMinutes * 60_000);
  return {
    doctor,
    startsAt,
    endsAt,
    slotKeys: slotReservationKeys(startsAt, endsAt),
  };
}

export function slotReservationKeys(startsAt: Date, endsAt: Date) {
  const quantumMs = 5 * 60_000;
  const durationMs = endsAt.getTime() - startsAt.getTime();
  if (
    startsAt.getTime() % quantumMs !== 0 ||
    durationMs <= 0 ||
    durationMs % quantumMs !== 0
  ) {
    throw new AppError(400, "INVALID_APPOINTMENT_TIME", "Appointment times must align to five-minute intervals.");
  }

  const keys: string[] = [];
  for (let timestamp = startsAt.getTime(); timestamp < endsAt.getTime(); timestamp += quantumMs) {
    keys.push(new Date(timestamp).toISOString());
  }
  return keys;
}

function timeToMinutes(value: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : -1;
}

export async function availableSlots(doctorId: Types.ObjectId, date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new AppError(400, "INVALID_APPOINTMENT_DATE", "Select a valid appointment date.");
  }
  const day = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) {
    throw new AppError(400, "INVALID_APPOINTMENT_DATE", "Select a valid appointment date.");
  }

  const doctor = await Doctor.findOne({ _id: doctorId, isActive: true }).lean();
  if (!doctor) {
    throw new AppError(404, "DOCTOR_NOT_FOUND", "The selected doctor is unavailable.");
  }

  const reservations = await Appointment.find({
    doctorId,
    slotReserved: true,
    startsAt: {
      $gte: new Date(`${date}T00:00:00+05:30`),
      $lt: new Date(
        new Date(`${date}T00:00:00+05:30`).getTime() + 24 * 60 * 60 * 1000
      ),
    },
  })
    .select("startsAt")
    .lean();
  const booked = new Set(reservations.map(({ startsAt }) => startsAt.toISOString()));
  const weekday = day.getUTCDay();
  const now = new Date();
  const slots = doctor.availability
    .filter((window) => window.weekday === weekday)
    .flatMap((window) => {
      const result: Array<{ time: string; available: boolean }> = [];
      const start = timeToMinutes(window.startTime);
      const end = timeToMinutes(window.endTime);
      for (let minutes = start; minutes + window.slotMinutes <= end; minutes += window.slotMinutes) {
        const time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
        const startsAt = new Date(`${date}T${time}:00+05:30`);
        result.push({
          time,
          available: startsAt > now && !booked.has(startsAt.toISOString()),
        });
      }
      return result;
    })
    .sort((left, right) => left.time.localeCompare(right.time));
  return slots;
}

export async function writeAudit(
  actorId: Types.ObjectId,
  actorRole: AppRole,
  action: string,
  entity: string,
  entityId?: string,
  metadata?: Record<string, string | number | boolean>
) {
  await AuditLog.create({ actorId, actorRole, action, entity, entityId, metadata });
}

export async function notifyUser(
  userId: Types.ObjectId,
  category: "appointment" | "billing" | "system",
  title: string,
  body: string
) {
  await Notification.create({ userId, category, title, body });
}

export function indianDayBounds(date = new Date()) {
  const dateString = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  const start = new Date(`${dateString}T00:00:00+05:30`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

export async function nextQueueToken(date: string) {
  const counter = await QueueCounter.findOneAndUpdate(
    { _id: date },
    { $inc: { value: 1 } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  );
  return counter.value;
}

export function newInvoiceNumber() {
  return `MC-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

export function isDuplicateKeyError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

export async function userMobileMask(userId: Types.ObjectId) {
  const user = await User.findById(userId).select("name mobile").lean();
  return user
    ? {
        name: user.name,
        mobileMasked: `+91 ••••• ${user.mobile.slice(-4)}`,
      }
    : null;
}
