import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  Activity,
  AlarmClock,
  ArrowRight,
  ArrowUpRight,
  BadgeIndianRupee,
  Bell,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock3,
  FileHeart,
  HeartPulse,
  LoaderCircle,
  Mail,
  Plus,
  Search,
  ShieldCheck,
  Stethoscope,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import { Link, useOutletContext } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import { dashboardPath } from "../auth/otpProvider";
import type { ApiRole } from "../auth/otpProvider";
import { apiRequest } from "../services/api";
import type { WorkspaceOutlet } from "../layouts/DashboardLayout";

type Section =
  | "overview"
  | "appointments"
  | "doctors"
  | "patients"
  | "prescriptions"
  | "records"
  | "billing"
  | "notifications"
  | "profile"
  | "availability"
  | "staff"
  | "departments"
  | "reports"
  | "audit";

interface AppointmentItem {
  id: string;
  patientId: string;
  patientName: string;
  patientMobileMasked: string;
  doctorId: string;
  doctorName: string;
  specialization: string;
  departmentId: string;
  startsAt: string;
  endsAt: string;
  status: string;
  reason?: string;
  rejectionReason?: string;
  tokenNumber?: number;
}

interface DoctorItem {
  id: string;
  userId?: string;
  name: string;
  departmentId: string;
  departmentName?: string;
  specialization: string;
  credentials?: string;
  bio?: string;
  consultationFee: number;
  availability?: Array<{ weekday: number; startTime: string; endTime: string; slotMinutes: number }>;
  isDemo?: boolean;
  isActive?: boolean;
}

interface PatientItem {
  id?: string;
  name: string;
  email: string;
  mobileMasked: string;
  lastAppointment?: string;
  lastStatus?: string;
}

interface UserItem {
  id: string;
  name: string;
  email: string;
  mobileMasked?: string;
  role: ApiRole;
  status: string;
  employeeId?: string;
  medicalRegistrationNumber?: string;
  specialization?: string;
  createdAt: string;
}

interface DepartmentItem {
  id: string;
  name: string;
  description: string;
  isActive?: boolean;
}

interface DashboardData {
  role: ApiRole;
  stats: Record<string, number>;
  appointments?: AppointmentItem[];
}

interface WorkspaceData {
  dashboard?: DashboardData;
  appointments?: AppointmentItem[];
  doctors?: DoctorItem[];
  patients?: PatientItem[];
  prescriptions?: Array<{ id: string; appointmentId: string; items: Array<Record<string, string>>; notes: string; createdAt: string }>;
  records?: Array<{ id: string; title: string; category: string; description: string; recordedAt: string }>;
  bills?: Array<{ id: string; invoiceNumber: string; description: string; amount: number; paidAmount: number; status: string; createdAt: string }>;
  notifications?: Array<{ id: string; title: string; body: string; category: string; read: boolean; createdAt: string }>;
  profile?: Record<string, string>;
  availability?: Array<{ weekday: number; startTime: string; endTime: string; slotMinutes: number }>;
  users?: UserItem[];
  departments?: DepartmentItem[];
  logs?: Array<{ id: string; actorId: string; actorRole: string; action: string; entity: string; entityId?: string; createdAt: string }>;
  dailyReport?: {
    date: string;
    appointments: Array<{ id: string; startsAt: string; status: string; tokenNumber?: number }>;
    statuses: Record<string, number>;
    revenue: { billed: number; collected: number };
  };
}

const sectionInfo: Record<Section, { title: string; description: string; kicker: string }> = {
  overview: { title: "Good to see you", description: "Here is your care activity and the things that need your attention.", kicker: "Your workspace" },
  appointments: { title: "Appointments", description: "Coordinate appointment requests and keep every visit moving smoothly.", kicker: "Care coordination" },
  doctors: { title: "Find the right care", description: "Explore specialties and book a time that works for you.", kicker: "Care team" },
  patients: { title: "Patient directory", description: "Find registered patients and manage front-desk visits.", kicker: "Front desk" },
  prescriptions: { title: "Prescriptions", description: "Review medication plans from your care team.", kicker: "Clinical care" },
  records: { title: "Medical records", description: "A private history of your visits and shared health documents.", kicker: "Your health" },
  billing: { title: "Billing & payments", description: "Review balances and record payments securely.", kicker: "Patient services" },
  notifications: { title: "Notifications", description: "Updates about your care and account activity.", kicker: "Inbox" },
  profile: { title: "Profile settings", description: "Keep your details current so care teams can reach you.", kicker: "Account" },
  availability: { title: "Doctor availability", description: "Manage the weekly hours available for patient bookings.", kicker: "Schedule" },
  staff: { title: "Staff accounts", description: "Create staff access and keep account status up to date.", kicker: "Administration" },
  departments: { title: "Departments", description: "Manage hospital services available for appointment booking.", kicker: "Administration" },
  reports: { title: "Hospital reports", description: "Daily appointment activity and payment collection.", kicker: "Analytics" },
  audit: { title: "Audit logs", description: "Review a chronological record of administrative actions.", kicker: "Governance" },
};

const roleLabels: Record<ApiRole, string> = {
  patient: "Patient",
  doctor: "Doctor",
  receptionist: "Receptionist",
  admin: "Administrator",
};

const statDefinitions: Record<ApiRole, Array<{ key: string; label: string; icon: typeof CalendarDays; tone: string; helper: string }>> = {
  patient: [
    { key: "upcomingAppointments", label: "Upcoming visits", icon: CalendarDays, tone: "", helper: "Scheduled with your care team" },
    { key: "prescriptions", label: "Prescriptions", icon: ClipboardList, tone: "blue", helper: "Available in your records" },
    { key: "medicalRecords", label: "Medical records", icon: FileHeart, tone: "purple", helper: "Shared with your care team" },
    { key: "unpaidBills", label: "Open bills", icon: BadgeIndianRupee, tone: "gold", helper: "Ready for review" },
  ],
  doctor: [
    { key: "todayAppointments", label: "Today's visits", icon: CalendarDays, tone: "", helper: "On your schedule" },
    { key: "assignedPatients", label: "Assigned patients", icon: UsersRound, tone: "blue", helper: "With a care relationship" },
    { key: "totalAppointments", label: "Total appointments", icon: ClipboardList, tone: "purple", helper: "Across your schedule" },
    { key: "unreadNotifications", label: "Notifications", icon: Bell, tone: "gold", helper: "Unread updates" },
  ],
  receptionist: [
    { key: "todayAppointments", label: "Today's appointments", icon: CalendarDays, tone: "", helper: "Visits scheduled today" },
    { key: "waitingQueue", label: "Waiting queue", icon: Clock3, tone: "gold", helper: "Checked in for care" },
    { key: "patients", label: "Registered patients", icon: UsersRound, tone: "blue", helper: "Active patient accounts" },
    { key: "availableDoctors", label: "Available doctors", icon: Stethoscope, tone: "purple", helper: "Active care team" },
  ],
  admin: [
    { key: "patients", label: "Total patients", icon: UsersRound, tone: "", helper: "Active patient accounts" },
    { key: "doctors", label: "Doctors", icon: Stethoscope, tone: "blue", helper: "Profiles in the directory" },
    { key: "appointments", label: "Appointments", icon: CalendarDays, tone: "purple", helper: "All-time visits" },
    { key: "revenue", label: "Revenue collected", icon: BadgeIndianRupee, tone: "gold", helper: "Recorded payments" },
  ],
};

function todayInput() {
  return indiaDateInput(new Date());
}

function indiaDateInput(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function nextIndiaDate() {
  const [year, month, day] = todayInput().split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1, 12)).toISOString().slice(0, 10);
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      }).format(date);
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

function prettyStatus(value: string) {
  return value.replaceAll("_", " ");
}

function Status({ value }: { value: string }) {
  return <span className={`status-pill status-${value}`}>{prettyStatus(value)}</span>;
}

function PageHeader({
  section,
  userName,
  children,
}: {
  section: Section;
  userName: string;
  children?: ReactNode;
}) {
  const info = sectionInfo[section];
  return (
    <div className="page-header">
      <div className="page-header-copy">
        <span className="page-eyebrow">{info.kicker}</span>
        <h1 className="page-title">{section === "overview" ? `${info.title}, ${userName.split(" ")[0]}` : info.title}</h1>
        <p className="page-subtitle">{info.description}</p>
      </div>
      {children && <div className="page-actions">{children}</div>}
    </div>
  );
}

function Surface({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="surface-card">
      <div className="surface-card-header">
        <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        {action}
      </div>
      {children}
    </section>
  );
}

function EmptyState({
  icon,
  title,
  message,
  action,
}: {
  icon?: ReactNode;
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-state-icon">{icon ?? <HeartPulse size={19} />}</span>
      <strong>{title}</strong>
      <p>{message}</p>
      {action}
    </div>
  );
}

