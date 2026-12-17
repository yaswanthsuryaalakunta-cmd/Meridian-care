import { z } from "zod";

export const passwordSchema = z
  .string()
  .min(8)
  .max(72)
  .refine((value) => Buffer.byteLength(value, "utf8") <= 72);

const registrationBase = {
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254),
  mobile: z.string().trim().min(10).max(18),
  password: passwordSchema,
};

const roleRegistrationSchema = z.discriminatedUnion("role", [
  z.object({ ...registrationBase, role: z.literal("patient") }).strict(),
  z.object({ ...registrationBase, role: z.literal("receptionist") }).strict(),
  z
    .object({
      ...registrationBase,
      role: z.literal("doctor"),
      employeeId: z
        .string()
        .trim()
        .min(2)
        .max(40)
        .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/)
        .optional(),
      medicalRegistrationNumber: z
        .string()
        .trim()
        .min(3)
        .max(60)
        .regex(/^[A-Za-z0-9][A-Za-z0-9./-]*$/),
      specialization: z.string().trim().min(2).max(100),
      departmentId: z.string().regex(/^[a-f\d]{24}$/i),
    })
    .strict(),
]);

export type RegisterInput = z.infer<typeof roleRegistrationSchema>;

export const registrationSchema = z.preprocess(
  (value: unknown) =>
    typeof value === "object" &&
    value !== null &&
    !("role" in value)
      ? { ...value, role: "patient" }
      : value,
  roleRegistrationSchema
);

export const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  mobile: z.string().trim().min(10).max(18),
  password: passwordSchema,
});
