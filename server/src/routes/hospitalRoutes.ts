import { Router } from "express";
import type { Request, RequestHandler, Response } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { env } from "../config/env.js";
import {
  authenticate,
  requireVerifiedStaff,
  requireProductionStaffIdentity,
  requireRole,
} from "../middleware/authenticate.js";
import { Appointment } from "../models/Appointment.js";
import { Bill } from "../models/Bill.js";
import { Department } from "../models/Department.js";
import { Doctor } from "../models/Doctor.js";
import { MedicalRecord } from "../models/MedicalRecord.js";
import { Notification } from "../models/Notification.js";
import { Patient } from "../models/Patient.js";
import { Prescription } from "../models/Prescription.js";
import { StaffIdentity } from "../models/StaffIdentity.js";
import { User } from "../models/User.js";
import {
  appointmentSlot,
  availableSlots,
  doctorForUser,
  getActor,
  indianDayBounds,
  isDuplicateKeyError,
  nextQueueToken,
  newInvoiceNumber,
  notifyUser,
  patientForUser,
  writeAudit,
} from "../services/hospitalService.js";
import { AppError } from "../utils/errors.js";

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i);
const router = Router();

const asyncRoute = (
  handler: (request: Request, response: Response) => Promise<void>
): RequestHandler => (request, response, next) => {
  void handler(request, response).catch(next);
};

function objectId(value: string, label: string) {
  if (!Types.ObjectId.isValid(value)) {
    throw new AppError(400, "INVALID_ID", `The ${label} identifier is invalid.`);
  }
  return new Types.ObjectId(value);
}

function routeParam(value: string | string[] | undefined, label: string) {
  if (typeof value !== "string") {
    throw new AppError(400, "INVALID_ID", `The ${label} identifier is invalid.`);
  }
  return value;
}

function duplicateAsConflict(error: unknown, message: string): never {
  if (isDuplicateKeyError(error)) {
    throw new AppError(409, "SLOT_ALREADY_BOOKED", message);
  }
  throw error;
}

async function hospitalPatientIds(hospitalId: string | Types.ObjectId) {
  const users = await User.find({ hospitalId, role: "patient" }).select("_id").lean();
  const patients = await Patient.find({
    userId: { $in: users.map((user) => user._id) },
  }).select("_id").lean();
  return patients.map((patient) => patient._id);
}

function staffIdentityKey(identity: {
  email: string;
  employeeId?: string;
  hospitalId?: Types.ObjectId;
  departmentId?: Types.ObjectId;
  specialization?: string;
  medicalRegistrationNumber?: string;
}) {
  return [
    identity.hospitalId?.toString() ?? "",
    identity.email,
    identity.employeeId ?? "",
    identity.departmentId?.toString() ?? "",
    identity.specialization ?? "",
    identity.medicalRegistrationNumber ?? "",
  ].join("|");
}

async function verifiedProductionDoctorIds(
  doctorProfiles: Array<{ userId?: Types.ObjectId }>
) {
  const userIds = doctorProfiles.flatMap((doctor) =>
    doctor.userId ? [doctor.userId] : []
  );
  if (userIds.length === 0) return new Set<string>();

  const [users, identities] = await Promise.all([
    User.find({
      _id: { $in: userIds },
      role: "doctor",
      staffIdentityVerifiedAt: { $exists: true },
    })
      .select("_id email employeeId hospitalId departmentId specialization medicalRegistrationNumber")
      .lean(),
    StaffIdentity.find({ role: "doctor", isActive: true })
      .select("email employeeId hospitalId departmentId specialization medicalRegistrationNumber")
      .lean(),
  ]);
  const identityKeys = new Set(identities.map(staffIdentityKey));
  return new Set(
    users
      .filter(
        (user) =>
          user.hospitalId &&
          user.departmentId &&
          user.employeeId &&
          identityKeys.has(staffIdentityKey(user))
      )
      .map((user) => user._id.toString())
  );
}

async function appointmentSummaries(
  appointments: Awaited<ReturnType<typeof Appointment.find>>,
  role: string
) {
  const doctorIds = [...new Set(appointments.map((item) => item.doctorId.toString()))];
  const patientIds = [...new Set(appointments.map((item) => item.patientId.toString()))];
  const [doctors, patients] = await Promise.all([
    Doctor.find({ _id: { $in: doctorIds } })
      .select("name specialization departmentId")
      .lean(),
    Patient.find({ _id: { $in: patientIds } }).select("userId").lean(),
  ]);
  const users = await User.find({
    _id: { $in: patients.map((patient) => patient.userId) },
  })
    .select("name mobile")
    .lean();
  const doctorById = new Map(doctors.map((doctor) => [doctor._id.toString(), doctor]));
  const patientUserIds = new Map(
    patients.map((patient) => [patient._id.toString(), patient.userId.toString()])
  );
  const userById = new Map(users.map((user) => [user._id.toString(), user]));

  return appointments.map((item) => {
    const doctor = doctorById.get(item.doctorId.toString());
    const user = userById.get(patientUserIds.get(item.patientId.toString()) ?? "");
    return {
      id: item._id.toString(),
      patientId: item.patientId.toString(),
      patientName: user?.name ?? "Patient",
      patientMobileMasked: user ? `+91 ••••• ${user.mobile.slice(-4)}` : "",
      doctorId: item.doctorId.toString(),
      doctorName: doctor?.name ?? "Doctor",
      specialization: doctor?.specialization ?? "",
      departmentId: item.departmentId.toString(),
      startsAt: item.startsAt.toISOString(),
      endsAt: item.endsAt.toISOString(),
      status: item.status,
      reason: item.reason,
      tokenNumber: item.tokenNumber,
      rejectionReason: role === "patient" ? item.rejectionReason : undefined,
      createdAt: item.createdAt.toISOString(),
    };
  });
}

