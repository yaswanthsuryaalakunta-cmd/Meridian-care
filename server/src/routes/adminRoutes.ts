import bcrypt from "bcrypt";
import { Router } from "express";
import type { Request, RequestHandler, Response } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { authenticate, requireRole } from "../middleware/authenticate.js";
import { Appointment } from "../models/Appointment.js";
import { AuditLog } from "../models/AuditLog.js";
import { Bill } from "../models/Bill.js";
import { Department } from "../models/Department.js";
import { Doctor } from "../models/Doctor.js";
import { User } from "../models/User.js";
import { StaffIdentity } from "../models/StaffIdentity.js";
import { normalizeIndianMobile } from "../services/authService.js";
import { getActor, isDuplicateKeyError, writeAudit } from "../services/hospitalService.js";
import { AppError } from "../utils/errors.js";

const router = Router();
const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i);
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

function throwDuplicate(error: unknown, message: string): never {
  if (isDuplicateKeyError(error)) {
    throw new AppError(409, "DUPLICATE_RESOURCE", message);
  }
  throw error;
}

router.use(authenticate, requireRole("admin"));

router.post(
  "/staff-identities",
  asyncRoute(async (request, response) => {
    const schema = z
      .object({
        email: z.string().trim().email().max(254),
        role: z.enum(["doctor", "receptionist"]),
        employeeId: z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/),
        departmentId: objectIdSchema,
        specialization: z.string().trim().min(2).max(100).optional(),
        medicalRegistrationNumber: z.string().trim().min(3).max(60).regex(/^[A-Za-z0-9][A-Za-z0-9./-]*$/).optional(),
      })
      .strict()
      .superRefine((input, context) => {
        if (
          input.role === "doctor" &&
          (!input.specialization || !input.medicalRegistrationNumber)
        ) {
          context.addIssue({
            code: "custom",
            message: "Doctor identity records require a specialization and medical registration number.",
          });
        }
        if (
          input.role === "receptionist" &&
          (input.specialization || input.medicalRegistrationNumber)
        ) {
          context.addIssue({
            code: "custom",
            message: "Receptionist identity records cannot include doctor-only credentials.",
          });
        }
      });
    const input = schema.parse(request.body);
    const actor = getActor(request);
    const email = input.email.trim().toLowerCase();
    const employeeId = input.employeeId.trim();
    const department = await Department.findOne({
      _id: objectId(input.departmentId, "department"),
      isActive: true,
    }).select("_id");
    if (!department) {
      throw new AppError(404, "DEPARTMENT_NOT_FOUND", "The selected department was not found.");
    }

    const existingAccount = await User.findOne({
      $or: [{ email }, { employeeId }],
    }).select("_id role email employeeId departmentId specialization medicalRegistrationNumber");
    if (
      existingAccount &&
      !(
        existingAccount.role === input.role &&
        existingAccount.email === email &&
        existingAccount.employeeId === employeeId &&
        existingAccount.departmentId?.toString() === department._id.toString() &&
        existingAccount.specialization === input.specialization &&
        existingAccount.medicalRegistrationNumber === input.medicalRegistrationNumber
      )
    ) {
      throw new AppError(409, "STAFF_IDENTITY_EXISTS", "The email or employee ID is already associated with another account.");
    }
    const verifiedAt = new Date();
    let identity;
    try {
      identity = await StaffIdentity.create({
        email,
        employeeId,
        role: input.role,
        hospitalId: actor.hospitalId,
        departmentId: department._id,
        ...(input.role === "doctor"
          ? {
              specialization: input.specialization,
              medicalRegistrationNumber: input.medicalRegistrationNumber,
            }
          : {}),
        verifiedBy: actor.userId,
        verifiedAt,
      });
    } catch (error) {
      throwDuplicate(error, "A staff identity record already exists for this email or employee ID.");
    }
    await writeAudit(actor.userId, actor.role, "staff.identity_verified", "staff-identity", identity._id.toString(), {
      role: input.role,
      email,
      employeeId,
    });
    response.status(201).json({
      staffIdentity: {
        id: identity._id.toString(),
        email: identity.email,
        role: identity.role,
        employeeId: identity.employeeId,
        verifiedAt: identity.verifiedAt.toISOString(),
      },
    });
  })
);

