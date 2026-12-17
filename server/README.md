# Meridian Care API

The Express/TypeScript API uses the existing MongoDB connection, Mongoose models, JWT sessions, and MSG91 OTP Widget integration. It listens on port `5000` by default. Configuration, setup, roles, and the complete route overview are documented in the [project README](../README.md).

## Commands

```powershell
Set-Location 'C:\Users\Dell\Meridian-care\server'
npm run dev
npm test
npm run build
```

The one-time admin bootstrap is `npm run seed:admin`. `npm run seed:demo` inserts clearly labelled fictional doctor profiles only when `NODE_ENV=development`.

## Route groups

- `/api/auth` — patient registration, sign-in OTP, MSG91 Widget token verification, session lookup and logout
- `/api/departments`, `/api/doctors` — active department directory, doctors and available time slots
- `/api/dashboard`, `/api/appointments` — role-scoped dashboard and appointment workflows
- `/api/patients`, `/api/prescriptions`, `/api/medical-records` — access-controlled patient and clinical data
- `/api/billing`, `/api/notifications`, `/api/reports/daily` — front-desk and patient services
- `/api/admin` — admin-only staff, department, doctor, report and audit operations

All writes are validated server-side. Clinical records are not accessible to receptionists. The database enforces uniqueness for active doctor/time slots.