function indianDate(date: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

router.get(
  "/departments",
  asyncRoute(async (_request, response) => {
    const departments = await Department.find({ isActive: true })
      .sort({ name: 1 })
      .lean();
    response.json({
      departments: departments.map((department) => ({
        id: department._id.toString(),
        name: department.name,
        description: department.description,
      })),
    });
  })
);

router.get(
  "/doctors",
  asyncRoute(async (request, response) => {
    const query = z
      .object({
        departmentId: objectIdSchema.optional(),
        q: z.string().trim().max(80).optional(),
      })
      .parse(request.query);
    const filter: Record<string, unknown> = { isActive: true };
    if (query.departmentId) filter.departmentId = query.departmentId;
    if (query.q) filter.name = { $regex: query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };

    let doctors = await Doctor.find(filter).sort({ name: 1 }).lean();
    if (env.nodeEnv === "production") {
      const verifiedUserIds = await verifiedProductionDoctorIds(doctors);
      doctors = doctors.filter(
        (doctor) =>
          doctor.userId && verifiedUserIds.has(doctor.userId.toString())
      );
    }
    const departments = await Department.find({
      _id: { $in: doctors.map((doctor) => doctor.departmentId) },
    })
      .select("name")
      .lean();
    const departmentNames = new Map(
      departments.map((department) => [department._id.toString(), department.name])
    );
    response.json({
      doctors: doctors.map((doctor) => ({
        id: doctor._id.toString(),
        name: doctor.name,
        departmentId: doctor.departmentId.toString(),
        departmentName: departmentNames.get(doctor.departmentId.toString()) ?? "",
        specialization: doctor.specialization,
        credentials: doctor.credentials,
        bio: doctor.bio,
        consultationFee: doctor.consultationFee,
        isDemo: doctor.isDemo,
      })),
    });
  })
);

router.get(
  "/doctors/:doctorId/slots",
  asyncRoute(async (request, response) => {
    const doctorId = objectId(routeParam(request.params.doctorId, "doctor"), "doctor");
    const query = z.object({ date: z.string() }).parse(request.query);
    response.json({ slots: await availableSlots(doctorId, query.date) });
  })
);

router.get(
  "/doctors/me/availability",
  authenticate,
  requireRole("doctor"),
  requireProductionStaffIdentity,
  asyncRoute(async (request, response) => {
    const { userId } = getActor(request);
    const doctor = await doctorForUser(userId);
    response.json({ availability: doctor.availability });
  })
);

router.put(
  "/doctors/me/availability",
  authenticate,
  requireRole("doctor"),
  requireProductionStaffIdentity,
  asyncRoute(async (request, response) => {
    const schema = z
      .object({
        availability: z.array(
          z
            .object({
              weekday: z.number().int().min(0).max(6),
              startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
              endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
              slotMinutes: z.number().int().min(10).max(120).multipleOf(5),
            })
            .strict()
        ).max(14),
      })
      .strict();
    const { availability } = schema.parse(request.body);
    if (
      availability.some(
        (window) =>
          Number(window.startTime.replace(":", "")) >=
            Number(window.endTime.replace(":", "")) ||
          Number(window.startTime.slice(-2)) % 5 !== 0 ||
          Number(window.endTime.slice(-2)) % 5 !== 0
      )
    ) {
      throw new AppError(400, "INVALID_AVAILABILITY", "Availability times must be ordered and align to five-minute intervals.");
    }
    const orderedAvailability = [...availability].sort(
      (left, right) =>
        left.weekday - right.weekday ||
        left.startTime.localeCompare(right.startTime)
    );
    for (let index = 1; index < orderedAvailability.length; index += 1) {
      const previous = orderedAvailability[index - 1];
      const current = orderedAvailability[index];
      if (
        previous.weekday === current.weekday &&
        previous.endTime > current.startTime
      ) {
        throw new AppError(400, "OVERLAPPING_AVAILABILITY", "Availability windows on the same day must not overlap.");
      }
    }

    const actor = getActor(request);
    const doctor = await doctorForUser(actor.userId);
    doctor.availability = availability;
    await doctor.save();
    await writeAudit(actor.userId, actor.role, "availability.updated", "doctor", doctor._id.toString());
    response.json({ availability: doctor.availability });
  })
);

router.use(authenticate, requireProductionStaffIdentity);

router.get(
  "/dashboard",
  asyncRoute(async (request, response) => {
    const actor = getActor(request);
    const { start, end } = indianDayBounds();

    if (actor.role === "patient") {
      const patient = await patientForUser(actor.userId);
      const [upcomingAppointments, appointmentCount, prescriptionCount, recordCount, unpaidBills, unreadNotifications] =
        await Promise.all([
          Appointment.find({
            patientId: patient._id,
            slotReserved: true,
            startsAt: { $gte: new Date() },
            status: { $in: ["pending", "confirmed", "accepted", "rescheduled", "checked_in", "in_consultation"] },
          })
            .sort({ startsAt: 1 })
            .limit(5),
          Appointment.countDocuments({ patientId: patient._id }),
          Prescription.countDocuments({ patientId: patient._id }),
          MedicalRecord.countDocuments({ patientId: patient._id }),
          Bill.countDocuments({ patientId: patient._id, status: { $ne: "paid" } }),
          Notification.countDocuments({ userId: actor.userId, readAt: { $exists: false } }),
        ]);
      response.json({
        role: actor.role,
        stats: {
          upcomingAppointments: upcomingAppointments.length,
          totalAppointments: appointmentCount,
          prescriptions: prescriptionCount,
          medicalRecords: recordCount,
          unpaidBills,
          unreadNotifications,
        },
        appointments: await appointmentSummaries(upcomingAppointments, actor.role),
      });
      return;
    }

    if (actor.role === "doctor") {
      const doctor = await doctorForUser(actor.userId);
      const patientIds = await hospitalPatientIds(actor.hospitalId);
      const scope = { doctorId: doctor._id, patientId: { $in: patientIds } };
      const [todayAppointments, totalAppointments, pastPatients, unreadNotifications] =
        await Promise.all([
          Appointment.find({
            ...scope,
            startsAt: { $gte: start, $lt: end },
            slotReserved: true,
          }).sort({ startsAt: 1 }),
          Appointment.countDocuments(scope),
          Appointment.distinct("patientId", scope),
          Notification.countDocuments({ userId: actor.userId, readAt: { $exists: false } }),
        ]);
      response.json({
        role: actor.role,
        stats: {
          todayAppointments: todayAppointments.length,
          totalAppointments,
          assignedPatients: pastPatients.length,
          unreadNotifications,
        },
        appointments: await appointmentSummaries(todayAppointments, actor.role),
      });
      return;
    }

    if (actor.role === "receptionist") {
      const patientIds = await hospitalPatientIds(actor.hospitalId);
      const appointmentScope = { patientId: { $in: patientIds } };
      const [todayAppointments, todayCount, patientCount, doctorCount, waitingCount] =
        await Promise.all([
          Appointment.find({
            ...appointmentScope,
            startsAt: { $gte: start, $lt: end },
            slotReserved: true,
          })
            .sort({ startsAt: 1 })
            .limit(10),
          Appointment.countDocuments({
            ...appointmentScope,
            startsAt: { $gte: start, $lt: end },
          }),
          patientIds.length,
          Doctor.countDocuments({ isActive: true }),
          Appointment.countDocuments({
            ...appointmentScope,
            startsAt: { $gte: start, $lt: end },
            status: "checked_in",
          }),
        ]);
      response.json({
        role: actor.role,
        stats: {
          todayAppointments: todayCount,
          patients: patientCount,
          availableDoctors: doctorCount,
          waitingQueue: waitingCount,
        },
        appointments: await appointmentSummaries(todayAppointments, actor.role),
      });
      return;
    }

    const patientIds = await hospitalPatientIds(actor.hospitalId);
    const [patients, doctors, appointments, revenue, todayAppointments] =
      await Promise.all([
        User.countDocuments({ hospitalId: actor.hospitalId, role: "patient", status: "active" }),
        Doctor.countDocuments({ isActive: true }),
        Appointment.countDocuments({ patientId: { $in: patientIds } }),
        Bill.aggregate([
          { $match: { patientId: { $in: patientIds } } },
          { $group: { _id: null, total: { $sum: "$paidAmount" } } },
        ]),
        Appointment.countDocuments({
          patientId: { $in: patientIds },
          startsAt: { $gte: start, $lt: end },
        }),
      ]);
    response.json({
      role: actor.role,
      stats: {
        patients,
        doctors,
        appointments,
        revenue: revenue[0]?.total ?? 0,
        todayAppointments,
      },
    });
  })
);

router.get(
  "/patients/me",
  requireRole("patient"),
  asyncRoute(async (request, response) => {
    const actor = getActor(request);
    const [patient, user] = await Promise.all([
      patientForUser(actor.userId),
      User.findById(actor.userId).select("name email mobile").lean(),
    ]);
    response.json({
      patient: {
        id: patient._id.toString(),
        name: user?.name ?? "",
        email: user?.email ?? "",
        mobileMasked: user ? `+91 ••••• ${user.mobile.slice(-4)}` : "",
        dateOfBirth: patient.dateOfBirth?.toISOString().slice(0, 10) ?? "",
        sex: patient.sex ?? "",
        bloodGroup: patient.bloodGroup ?? "",
        address: patient.address ?? "",
        emergencyContact: patient.emergencyContact ?? "",
      },
    });
  })
);

router.patch(
  "/patients/me",
  requireRole("patient"),
  asyncRoute(async (request, response) => {
    const schema = z
      .object({
        dateOfBirth: z.string().date().optional(),
        sex: z.enum(["female", "male", "other", "prefer-not-to-say"]).optional(),
        bloodGroup: z.string().trim().max(4).optional(),
        address: z.string().trim().max(500).optional(),
        emergencyContact: z.string().trim().max(40).optional(),
      })
      .strict();
    const input = schema.parse(request.body);
    const actor = getActor(request);
    const patient = await patientForUser(actor.userId);
    Object.assign(patient, {
      ...input,
      ...(input.dateOfBirth ? { dateOfBirth: new Date(`${input.dateOfBirth}T00:00:00Z`) } : {}),
    });
    await patient.save();
    await writeAudit(actor.userId, actor.role, "profile.updated", "patient", patient._id.toString());
    response.json({ updated: true });
  })
);

router.get(
  "/patients",
  requireRole("receptionist", "admin"),
  asyncRoute(async (request, response) => {
    const query = z.object({ q: z.string().trim().max(100).optional() }).parse(request.query);
    const actor = getActor(request);
    const users = await User.find({
      hospitalId: actor.hospitalId,
      role: "patient",
      status: "active",
      ...(query.q
        ? { name: { $regex: query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }
        : {}),
    })
      .select("name email mobile")
      .sort({ name: 1 })
      .limit(30)
      .lean();
    const patients = await Patient.find({ userId: { $in: users.map((user) => user._id) } }).lean();
    const patientByUser = new Map(
      patients.map((patient) => [patient.userId.toString(), patient._id.toString()])
    );
    response.json({
      patients: users.map((user) => ({
        id: patientByUser.get(user._id.toString()),
        name: user.name,
        email: user.email,
        mobileMasked: `+91 ••••• ${user.mobile.slice(-4)}`,
      })),
    });
  })
);

router.get(
  "/patients/assigned",
  requireRole("doctor"),
  asyncRoute(async (request, response) => {
    const actor = getActor(request);
    const doctor = await doctorForUser(actor.userId);
    const appointments = await Appointment.find({
      doctorId: doctor._id,
      status: { $in: ["confirmed", "accepted", "checked_in", "in_consultation", "completed"] },
    })
      .sort({ startsAt: -1 })
      .select("patientId startsAt status")
      .lean();
    const mostRecent = new Map<string, { startsAt: Date; status: string }>();
    for (const appointment of appointments) {
      const key = appointment.patientId.toString();
      if (!mostRecent.has(key)) {
        mostRecent.set(key, { startsAt: appointment.startsAt, status: appointment.status });
      }
    }
    const patientIds = [...mostRecent.keys()].map((id) => new Types.ObjectId(id));
    const profiles = await Patient.find({ _id: { $in: patientIds } }).select("_id userId").lean();
    const users = await User.find({
      _id: { $in: profiles.map((profile) => profile.userId) },
      hospitalId: actor.hospitalId,
    })
      .select("name mobile")
      .lean();
    const userById = new Map(users.map((user) => [user._id.toString(), user]));
    response.json({
      patients: profiles.flatMap((profile) => {
        const user = userById.get(profile.userId.toString());
        const visit = mostRecent.get(profile._id.toString());
        return user && visit
          ? [{
              id: profile._id.toString(),
              name: user.name,
              email: "",
              mobileMasked: `+91 ••••• ${user.mobile.slice(-4)}`,
              lastAppointment: visit.startsAt.toISOString(),
              lastStatus: visit.status,
            }]
          : [];
      }),
    });
  })
);

router.get(
  "/patient-approvals",
  requireVerifiedStaff("doctor", "receptionist"),
  asyncRoute(async (request, response) => {
    const query = z
      .object({
        status: z.enum(["pending", "approved", "rejected"]).default("pending"),
        q: z.string().trim().max(80).optional(),
      })
      .parse(request.query);
    const actor = getActor(request);
    const search = query.q?.trim()
      ? new RegExp(query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
      : undefined;
    const userFilter: Record<string, unknown> = {
      hospitalId: actor.hospitalId,
      role: "patient",
      ...(search ? { $or: [{ name: search }, { email: search }] } : {}),
    };
    if (query.status === "pending") {
      userFilter.approvalStatus = "pending";
      userFilter.status = { $in: ["active", "pending"] };
    } else if (query.status === "approved") {
      userFilter.$and = [{
        $or: [
          { approvalStatus: "approved" },
          { approvalStatus: { $exists: false }, status: "active" },
        ],
      }];
    } else {
      userFilter.approvalStatus = "rejected";
    }

    const users = await User.find(userFilter)
      .select("_id name email mobile status approvalStatus approvedBy approvedAt rejectionReason approvalHistory")
      .sort({ updatedAt: -1 })
      .limit(100)
      .lean();
    const patients = await Patient.find({
      userId: { $in: users.map((user) => user._id) },
      ...(actor.role === "doctor"
        ? { assignedDoctorIds: (await doctorForUser(actor.userId))._id }
        : {}),
    })
      .select("_id userId assignedDoctorIds")
      .lean();
    const patientByUser = new Map(
      patients.map((patient) => [patient.userId.toString(), patient])
    );
    const historyActorIds = users.flatMap((user) =>
      (user.approvalHistory ?? []).map((entry) => entry.actorId)
    );
    const historyActors = await User.find({ _id: { $in: historyActorIds } })
      .select("_id name")
      .lean();
    const actorNames = new Map(
      historyActors.map((user) => [user._id.toString(), user.name])
    );

    response.json({
      patients: users.flatMap((user) => {
        const patient = patientByUser.get(user._id.toString());
        if (!patient) return [];
        return [{
          id: patient._id.toString(),
          name: user.name,
          email: user.email,
          mobileMasked: `+91 ••••• ${user.mobile.slice(-4)}`,
          status: user.approvalStatus ?? "approved",
          rejectionReason: user.rejectionReason,
          assignedDoctorIds: (patient.assignedDoctorIds ?? []).map((id) => id.toString()),
          approvedAt: user.approvedAt?.toISOString(),
          history: (user.approvalHistory ?? []).map((entry) => ({
            status: entry.status,
            actorId: entry.actorId.toString(),
            actorName: actorNames.get(entry.actorId.toString()) ?? "Hospital staff",
            actorRole: entry.actorRole,
            at: entry.at.toISOString(),
            reason: entry.reason,
          })),
        }];
      }),
    });
  })
);

router.patch(
  "/patient-approvals/:patientId/assignment",
  requireVerifiedStaff("receptionist"),
  asyncRoute(async (request, response) => {
    const input = z.object({ doctorId: objectIdSchema }).strict().parse(request.body);
    const actor = getActor(request);
    const patientId = objectId(routeParam(request.params.patientId, "patient"), "patient");
    const patient = await Patient.findById(patientId);
    if (!patient) {
      throw new AppError(404, "PATIENT_NOT_FOUND", "The patient was not found.");
    }
    const user = await User.findOne({
      _id: patient.userId,
      hospitalId: actor.hospitalId,
      role: "patient",
      status: { $in: ["active", "pending"] },
      approvalStatus: "pending",
    });
    if (!user) {
      throw new AppError(404, "PATIENT_NOT_PENDING", "No pending patient account was found.");
    }
    const doctor = await Doctor.findOne({
      _id: objectId(input.doctorId, "doctor"),
      isActive: true,
      userId: { $exists: true },
    });
    if (!doctor?.userId) {
      throw new AppError(404, "DOCTOR_NOT_FOUND", "The approved doctor was not found.");
    }
    const doctorUser = await User.findOne({
      _id: doctor.userId,
      hospitalId: actor.hospitalId,
      role: "doctor",
      status: "active",
    }).select("_id");
    if (!doctorUser) {
      throw new AppError(404, "DOCTOR_NOT_FOUND", "The approved doctor was not found.");
    }
    patient.assignedDoctorIds = [doctor._id];
    await patient.save();
    await writeAudit(actor.userId, actor.role, "patient.assigned", "patient", patient._id.toString(), {
      doctorId: doctor._id.toString(),
    });
    response.json({ assignedDoctorId: doctor._id.toString() });
  })
);

router.patch(
  "/patient-approvals/:patientId/decision",
  requireVerifiedStaff("doctor", "receptionist"),
  asyncRoute(async (request, response) => {
    const input = z.discriminatedUnion("action", [
      z.object({ action: z.literal("approve") }).strict(),
      z.object({
        action: z.literal("reject"),
        reason: z.string().trim().min(3).max(300),
      }).strict(),
    ]).parse(request.body);
    const actor = getActor(request);
    const patientId = objectId(routeParam(request.params.patientId, "patient"), "patient");
    const patient = await Patient.findById(patientId).select("_id userId assignedDoctorIds");
    if (!patient) {
      throw new AppError(404, "PATIENT_NOT_FOUND", "The patient was not found.");
    }
    if (actor.role === "doctor") {
      const doctor = await doctorForUser(actor.userId);
      if (!patient.assignedDoctorIds.some((id) => id.equals(doctor._id))) {
        throw new AppError(403, "PATIENT_ASSIGNMENT_REQUIRED", "You can only review patients assigned to you.");
      }
    }

    const now = new Date();
    const approved = input.action === "approve";
    const user = await User.findOneAndUpdate(
      {
        _id: patient.userId,
        hospitalId: actor.hospitalId,
        role: "patient",
        status: { $in: ["active", "pending"] },
        approvalStatus: "pending",
      },
      {
        $set: {
          status: "active",
          approvalStatus: approved ? "approved" : "rejected",
          ...(approved
            ? { approvedBy: actor.userId, approvedAt: now }
            : { rejectionReason: input.reason }),
        },
        ...(approved ? { $unset: { rejectionReason: 1 } } : {}),
        $push: {
          approvalHistory: {
            status: approved ? "approved" : "rejected",
            actorId: actor.userId,
            actorRole: actor.role,
            at: now,
            ...(!approved ? { reason: input.reason } : {}),
          },
        },
      },
      { returnDocument: "after" }
    ).select("_id status approvalStatus approvedBy approvedAt rejectionReason");
    if (!user) {
      throw new AppError(409, "PATIENT_REVIEW_CONFLICT", "This patient account has already been reviewed.");
    }

    await writeAudit(
      actor.userId,
      actor.role,
      approved ? "patient.approved" : "patient.rejected",
      "patient",
      patient._id.toString(),
      approved ? undefined : { reason: input.reason }
    );
    response.json({
      patient: {
        id: patient._id.toString(),
        status: user.approvalStatus,
        approvedAt: user.approvedAt?.toISOString(),
        rejectionReason: user.rejectionReason,
      },
    });
  })
);

router.get(
  "/appointments",
  asyncRoute(async (request, response) => {
    const actor = getActor(request);
    const filter: Record<string, unknown> = {};
    if (actor.role === "patient") {
      filter.patientId = (await patientForUser(actor.userId))._id;
    } else if (actor.role === "doctor") {
      filter.doctorId = (await doctorForUser(actor.userId))._id;
    } else {
      filter.patientId = { $in: await hospitalPatientIds(actor.hospitalId) };
    }
    const appointments = await Appointment.find(filter).sort({ startsAt: -1 }).limit(200);
    response.json({ appointments: await appointmentSummaries(appointments, actor.role) });
  })
);

router.post(
  "/appointments",
  requireRole("patient", "receptionist", "admin"),
  asyncRoute(async (request, response) => {
    const schema = z
      .object({
        doctorId: objectIdSchema,
        patientId: objectIdSchema.optional(),
        date: z.string(),
        time: z.string(),
        reason: z.string().trim().max(500).default(""),
      })
      .strict();
    const input = schema.parse(request.body);
    const actor = getActor(request);
    const patient =
      actor.role === "patient"
        ? await patientForUser(actor.userId)
        : input.patientId
          ? await Patient.findById(input.patientId)
          : null;
    if (!patient) {
      throw new AppError(400, "PATIENT_REQUIRED", "Select a registered patient.");
    }
    if (actor.role !== "patient") {
      const patientUser = await User.findOne({
        _id: patient.userId,
        hospitalId: actor.hospitalId,
        role: "patient",
      }).select("_id");
      if (!patientUser) {
        throw new AppError(404, "PATIENT_NOT_FOUND", "The patient was not found in your hospital.");
      }
    }

    const { doctor, startsAt, endsAt, slotKeys } = await appointmentSlot(
      objectId(input.doctorId, "doctor"),
      input.date,
      input.time
    );
    if (doctor.userId) {
      const doctorUser = await User.findOne({
        _id: doctor.userId,
        hospitalId: actor.hospitalId,
        role: "doctor",
      }).select("_id email employeeId hospitalId departmentId specialization medicalRegistrationNumber staffIdentityVerifiedAt");
      if (!doctorUser) {
        throw new AppError(404, "DOCTOR_NOT_FOUND", "The doctor was not found in your hospital.");
      }
      if (env.nodeEnv === "production") {
        const verifiedIdentity =
          doctorUser.staffIdentityVerifiedAt &&
          doctorUser.employeeId &&
          doctorUser.departmentId
            ? await StaffIdentity.exists({
                email: doctorUser.email,
                employeeId: doctorUser.employeeId,
                role: "doctor",
                hospitalId: doctorUser.hospitalId,
                departmentId: doctorUser.departmentId,
                specialization: doctorUser.specialization,
                medicalRegistrationNumber: doctorUser.medicalRegistrationNumber,
                isActive: true,
              })
            : null;
        if (!verifiedIdentity) {
          throw new AppError(404, "DOCTOR_NOT_FOUND", "The doctor was not found in your hospital.");
        }
      }
    } else if (env.nodeEnv === "production") {
      throw new AppError(404, "DOCTOR_NOT_FOUND", "The doctor was not found in your hospital.");
    }
    const department = await Department.findOne({ _id: doctor.departmentId, isActive: true });
    if (!department) {
      throw new AppError(409, "DEPARTMENT_UNAVAILABLE", "The selected department is unavailable.");
    }

    let appointment;
    try {
      appointment = await Appointment.create({
        patientId: patient._id,
        doctorId: doctor._id,
        departmentId: department._id,
        startsAt,
        endsAt,
        slotKeys,
        reason: input.reason,
        status: actor.role === "patient" ? "pending" : "confirmed",
        slotReserved: true,
        createdBy: actor.userId,
      });
    } catch (error) {
      duplicateAsConflict(error, "That doctor’s time slot was just booked. Choose another slot.");
    }

    await writeAudit(actor.userId, actor.role, "appointment.created", "appointment", appointment._id.toString());
    const patientUser = await User.findById(patient.userId).select("_id");
    if (patientUser) {
      await notifyUser(
        patientUser._id,
        "appointment",
        "Appointment booked",
        `Your appointment with ${doctor.name} is ${actor.role === "patient" ? "pending confirmation" : "confirmed"}.`
      );
    }
    if (doctor.userId) {
      await notifyUser(doctor.userId, "appointment", "New appointment", `A patient booked an appointment with you.`);
    }
    response.status(201).json({
      appointment: (await appointmentSummaries([appointment], actor.role))[0],
    });
  })
);

const appointmentActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("cancel"), reason: z.string().trim().max(300).optional() }).strict(),
  z.object({ action: z.literal("reschedule"), doctorId: objectIdSchema, date: z.string(), time: z.string() }).strict(),
  z.object({ action: z.literal("confirm") }).strict(),
  z.object({ action: z.literal("accept") }).strict(),
  z.object({
    action: z.literal("reject"),
    reason: z.string().trim().max(300).optional(),
  }).strict(),
  z.object({ action: z.literal("check_in") }).strict(),
  z.object({ action: z.literal("start_consultation") }).strict(),
  z.object({ action: z.literal("complete") }).strict(),
]);

