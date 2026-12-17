# Meridian Care

Meridian Care is a role-aware hospital management portal built on the existing React/Vite client and Express/Mongoose API. Hospital data is stored in MongoDB; the frontend does not use browser storage as a database. Authentication uses server-side JWT session records, an HttpOnly session cookie, and the MSG91 OTP Widget integration.

## Requirements

- Node.js 20.19+ (or 22.12+) and npm
- MongoDB Atlas URI with network access from this machine
- MSG91 Widget credentials only when real SMS delivery is explicitly enabled

## Local setup

1. Copy `server/.env.example` to `server/.env`.
2. Set `MONGO_URI`, `JWT_SECRET` (at least 32 characters), and `CLIENT_URL=http://localhost:5173`.
3. If an Atlas database username or password contains reserved URL characters, percent-encode the credentials. For example, encode `@` as `%40`; do not encode the whole connection URI.
4. Install dependencies:

   ```powershell
   Set-Location 'C:\Users\Dell\Meridian-care\server'
   npm install
   Set-Location 'C:\Users\Dell\Meridian-care\client'
   npm install
   ```

5. Start the API and frontend in separate PowerShell terminals:

   ```powershell
   Set-Location 'C:\Users\Dell\Meridian-care\server'
   npm run dev
   ```

   ```powershell
   Set-Location 'C:\Users\Dell\Meridian-care\client'
   npm run dev
   ```

   The API listens on port `5000`; Vite listens on `5173` and proxies `/api` to `http://127.0.0.1:5000`.

The API seeds the required hospital departments idempotently after connecting to MongoDB. Verify connectivity at `http://127.0.0.1:5000/api/health`; a healthy response reports `"database":"connected"`.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | `development`, `test`, or `production` |
| `PORT` | API port; defaults to `5000` |
| `CLIENT_URL` | Allowed client origin |
| `MONGO_URI` | Private MongoDB connection URI |
| `MONGO_DNS_SERVERS` | Optional comma-separated DNS server IPs |
| `JWT_SECRET` | Private signing secret (minimum 32 characters) |
| `JWT_EXPIRES_IN` | Session lifetime such as `30m` |
| `DEV_OTP_ENABLED` | Development-only terminal OTP mode; must be off in production |
| `MSG91_SEND_ENABLED` | Explicit switch for real MSG91 Widget SMS sending; defaults to `false` |
| `MSG91_AUTH_KEY` | Server-only MSG91 key |
| `MSG91_WIDGET_ID` | Public Widget identifier |
| `MSG91_WIDGET_PUBLIC_TOKEN` | Widget token intended for the browser |
| `OTP_EXPIRES_SECONDS` | Challenge expiry |
| `OTP_RESEND_COOLDOWN_SECONDS` | Resend cooldown |
| `OTP_MAX_ATTEMPTS` | Maximum verification attempts |
| `OTP_MAX_RESENDS` | Maximum resend requests |
| `BOOTSTRAP_ADMIN_NAME` | One-time admin initialization name |
| `BOOTSTRAP_ADMIN_EMAIL` | One-time admin initialization email |
| `BOOTSTRAP_ADMIN_MOBILE` | One-time admin initialization mobile |
| `BOOTSTRAP_ADMIN_PASSWORD` | Unique one-time admin password (14+ characters) |

`MSG91_TEMPLATE_ID` is not used by the current OTP Widget integration. Never place server secrets in the client or commit `server/.env`.

## Initial accounts and development data

Set the four `BOOTSTRAP_ADMIN_*` values in `server/.env`, then run:

```powershell
Set-Location 'C:\Users\Dell\Meridian-care\server'
npm run seed:admin
```

The script creates one active admin, hashes its password, refuses to run if an admin already exists, and does not send SMS. Remove the bootstrap values after the one-time setup. Admin-created staff accounts receive database-assigned roles; public registration creates patient accounts only.

For development-only fictional doctors, run `npm run seed:demo` with `NODE_ENV=development`. Their names and profiles are clearly marked as demo data; the seed command refuses to run in other environments. No demo passwords or default patient accounts are created.

Automated authentication tests mock MSG91 responses and do not send SMS. Keep `DEV_OTP_ENABLED=false`; manual registration and sign-in use the real MSG91 Widget when `MSG91_SEND_ENABLED=true`. Do not test live delivery without the account holder's permission.

## Included workflows

- Patient sign-up with matching password confirmation, mobile OTP verification and sign-in after registration
- Database-assigned role login, HttpOnly cookie sessions, logout and server-side role checks; dashboards are available at `/<role>/dashboard`
- Doctor directory, department filters, availability slots, booking, cancellation and rescheduling
- Receptionist appointment confirmation, check-in tokens, patient search and billing
- Doctor appointment status, assigned-patient list, consultation notes and prescriptions
- Patient profile, appointment history, prescriptions, medical records, billing and notifications
- Admin staff and doctor management, department management, reports and audit logs
- Database-level unique active doctor/time-slot index to prevent concurrent double-booking

Clinical record and prescription routes are limited to the patient or a doctor with an assigned consultation. Receptionist APIs do not expose clinical records.

## Checks

```powershell
Set-Location 'C:\Users\Dell\Meridian-care\server'
npm test
npm run build

Set-Location 'C:\Users\Dell\Meridian-care\client'
npm run lint
npm run build
```

The automated MSG91 tests mock `fetch`; they do not call MSG91 or send messages. Registration and role-specific data workflows require a working MongoDB connection to exercise end-to-end.