function AppointmentTable({
  items,
  role,
  onAction,
  onReschedule,
  onPrescription,
  onNote,
}: {
  items: AppointmentItem[];
  role: ApiRole;
  onAction: (item: AppointmentItem, action: string) => void;
  onReschedule?: (item: AppointmentItem) => void;
  onPrescription?: (item: AppointmentItem) => void;
  onNote?: (item: AppointmentItem) => void;
}) {
  if (!items.length) {
    return <EmptyState icon={<CalendarDays size={19} />} title="No appointments yet" message="Appointments will appear here once they are booked." />;
  }
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>{role === "patient" ? "Care team" : "Patient"}</th>
            <th>Date & time</th>
            <th>Status</th>
            <th>Visit details</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td>
                <span className="table-primary">{role === "patient" ? item.doctorName : item.patientName}</span>
                <span className="table-secondary">
                  {role === "patient"
                    ? item.specialization
                    : role === "receptionist"
                      ? `Doctor: ${item.doctorName}`
                      : item.patientMobileMasked}
                </span>
                {role !== "patient" && (
                  <span className="table-secondary">Appointment #{item.id.slice(-8)}</span>
                )}
              </td>
              <td>{formatDate(item.startsAt)}</td>
              <td><Status value={item.status} /></td>
              <td>
                {role === "receptionist"
                  ? <>{item.reason || "No reason provided"}{item.tokenNumber ? <span className="table-secondary">Token {item.tokenNumber}</span> : null}</>
                  : role === "patient" && item.rejectionReason
                    ? item.rejectionReason
                    : item.reason || item.specialization || "Consultation"}
              </td>
              <td>
                <div className="inline-actions">
                  {(role === "doctor" || role === "receptionist" || role === "admin") && ["pending", "rescheduled"].includes(item.status) && (
                    <>
                      <button className="button button-small" onClick={() => onAction(item, role === "receptionist" ? "accept" : "confirm")}>{role === "receptionist" ? "Accept" : "Approve"}</button>
                      <button className="button button-danger button-small" onClick={() => onAction(item, "reject")}>Reject</button>
                    </>
                  )}
                  {role === "receptionist" && ["confirmed", "accepted"].includes(item.status) && (
                    <button className="button button-small" onClick={() => onAction(item, "check_in")}>Check in</button>
                  )}
                  {(role === "receptionist" || role === "admin") && ["pending", "confirmed", "accepted", "rescheduled"].includes(item.status) && (
                    <>
                      <button className="button button-secondary button-small" onClick={() => onReschedule?.(item)}>Reschedule</button>
                      <button className="button button-danger button-small" onClick={() => onAction(item, "cancel")}>Cancel</button>
                    </>
                  )}
                  {role === "doctor" && item.status === "checked_in" && (
                    <button className="button button-small" onClick={() => onAction(item, "start_consultation")}>Start visit</button>
                  )}
                  {role === "doctor" && item.status === "in_consultation" && (
                    <>
                      <button className="button button-secondary button-small" onClick={() => onPrescription?.(item)}>Prescription</button>
                      <button className="button button-secondary button-small" onClick={() => onNote?.(item)}>Add note</button>
                      <button className="button button-small" onClick={() => onAction(item, "complete")}>Complete</button>
                    </>
                  )}
                  {role === "doctor" && item.status === "completed" && (
                    <>
                      <button className="button button-secondary button-small" onClick={() => onPrescription?.(item)}>Prescription</button>
                      <button className="button button-secondary button-small" onClick={() => onNote?.(item)}>Add note</button>
                    </>
                  )}
                  {role === "patient" && ["pending", "confirmed", "accepted", "rescheduled"].includes(item.status) && (
                    <>
                      <button className="button button-secondary button-small" onClick={() => onReschedule?.(item)}>Reschedule</button>
                      <button className="button button-danger button-small" onClick={() => onAction(item, "cancel")}>Cancel</button>
                    </>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BookingDialog({
  initialDoctorId,
  appointment,
  onClose,
  onSubmit,
}: {
  initialDoctorId?: string;
  appointment?: AppointmentItem;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const { user } = useAuth();
  const [doctors, setDoctors] = useState<DoctorItem[]>([]);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [patients, setPatients] = useState<PatientItem[]>([]);
  const [doctorId, setDoctorId] = useState(initialDoctorId ?? appointment?.doctorId ?? "");
  const [departmentId, setDepartmentId] = useState("");
  const [patientId, setPatientId] = useState("");
  const [date, setDate] = useState(nextIndiaDate());
  const [time, setTime] = useState("");
  const [reason, setReason] = useState("");
  const [slots, setSlots] = useState<Array<{ time: string; available: boolean }>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const doctorRequest = apiRequest<{ doctors: DoctorItem[] }>("/doctors");
    const departmentRequest = apiRequest<{ departments: DepartmentItem[] }>("/departments");
    const patientRequest =
      user?.role === "receptionist" || user?.role === "admin"
        ? apiRequest<{ patients: PatientItem[] }>("/patients")
        : Promise.resolve({ patients: [] as PatientItem[] });
    void Promise.all([doctorRequest, departmentRequest, patientRequest])
      .then(([doctorData, departmentData, patientData]) => {
        if (!active) return;
        setDoctors(doctorData.doctors);
        setDepartments(departmentData.departments);
        setPatients(patientData.patients);
        const selectedDoctor = doctorData.doctors.find((doctor) => doctor.id === doctorId);
        const selectedDepartment = selectedDoctor?.departmentId ?? departmentData.departments[0]?.id ?? "";
        setDepartmentId((current) => current || selectedDepartment);
        if (!doctorId) {
          const firstDoctor = doctorData.doctors.find((doctor) => doctor.departmentId === selectedDepartment);
          if (firstDoctor) setDoctorId(firstDoctor.id);
        }
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Unable to load booking options.");
      });
    return () => { active = false; };
  }, [doctorId, user?.role]);

  useEffect(() => {
    let active = true;
    if (!doctorId || !date) {
      return () => { active = false; };
    }
    void apiRequest<{ slots: Array<{ time: string; available: boolean }> }>(
      `/doctors/${encodeURIComponent(doctorId)}/slots?date=${encodeURIComponent(date)}`
    )
      .then((result) => {
        if (active) {
          setSlots(result.slots);
          setTime((current) => result.slots.some((slot) => slot.time === current && slot.available) ? current : "");
        }
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Unable to load appointment slots.");
      });
    return () => { active = false; };
  }, [doctorId, date]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (appointment) {
        await onSubmit({ action: "reschedule", doctorId, date, time });
      } else {
        await onSubmit({
          doctorId,
          ...(user?.role === "receptionist" || user?.role === "admin" ? { patientId } : {}),
          date,
          time,
          reason,
        });
      }
      onClose();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to save the appointment.");
    } finally {
      setBusy(false);
    }
  }

  const departmentDoctors = doctors.filter((doctor) => doctor.departmentId === departmentId);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="booking-title">
        <div className="modal-header">
          <h2 id="booking-title">{appointment ? "Reschedule appointment" : "Book an appointment"}</h2>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={17} /></button>
        </div>
        <div className="modal-body">
          <form onSubmit={submit}>
            <div className="form-grid">
              {(user?.role === "receptionist" || user?.role === "admin") && !appointment && (
                <label className="form-field full">
                  Patient
                  <select className="select-field" value={patientId} onChange={(event) => setPatientId(event.target.value)} required>
                    <option value="">Select a registered patient</option>
                    {patients.map((patient) => <option key={patient.id} value={patient.id}>{patient.name} · {patient.mobileMasked}</option>)}
                  </select>
                </label>
              )}
              <label className="form-field full">
                Department
                <select className="select-field" value={departmentId} onChange={(event) => {
                  const nextDepartmentId = event.target.value;
                  setDepartmentId(nextDepartmentId);
                  const firstDoctor = doctors.find((doctor) => doctor.departmentId === nextDepartmentId);
                  setDoctorId(firstDoctor?.id ?? "");
                }} required>
                  <option value="">Select a department</option>
                  {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                </select>
              </label>
              <label className="form-field full">
                Doctor
                <select className="select-field" value={doctorId} onChange={(event) => setDoctorId(event.target.value)} required>
                  <option value="">Select a doctor</option>
                  {departmentDoctors.map((doctor) => (
                    <option key={doctor.id} value={doctor.id}>{doctor.name} · {doctor.specialization}</option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                Appointment date
                <input className="field" type="date" min={todayInput()} value={date} onChange={(event) => setDate(event.target.value)} required />
              </label>
              <label className="form-field">
                Available time
                <select className="select-field" value={time} onChange={(event) => setTime(event.target.value)} required>
                  <option value="">Choose a time</option>
                  {slots.map((slot) => <option key={slot.time} value={slot.time} disabled={!slot.available}>{slot.time}{slot.available ? "" : " · unavailable"}</option>)}
                </select>
              </label>
              {!appointment && (
                <label className="form-field full">
                  Reason for visit <span className="table-secondary">Optional. Avoid entering sensitive details here.</span>
                  <textarea className="textarea-field" maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Brief appointment reason" />
                </label>
              )}
            </div>
            {!slots.some((slot) => slot.available) && date && doctorId && (
              <div className="info-banner section-spacer"><Clock3 size={16} />No open times on this date. Try another date or doctor.</div>
            )}
            {error && <div className="inline-alert error-alert" role="alert">{error}</div>}
            <div className="form-actions">
              <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
              <button className="button" disabled={busy || !time || ((user?.role === "receptionist" || user?.role === "admin") && !appointment && !patientId)}>
                {busy ? <LoaderCircle className="spin" size={15} /> : <CalendarDays size={15} />}
                {appointment ? "Save new time" : "Book appointment"}
              </button>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}

function PrescriptionDialog({
  appointment,
  onClose,
  onSubmit,
}: {
  appointment: AppointmentItem;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [medication, setMedication] = useState("");
  const [dosage, setDosage] = useState("");
  const [frequency, setFrequency] = useState("");
  const [duration, setDuration] = useState("");
  const [instructions, setInstructions] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await onSubmit({
        appointmentId: appointment.id,
        items: [{ medication, dosage, frequency, duration, instructions }],
        notes,
      });
      onClose();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to save prescription.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="prescription-title">
        <div className="modal-header"><h2 id="prescription-title">Create prescription</h2><button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={17} /></button></div>
        <div className="modal-body">
          <p className="page-subtitle">For {appointment.patientName} · {formatDate(appointment.startsAt)}</p>
          <form className="section-spacer" onSubmit={submit}>
            <div className="form-grid">
              <label className="form-field full">Medication<input className="field" value={medication} onChange={(event) => setMedication(event.target.value)} maxLength={120} required /></label>
              <label className="form-field">Dosage<input className="field" value={dosage} onChange={(event) => setDosage(event.target.value)} maxLength={80} required placeholder="e.g. 1 tablet" /></label>
              <label className="form-field">Frequency<input className="field" value={frequency} onChange={(event) => setFrequency(event.target.value)} maxLength={80} required placeholder="e.g. Twice daily" /></label>
              <label className="form-field">Duration<input className="field" value={duration} onChange={(event) => setDuration(event.target.value)} maxLength={80} required placeholder="e.g. 5 days" /></label>
              <label className="form-field">Instructions<input className="field" value={instructions} onChange={(event) => setInstructions(event.target.value)} maxLength={300} /></label>
              <label className="form-field full">Clinical notes<textarea className="textarea-field" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} /></label>
            </div>
            {error && <div className="inline-alert error-alert">{error}</div>}
            <div className="form-actions">
              <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
              <button className="button" disabled={busy}>{busy ? "Saving..." : "Save prescription"}</button>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}

function ClinicalNoteDialog({
  appointment,
  onClose,
  onSubmit,
}: {
  appointment: AppointmentItem;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [title, setTitle] = useState("Consultation note");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await onSubmit({ appointmentId: appointment.id, title, description, category: "visit" });
      onClose();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to save consultation note.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="note-title">
        <div className="modal-header"><h2 id="note-title">Consultation note</h2><button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={17} /></button></div>
        <div className="modal-body">
          <p className="page-subtitle">For {appointment.patientName}. This note is part of the confidential medical record.</p>
          <form className="section-spacer" onSubmit={submit}>
            <label className="form-field">Title<input className="field" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required /></label>
            <label className="form-field section-spacer">Clinical note<textarea className="textarea-field" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={2000} required /></label>
            {error && <div className="inline-alert error-alert">{error}</div>}
            <div className="form-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button className="button" disabled={busy}>{busy ? "Saving..." : "Save note"}</button></div>
          </form>
        </div>
      </section>
    </div>
  );
}

export function WorkspacePage({ section }: { section: Section }) {
  const { user } = useAuth();
  const { showToast } = useOutletContext<WorkspaceOutlet>();
  const [data, setData] = useState<WorkspaceData>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const mutationLock = useRef(false);
  const hasLoaded = useRef(false);
  const [query, setQuery] = useState("");
  const [selectedDepartment, setSelectedDepartment] = useState("");
  const [bookingDoctor, setBookingDoctor] = useState<string | null>(null);
  const [rescheduling, setRescheduling] = useState<AppointmentItem | null>(null);
  const [prescribing, setPrescribing] = useState<AppointmentItem | null>(null);
  const [noting, setNoting] = useState<AppointmentItem | null>(null);
  const [reportDate, setReportDate] = useState(todayInput());

  const load = useCallback(async (background = false) => {
    if (!user) return;
    if (!background) {
      setLoading(true);
      setLoadError("");
    }
    try {
      let next: WorkspaceData = {};
      if (section === "overview") {
        next.dashboard = await apiRequest<DashboardData>("/dashboard");
      } else if (section === "appointments") {
        const result = await apiRequest<{ appointments: AppointmentItem[] }>("/appointments");
        next.appointments = result.appointments;
      } else if (section === "doctors") {
        if (user.role === "admin") {
          const result = await apiRequest<{ doctors: DoctorItem[] }>("/admin/doctors");
          next.doctors = result.doctors;
          const departments = await apiRequest<{ departments: DepartmentItem[] }>("/admin/departments");
          next.departments = departments.departments;
        } else {
          const result = await apiRequest<{ doctors: DoctorItem[] }>("/doctors");
          next.doctors = result.doctors;
          const departments = await apiRequest<{ departments: DepartmentItem[] }>("/departments");
          next.departments = departments.departments;
        }
      } else if (section === "patients") {
        const path = user.role === "doctor" ? "/patients/assigned" : "/patients";
        const result = await apiRequest<{ patients: PatientItem[] }>(path);
        next.patients = result.patients;
      } else if (section === "prescriptions") {
        const result = await apiRequest<{ prescriptions: NonNullable<WorkspaceData["prescriptions"]> }>("/prescriptions");
        next.prescriptions = result.prescriptions;
      } else if (section === "records") {
        const result = await apiRequest<{ records: NonNullable<WorkspaceData["records"]> }>("/medical-records");
        next.records = result.records;
      } else if (section === "billing") {
        const result = await apiRequest<{ bills: NonNullable<WorkspaceData["bills"]> }>("/billing");
        next.bills = result.bills;
        if (user.role === "receptionist" || user.role === "admin") {
          const patients = await apiRequest<{ patients: PatientItem[] }>("/patients");
          next.patients = patients.patients;
        }
      } else if (section === "notifications") {
        const result = await apiRequest<{ notifications: NonNullable<WorkspaceData["notifications"]> }>("/notifications");
        next.notifications = result.notifications;
      } else if (section === "profile") {
        if (user.role === "patient") {
          const result = await apiRequest<{ patient: Record<string, string> }>("/patients/me");
          next.profile = result.patient;
        } else {
          const result = await apiRequest<{ user: Record<string, string> }>("/auth/me");
          next.profile = result.user;
        }
      } else if (section === "availability") {
        const result = await apiRequest<{ availability: NonNullable<WorkspaceData["availability"]> }>("/doctors/me/availability");
        next.availability = result.availability;
      } else if (section === "staff") {
        const doctors = await apiRequest<{ users: UserItem[] }>("/admin/users?role=doctor");
        const receptionists = await apiRequest<{ users: UserItem[] }>("/admin/users?role=receptionist");
        next.users = [...doctors.users, ...receptionists.users];
        const departments = await apiRequest<{ departments: DepartmentItem[] }>("/admin/departments");
        next.departments = departments.departments;
      } else if (section === "departments") {
        const result = await apiRequest<{ departments: DepartmentItem[] }>("/admin/departments");
        next.departments = result.departments;
      } else if (section === "reports") {
        const path = user.role === "admin" ? "/admin/reports/daily" : "/reports/daily";
        const result = await apiRequest<NonNullable<WorkspaceData["dailyReport"]>>(`${path}?date=${encodeURIComponent(reportDate)}`);
        next.dailyReport = result;
      } else if (section === "audit") {
        const result = await apiRequest<{ logs: NonNullable<WorkspaceData["logs"]> }>("/admin/audit-logs");
        next.logs = result.logs;
      }
      setData(next);
      hasLoaded.current = true;
    } catch (error) {
      if (!background || !hasLoaded.current) {
        setLoadError(error instanceof Error ? error.message : "Unable to load this page.");
      }
    } finally {
      if (!background) setLoading(false);
    }
  }, [reportDate, section, user]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (!user || (section !== "appointments" && section !== "overview")) return;
    const timer = window.setInterval(() => void load(true), 15_000);
    return () => window.clearInterval(timer);
  }, [load, section, user]);

  async function mutate(
    path: string,
    method: string,
    body: unknown,
    successMessage: string
  ) {
    if (mutationLock.current) return;
    mutationLock.current = true;
    try {
      await apiRequest(path, {
        method,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      showToast(successMessage);
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "The change could not be saved.", "error");
      throw error;
    } finally {
      mutationLock.current = false;
    }
  }

  async function changeAppointment(item: AppointmentItem, action: string) {
    let body: Record<string, unknown> = { action };
    if (action === "reject") {
      const reason = window.prompt("Enter a reason for rejecting this appointment.");
      if (reason === null) return;
      body = { action, reason: reason.trim() };
    }
    try {
      await mutate(`/appointments/${encodeURIComponent(item.id)}`, "PATCH", body, `Appointment ${prettyStatus(action)}.`);
    } catch {
      // The mutation handler already shows the server error in the toast.
    }
  }

  const filteredDoctors = useMemo(() => {
    const search = query.trim().toLowerCase();
    return (data.doctors ?? []).filter((doctor) => {
      const matchesDepartment = !selectedDepartment || doctor.departmentId === selectedDepartment;
      const matchesQuery =
        !search ||
        `${doctor.name} ${doctor.specialization} ${doctor.departmentName ?? ""}`.toLowerCase().includes(search);
      return matchesDepartment && matchesQuery;
    });
  }, [data.doctors, query, selectedDepartment]);

  if (!user) return null;

  return (
    <div>
      <PageHeader section={section} userName={user.name}>
        {section === "doctors" && user.role === "patient" && (
          <Link className="button" to={`${dashboardPath(user.role)}/appointments`}><CalendarDays size={15} /> My appointments</Link>
        )}
        {section === "appointments" && ["patient", "receptionist", "admin"].includes(user.role) && (
          <button className="button" onClick={() => setBookingDoctor("")}><Plus size={16} /> Book appointment</button>
        )}
        {section === "doctors" && user.role === "admin" && (
          <Link className="button" to={`${dashboardPath(user.role)}/staff`}><Plus size={16} /> Add doctor</Link>
        )}
      </PageHeader>

      {loading ? (
        <div className="loading-state"><span className="loading-indicator"><LoaderCircle size={18} /> Loading your workspace…</span></div>
      ) : loadError ? (
        <section className="surface-card">
          <EmptyState icon={<Activity size={19} />} title="This page couldn't load" message={loadError} action={<button className="button button-secondary" onClick={() => void load()}>Try again</button>} />
        </section>
      ) : null}

      {!loading && !loadError && section === "overview" && (
        <OverviewPage data={data} role={user.role} onAction={changeAppointment} onBook={() => setBookingDoctor("")} onReschedule={setRescheduling} />
      )}

      {!loading && !loadError && section === "doctors" && (
        <>
          {user.role === "admin" ? (
            <DoctorsAdminPage doctors={data.doctors ?? []} departments={data.departments ?? []} onChange={mutate} />
          ) : (
            <>
              <div className="toolbar">
                <label className="search-field"><Search size={16} /><input className="field" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search doctors or specialties" /></label>
                <select className="select-field" style={{ width: "auto", minWidth: 180 }} value={selectedDepartment} onChange={(event) => setSelectedDepartment(event.target.value)}>
                  <option value="">All departments</option>
                  {(data.departments ?? []).map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                </select>
              </div>
              {filteredDoctors.length ? (
                <div className="doctor-grid">
                  {filteredDoctors.map((doctor) => (
                    <article className="doctor-card" key={doctor.id}>
                      <div className="doctor-card-top">
                        <span className="doctor-avatar"><Stethoscope size={19} /></span>
                        <div>
                          <h3>{doctor.name}</h3>
                          <p className="doctor-specialty">{doctor.specialization}</p>
                          {doctor.isDemo && <span className="demo-tag">FICTIONAL DEMO PROFILE</span>}
                        </div>
                      </div>
                      <p>{doctor.departmentName}{doctor.credentials ? ` · ${doctor.credentials}` : ""}</p>
                      <p className="section-spacer">{doctor.bio || "Book a consultation to connect with this care team member."}</p>
                      <div className="doctor-card-footer">
                        <span className="doctor-fee">{doctor.consultationFee ? formatCurrency(doctor.consultationFee) : "Fee on request"}</span>
                        {user.role === "patient" && <button className="button button-small" onClick={() => setBookingDoctor(doctor.id)}>Book visit</button>}
                      </div>
                    </article>
                  ))}
                </div>
              ) : <section className="surface-card"><EmptyState icon={<Stethoscope size={19} />} title="No doctors found" message="Try a different search or department filter." /></section>}
            </>
          )}
        </>
      )}

      {!loading && !loadError && section === "appointments" && (
        <AppointmentsPage
          items={data.appointments ?? []}
          role={user.role}
          onAction={changeAppointment}
          onReschedule={setRescheduling}
          onPrescription={setPrescribing}
          onNote={setNoting}
        />
      )}
      {!loading && !loadError && section === "patients" && <PatientsPage patients={data.patients ?? []} query={query} onQuery={setQuery} role={user.role} />}
      {!loading && !loadError && section === "prescriptions" && <PrescriptionsPage items={data.prescriptions ?? []} />}
      {!loading && !loadError && section === "records" && <RecordsPage items={data.records ?? []} />}
      {!loading && !loadError && section === "billing" && <BillingPage bills={data.bills ?? []} patients={data.patients ?? []} role={user.role} onChange={mutate} />}
      {!loading && !loadError && section === "notifications" && <NotificationsPage items={data.notifications ?? []} onRead={(id) => { void mutate(`/notifications/${id}/read`, "PATCH", {}, "Notification marked as read.").catch(() => undefined); }} />}
      {!loading && !loadError && section === "profile" && <ProfilePage profile={data.profile ?? {}} role={user.role} onChange={mutate} />}
      {!loading && !loadError && section === "availability" && <AvailabilityPage availability={data.availability ?? []} onSave={(availability) => mutate("/doctors/me/availability", "PUT", { availability }, "Availability updated.")} />}
      {!loading && !loadError && section === "staff" && <StaffPage users={data.users ?? []} departments={data.departments ?? []} onChange={mutate} />}
      {!loading && !loadError && section === "departments" && <DepartmentsPage departments={data.departments ?? []} onChange={mutate} />}
      {!loading && !loadError && section === "reports" && <ReportPage report={data.dailyReport} date={reportDate} onDate={setReportDate} />}
      {!loading && !loadError && section === "audit" && <AuditPage logs={data.logs ?? []} />}

      {bookingDoctor !== null && (
        <BookingDialog
          initialDoctorId={bookingDoctor || undefined}
          onClose={() => setBookingDoctor(null)}
          onSubmit={(payload) => mutate("/appointments", "POST", payload, "Appointment booked successfully.")}
        />
      )}
      {rescheduling && (
        <BookingDialog
          appointment={rescheduling}
          onClose={() => setRescheduling(null)}
          onSubmit={(payload) => mutate(`/appointments/${rescheduling.id}`, "PATCH", payload, "Appointment rescheduled.")}
        />
      )}
      {prescribing && (
        <PrescriptionDialog
          appointment={prescribing}
          onClose={() => setPrescribing(null)}
          onSubmit={(payload) => mutate("/prescriptions", "POST", payload, "Prescription saved to the patient's record.")}
        />
      )}
      {noting && (
        <ClinicalNoteDialog
          appointment={noting}
          onClose={() => setNoting(null)}
          onSubmit={(payload) => mutate("/medical-records", "POST", payload, "Clinical note saved to the patient's record.")}
        />
      )}
    </div>
  );
}

function OverviewPage({
  data,
  role,
  onAction,
  onBook,
  onReschedule,
}: {
  data: WorkspaceData;
  role: ApiRole;
  onAction: (item: AppointmentItem, action: string) => void;
  onBook: () => void;
  onReschedule: (item: AppointmentItem) => void;
}) {
  const dashboard = data.dashboard;
  const stats = dashboard?.stats ?? {};
  const upcoming = dashboard?.appointments ?? [];
  return (
    <>
      <div className="stats-grid">
        {statDefinitions[role].map(({ key, label, icon: Icon, tone, helper }) => (
          <article className="stat-card" key={key}>
            <div>
              <p>{label}</p>
              <strong>{key === "revenue" ? formatCurrency(stats[key] ?? 0) : stats[key] ?? 0}</strong>
              <span className="stat-trend">{helper}</span>
            </div>
            <span className={`stat-icon ${tone}`}><Icon size={18} /></span>
          </article>
        ))}
      </div>

      <div className="content-grid">
        <Surface
          title={role === "doctor" ? "Today's schedule" : role === "receptionist" ? "Today's appointments" : role === "admin" ? "Hospital at a glance" : "Upcoming appointments"}
          subtitle={role === "patient" ? "Your next steps in care" : role === "doctor" ? "Your consultation schedule" : "Live operational summary"}
          action={role === "patient" ? <button className="button button-small" onClick={onBook}><Plus size={14} /> Book visit</button> : <Link className="button button-secondary button-small" to={`${dashboardPath(role)}/appointments`}>View all <ArrowRight size={13} /></Link>}
        >
          {role === "admin" ? (
            <div className="surface-card-body">
              <div className="stack-list section-spacer">
                <div className="stack-row"><div><strong>Today’s appointments</strong><small>Scheduled across the hospital</small></div><b>{stats.todayAppointments ?? 0}</b></div>
                <div className="stack-row"><div><strong>Departments</strong><small>Available for patient bookings</small></div><Link to={`${dashboardPath(role)}/departments`} className="button button-secondary button-small">Manage</Link></div>
              </div>
            </div>
          ) : (
            <AppointmentTable items={upcoming} role={role} onAction={onAction} onReschedule={onReschedule} />
          )}
        </Surface>

        <div className="stack">
          {role === "patient" && (
            <Surface title="Your care, in one place" subtitle="Keep your health journey organized">
              <div className="surface-card-body">
                <div className="info-banner"><HeartPulse size={17} />Your verified account gives you secure access to appointments, prescriptions and medical records.</div>
                <div className="stack-list section-spacer">
                  <Link className="stack-row" to={`${dashboardPath(role)}/doctors`}><div><strong>Explore specialists</strong><small>Find a doctor by department</small></div><ArrowRight size={15} /></Link>
                  <Link className="stack-row" to={`${dashboardPath(role)}/records`}><div><strong>Review medical records</strong><small>Your private visit history</small></div><ArrowRight size={15} /></Link>
                </div>
              </div>
            </Surface>
          )}
          {role === "doctor" && (
            <Surface title="Your day" subtitle="Care team overview">
              <div className="surface-card-body">
                <div className="info-banner"><Stethoscope size={16} />Patient details and clinical records are available only for your assigned consultations.</div>
                <Link className="button button-secondary section-spacer" to={`${dashboardPath(role)}/availability`}><AlarmClock size={15} /> Manage availability</Link>
              </div>
            </Surface>
          )}
          {role === "receptionist" && (
            <Surface title="Front-desk shortcuts" subtitle="Common actions">
              <div className="surface-card-body stack-list">
                <Link className="stack-row" to={`${dashboardPath(role)}/patients`}><div><strong>Search patients</strong><small>Patient contact details only</small></div><ArrowRight size={15} /></Link>
                <Link className="stack-row" to={`${dashboardPath(role)}/doctors`}><div><strong>Doctor availability</strong><small>Browse active doctors</small></div><ArrowRight size={15} /></Link>
                <Link className="stack-row" to={`${dashboardPath(role)}/patient-approvals`}><div><strong>Patient registrations</strong><small>Review registration records</small></div><ArrowRight size={15} /></Link>
                <Link className="stack-row" to={`${dashboardPath(role)}/reports`}><div><strong>Daily report</strong><small>Visits and collections</small></div><ArrowRight size={15} /></Link>
              </div>
            </Surface>
          )}
          {role === "admin" && (
            <Surface title="Administration" subtitle="Manage your hospital workspace">
              <div className="surface-card-body stack-list">
                <Link className="stack-row" to={`${dashboardPath(role)}/staff`}><div><strong>Staff access</strong><small>Accounts and activation</small></div><ArrowRight size={15} /></Link>
                <Link className="stack-row" to={`${dashboardPath(role)}/audit`}><div><strong>Audit activity</strong><small>Administrative change history</small></div><ArrowRight size={15} /></Link>
              </div>
            </Surface>
          )}
        </div>
      </div>
    </>
  );
}

function AppointmentsPage({
  items,
  role,
  onAction,
  onReschedule,
  onPrescription,
  onNote,
}: {
  items: AppointmentItem[];
  role: ApiRole;
  onAction: (item: AppointmentItem, action: string) => void;
  onReschedule: (item: AppointmentItem) => void;
  onPrescription: (item: AppointmentItem) => void;
  onNote: (item: AppointmentItem) => void;
}) {
  const [filter, setFilter] = useState("");
  const filtered = items.filter((item) => {
    const haystack = `${item.patientName} ${item.doctorName} ${item.status}`.toLowerCase();
    return !filter || haystack.includes(filter.toLowerCase());
  });
  return (
    <>
      <div className="toolbar">
        <label className="search-field"><Search size={16} /><input className="field" placeholder="Search by name or status" value={filter} onChange={(event) => setFilter(event.target.value)} /></label>
        <span className="page-subtitle">{filtered.length} appointment{filtered.length === 1 ? "" : "s"}</span>
      </div>
      <Surface title={role === "doctor" ? "Assigned appointments" : role === "receptionist" ? "Appointment requests" : "Appointment history"} subtitle={role === "receptionist" ? "Review patient requests, update schedules and check in accepted visits." : "Status updates are shared with authorized care teams."}>
        <AppointmentTable items={filtered} role={role} onAction={onAction} onReschedule={onReschedule} onPrescription={onPrescription} onNote={onNote} />
      </Surface>
      {role === "receptionist" && (
        <p className="page-subtitle section-spacer">Patient registration is completed through secure patient self-registration and mobile verification. <Link className="text-action" to="/register">Open registration</Link></p>
      )}
    </>
  );
}

function PatientsPage({ patients, query, onQuery, role }: { patients: PatientItem[]; query: string; onQuery: (value: string) => void; role: ApiRole }) {
  const visible = patients.filter((patient) => `${patient.name} ${patient.email}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <>
      <div className="toolbar">
        <label className="search-field"><Search size={16} /><input className="field" value={query} onChange={(event) => onQuery(event.target.value)} placeholder="Search patient names" /></label>
        {role === "receptionist" && <Link to="/register?role=patient" className="button button-secondary"><Plus size={15} /> Patient self-registration</Link>}
      </div>
      <Surface title={role === "doctor" ? "Patients under your care" : "Registered patients"} subtitle={role === "doctor" ? "Only patients with an assigned active or completed consultation are listed." : "Front-desk view contains contact details only; clinical records are not shown here."}>
        {visible.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Patient</th>{role !== "doctor" && <th>Email</th>}<th>Mobile</th><th>{role === "doctor" ? "Last assigned visit" : "Appointment"}</th></tr></thead>
              <tbody>
                {visible.map((patient) => (
                  <tr key={patient.id ?? patient.email}>
                    <td><span className="table-primary">{patient.name}</span></td>
                    {role !== "doctor" && <td>{patient.email}</td>}
                    <td>{patient.mobileMasked}</td>
                    <td>{role === "doctor" ? <>{patient.lastAppointment ? formatDate(patient.lastAppointment) : "—"}{patient.lastStatus && <span className="table-secondary"><Status value={patient.lastStatus} /></span>}</> : <Link className="button button-secondary button-small" to={`${dashboardPath(role)}/appointments`}>Book visit</Link>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={<UsersRound size={19} />} title="No patients found" message="Try a different name or register a patient through the verified signup flow." />}
      </Surface>
    </>
  );
}

function PrescriptionsPage({ items }: { items: NonNullable<WorkspaceData["prescriptions"]> }) {
  return (
    <div className="stack">
      {items.length ? items.map((item) => (
        <Surface key={item.id} title={`Prescription · ${formatDate(item.createdAt)}`} subtitle={`Appointment ${item.appointmentId.slice(-6)}`}>
          <div className="surface-card-body">
            {item.items.map((medicine, index) => (
              <div className="stack-row" key={`${medicine.medication}-${index}`}>
                <div><strong>{medicine.medication}</strong><small>{medicine.dosage} · {medicine.frequency} · {medicine.duration}</small>{medicine.instructions && <small>{medicine.instructions}</small>}</div>
                <PillIcon />
              </div>
            ))}
            {item.notes && <p className="page-subtitle section-spacer">{item.notes}</p>}
          </div>
        </Surface>
      )) : <Surface title="Prescriptions"><EmptyState icon={<ClipboardList size={19} />} title="No prescriptions available" message="Your care team will add prescriptions after a consultation." /></Surface>}
    </div>
  );
}

function PillIcon() {
  return <span className="stat-icon"><ClipboardList size={16} /></span>;
}

function RecordsPage({ items }: { items: NonNullable<WorkspaceData["records"]> }) {
  return (
    <Surface title="Health record timeline" subtitle="Records are visible only to you and doctors with an assigned care relationship.">
      {items.length ? (
        <div className="surface-card-body stack-list">
          {items.map((record) => (
            <div className="stack-row" key={record.id}>
              <span className="doctor-avatar"><FileHeart size={17} /></span>
              <div style={{ flex: 1 }}><strong>{record.title}</strong><small>{record.category} · {formatDate(record.recordedAt)}</small>{record.description && <small>{record.description}</small>}</div>
            </div>
          ))}
        </div>
      ) : <EmptyState icon={<FileHeart size={19} />} title="Your records will appear here" message="Completed consultations and shared medical documents are kept in your private timeline." />}
    </Surface>
  );
}

function BillingPage({
  bills,
  patients,
  role,
  onChange,
}: {
  bills: NonNullable<WorkspaceData["bills"]>;
  patients: PatientItem[];
  role: ApiRole;
  onChange: (path: string, method: string, body: unknown, success: string) => Promise<void>;
}) {
  const [creating, setCreating] = useState(false);
  const [patientId, setPatientId] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [paymentAmounts, setPaymentAmounts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canManage = role === "receptionist" || role === "admin";

  async function createBill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onChange("/billing", "POST", { patientId, description, amount: Number(amount) }, "Bill created successfully.");
      setCreating(false);
      setPatientId("");
      setDescription("");
      setAmount("");
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Unable to create bill.");
    } finally {
      setBusy(false);
    }
  }

  async function recordPayment(billId: string, paidAmount: number) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onChange(`/billing/${billId}/payment`, "PATCH", { paidAmount, paymentMethod }, "Payment recorded.");
    } catch (paymentError) {
      setError(paymentError instanceof Error ? paymentError.message : "Unable to record payment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {canManage && (
        <div className="page-actions" style={{ justifyContent: "flex-end", marginBottom: 15 }}>
          <button className="button" onClick={() => setCreating((current) => !current)}><Plus size={15} />{creating ? "Close bill form" : "Create bill"}</button>
        </div>
      )}
      {creating && (
        <Surface title="New patient bill" subtitle="Record a hospital charge against a registered patient.">
          <div className="surface-card-body">
            <form onSubmit={createBill}>
              <div className="form-grid">
                <label className="form-field full">Patient
                  <select className="select-field" value={patientId} onChange={(event) => setPatientId(event.target.value)} required>
                    <option value="">Select a patient</option>
                    {patients.map((patient) => <option key={patient.id} value={patient.id}>{patient.name} · {patient.mobileMasked}</option>)}
                  </select>
                </label>
                <label className="form-field">Description<input className="field" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={240} required placeholder="Consultation charge" /></label>
                <label className="form-field">Amount (INR)<input className="field" type="number" min="0" step="1" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label>
              </div>
              {error && <div className="inline-alert error-alert">{error}</div>}
              <div className="form-actions"><button className="button" disabled={busy || !patients.length}>{busy ? "Saving…" : "Create bill"}</button></div>
            </form>
          </div>
        </Surface>
      )}
      <Surface title={role === "patient" ? "Your billing history" : "Patient bills"} subtitle="Payments are recorded by authorized front-desk or administrative staff.">
        {bills.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Invoice</th><th>Description</th><th>Total</th><th>Paid</th><th>Status</th>{canManage && <th>Record payment</th>}</tr></thead>
              <tbody>
                {bills.map((bill) => (
                  <tr key={bill.id}>
                    <td><span className="table-primary">{bill.invoiceNumber}</span><span className="table-secondary">{formatDate(bill.createdAt)}</span></td>
                    <td>{bill.description}</td>
                    <td>{formatCurrency(bill.amount)}</td>
                    <td>{formatCurrency(bill.paidAmount)}</td>
                    <td><Status value={bill.status} /></td>
                    {canManage && (
                      <td>
                        {bill.status === "paid" ? "Settled" : (
                          <div className="inline-actions">
                            <input className="field" style={{ width: 90, minHeight: 30 }} type="number" min={bill.paidAmount} max={bill.amount} value={paymentAmounts[bill.id] ?? String(bill.amount)} onChange={(event) => setPaymentAmounts((current) => ({ ...current, [bill.id]: event.target.value }))} aria-label={`Paid amount for ${bill.invoiceNumber}`} />
                            <select className="select-field" style={{ width: 95, minHeight: 30 }} value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)} aria-label="Payment method">
                              <option value="cash">Cash</option><option value="card">Card</option><option value="upi">UPI</option><option value="insurance">Insurance</option><option value="other">Other</option>
                            </select>
                            <button className="button button-small" disabled={busy} onClick={() => void recordPayment(bill.id, Number(paymentAmounts[bill.id] ?? bill.amount))}>Save</button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={<BadgeIndianRupee size={19} />} title="No bills yet" message="Billing records will appear here after charges are posted." />}
      </Surface>
      {error && !creating && <div className="inline-alert error-alert">{error}</div>}
    </>
  );
}

function NotificationsPage({
  items,
  onRead,
}: {
  items: NonNullable<WorkspaceData["notifications"]>;
  onRead: (id: string) => void;
}) {
  return (
    <Surface title="Recent updates" subtitle="Only you can see your notifications.">
      {items.length ? (
        <div className="surface-card-body stack-list">
          {items.map((item) => (
            <div className="stack-row" key={item.id}>
              <span className={`stat-icon ${item.read ? "blue" : ""}`}><Bell size={16} /></span>
              <div style={{ flex: 1 }}><strong>{item.title}</strong><small>{item.body}</small><small>{formatDate(item.createdAt)} · {item.category}</small></div>
              {!item.read && <button className="button button-secondary button-small" onClick={() => onRead(item.id)}>Mark read</button>}
              {item.read && <Check size={15} color="#167b75" />}
            </div>
          ))}
        </div>
      ) : <EmptyState icon={<Bell size={19} />} title="You're all caught up" message="Appointment and account updates will appear here." />}
    </Surface>
  );
}

function ProfilePage({
  profile,
  role,
  onChange,
}: {
  profile: Record<string, string>;
  role: ApiRole;
  onChange: (path: string, method: string, body: unknown, success: string) => Promise<void>;
}) {
  const [dateOfBirth, setDateOfBirth] = useState(profile.dateOfBirth ?? "");
  const [sex, setSex] = useState(profile.sex ?? "");
  const [bloodGroup, setBloodGroup] = useState(profile.bloodGroup ?? "");
  const [address, setAddress] = useState(profile.address ?? "");
  const [emergencyContact, setEmergencyContact] = useState(profile.emergencyContact ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onChange("/patients/me", "PATCH", {
        dateOfBirth: dateOfBirth || undefined,
        sex: sex || undefined,
        bloodGroup,
        address,
        emergencyContact,
      }, "Profile details saved.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save profile.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="content-grid">
      <Surface title="Personal information" subtitle="Your account identity is verified by mobile OTP.">
        <div className="surface-card-body">
          <div className="stack-list">
            <div className="stack-row"><div><strong>Full name</strong><small>{profile.name || "—"}</small></div><UserRound size={16} /></div>
            <div className="stack-row"><div><strong>Email</strong><small>{profile.email || "—"}</small></div><Mail size={16} /></div>
            <div className="stack-row"><div><strong>Mobile</strong><small>{profile.mobileMasked || "—"}</small></div><ShieldCheck size={16} /></div>
            <div className="stack-row"><div><strong>Account type</strong><small>{roleLabels[role]}</small></div><CheckCircle2 size={16} /></div>
          </div>
        </div>
      </Surface>
      {role === "patient" ? (
        <Surface title="Care profile" subtitle="Share only the information that helps your care team.">
          <div className="surface-card-body">
            <form onSubmit={save}>
              <div className="form-grid">
                <label className="form-field">Date of birth<input className="field" type="date" value={dateOfBirth} onChange={(event) => setDateOfBirth(event.target.value)} /></label>
                <label className="form-field">Blood group<input className="field" value={bloodGroup} onChange={(event) => setBloodGroup(event.target.value)} maxLength={4} placeholder="Optional" /></label>
                <label className="form-field">Sex
                  <select className="select-field" value={sex} onChange={(event) => setSex(event.target.value)}>
                    <option value="">Prefer not to say</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option><option value="prefer-not-to-say">Prefer not to say</option>
                  </select>
                </label>
                <label className="form-field">Emergency contact<input className="field" value={emergencyContact} onChange={(event) => setEmergencyContact(event.target.value)} maxLength={40} placeholder="Optional contact number" /></label>
                <label className="form-field full">Address<textarea className="textarea-field" value={address} onChange={(event) => setAddress(event.target.value)} maxLength={500} placeholder="Optional address" /></label>
              </div>
              {error && <div className="inline-alert error-alert">{error}</div>}
              <div className="form-actions"><button className="button" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button></div>
            </form>
          </div>
        </Surface>
      ) : (
        <Surface title="Account security" subtitle="Sessions are kept in memory in this browser and are cleared when you sign out.">
          <div className="surface-card-body"><div className="info-banner"><ShieldCheck size={16} />Your role and access are assigned by the hospital administrator. Contact them to change your staff details.</div></div>
        </Surface>
      )}
    </div>
  );
}

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function AvailabilityPage({
  availability,
  onSave,
}: {
  availability: NonNullable<WorkspaceData["availability"]>;
  onSave: (items: NonNullable<WorkspaceData["availability"]>) => Promise<void>;
}) {
  const [windows, setWindows] = useState(availability);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function update(index: number, field: keyof NonNullable<WorkspaceData["availability"]>[number], value: string) {
    setWindows((current) => current.map((window, itemIndex) => itemIndex === index
      ? { ...window, [field]: field === "weekday" || field === "slotMinutes" ? Number(value) : value }
      : window));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onSave(windows);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to update availability.");
    } finally {
      setBusy(false);
    }
  }

  const unusedDays = weekdays.map((_, weekday) => weekday).filter((weekday) => !windows.some((window) => window.weekday === weekday));
  return (
    <Surface title="Weekly availability" subtitle="Appointment times use India Standard Time. Changes affect future bookings.">
      <div className="surface-card-body">
        <form onSubmit={save}>
          <div className="stack-list">
            {windows.map((window, index) => (
              <div className="availability-row" key={`${window.weekday}-${index}`}>
                <strong>{weekdays[window.weekday]}</strong>
                <input className="field" type="time" value={window.startTime} onChange={(event) => update(index, "startTime", event.target.value)} required aria-label="Start time" />
                <span>to</span>
                <input className="field" type="time" value={window.endTime} onChange={(event) => update(index, "endTime", event.target.value)} required aria-label="End time" />
                <select className="select-field" value={window.slotMinutes} onChange={(event) => update(index, "slotMinutes", event.target.value)} aria-label="Slot duration">
                  {[15, 20, 30, 45, 60].map((minutes) => <option key={minutes} value={minutes}>{minutes} min</option>)}
                </select>
                <button type="button" className="icon-button" onClick={() => setWindows((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remove ${weekdays[window.weekday]} availability`}><X size={15} /></button>
              </div>
            ))}
            {!windows.length && <EmptyState icon={<AlarmClock size={19} />} title="No hours set" message="Add the days and hours you are available for patient appointments." />}
          </div>
          <div className="form-actions" style={{ justifyContent: "space-between" }}>
            <select className="select-field" style={{ width: "auto" }} defaultValue="" onChange={(event) => {
              const weekday = Number(event.target.value);
              if (event.target.value !== "") {
                setWindows((current) => [...current, { weekday, startTime: "09:00", endTime: "13:00", slotMinutes: 30 }].sort((a, b) => a.weekday - b.weekday));
                event.target.value = "";
              }
            }}>
              <option value="">Add an available day</option>{unusedDays.map((weekday) => <option key={weekday} value={weekday}>{weekdays[weekday]}</option>)}
            </select>
            <button className="button" disabled={busy}>{busy ? "Saving…" : "Save availability"}</button>
          </div>
          {error && <div className="inline-alert error-alert">{error}</div>}
        </form>
      </div>
    </Surface>
  );
}

function StaffPage({
  users,
  departments,
  onChange,
}: {
  users: UserItem[];
  departments: DepartmentItem[];
  onChange: (path: string, method: string, body: unknown, success: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"doctor" | "receptionist">("doctor");
  const [employeeId, setEmployeeId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [specialization, setSpecialization] = useState("");
  const [medicalRegistrationNumber, setMedicalRegistrationNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [identityEmail, setIdentityEmail] = useState("");
  const [identityEmployeeId, setIdentityEmployeeId] = useState("");
  const [identityRole, setIdentityRole] = useState<"doctor" | "receptionist">("doctor");
  const [identityDepartmentId, setIdentityDepartmentId] = useState("");
  const [identitySpecialization, setIdentitySpecialization] = useState("");
  const [identityMedicalRegistrationNumber, setIdentityMedicalRegistrationNumber] = useState("");
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityError, setIdentityError] = useState("");
  const [identityNotice, setIdentityNotice] = useState("");

  async function addStaffIdentity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (identityBusy) return;
    setIdentityBusy(true);
    setIdentityError("");
    setIdentityNotice("");
    try {
      const result = await apiRequest<{ staffIdentity: { email: string; employeeId: string; verifiedAt: string } }>(
        "/admin/staff-identities",
        {
          method: "POST",
          body: JSON.stringify({
            email: identityEmail,
            employeeId: identityEmployeeId,
            role: identityRole,
            departmentId: identityDepartmentId,
            ...(identityRole === "doctor"
              ? {
                  specialization: identitySpecialization,
                  medicalRegistrationNumber: identityMedicalRegistrationNumber,
                }
              : {}),
          }),
        }
      );
      setIdentityNotice(`Verified roster record added for ${result.staffIdentity.email} (${result.staffIdentity.employeeId}).`);
      setIdentityEmail("");
      setIdentityEmployeeId("");
      setIdentitySpecialization("");
      setIdentityMedicalRegistrationNumber("");
      setIdentityDepartmentId("");
    } catch (identityError) {
      setIdentityError(identityError instanceof Error ? identityError.message : "Unable to add staff identity record.");
    } finally {
      setIdentityBusy(false);
    }
  }

  async function createStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onChange("/admin/staff", "POST", {
        name,
        email,
        mobile,
        password,
        role,
        employeeId,
        departmentId,
        ...(role === "doctor" ? { specialization, medicalRegistrationNumber } : {}),
      }, "Staff account created.");
      setName("");
      setEmail("");
      setMobile("");
      setPassword("");
      setEmployeeId("");
      setSpecialization("");
      setMedicalRegistrationNumber("");
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Unable to create staff account.");
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(user: UserItem) {
    const status = user.status === "active" ? "inactive" : "active";
    await onChange(`/admin/users/${user.id}/status`, "PATCH", { status }, `Account ${status === "active" ? "activated" : "deactivated"}.`);
  }

  return (
    <div className="stack">
      <Surface title="Verified staff identity roster" subtitle="Maintain trusted hospital employee records. In production, staff must match this roster before accessing patient information; local demo signup remains open.">
        <div className="surface-card-body">
          <form onSubmit={addStaffIdentity}>
            <div className="form-grid">
              <label className="form-field">Role<select className="select-field" value={identityRole} onChange={(event) => setIdentityRole(event.target.value as "doctor" | "receptionist")}><option value="doctor">Doctor</option><option value="receptionist">Receptionist</option></select></label>
              <label className="form-field">Work email<input className="field" type="email" value={identityEmail} onChange={(event) => setIdentityEmail(event.target.value)} maxLength={254} required /></label>
              <label className="form-field">Employee ID<input className="field" value={identityEmployeeId} onChange={(event) => setIdentityEmployeeId(event.target.value)} minLength={2} maxLength={40} required /></label>
              <label className="form-field">Department<select className="select-field" value={identityDepartmentId} onChange={(event) => setIdentityDepartmentId(event.target.value)} required><option value="">Choose department</option>{departments.filter((department) => department.isActive).map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
              {identityRole === "doctor" && <>
                <label className="form-field">Specialization<input className="field" value={identitySpecialization} onChange={(event) => setIdentitySpecialization(event.target.value)} minLength={2} maxLength={100} required /></label>
                <label className="form-field">Medical registration number<input className="field" value={identityMedicalRegistrationNumber} onChange={(event) => setIdentityMedicalRegistrationNumber(event.target.value)} minLength={3} maxLength={60} required /></label>
              </>}
            </div>
            {identityError && <div className="inline-alert error-alert">{identityError}</div>}
            {identityNotice && <div className="info-banner" role="status">{identityNotice}</div>}
            <div className="form-actions"><button className="button" disabled={identityBusy}>{identityBusy ? "Saving…" : "Add verified employee record"}</button></div>
          </form>
        </div>
      </Surface>
      <Surface title="Create staff account" subtitle="Provision an account directly for staff who do not need self-registration. No production credential is pre-filled.">
        <div className="surface-card-body">
          <form onSubmit={createStaff}>
            <div className="form-grid">
              <label className="form-field">Full name<input className="field" value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={100} required /></label>
              <label className="form-field">Role<select className="select-field" value={role} onChange={(event) => setRole(event.target.value as "doctor" | "receptionist")}><option value="doctor">Doctor</option><option value="receptionist">Receptionist</option></select></label>
              <label className="form-field">Email<input className="field" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
              <label className="form-field">Mobile number<input className="field" type="tel" inputMode="numeric" value={mobile} onChange={(event) => setMobile(event.target.value.replace(/\D/g, "").slice(0, 12))} required /></label>
              <label className="form-field">Employee ID<input className="field" value={employeeId} onChange={(event) => setEmployeeId(event.target.value)} minLength={2} maxLength={40} required /></label>
              <label className="form-field full">Initial password<input className="field" type="password" minLength={12} maxLength={72} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" required /><span className="table-secondary">Use a unique 12+ character password and share it with the staff member securely.</span></label>
              <label className="form-field">Department<select className="select-field" value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} required><option value="">Choose department</option>{departments.filter((department) => department.isActive).map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
              {role === "doctor" && <>
                <label className="form-field">Specialization<input className="field" value={specialization} onChange={(event) => setSpecialization(event.target.value)} maxLength={100} required /></label>
                <label className="form-field">Medical registration number<input className="field" value={medicalRegistrationNumber} onChange={(event) => setMedicalRegistrationNumber(event.target.value)} minLength={3} maxLength={60} required /></label>
              </>}
            </div>
            {error && <div className="inline-alert error-alert">{error}</div>}
            <div className="form-actions"><button className="button" disabled={busy}>{busy ? "Creating…" : "Create account"}</button></div>
          </form>
        </div>
      </Surface>
      <Surface title="Staff directory" subtitle="Review account status and manage staff access.">
        {users.length ? <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Staff member</th><th>Role</th><th>Created</th><th>Status</th><th>Access</th></tr></thead>
          <tbody>{users.map((member) => <tr key={member.id}>
            <td><span className="table-primary">{member.name}</span><span className="table-secondary">{member.email}</span></td>
            <td>{roleLabels[member.role]}</td><td>{formatDate(member.createdAt)}</td><td><Status value={member.status} /></td>
            <td><button className={`button button-small ${member.status === "active" ? "button-danger" : "button-secondary"}`} onClick={() => void changeStatus(member).catch(() => undefined)}>{member.status === "active" ? "Deactivate" : "Activate"}</button></td>
          </tr>)}</tbody>
        </table></div> : <EmptyState icon={<UsersRound size={19} />} title="No staff accounts yet" message="Create the first doctor or receptionist account above." />}
      </Surface>
    </div>
  );
}

function DepartmentsPage({
  departments,
  onChange,
}: {
  departments: DepartmentItem[];
  onChange: (path: string, method: string, body: unknown, success: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function addDepartment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onChange("/admin/departments", "POST", { name, description }, "Department added.");
      setName("");
      setDescription("");
    } catch (addError) {
      setError(addError instanceof Error ? addError.message : "Unable to add department.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <Surface title="Add department" subtitle="Departments are stored in MongoDB and used by doctor profiles and booking.">
        <div className="surface-card-body">
          <form onSubmit={addDepartment} className="form-grid">
            <label className="form-field">Department name<input className="field" value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={80} required /></label>
            <label className="form-field">Description<input className="field" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={300} /></label>
            <div className="form-field full" style={{ alignItems: "end" }}><button className="button" disabled={busy}>{busy ? "Adding…" : "Add department"}</button></div>
          </form>
          {error && <div className="inline-alert error-alert">{error}</div>}
        </div>
      </Surface>
      <Surface title="Hospital departments" subtitle={`${departments.filter((item) => item.isActive).length} active service areas`}>
        {departments.length ? <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Department</th><th>Description</th><th>Status</th><th /></tr></thead>
          <tbody>{departments.map((department) => <tr key={department.id}>
            <td><span className="table-primary">{department.name}</span></td><td>{department.description || "—"}</td><td><Status value={department.isActive ? "active" : "pending"} /></td>
            <td><button className="button button-secondary button-small" onClick={() => void onChange(`/admin/departments/${department.id}`, "PATCH", { isActive: !department.isActive }, `Department ${department.isActive ? "deactivated" : "activated"}.`).catch(() => undefined)}>{department.isActive ? "Deactivate" : "Activate"}</button></td>
          </tr>)}</tbody>
        </table></div> : <EmptyState icon={<ClipboardList size={19} />} title="No departments" message="Departments will be seeded during backend startup." />}
      </Surface>
    </div>
  );
}

function DoctorsAdminPage({
  doctors,
  departments,
  onChange,
}: {
  doctors: DoctorItem[];
  departments: DepartmentItem[];
  onChange: (path: string, method: string, body: unknown, success: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState<DoctorItem | null>(null);
  const [name, setName] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [specialization, setSpecialization] = useState("");
  const [fee, setFee] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function startEdit(doctor: DoctorItem) {
    setEditing(doctor);
    setName(doctor.name);
    setDepartmentId(doctor.departmentId);
    setSpecialization(doctor.specialization);
    setFee(String(doctor.consultationFee));
    setError("");
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || busy) return;
    setBusy(true);
    setError("");
    try {
      await onChange(`/admin/doctors/${editing.id}`, "PATCH", {
        name,
        departmentId,
        specialization,
        consultationFee: Number(fee),
      }, "Doctor profile updated.");
      setEditing(null);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to update doctor.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Surface title="Doctor directory" subtitle="Manage doctor profiles and review clearly labelled development-only sample doctors.">
        {doctors.length ? <div className="table-wrap"><table className="data-table">
        <thead><tr><th>Doctor</th><th>Department / specialization</th><th>Fee</th><th>Availability</th><th>Status</th><th /></tr></thead>
        <tbody>{doctors.map((doctor) => (
          <tr key={doctor.id}>
            <td><span className="table-primary">{doctor.name}</span>{doctor.isDemo && <span className="demo-tag">FICTIONAL DEMO</span>}</td>
            <td>{departments.find((department) => department.id === doctor.departmentId)?.name ?? "—"}<span className="table-secondary">{doctor.specialization}</span></td>
            <td>{formatCurrency(doctor.consultationFee)}</td>
            <td>{doctor.availability?.length ?? 0} windows</td><td><Status value={doctor.isActive ? "active" : "pending"} /></td>
            <td><div className="inline-actions">
              {!doctor.isDemo && <button className="button button-secondary button-small" onClick={() => startEdit(doctor)}>Edit</button>}
              {!doctor.isDemo && <button className={`button button-small ${doctor.isActive ? "button-danger" : "button-secondary"}`} onClick={() => void onChange(`/admin/doctors/${doctor.id}`, "PATCH", { isActive: !doctor.isActive }, `Doctor profile ${doctor.isActive ? "deactivated" : "activated"}.`).catch(() => undefined)}>{doctor.isActive ? "Deactivate" : "Activate"}</button>}
              {doctor.isDemo && <span className="table-secondary">Sample only</span>}
            </div></td>
          </tr>
        ))}</tbody>
      </table></div> : <EmptyState icon={<Stethoscope size={19} />} title="No doctors in the directory" message="Create doctor accounts under Staff accounts or seed fictional development doctors." />}
      </Surface>
      {editing && (
        <div className="modal-backdrop">
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="edit-doctor-title">
            <div className="modal-header"><h2 id="edit-doctor-title">Edit doctor profile</h2><button className="icon-button" onClick={() => setEditing(null)} aria-label="Close dialog"><X size={17} /></button></div>
            <div className="modal-body">
              <form onSubmit={saveEdit}>
                <div className="form-grid">
                  <label className="form-field full">Name<input className="field" value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={100} required /></label>
                  <label className="form-field">Department<select className="select-field" value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} required>{departments.filter((department) => department.isActive).map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
                  <label className="form-field">Specialization<input className="field" value={specialization} onChange={(event) => setSpecialization(event.target.value)} maxLength={100} required /></label>
                  <label className="form-field">Consultation fee (INR)<input className="field" type="number" min="0" value={fee} onChange={(event) => setFee(event.target.value)} required /></label>
                </div>
                {error && <div className="inline-alert error-alert">{error}</div>}
                <div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setEditing(null)}>Cancel</button><button className="button" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button></div>
              </form>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function ReportPage({
  report,
  date,
  onDate,
}: {
  report?: WorkspaceData["dailyReport"];
  date: string;
  onDate: (value: string) => void;
}) {
  return (
    <>
      <div className="toolbar">
        <label className="form-field" style={{ width: 190 }}>Report date<input className="field" type="date" value={date} max={todayInput()} onChange={(event) => onDate(event.target.value)} /></label>
      </div>
      <div className="stats-grid">
        <article className="stat-card"><div><p>Appointments</p><strong>{report?.appointments.length ?? 0}</strong><span className="stat-trend">On selected day</span></div><span className="stat-icon"><CalendarDays size={18} /></span></article>
        <article className="stat-card"><div><p>Completed visits</p><strong>{report?.statuses.completed ?? 0}</strong><span className="stat-trend">Consultations completed</span></div><span className="stat-icon blue"><CheckCircle2 size={18} /></span></article>
        <article className="stat-card"><div><p>Billed</p><strong>{formatCurrency(report?.revenue.billed ?? 0)}</strong><span className="stat-trend">Charges posted</span></div><span className="stat-icon purple"><BadgeIndianRupee size={18} /></span></article>
        <article className="stat-card"><div><p>Collected</p><strong>{formatCurrency(report?.revenue.collected ?? 0)}</strong><span className="stat-trend">Recorded payments</span></div><span className="stat-icon gold"><ArrowUpRight size={18} /></span></article>
      </div>
      <Surface title="Daily appointment report" subtitle={report?.date ?? date}>
        {report?.appointments.length ? <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Appointment</th><th>Status</th><th>Queue token</th></tr></thead>
          <tbody>{report.appointments.map((item) => <tr key={item.id}><td>{formatDate(item.startsAt)}</td><td><Status value={item.status} /></td><td>{item.tokenNumber ?? "—"}</td></tr>)}</tbody>
        </table></div> : <EmptyState icon={<CalendarDays size={19} />} title="No visits on this date" message="Choose another day to review hospital activity." />}
      </Surface>
    </>
  );
}

function AuditPage({ logs }: { logs: NonNullable<WorkspaceData["logs"]> }) {
  return (
    <Surface title="Recent administrative activity" subtitle="Audit entries contain account and entity identifiers, not passwords or OTP values.">
      {logs.length ? <div className="table-wrap"><table className="data-table">
        <thead><tr><th>Action</th><th>Actor</th><th>Entity</th><th>Time</th></tr></thead>
        <tbody>{logs.map((log) => <tr key={log.id}>
          <td><span className="table-primary">{log.action}</span></td>
          <td>{log.actorRole} · {log.actorId.slice(-6)}</td>
          <td>{log.entity}{log.entityId ? ` · ${log.entityId.slice(-6)}` : ""}</td>
          <td>{formatDate(log.createdAt)}</td>
        </tr>)}</tbody>
      </table></div> : <EmptyState icon={<ShieldCheck size={19} />} title="No audit activity yet" message="Administrative actions will be recorded here." />}
    </Surface>
  );
}
