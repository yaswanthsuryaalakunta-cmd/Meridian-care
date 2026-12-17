
import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";

function isRecord(
  value: unknown
): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

// Normalize Indian mobile numbers
function normalizeIdentifier(
  value: unknown
): string | undefined {
  if (
    typeof value !== "string" &&
    typeof value !== "number"
  ) {
    return undefined;
  }

  if (
    typeof value === "number" &&
    !Number.isSafeInteger(value)
  ) {
    return undefined;
  }

  const raw = String(value).trim();

  if (!/^\+?[\d\s-]+$/.test(raw)) {
    return undefined;
  }

  const digits = raw.replace(/\D/g, "");

  // Indian number without country code
  if (/^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`;
  }

  // Indian number with country code
  if (/^91[6-9]\d{9}$/.test(digits)) {
    return digits;
  }

  return undefined;
}

// Extract the verified mobile number
function getIdentifier(
  payload: unknown
): string | undefined {
  if (!isRecord(payload)) {
    return undefined;
  }

  const data = isRecord(payload.data)
    ? payload.data
    : undefined;

  const candidates = [
    payload.message,
    payload.identifier,
    payload.mobile,
    payload.phone,
    payload.mobileNumber,
    payload.mobile_number,
    data?.message,
    data?.identifier,
    data?.mobile,
    data?.phone,
    data?.mobileNumber,
    data?.mobile_number,
  ];

  const identifiers = new Set<string>();

  for (const candidate of candidates) {
    const identifier = normalizeIdentifier(candidate);

    if (identifier) {
      identifiers.add(identifier);
    }
  }

  // Reject missing or conflicting identifiers
  if (identifiers.size !== 1) {
    return undefined;
  }

  return Array.from(identifiers)[0];
}

export class Msg91WidgetService {
  ensureEnabled() {
    if (!env.msg91SendEnabled || !env.msg91Ready) {
      throw new AppError(
        503,
        "SMS_DELIVERY_DISABLED",
        "MSG91 Widget SMS sending is disabled or not fully configured."
      );
    }
  }

  async verifyAccessToken(
    accessToken: string
  ): Promise<string> {
    this.ensureEnabled();

    if (
      typeof accessToken !== "string" ||
      !accessToken.trim()
    ) {
      throw new AppError(
        400,
        "MSG91_TOKEN_REQUIRED",
        "A valid OTP access token is required."
      );
    }

    let response: Response;

    try {
      response = await fetch(
        "https://api.msg91.com/api/v5/widget/verifyAccessToken",
        {
          method: "POST",

          headers: {
            authkey: env.msg91AuthKey,
            "content-type": "application/json",
            accept: "application/json",
          },

          body: JSON.stringify({
            "access-token": accessToken.trim(),
          }),

          signal: AbortSignal.timeout(10000),
        }
      );
    } catch {
      throw new AppError(
        502,
        "MSG91_UNREACHABLE",
        "Unable to connect to MSG91. Please try again."
      );
    }

    let payload: unknown;

    try {
      payload = await response.json();
    } catch {
      throw new AppError(
        502,
        "MSG91_INVALID_RESPONSE",
        "MSG91 returned an unreadable response."
      );
    }

    if (!response.ok) {
      if (
        response.status === 400 ||
        response.status === 401 ||
        response.status === 403
      ) {
        throw new AppError(
          401,
          "MSG91_ACCESS_TOKEN_INVALID",
          "MSG91 rejected the OTP verification token."
        );
      }

      throw new AppError(
        502,
        "MSG91_TOKEN_VALIDATION_FAILED",
        "MSG91 could not validate the OTP token."
      );
    }

    if (
      !isRecord(payload) ||
      payload.type !== "success"
    ) {
      throw new AppError(
        401,
        "MSG91_ACCESS_TOKEN_INVALID",
        "OTP verification failed. Request a new OTP."
      );
    }

    // Read the verified mobile number,
    // including the MSG91 message field.
    const identifier = getIdentifier(payload);

    if (!identifier) {
      console.error(
        "[MSG91] Missing or invalid verified identifier.",
        {
          responseFields: Object.keys(payload),
        }
      );

      throw new AppError(
        502,
        "MSG91_INVALID_RESPONSE",
        "MSG91 did not return a valid verified mobile number."
      );
    }

    console.info(
      "[MSG91] Access token validated successfully."
    );

    return identifier;
  }
}

export const msg91WidgetService =
  new Msg91WidgetService();
