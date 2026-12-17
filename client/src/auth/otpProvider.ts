export type ApiRole = "patient" | "doctor" | "receptionist" | "admin";

export function dashboardPath(role: ApiRole): string {
  return `/${role}/dashboard`;
}

export interface OtpChallenge {
  readonly reference: string;
  readonly maskedMobile: string;
  readonly mode: "development" | "msg91-widget";
  readonly providerRequestId?: string;
  readonly expiresAt: number;
  readonly resendAvailableAt: number;
  readonly attemptsRemaining: number;
  readonly message?: string;
}

interface RegistrationDetails {
  name: string;
  email: string;
  mobile: string;
  password: string;
}

export type RegisterCredentials =
  | (RegistrationDetails & { role: "patient" })
  | (RegistrationDetails & { role: "receptionist" })
  | (RegistrationDetails & {
      role: "doctor";
      employeeId?: string;
      medicalRegistrationNumber: string;
      specialization: string;
      departmentId: string;
    });

export interface LoginCredentials {
  email: string;
  mobile: string;
  password: string;
}

export interface VerifiedUser {
  id: string;
  name: string;
  email: string;
  mobileMasked: string;
  role: ApiRole;
  status: string;
}

export interface VerificationResult {
  registrationComplete: boolean;
  accessToken?: string;
  user?: VerifiedUser;
}

export interface AuthServiceStatus {
  configured: boolean;
  sendingEnabled: boolean;
  developmentEnabled: boolean;
  widgetEnabled: boolean;
}

export interface Msg91WidgetConfig {
  widgetId: string;
  tokenAuth: string;
}

export interface AuthDepartment {
  id: string;
  name: string;
}

export class OtpApiError extends Error {
  readonly code: string;
  readonly attemptsRemaining?: number;
  readonly retryAfterSeconds?: number;
  readonly accountRole?: ApiRole;

  constructor(
    message: string,
    code = "REQUEST_FAILED",
    attemptsRemaining?: number,
    retryAfterSeconds?: number,
    accountRole?: ApiRole
  ) {
    super(message);
    this.name = "OtpApiError";
    this.code = code;
    this.attemptsRemaining = attemptsRemaining;
    this.retryAfterSeconds = retryAfterSeconds;
    this.accountRole = accountRole;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function request(
  path: string,
  init: RequestInit = {}
): Promise<unknown> {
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
    throw new OtpApiError(
      "The authentication server could not be reached. Check that the backend is running."
    );
  }

  let payload: unknown = null;
  if (response.status !== 204) {
    let responseText: string;
    try {
      responseText = await response.text();
    } catch {
      throw new OtpApiError(
        `Could not read the authentication server response (HTTP ${response.status}).`
      );
    }

    if (responseText) {
      try {
        const parsedPayload: unknown = JSON.parse(responseText);
        payload = parsedPayload;
      } catch {
        throw new OtpApiError(
          `The authentication server returned non-JSON content (HTTP ${response.status}). Check the backend and Vite proxy.`
        );
      }
    } else if (response.ok) {
      throw new OtpApiError(
        `The authentication server returned an empty response (HTTP ${response.status}).`
      );
    }
  }

  if (!response.ok) {
    const body = isRecord(payload) ? payload : {};
    const error = isRecord(body.error) ? body.error : {};
    throw new OtpApiError(
      typeof error.message === "string"
        ? error.message
        : "The authentication request could not be completed.",
      typeof error.code === "string" ? error.code : "REQUEST_FAILED",
      typeof error.attemptsRemaining === "number"
        ? error.attemptsRemaining
        : undefined,
      typeof error.retryAfterSeconds === "number"
        ? error.retryAfterSeconds
        : undefined,
      error.role === "patient" ||
        error.role === "doctor" ||
        error.role === "receptionist" ||
        error.role === "admin"
        ? error.role
        : undefined
    );
  }

  return payload;
}

function parseChallenge(payload: unknown): OtpChallenge {
  if (!isRecord(payload)) {
    throw new OtpApiError("The authentication server returned an invalid challenge.");
  }
  const challengeId = payload.challengeId;
  const maskedMobile = payload.maskedMobile;
  const mode = payload.mode;
  const providerRequestId = payload.providerRequestId;
  const expiresAt = payload.expiresAt;
  const resendAvailableAt = payload.resendAvailableAt;
  const attemptsRemaining = payload.attemptsRemaining;

  if (
    typeof challengeId !== "string" ||
    typeof maskedMobile !== "string" ||
    (mode !== "development" && mode !== "msg91-widget") ||
    (providerRequestId !== undefined &&
      typeof providerRequestId !== "string") ||
    typeof expiresAt !== "number" ||
    typeof resendAvailableAt !== "number" ||
    typeof attemptsRemaining !== "number"
  ) {
    throw new OtpApiError("The authentication server returned an incomplete challenge.");
  }

  return {
    reference: challengeId,
    maskedMobile,
    mode,
    providerRequestId,
    expiresAt,
    resendAvailableAt,
    attemptsRemaining,
    message: typeof payload.message === "string" ? payload.message : undefined,
  };
}

function parseVerification(payload: unknown): VerificationResult {
  if (
    !isRecord(payload) ||
    typeof payload.registrationComplete !== "boolean"
  ) {
    throw new OtpApiError("The authentication server returned an invalid verification response.");
  }

  const result: VerificationResult = {
    registrationComplete: payload.registrationComplete,
  };
  if (typeof payload.accessToken === "string") {
    result.accessToken = payload.accessToken;
  }
  result.user = parseVerifiedUser(payload.user);
  return result;
}

function parseVerifiedUser(value: unknown): VerifiedUser | undefined {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.email !== "string" ||
    typeof value.mobileMasked !== "string" ||
    (value.role !== "patient" &&
      value.role !== "doctor" &&
      value.role !== "receptionist" &&
      value.role !== "admin") ||
    typeof value.status !== "string"
  ) {
    return undefined;
  }
  return {
    id: value.id,
    name: value.name,
    email: value.email,
    mobileMasked: value.mobileMasked,
    role: value.role,
    status: value.status,
  };
}