router.get(
  "/users",
  asyncRoute(async (request, response) => {
    const query = z
      .object({
        role: z.enum(["patient", "doctor", "receptionist", "admin"]).optional(),
        status: z.enum(["unverified", "active", "pending", "rejected", "inactive"]).optional(),
        q: z.string().trim().max(80).optional(),
      })
      .parse(request.query);
    const filter: Record<string, unknown> = {
      hospitalId: getActor(request).hospitalId,
    };
    if (query.role) filter.role = query.role;
    if (query.status) filter.status = query.status;
    if (query.q) {
      filter.name = {
        $regex: query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        $options: "i",
      };
    }
    const users = await User.find(filter)
      .select("name email mobile role status approvalStatus employeeId medicalRegistrationNumber specialization createdAt")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    response.json({
      users: users.map((user) => ({
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        mobileMasked: `+91 ••••• ${user.mobile.slice(-4)}`,
        role: user.role,
        status: user.status,
        approvalStatus: user.approvalStatus,
        employeeId: user.employeeId,
        medicalRegistrationNumber: user.medicalRegistrationNumber,
        specialization: user.specialization,
        createdAt: user.createdAt.toISOString(),
      })),
    });
  })
);

router.post(
  "/staff",
  asyncRoute(async (request, response) => {
    const schema = z
      .object({
        name: z.string().trim().min(2).max(100),
        email: z.string().trim().email().max(254),
        mobile: z.string().trim().min(10).max(18),
        password: z.string().min(12).max(72),
        role: z.enum(["doctor", "receptionist"]),
        employeeId: z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/),
        departmentId: objectIdSchema,
        specialization: z.string().trim().max(100).optional(),
        medicalRegistrationNumber: z.string().trim().min(3).max(60).regex(/^[A-Za-z0-9][A-Za-z0-9./-]*$/).optional(),
        credentials: z.string().trim().max(120).optional(),
        consultationFee: z.number().finite().min(0).optional(),
      })
      .strict()
      .superRefine((input, context) => {
        if (
          input.role === "receptionist" &&
          (input.specialization || input.medicalRegistrationNumber)
        ) {
          context.addIssue({
            code: "custom",
            message: "Receptionist accounts must not include doctor-only credentials.",
          });
        }
      });
    const input = schema.parse(request.body);
    if (Buffer.byteLength(input.password, "utf8") > 72) {
      throw new AppError(400, "INVALID_PASSWORD", "Password must not exceed 72 UTF-8 bytes.");
    }
    if (
      input.role === "doctor" &&
      (!input.specialization?.trim() || !input.medicalRegistrationNumber)
    ) {
      throw new AppError(400, "DOCTOR_PROFILE_REQUIRED", "Doctors require a department, specialization and medical registration number.");
    }

    const actor = getActor(request);
    const department = await Department.findOne({
      _id: objectId(input.departmentId, "department"),
      isActive: true,
    });
    if (!department) {
      throw new AppError(404, "DEPARTMENT_NOT_FOUND", "The selected department was not found.");
    }
    const email = input.email.toLowerCase();
    const mobile = normalizeIndianMobile(input.mobile);
    const employeeId = input.employeeId.trim();
    const existingIdentity = await StaffIdentity.findOne({
      hospitalId: actor.hospitalId,
      $or: [{ email }, { employeeId }],
    });
    if (
      existingIdentity &&
      !(
        existingIdentity.email === email &&
        existingIdentity.employeeId === employeeId &&
        existingIdentity.role === input.role &&
        existingIdentity.departmentId.equals(department._id) &&
        existingIdentity.specialization === input.specialization &&
        existingIdentity.medicalRegistrationNumber === input.medicalRegistrationNumber
      )
    ) {
      throw new AppError(409, "STAFF_IDENTITY_EXISTS", "The email or employee ID is associated with a different verified staff identity.");
    }
    let user;
    try {
      user = await User.create({
        name: input.name,
        email,
        mobile,
        passwordHash: await bcrypt.hash(input.password, 12),
        role: input.role,
        status: "active",
        hospitalId: actor.hospitalId,
        employeeId,
        departmentId: department._id,
        ...(input.role === "doctor"
          ? {
              specialization: input.specialization,
              medicalRegistrationNumber: input.medicalRegistrationNumber,
            }
          : {}),
        phoneVerifiedAt: undefined,
      });
    } catch (error) {
      throwDuplicate(error, "A user with this email or mobile number already exists.");
    }

    let createdIdentity: { _id: Types.ObjectId } | null = null;
    try {
      if (!existingIdentity) {
        createdIdentity = await StaffIdentity.create({
          email,
          employeeId,
          role: input.role,
          hospitalId: actor.hospitalId,
          departmentId: department._id,
          ...(input.role === "doctor"
            ? {
                specialization: input.specialization,
                medicalRegistrationNumber: input.medicalRegistrationNumber,
              }
            : {}),
          verifiedBy: actor.userId,
          verifiedAt: new Date(),
        });
      }
      if (input.role === "doctor") {
        await Doctor.create({
          userId: user._id,
          name: user.name,
          departmentId: department._id,
          specialization: input.specialization,
          medicalRegistrationNumber: input.medicalRegistrationNumber,
          employeeId: input.employeeId,
          credentials: input.credentials ?? "",
          consultationFee: input.consultationFee ?? 0,
          isActive: true,
          isDemo: false,
          availability: [],
        });
      }
    } catch (error) {
      if (createdIdentity) {
        await StaffIdentity.deleteOne({ _id: createdIdentity._id });
      }
      await User.deleteOne({ _id: user._id });
      throwDuplicate(error, "A staff identity record already exists for this email or employee ID.");
    }

    await writeAudit(actor.userId, actor.role, "staff.created", "user", user._id.toString(), {
      role: user.role,
    });
    response.status(201).json({
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    });
  })
);