router.patch(
  "/appointments/:appointmentId",
  asyncRoute(async (request, response) => {
    const id = objectId(routeParam(request.params.appointmentId, "appointment"), "appointment");
    const action = appointmentActionSchema.parse(request.body);
    const actor = getActor(request);
    const appointment = await Appointment.findById(id);
    if (!appointment) {
      throw new AppError(404, "APPOINTMENT_NOT_FOUND", "The appointment was not found.");
    }
    if (actor.role === "receptionist" || actor.role === "admin") {
      const [patient, doctor] = await Promise.all([
        Patient.findById(appointment.patientId).select("userId"),
        Doctor.findById(appointment.doctorId).select("userId isDemo"),
      ]);
      const [patientUser, doctorUser] = await Promise.all([
        patient
          ? User.findOne({
              _id: patient.userId,
              hospitalId: actor.hospitalId,
              role: "patient",
            }).select("_id")
          : null,
        doctor?.userId
          ? User.findOne({
              _id: doctor.userId,
              hospitalId: actor.hospitalId,
              role: "doctor",
            }).select("_id")
          : null,
      ]);
      if (
        !patientUser ||
        (!doctorUser && !(doctor?.isDemo && env.nodeEnv !== "production"))
      ) {
        throw new AppError(404, "APPOINTMENT_NOT_FOUND", "The appointment was not found in your hospital.");
      }
    }

    if (actor.role === "patient") {
      const patient = await patientForUser(actor.userId);
      if (!appointment.patientId.equals(patient._id)) {
        throw new AppError(403, "APPOINTMENT_FORBIDDEN", "You can only manage your own appointments.");
      }
    } else if (actor.role === "doctor") {
      const doctor = await doctorForUser(actor.userId);
      if (!appointment.doctorId.equals(doctor._id)) {
        throw new AppError(403, "APPOINTMENT_FORBIDDEN", "You can only manage appointments assigned to you.");
      }
    }

    if (action.action === "cancel") {
      if (!["patient", "receptionist", "admin"].includes(actor.role)) {
        throw new AppError(403, "ROLE_FORBIDDEN", "Doctors cannot cancel appointments.");
      }
      if (!["pending", "confirmed", "accepted", "rescheduled"].includes(appointment.status) || appointment.startsAt <= new Date()) {
        throw new AppError(409, "APPOINTMENT_NOT_CANCELLABLE", "This appointment can no longer be cancelled.");
      }
      appointment.status = "cancelled";
      appointment.slotReserved = false;
      appointment.cancellationReason = action.reason;
    } else if (action.action === "reschedule") {
      if (!["patient", "receptionist", "admin"].includes(actor.role)) {
        throw new AppError(403, "ROLE_FORBIDDEN", "Doctors cannot reschedule appointments.");
      }
      if (!["pending", "confirmed", "accepted", "rescheduled"].includes(appointment.status) || appointment.startsAt <= new Date()) {
        throw new AppError(409, "APPOINTMENT_NOT_RESCHEDULABLE", "This appointment can no longer be rescheduled.");
      }
      const slot = await appointmentSlot(objectId(action.doctorId, "doctor"), action.date, action.time);
      if (slot.doctor.userId) {
        const targetDoctor = await User.findOne({
          _id: slot.doctor.userId,
          hospitalId: actor.hospitalId,
          role: "doctor",
        }).select("_id");
        if (!targetDoctor) {
          throw new AppError(404, "DOCTOR_NOT_FOUND", "The selected doctor was not found in your hospital.");
        }
        if (
          env.nodeEnv === "production" &&
          !(await verifiedProductionDoctorIds([slot.doctor])).has(
            targetDoctor._id.toString()
          )
        ) {
          throw new AppError(404, "DOCTOR_NOT_FOUND", "The selected doctor was not found in your hospital.");
        }
      } else if (env.nodeEnv === "production") {
        throw new AppError(404, "DOCTOR_NOT_FOUND", "The selected doctor was not found in your hospital.");
      }
      appointment.doctorId = slot.doctor._id;
      appointment.departmentId = slot.doctor.departmentId;
      appointment.startsAt = slot.startsAt;
      appointment.endsAt = slot.endsAt;
      appointment.slotKeys = slot.slotKeys;
      appointment.status = actor.role === "patient" ? "pending" : "rescheduled";
      if (actor.role === "receptionist" || actor.role === "admin") {
        appointment.reviewedBy = new Types.ObjectId(actor.userId);
        appointment.reviewedRole = actor.role;
        appointment.reviewedAt = new Date();
      }
    } else if (action.action === "confirm" || action.action === "accept") {
      if (
        (actor.role !== "doctor" && actor.role !== "receptionist" && actor.role !== "admin") ||
        !["pending", "rescheduled"].includes(appointment.status)
      ) {
        throw new AppError(403, "APPOINTMENT_TRANSITION_FORBIDDEN", "This appointment cannot be confirmed.");
      }
      appointment.status =
        action.action === "accept" && actor.role === "receptionist"
          ? "accepted"
          : "confirmed";
      appointment.reviewedBy = new Types.ObjectId(actor.userId);
      appointment.reviewedRole = actor.role;
      appointment.reviewedAt = new Date();
    } else if (action.action === "reject") {
      if (
        (actor.role !== "doctor" && actor.role !== "receptionist" && actor.role !== "admin") ||
        !["pending", "rescheduled"].includes(appointment.status)
      ) {
        throw new AppError(403, "APPOINTMENT_TRANSITION_FORBIDDEN", "This appointment cannot be rejected.");
      }
      appointment.status = "rejected";
      appointment.slotReserved = false;
      appointment.rejectionReason = action.reason?.trim() || "The appointment request was declined.";
      appointment.reviewedBy = new Types.ObjectId(actor.userId);
      appointment.reviewedRole = actor.role;
      appointment.reviewedAt = new Date();
    } else if (action.action === "check_in") {
      if (!["receptionist", "admin"].includes(actor.role) || !["confirmed", "accepted"].includes(appointment.status)) {
        throw new AppError(403, "APPOINTMENT_TRANSITION_FORBIDDEN", "This appointment cannot be checked in.");
      }
      const { start } = indianDayBounds(appointment.startsAt);
      appointment.queueDay = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(start);
      appointment.tokenNumber = await nextQueueToken(appointment.queueDay);
      appointment.status = "checked_in";
    } else if (action.action === "start_consultation") {
      if (actor.role !== "doctor" || appointment.status !== "checked_in") {
        throw new AppError(403, "APPOINTMENT_TRANSITION_FORBIDDEN", "Check the patient in before starting the consultation.");
      }
      appointment.status = "in_consultation";
    } else if (action.action === "complete") {
      if (actor.role !== "doctor" || appointment.status !== "in_consultation") {
        throw new AppError(403, "APPOINTMENT_TRANSITION_FORBIDDEN", "Only the assigned doctor can complete this consultation.");
      }
      appointment.status = "completed";
      appointment.slotReserved = false;
    }

    try {
      await appointment.save();
    } catch (error) {
      duplicateAsConflict(error, "That doctor’s time slot was just booked. Choose another slot.");
    }
    await writeAudit(actor.userId, actor.role, `appointment.${action.action}`, "appointment", appointment._id.toString());
    const patient = await Patient.findById(appointment.patientId).select("userId");
    if (patient) {
      const notificationTitle =
        action.action === "accept" || action.action === "confirm"
          ? "Appointment accepted"
          : action.action === "reject"
            ? "Appointment declined"
            : action.action === "reschedule"
              ? "Appointment rescheduled"
              : "Appointment updated";
      const notificationBody =
        action.action === "reject"
          ? `Your appointment request was declined. Reason: ${appointment.rejectionReason ?? "Please contact the hospital."}`
          : action.action === "reschedule"
            ? `Your appointment has been rescheduled to ${appointment.startsAt.toISOString()}.`
            : `Your appointment status is now ${appointment.status.replaceAll("_", " ")}.`;
      await notifyUser(
        patient.userId,
        "appointment",
        notificationTitle,
        notificationBody
      );
    }
    const assignedDoctor = await Doctor.findById(appointment.doctorId).select("userId");
    if (
      assignedDoctor?.userId &&
      assignedDoctor.userId.toString() !== actor.userId &&
      ["accept", "confirm", "reject", "reschedule"].includes(action.action)
    ) {
      await notifyUser(
        assignedDoctor.userId,
        "appointment",
        action.action === "reschedule" ? "Appointment rescheduled" : "Appointment request updated",
        `Appointment ${appointment._id.toString().slice(-8)} is now ${appointment.status.replaceAll("_", " ")}.`
      );
    }
    response.json({
      appointment: (await appointmentSummaries([appointment], actor.role))[0],
    });
  })
);