export const backendOtpProvider = {
  async register(credentials: RegisterCredentials): Promise<OtpChallenge> {
    return parseChallenge(
      await request("/auth/register", {
        method: "POST",
        body: JSON.stringify(credentials),
      })
    );
  },

  async listDepartments(): Promise<AuthDepartment[]> {
    const payload = await request("/departments");
    if (!isRecord(payload) || !Array.isArray(payload.departments)) {
      throw new OtpApiError("The hospital department response was invalid.");
    }
    return payload.departments.flatMap((department) =>
      isRecord(department) &&
      typeof department.id === "string" &&
      typeof department.name === "string"
        ? [{ id: department.id, name: department.name }]
        : []
    );
  },

  async login(credentials: LoginCredentials): Promise<OtpChallenge> {
    return parseChallenge(
      await request("/auth/login", {
        method: "POST",
        body: JSON.stringify(credentials),
      })
    );
  },

  async verify(
    challenge: OtpChallenge,
    code: string
  ): Promise<VerificationResult> {
    return parseVerification(
      await request("/auth/verify-otp", {
        method: "POST",
        body: JSON.stringify({
          challengeId: challenge.reference,
          code,
        }),
      })
    );
  },

  async verifyWidget(
    challenge: OtpChallenge,
    accessToken: string
  ): Promise<VerificationResult> {
    return parseVerification(
      await request("/auth/verify-widget", {
        method: "POST",
        body: JSON.stringify({
          challengeId: challenge.reference,
          accessToken,
        }),
      })
    );
  },

  async me(): Promise<VerifiedUser> {
    const payload = await request("/auth/me");
    const user = isRecord(payload) ? parseVerifiedUser(payload.user) : undefined;
    if (!user) {
      throw new OtpApiError("The authentication server returned an invalid session.");
    }
    return user;
  },

  async widgetConfig(): Promise<Msg91WidgetConfig> {
    const payload = await request("/auth/widget-config");
    if (
      !isRecord(payload) ||
      typeof payload.widgetId !== "string" ||
      typeof payload.tokenAuth !== "string" ||
      !payload.widgetId ||
      !payload.tokenAuth
    ) {
      throw new OtpApiError("MSG91 Widget configuration is unavailable.");
    }
    return { widgetId: payload.widgetId, tokenAuth: payload.tokenAuth };
  },

  async recordProviderRequest(
    challenge: OtpChallenge,
    providerRequestId: string
  ): Promise<OtpChallenge> {
    return parseChallenge(
      await request("/auth/provider-request", {
        method: "POST",
        body: JSON.stringify({
          challengeId: challenge.reference,
          providerRequestId,
        }),
      })
    );
  },

  async failProviderRequest(challenge: OtpChallenge): Promise<void> {
    await request("/auth/provider-failure", {
      method: "POST",
      body: JSON.stringify({ challengeId: challenge.reference }),
    });
  },

  async recordOtpAttempt(challenge: OtpChallenge): Promise<number> {
    const payload = await request("/auth/otp-attempt", {
      method: "POST",
      body: JSON.stringify({ challengeId: challenge.reference }),
    });
    if (!isRecord(payload) || typeof payload.attemptsRemaining !== "number") {
      throw new OtpApiError("The authentication server returned an invalid attempt count.");
    }
    return payload.attemptsRemaining;
  },

  async resend(challenge: OtpChallenge): Promise<OtpChallenge> {
    return parseChallenge(
      await request("/auth/resend-otp", {
        method: "POST",
        body: JSON.stringify({ challengeId: challenge.reference }),
      })
    );
  },

  async cancel(challenge: OtpChallenge): Promise<void> {
    await request("/auth/cancel-otp", {
      method: "POST",
      body: JSON.stringify({ challengeId: challenge.reference }),
    });
  },

  async logout(): Promise<void> {
    await request("/auth/logout", {
      method: "POST",
    });
  },

  async serviceStatus(): Promise<AuthServiceStatus> {
    const payload = await request("/health");
    if (!isRecord(payload) || !isRecord(payload.otp)) {
      throw new OtpApiError("The authentication service status is unavailable.");
    }
    return {
      configured: payload.otp.configured === true,
      sendingEnabled: payload.otp.sendingEnabled === true,
      developmentEnabled: payload.otp.developmentEnabled === true,
      widgetEnabled: payload.otp.widgetEnabled === true,
    };
  },

};