router.patch(
  "/users/:userId/status",
  asyncRoute(async (request, response) => {
    const input = z
      .object({ status: z.enum(["active", "inactive"]) })
      .strict()
      .parse(request.body);
    const actor = getActor(request);
    const targetId = objectId(routeParam(request.params.userId, "user"), "user");
    if (targetId.equals(actor.userId) && input.status !== "active") {
      throw new AppError(400, "CANNOT_DEACTIVATE_SELF", "You cannot deactivate your own admin account.");
    }
    const existing = await User.findOne({
      _id: targetId,
      hospitalId: actor.hospitalId,
    });
    if (!existing) {
      throw new AppError(404, "USER_NOT_FOUND", "The account was not found.");
    }
    if (
      input.status === "active" &&
      (existing.role === "doctor" || existing.role === "receptionist") &&
      !existing.phoneVerifiedAt
    ) {
      throw new AppError(409, "PHONE_VERIFICATION_REQUIRED", "Staff must verify their phone before activation.");
    }
    const user = await User.findOneAndUpdate(
      { _id: targetId, hospitalId: actor.hospitalId },
      { $set: { status: input.status } },
      { returnDocument: "after" }
    ).select("_id name email role status");
    if (!user) {
      throw new AppError(404, "USER_NOT_FOUND", "The account was not found.");
    }
    await writeAudit(actor.userId, actor.role, "user.status_changed", "user", user._id.toString(), {
      status: user.status,
      role: user.role,
    });
    response.json({
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    });
  })
);

router.get(
  "/doctors",
  asyncRoute(async (_request, response) => {
    const doctors = await Doctor.find().sort({ name: 1 }).lean();
    response.json({
      doctors: doctors.map((doctor) => ({
        id: doctor._id.toString(),
        userId: doctor.userId?.toString(),
        name: doctor.name,
        departmentId: doctor.departmentId.toString(),
        specialization: doctor.specialization,
        credentials: doctor.credentials,
        consultationFee: doctor.consultationFee,
        availability: doctor.availability,
        isActive: doctor.isActive,
        isDemo: doctor.isDemo,
      })),
    });
  })
);