router.delete(
  "/appointments/:appointmentId",
  asyncRoute(async (request, response) => {
    const id = objectId(routeParam(request.params.appointmentId, "appointment"), "appointment");
    const actor = getActor(request);
    if (!["patient", "receptionist", "admin"].includes(actor.role)) {
      throw new AppError(403, "ROLE_FORBIDDEN", "You cannot cancel this appointment.");
    }
    const appointment = await Appointment.findById(id);
    if (!appointment) {
      throw new AppError(404, "APPOINTMENT_NOT_FOUND", "The appointment was not found.");
    }
    if (actor.role === "patient") {
      const patient = await patientForUser(actor.userId);
      if (!appointment.patientId.equals(patient._id)) {
        throw new AppError(403, "APPOINTMENT_FORBIDDEN", "You can only cancel your own appointments.");
      }
    }
    if (!["pending", "confirmed", "accepted", "rescheduled"].includes(appointment.status) || appointment.startsAt <= new Date()) {
      throw new AppError(409, "APPOINTMENT_NOT_CANCELLABLE", "This appointment can no longer be cancelled.");
    }
    appointment.status = "cancelled";
    appointment.slotReserved = false;
    await appointment.save();
    await writeAudit(actor.userId, actor.role, "appointment.cancelled", "appointment", appointment._id.toString());
    response.status(204).end();
  })
);

