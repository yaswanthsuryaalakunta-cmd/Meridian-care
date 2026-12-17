import assert from "node:assert/strict";
import test from "node:test";
import { registrationSchema } from "./authValidation.js";

const common = {
  name: "Jordan Lee",
  email: "jordan@example.com",
  mobile: "9876543210",
  password: "A-secure-password-123",
};
test("patient registration keeps the existing public signup shape", () => {
  assert.equal(registrationSchema.parse(common).role, "patient");
});

test("doctor signup requires department, medical registration and specialization; employee ID is optional for demo signup", () => {
  assert.throws(() => registrationSchema.parse({ ...common, role: "doctor" }));
  const parsed = registrationSchema.parse({
    ...common,
    role: "doctor",
    departmentId: "507f1f77bcf86cd799439011",
    medicalRegistrationNumber: "MCI/12345",
    specialization: "Cardiology",
  });
  assert.equal(parsed.role, "doctor");
});

test("receptionist signup accepts only the five basic registration fields", () => {
  assert.equal(registrationSchema.parse({
    ...common,
    role: "receptionist",
  }).role, "receptionist");
  assert.throws(() => registrationSchema.parse({
    ...common,
    role: "receptionist",
    departmentId: "507f1f77bcf86cd799439011",
  }));
  assert.throws(() => registrationSchema.parse({
    ...common,
    role: "receptionist",
    employeeId: "REC-104",
  }));
});

test("a client cannot request an administrator account or attach staff fields to patient signup", () => {
  assert.throws(() => registrationSchema.parse({ ...common, role: "admin" }));
  assert.throws(() => registrationSchema.parse({ ...common, employeeId: "REC-104" }));
});
