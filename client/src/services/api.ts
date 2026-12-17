export class ApiError extends Error {
  readonly code: string;

  constructor(
    message: string,
    code = "REQUEST_FAILED"
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}

export type PatientApprovalState = "pending" | "approved" | "rejected";

export interface PatientApprovalHistoryEntry {
  status: PatientApprovalState;
  actorId: string;
  actorName: string;
  actorRole: string;
  at: string;
  reason?: string;
}

export interface PatientApprovalItem {
  id: string;
  name: string;
  email: string;
  mobileMasked: string;
  status: PatientApprovalState;
  rejectionReason?: string;
  assignedDoctorIds: string[];
  approvedAt?: string;
  history: PatientApprovalHistoryEntry[];
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      credentials: "include",
      headers: {
        "content-type": "application/json",
        ...init.headers,
      },
    });
  } catch {
    throw new ApiError("The Meridian Care server could not be reached. Check that the backend is running.");
  }

  if (response.status === 204) return undefined as T;

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError(`The server returned an unreadable response (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const body =
      typeof payload === "object" && payload !== null
        ? (payload as { error?: { message?: unknown; code?: unknown } }).error
        : undefined;
    throw new ApiError(
      typeof body?.message === "string" ? body.message : "The request could not be completed.",
      typeof body?.code === "string" ? body.code : "REQUEST_FAILED"
    );
  }
  return payload as T;
}

export async function listPatientApprovals(
  status: PatientApprovalState,
  search: string
): Promise<PatientApprovalItem[]> {
  const params = new URLSearchParams({ status });
  if (search.trim()) params.set("q", search.trim());
  const payload = await apiRequest<{ patients: PatientApprovalItem[] }>(
    `/patient-approvals?${params.toString()}`
  );
  return payload.patients;
}

export async function reviewPatientApproval(
  patientId: string,
  action: "approve" | "reject",
  reason?: string
): Promise<void> {
  await apiRequest(`/patient-approvals/${encodeURIComponent(patientId)}/decision`, {
    method: "PATCH",
    body: JSON.stringify({
      action,
      ...(action === "reject" ? { reason } : {}),
    }),
  });
}

export async function assignPatientApproval(
  patientId: string,
  doctorId: string
): Promise<void> {
  await apiRequest(`/patient-approvals/${encodeURIComponent(patientId)}/assignment`, {
    method: "PATCH",
    body: JSON.stringify({ doctorId }),
  });
}