router.get(
  "/prescriptions",
  requireRole("patient", "doctor"),
  asyncRoute(async (request, response) => {
    const actor = getActor(request);
    const filter =
      actor.role === "patient"
        ? { patientId: (await patientForUser(actor.userId))._id }
        : { doctorId: (await doctorForUser(actor.userId))._id };
    const prescriptions = await Prescription.find(filter).sort({ createdAt: -1 }).lean();
    response.json({
      prescriptions: prescriptions.map((item) => ({
        id: item._id.toString(),
        patientId: item.patientId.toString(),
        doctorId: item.doctorId.toString(),
        appointmentId: item.appointmentId.toString(),
        items: item.items,
        notes: item.notes,
        createdAt: item.createdAt.toISOString(),
      })),
    });
  })
);

router.post(
  "/prescriptions",
  requireRole("doctor"),
  asyncRoute(async (request, response) => {
    const schema = z
      .object({
        appointmentId: objectIdSchema,
        items: z.array(
          z
            .object({
              medication: z.string().trim().min(1).max(120),
              dosage: z.string().trim().min(1).max(80),
              frequency: z.string().trim().min(1).max(80),
              duration: z.string().trim().min(1).max(80),
              instructions: z.string().trim().max(300).default(""),
            })
            .strict()
        ).min(1).max(20),
        notes: z.string().trim().max(1000).default(""),
      })
      .strict();
    const input = schema.parse(request.body);
    const actor = getActor(request);
    const doctor = await doctorForUser(actor.userId);
    const appointment = await Appointment.findOne({
      _id: input.appointmentId,
      doctorId: doctor._id,
      status: { $in: ["in_consultation", "completed"] },
    });
    if (!appointment) {
      throw new AppError(403, "CLINICAL_ACCESS_FORBIDDEN", "A prescription requires an assigned consultation.");
    }
    const prescription = await Prescription.create({
      patientId: appointment.patientId,
      doctorId: doctor._id,
      appointmentId: appointment._id,
      items: input.items,
      notes: input.notes,
    });
    await writeAudit(actor.userId, actor.role, "prescription.created", "prescription", prescription._id.toString());
    response.status(201).json({ id: prescription._id.toString() });
  })
);