router.patch(
  "/doctors/:doctorId",
  asyncRoute(async (request, response) => {
    const schema = z
      .object({
        name: z.string().trim().min(2).max(100).optional(),
        departmentId: objectIdSchema.optional(),
        specialization: z.string().trim().min(1).max(100).optional(),
        credentials: z.string().trim().max(120).optional(),
        bio: z.string().trim().max(1000).optional(),
        consultationFee: z.number().finite().min(0).optional(),
        isActive: z.boolean().optional(),
      })
      .strict();
    const input = schema.parse(request.body);
    const actor = getActor(request);
    const doctor = await Doctor.findById(
      objectId(routeParam(request.params.doctorId, "doctor"), "doctor")
    );
    if (!doctor) {
      throw new AppError(404, "DOCTOR_NOT_FOUND", "The doctor profile was not found.");
    }
    if (input.departmentId) {
      const department = await Department.findOne({
        _id: objectId(input.departmentId, "department"),
        isActive: true,
      });
      if (!department) {
        throw new AppError(404, "DEPARTMENT_NOT_FOUND", "The selected department was not found.");
      }
      doctor.departmentId = department._id;
    }
    if (input.name !== undefined) doctor.name = input.name;
    if (input.specialization !== undefined) doctor.specialization = input.specialization;
    if (input.credentials !== undefined) doctor.credentials = input.credentials;
    if (input.bio !== undefined) doctor.bio = input.bio;
    if (input.consultationFee !== undefined) doctor.consultationFee = input.consultationFee;
    if (input.isActive !== undefined) doctor.isActive = input.isActive;
    await doctor.save();
    await writeAudit(actor.userId, actor.role, "doctor.updated", "doctor", doctor._id.toString());
    response.json({ updated: true });
  })
);

router.get(
  "/departments",
  asyncRoute(async (_request, response) => {
    const departments = await Department.find().sort({ name: 1 }).lean();
    response.json({
      departments: departments.map((department) => ({
        id: department._id.toString(),
        name: department.name,
        description: department.description,
        isActive: department.isActive,
      })),
    });
  })
);

router.post(
  "/departments",
  asyncRoute(async (request, response) => {
    const input = z
      .object({
        name: z.string().trim().min(2).max(80),
        description: z.string().trim().max(300).default(""),
      })
      .strict()
      .parse(request.body);
    const actor = getActor(request);
    let department;
    try {
      department = await Department.create(input);
    } catch (error) {
      throwDuplicate(error, "A department with this name already exists.");
    }
    await writeAudit(actor.userId, actor.role, "department.created", "department", department._id.toString());
    response.status(201).json({
      department: {
        id: department._id.toString(),
        name: department.name,
        description: department.description,
        isActive: department.isActive,
      },
    });
  })
);

router.patch(
  "/departments/:departmentId",
  asyncRoute(async (request, response) => {
    const input = z
      .object({
        name: z.string().trim().min(2).max(80).optional(),
        description: z.string().trim().max(300).optional(),
        isActive: z.boolean().optional(),
      })
      .strict()
      .parse(request.body);
    const actor = getActor(request);
    let department;
    try {
      department = await Department.findByIdAndUpdate(
        objectId(routeParam(request.params.departmentId, "department"), "department"),
        { $set: input },
        { returnDocument: "after", runValidators: true }
      );
    } catch (error) {
      throwDuplicate(error, "A department with this name already exists.");
    }
    if (!department) {
      throw new AppError(404, "DEPARTMENT_NOT_FOUND", "The department was not found.");
    }
    await writeAudit(actor.userId, actor.role, "department.updated", "department", department._id.toString());
    response.json({ updated: true });
  })
);

router.get(
  "/audit-logs",
  asyncRoute(async (request, response) => {
    const query = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).default(50),
        before: z.string().datetime().optional(),
      })
      .parse(request.query);
    const logs = await AuditLog.find(
      query.before ? { createdAt: { $lt: new Date(query.before) } } : {}
    )
      .sort({ createdAt: -1 })
      .limit(query.limit)
      .lean();
    response.json({
      logs: logs.map((log) => ({
        id: log._id.toString(),
        actorId: log.actorId.toString(),
        actorRole: log.actorRole,
        action: log.action,
        entity: log.entity,
        entityId: log.entityId,
        createdAt: log.createdAt.toISOString(),
      })),
    });
  })
);

router.get(
  "/reports/daily",
  asyncRoute(async (request, response) => {
    const query = z
      .object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
      .parse(request.query);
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

export { router as adminRoutes };
