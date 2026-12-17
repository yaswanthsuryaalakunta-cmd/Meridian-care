import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock3, Search, ShieldCheck, UserRound, XCircle } from "lucide-react";
import { useAuth } from "../auth/useAuth";
import {
  apiRequest,
  assignPatientApproval,
  listPatientApprovals,
  reviewPatientApproval,
} from "../services/api";
import type {
  PatientApprovalItem,
  PatientApprovalState,
} from "../services/api";

type DoctorOption = { id: string; name: string; specialization: string };

const states: PatientApprovalState[] = ["pending", "approved", "rejected"];

function formatReviewedAt(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

export function PatientApprovals() {
  const { user } = useAuth();
  const [status, setStatus] = useState<PatientApprovalState>("pending");
  const [search, setSearch] = useState("");
  const [patients, setPatients] = useState<PatientApprovalItem[]>([]);
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [rejectionReasons, setRejectionReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyPatientId, setBusyPatientId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const actionLock = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setPatients(await listPatientApprovals(status, search));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load patient approvals.");
    } finally {
      setLoading(false);
    }
  }, [search, status]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 180);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (user?.role !== "receptionist") return;
    let active = true;
    void apiRequest<{ doctors: DoctorOption[] }>("/doctors")
      .then((result) => {
        if (active) setDoctors(result.doctors);
      })
      .catch((doctorError: unknown) => {
        if (active) {
          setError(doctorError instanceof Error ? doctorError.message : "Unable to load approved doctors.");
        }
      });
    return () => {
      active = false;
    };
  }, [user?.role]);

  async function runAction(patientId: string, action: () => Promise<void>, success: string) {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusyPatientId(patientId);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
      await load();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "The patient review could not be saved.");
    } finally {
      actionLock.current = false;
      setBusyPatientId("");
    }
  }

  function review(patient: PatientApprovalItem, action: "approve" | "reject") {
    const reason = rejectionReasons[patient.id]?.trim();
    if (action === "reject" && !reason) {
      setError("Enter a reason before rejecting a patient account.");
      return;
    }
    void runAction(
      patient.id,
      () => reviewPatientApproval(patient.id, action, reason),
      action === "approve" ? "Patient account approved." : "Patient account rejected."
    );
  }

  function assign(patient: PatientApprovalItem) {
    const doctorId = assignments[patient.id];
    if (!doctorId) {
      setError("Select an approved doctor before assigning this patient.");
      return;
    }
    void runAction(
      patient.id,
      () => assignPatientApproval(patient.id, doctorId),
      "Patient assigned to the doctor."
    );
  }

  return (
    <div>
      <div className="page-header">
        <div className="page-header-copy">
          <span className="page-eyebrow">Care coordination</span>
          <h1 className="page-title">Patient approvals</h1>
          <p className="page-subtitle">
            Review verified patient accounts within your hospital access and patient assignment scope.
          </p>
        </div>
      </div>

      <div className="approval-toolbar">
        <div className="auth-tabs approval-tabs" role="tablist" aria-label="Patient approval status">
          {states.map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={status === item}
              className={status === item ? "active" : ""}
              onClick={() => setStatus(item)}
            >
              {item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </div>
        <label className="search-field">
          <Search size={16} />
          <input
            className="field"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search patient name or email"
            aria-label="Search patients"
          />
        </label>
      </div>

      {error && <div className="inline-alert error-alert" role="alert">{error}</div>}
      {notice && <div className="inline-alert success-alert" role="status">{notice}</div>}

      <section className="surface-card">
        <div className="surface-card-header">
          <div>
            <h2>{status[0].toUpperCase() + status.slice(1)} patient accounts</h2>
            <p>{patients.length} account{patients.length === 1 ? "" : "s"} in your authorized scope</p>
          </div>
          <ShieldCheck size={18} />
        </div>
        {loading ? (
          <div className="loading-state"><span className="loading-indicator"><Clock3 size={17} />Loading patient accounts…</span></div>
        ) : patients.length === 0 ? (
          <div className="empty-state">
            <span className="empty-state-icon"><UserRound size={19} /></span>
            <strong>No {status} patient accounts</strong>
            <p>Accounts matching this status and search will appear here.</p>
          </div>
        ) : (
          <div className="approval-list">
            {patients.map((patient) => (
              <article className="approval-patient" key={patient.id}>
                <div className="approval-patient-heading">
                  <div>
                    <strong>{patient.name}</strong>
                    <span>{patient.email} · {patient.mobileMasked}</span>
                  </div>
                  <span className={`status-pill status-${patient.status}`}>{patient.status}</span>
                </div>

                {user?.role === "receptionist" && status === "pending" && (
                  <div className="approval-assignment">
                    <label className="form-field">
                      Assign to approved doctor
                      <select
                        className="select-field"
                        value={assignments[patient.id] ?? patient.assignedDoctorIds[0] ?? ""}
                        onChange={(event) => setAssignments((current) => ({
                          ...current,
                          [patient.id]: event.target.value,
                        }))}
                      >
                        <option value="">Select doctor</option>
                        {doctors.map((doctor) => (
                          <option key={doctor.id} value={doctor.id}>
                            {doctor.name} · {doctor.specialization}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="button button-secondary"
                      type="button"
                      disabled={busyPatientId === patient.id}
                      onClick={() => assign(patient)}
                    >
                      Assign
                    </button>
                  </div>
                )}

                {patient.rejectionReason && (
                  <p className="approval-reason"><strong>Rejection reason:</strong> {patient.rejectionReason}</p>
                )}

                {status === "pending" && (
                  <div className="approval-actions">
                    <button
                      className="button"
                      type="button"
                      disabled={busyPatientId === patient.id}
                      onClick={() => review(patient, "approve")}
                    >
                      <CheckCircle2 size={15} /> Approve
                    </button>
                    <label className="form-field approval-reject-field">
                      Rejection reason
                      <input
                        className="field"
                        minLength={3}
                        maxLength={300}
                        value={rejectionReasons[patient.id] ?? ""}
                        onChange={(event) => setRejectionReasons((current) => ({
                          ...current,
                          [patient.id]: event.target.value,
                        }))}
                        placeholder="Required when rejecting"
                      />
                    </label>
                    <button
                      className="button button-danger"
                      type="button"
                      disabled={busyPatientId === patient.id}
                      onClick={() => review(patient, "reject")}
                    >
                      <XCircle size={15} /> Reject
                    </button>
                  </div>
                )}

                {patient.history.length > 0 && (
                  <details className="approval-history">
                    <summary>Approval history ({patient.history.length})</summary>
                    <ul>
                      {patient.history.map((entry, index) => (
                        <li key={`${entry.actorId}-${entry.at}-${index}`}>
                          <strong>{entry.status}</strong> by {entry.actorName} ({entry.actorRole}) · {formatReviewedAt(entry.at)}
                          {entry.reason && <span> — {entry.reason}</span>}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