router.get(
  "/medical-records",
  requireRole("patient", "doctor"),
  asyncRoute(async (request, response) => {
    const actor = getActor(request);
    let filter: Record<string, unknown>;
    if (actor.role === "patient") {
      filter = { patientId: (await patientForUser(actor.userId))._id };
    } else {
      const doctor = await doctorForUser(actor.userId);
      const appointments = await Appointment.find({
        doctorId: doctor._id,
        status: { $in: ["in_consultation", "completed"] },
      }).select("patientId").lean();
      filter = { patientId: { $in: [...new Set(appointments.map((item) => item.patientId.toString()))] } };
    }
    const records = await MedicalRecord.find(filter).sort({ recordedAt: -1 }).lean();
    response.json({
      records: records.map((record) => ({
        id: record._id.toString(),
        patientId: record.patientId.toString(),
        title: record.title,
        category: record.category,
        description: record.description,
        recordedAt: record.recordedAt.toISOString(),
      })),
    });
  })
);

router.post(
  "/medical-records",
  requireRole("doctor"),
  asyncRoute(async (request, response) => {
    const input = z
      .object({
        appointmentId: objectIdSchema,
        title: z.string().trim().min(1).max(120),
        category: z.enum(["lab", "imaging", "visit", "document", "other"]).default("other"),
        description: z.string().trim().max(2000).default(""),
      })
      .strict()
      .parse(request.body);
    const actor = getActor(request);
    const doctor = await doctorForUser(actor.userId);
    const appointment = await Appointment.findOne({
      _id: input.appointmentId,
      doctorId: doctor._id,
      status: { $in: ["in_consultation", "completed"] },
    });
    if (!appointment) {
      throw new AppError(403, "CLINICAL_ACCESS_FORBIDDEN", "A record requires an assigned consultation.");
    }
    const record = await MedicalRecord.create({
      patientId: appointment.patientId,
      doctorId: doctor._id,
      appointmentId: appointment._id,
      title: input.title,
      category: input.category,
      description: input.description,
    });
    await writeAudit(actor.userId, actor.role, "medical_record.created", "medical_record", record._id.toString());
    response.status(201).json({ id: record._id.toString() });
  })
);

router.get(
  "/billing",
  requireRole("patient", "receptionist", "admin"),
  asyncRoute(async (request, response) => {
    const actor = getActor(request);
    const filter =
      actor.role === "patient"
        ? { patientId: (await patientForUser(actor.userId))._id }
        : {};
    const bills = await Bill.find(filter).sort({ createdAt: -1 }).limit(200).lean();
    response.json({
      bills: bills.map((bill) => ({
        id: bill._id.toString(),
        invoiceNumber: bill.invoiceNumber,
        description: bill.description,
        amount: bill.amount,
        paidAmount: bill.paidAmount,
        status: bill.status,
        paymentMethod: bill.paymentMethod,
        paidAt: bill.paidAt?.toISOString(),
        createdAt: bill.createdAt.toISOString(),
      })),
    });
  })
);

router.post(
  "/billing",
  requireRole("receptionist", "admin"),
  asyncRoute(async (request, response) => {
    const input = z
      .object({
        patientId: objectIdSchema,
        appointmentId: objectIdSchema.optional(),
        description: z.string().trim().min(1).max(240),
        amount: z.number().finite().min(0),
      })
      .strict()
      .parse(request.body);
    const actor = getActor(request);
    const patient = await Patient.findById(input.patientId);
    if (!patient) {
      throw new AppError(404, "PATIENT_NOT_FOUND", "The patient was not found.");
    }
    const bill = await Bill.create({
      ...input,
      patientId: patient._id,
      appointmentId: input.appointmentId ? objectId(input.appointmentId, "appointment") : undefined,
      invoiceNumber: newInvoiceNumber(),
      paidAmount: 0,
      status: "unpaid",
      recordedBy: actor.userId,
    });
    await writeAudit(actor.userId, actor.role, "bill.created", "bill", bill._id.toString());
    await notifyUser(patient.userId, "billing", "New bill", `${bill.invoiceNumber} is ready to view.`);
    response.status(201).json({ id: bill._id.toString(), invoiceNumber: bill.invoiceNumber });
  })
);

router.patch(
  "/billing/:billId/payment",
  requireRole("receptionist", "admin"),
  asyncRoute(async (request, response) => {
    const input = z
      .object({
        paidAmount: z.number().finite().min(0),
        paymentMethod: z.enum(["cash", "card", "upi", "insurance", "other"]),
      })
      .strict()
      .parse(request.body);
    const actor = getActor(request);
    const bill = await Bill.findById(
      objectId(routeParam(request.params.billId, "bill"), "bill")
    );
    if (!bill) {
      throw new AppError(404, "BILL_NOT_FOUND", "The bill was not found.");
    }
    if (input.paidAmount < bill.paidAmount || input.paidAmount > bill.amount) {
      throw new AppError(400, "INVALID_PAYMENT_AMOUNT", "Paid amount must be between the current paid amount and the bill total.");
    }
    bill.paidAmount = input.paidAmount;
    bill.paymentMethod = input.paymentMethod;
    bill.status = input.paidAmount === bill.amount ? "paid" : input.paidAmount > 0 ? "partial" : "unpaid";
    bill.paidAt = input.paidAmount > 0 ? new Date() : undefined;
    await bill.save();
    await writeAudit(actor.userId, actor.role, "bill.payment_recorded", "bill", bill._id.toString());
    response.json({ status: bill.status, paidAmount: bill.paidAmount });
  })
);

router.get(
  "/reports/daily",
  requireRole("receptionist", "admin"),
  asyncRoute(async (request, response) => {
    const query = z
      .object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
      .parse(request.query);
    const dateCheck = new Date(`${query.date}T12:00:00Z`);
    if (
      Number.isNaN(dateCheck.getTime()) ||
      dateCheck.toISOString().slice(0, 10) !== query.date
    ) {
      throw new AppError(400, "INVALID_REPORT_DATE", "Select a valid report date.");
    }
    const start = new Date(`${query.date}T00:00:00+05:30`);
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    const [appointments, statuses, revenue] = await Promise.all([
      Appointment.find({ startsAt: { $gte: start, $lt: end } })
        .sort({ startsAt: 1 })
        .select("startsAt status tokenNumber")
        .lean(),
      Appointment.aggregate([
        { $match: { startsAt: { $gte: start, $lt: end } } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      Bill.aggregate([
        { $match: { createdAt: { $gte: start, $lt: end } } },
        { $group: { _id: null, billed: { $sum: "$amount" }, collected: { $sum: "$paidAmount" } } },
      ]),
    ]);
    response.json({
      date: query.date,
      appointments: appointments.map((item) => ({
        id: item._id.toString(),
        startsAt: item.startsAt.toISOString(),
        status: item.status,
        tokenNumber: item.tokenNumber,
      })),
      statuses: Object.fromEntries(statuses.map((item) => [item._id, item.count])),
      revenue: { billed: revenue[0]?.billed ?? 0, collected: revenue[0]?.collected ?? 0 },
    });
  })
);

router.get(
  "/notifications",
  asyncRoute(async (request, response) => {
    const actor = getActor(request);
    const notifications = await Notification.find({ userId: actor.userId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    response.json({
      notifications: notifications.map((item) => ({
        id: item._id.toString(),
        title: item.title,
        body: item.body,
        category: item.category,
        read: Boolean(item.readAt),
        createdAt: item.createdAt.toISOString(),
      })),
    });
  })
);

router.patch(
  "/notifications/:notificationId/read",
  asyncRoute(async (request, response) => {
    const actor = getActor(request);
    const item = await Notification.findOneAndUpdate(
      {
        _id: objectId(routeParam(request.params.notificationId, "notification"), "notification"),
        userId: actor.userId,
      },
      { $set: { readAt: new Date() } },
      { returnDocument: "after" }
    );
    if (!item) {
      throw new AppError(404, "NOTIFICATION_NOT_FOUND", "The notification was not found.");
    }
    response.json({ read: true });
  })
);

export { router as hospitalRoutes };
