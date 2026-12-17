import { backendOtpProvider } from "./otpProvider";
import type { OtpChallenge } from "./otpProvider";

type SuccessCallback = (data: unknown) => void;
type FailureCallback = (error: unknown) => void;

declare global {
  interface Msg91WidgetConfiguration {
    widgetId: string;
    tokenAuth: string;
    identifier?: string;
    exposeMethods: true;
    success: SuccessCallback;
    failure: FailureCallback;
  }

  interface Window {
    initSendOTP?: (
      configuration: Msg91WidgetConfiguration
    ) => void;

    sendOtp?: (
      identifier: string,
      success?: SuccessCallback,
      failure?: FailureCallback
    ) => unknown;

    verifyOtp?: (
      otp: string,
      success?: SuccessCallback,
      failure?: FailureCallback,
      requestId?: string
    ) => unknown;

    retryOtp?: (
      channel: string | null,
      success?: SuccessCallback,
      failure?: FailureCallback,
      requestId?: string
    ) => unknown;
  }
}

// ==========================================
// MSG91 CONFIGURATION
// ==========================================

const sdkUrl = "https://verify.msg91.com/otp-provider.js";

let sdkLoadPromise: Promise<void> | null = null;
let sdkInitialization: Promise<void> | null = null;
let initializedWidgetId = "";

const verificationRequests = new Map<
  string,
  Promise<string>
>();

// ==========================================
// ERROR HANDLING
// ==========================================

function providerError(
  operation: string,
  value: unknown
): Error {
  if (value instanceof Error) {
    return value;
  }

  if (typeof value === "string" && value.trim()) {
    return new Error(value.trim().slice(0, 300));
  }

  if (typeof value === "object" && value !== null) {
    const response = value as Record<string, unknown>;

    if (
      typeof response.message === "string" &&
      response.message.trim()
    ) {
      return new Error(
        response.message.trim().slice(0, 300)
      );
    }
  }

  return new Error(
    `MSG91 could not ${operation}. Please try again.`
  );
}

// ==========================================
// LOAD MSG91 SDK
// ==========================================

function loadSdk(): Promise<void> {
  if (typeof window.initSendOTP === "function") {
    return Promise.resolve();
  }

  if (sdkLoadPromise) {
    return sdkLoadPromise;
  }

  sdkLoadPromise = new Promise<void>(
    (resolve, reject) => {
      const existing =
        document.querySelector<HTMLScriptElement>(
          `script[src="${sdkUrl}"]`
        );

      if (existing?.dataset.msg91Loaded === "true") {
        existing.remove();
      }

      const script =
        existing?.isConnected
          ? existing
          : document.createElement("script");

      const timeout = window.setTimeout(() => {
        script.remove();

        reject(
          new Error("MSG91 SDK loading timed out.")
        );
      }, 15000);

      const handleLoad = () => {
        window.clearTimeout(timeout);

        script.dataset.msg91Loaded = "true";

        if (
          typeof window.initSendOTP === "function"
        ) {
          resolve();
        } else {
          script.remove();

          reject(
            new Error(
              "MSG91 SDK initializer is unavailable."
            )
          );
        }
      };

      const handleError = () => {
        window.clearTimeout(timeout);

        script.remove();

        reject(
          new Error("Unable to load MSG91 SDK.")
        );
      };

      script.addEventListener(
        "load",
        handleLoad,
        { once: true }
      );

      script.addEventListener(
        "error",
        handleError,
        { once: true }
      );

      if (!script.isConnected) {
        script.src = sdkUrl;
        script.async = true;
        script.dataset.msg91Sdk = "true";

        document.head.appendChild(script);
      }
    }
  ).catch((error: unknown) => {
    sdkLoadPromise = null;
    throw error;
  });

  return sdkLoadPromise;
}

// ==========================================
// INITIALIZE MSG91 WIDGET
// ==========================================

async function initializeSdk(): Promise<void> {
  if (sdkInitialization) {
    return sdkInitialization;
  }

  sdkInitialization = (async () => {
    const config =
      await backendOtpProvider.widgetConfig();

    if (!config.widgetId || !config.tokenAuth) {
      throw new Error(
        "MSG91 widget configuration is missing."
      );
    }

    await loadSdk();

    if (
      initializedWidgetId &&
      initializedWidgetId !== config.widgetId
    ) {
      throw new Error(
        "A different MSG91 widget is initialized."
      );
    }

    if (initializedWidgetId) {
      return;
    }

    if (!window.initSendOTP) {
      throw new Error(
        "MSG91 initialization is unavailable."
      );
    }

    window.initSendOTP({
      widgetId: config.widgetId,
      tokenAuth: config.tokenAuth,
      exposeMethods: true,

      success: () => {
        // Individual OTP operations handle success.
      },

      failure: () => {
        // Individual OTP operations handle errors.
      },
    });

    const methodsReady =
      await new Promise<boolean>((resolve) => {
        const startedAt = Date.now();

        const timer = window.setInterval(() => {
          if (
            typeof window.sendOtp === "function" &&
            typeof window.verifyOtp === "function" &&
            typeof window.retryOtp === "function"
          ) {
            window.clearInterval(timer);
            resolve(true);
          } else if (
            Date.now() - startedAt >= 10000
          ) {
            window.clearInterval(timer);
            resolve(false);
          }
        }, 50);
      });

    if (!methodsReady) {
      throw new Error(
        "MSG91 widget methods are unavailable."
      );
    }

    initializedWidgetId = config.widgetId;
  })().catch((error: unknown) => {
    sdkInitialization = null;
    throw error;
  });

  return sdkInitialization;
}

// ==========================================
// HANDLE MSG91 CALLBACKS
// ==========================================

function requestWithCallbacks(
  operation: string,
  invoke: (
    success: SuccessCallback,
    failure: FailureCallback
  ) => unknown
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let settled = false;

    const timeout = window.setTimeout(() => {
      if (!settled) {
        settled = true;

        reject(
          new Error(
            `MSG91 could not ${operation}: request timed out.`
          )
        );
      }
    }, 30000);

    const succeed = (data: unknown) => {
      if (settled) return;

      if (typeof data === "object" && data !== null) {
        const response =
          data as Record<string, unknown>;

        if (
          typeof response.type === "string" &&
          ["error", "failure", "failed"].includes(
            response.type.toLowerCase()
          )
        ) {
          fail(data);
          return;
        }
      }

      settled = true;
      window.clearTimeout(timeout);
      resolve(data);
    };

    const fail = (error: unknown) => {
      if (settled) return;

      settled = true;
      window.clearTimeout(timeout);

      reject(providerError(operation, error));
    };

    try {
      const result = invoke(succeed, fail);

      // Use the SDK callback for the final response.
      // Do not resolve with an intermediate Promise value.

      if (
        typeof result === "object" &&
        result !== null &&
        "then" in result &&
        typeof result.then === "function"
      ) {
        void Promise.resolve(result).catch(fail);
      }
    } catch (error) {
      fail(error);
    }
  });
}

// ==========================================
// INDIAN MOBILE NUMBER VALIDATION
// ==========================================

function toIndianIdentifier(value: string): string {
  const digits = value.replace(/\D/g, "");

  const mobile =
    digits.length === 12 && digits.startsWith("91")
      ? digits.slice(2)
      : digits;

  if (!/^[6-9]\d{9}$/.test(mobile)) {
    throw new Error(
      "Enter a valid 10-digit Indian mobile number."
    );
  }

  return `91${mobile}`;
}

// ==========================================
// RESPONSE FIELD EXTRACTION
// ==========================================

function findString(
  value: unknown,
  keys: readonly string[],
  depth = 0
): string | undefined {
  if (
    depth > 5 ||
    typeof value !== "object" ||
    value === null
  ) {
    return undefined;
  }

  const record =
    value as Record<string, unknown>;

  for (const key of keys) {
    const candidate = record[key];

    if (
      typeof candidate === "string" &&
      candidate.trim()
    ) {
      return candidate.trim();
    }
  }

  for (const key of [
    "data",
    "response",
    "result",
    "message",
  ]) {
    const nested = findString(
      record[key],
      keys,
      depth + 1
    );

    if (nested) {
      return nested;
    }
  }

  return undefined;
}

// ==========================================
// EXTRACT OTP REQUEST ID
// ==========================================

function requestIdFrom(value: unknown): string {
  const requestId =
    findString(value, [
      "reqId",
      "req_id",
      "requestId",
      "request_id",
    ]) ?? findString(value, ["message"]);

  if (!requestId) {
    throw new Error(
      "MSG91 did not return an OTP request reference."
    );
  }

  return requestId;
}

// ==========================================
// FIXED ACCESS TOKEN EXTRACTION
// ==========================================

function accessTokenFrom(value: unknown): string {
  if (typeof value !== "object" || value === null) {
    throw new Error(
      "Invalid MSG91 verification response."
    );
  }

  const response =
    value as Record<string, unknown>;

  const responseType =
    typeof response.type === "string"
      ? response.type.toLowerCase()
      : undefined;

  if (
    responseType &&
    responseType !== "success"
  ) {
    throw new Error("MSG91 OTP verification failed.");
  }

  const jwtPattern =
    /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

  const candidates = [
    findString(value, ["access-token"]),
    findString(value, ["accessToken"]),
    findString(value, ["access_token"]),

    // MSG91 may return the JWT in message.
    responseType === "success" &&
    typeof response.message === "string"
      ? response.message.trim()
      : undefined,
  ];

  const token = candidates.find(
    (candidate): candidate is string =>
      typeof candidate === "string" &&
      jwtPattern.test(candidate)
  );

  if (!token) {
    throw new Error(
      "MSG91 verification did not return a valid JWT access token. Request a new code or check the widget configuration."
    );
  }

  // JWT format validation is not authentication.
  // The backend must validate this token with MSG91.

  return token;
}

// ==========================================
// MSG91 OTP SERVICE
// ==========================================

export const msg91Widget = {
  // ----------------------------------------
  // SEND REAL MOBILE OTP
  // ----------------------------------------

  async sendOtp(mobile: string): Promise<string> {
    await initializeSdk();

    const identifier = toIndianIdentifier(mobile);

    if (!window.sendOtp) {
      throw new Error(
        "MSG91 send OTP is unavailable."
      );
    }

    const result = await requestWithCallbacks(
      "send the OTP",
      (success, failure) =>
        window.sendOtp!(
          identifier,
          success,
          failure
        )
    );

    return requestIdFrom(result);
  },

  // ----------------------------------------
  // VERIFY MOBILE OTP
  // ----------------------------------------

  async verifyOtp(
    challenge: OtpChallenge,
    code: string
  ): Promise<string> {
    const otp = code.trim();

    if (!/^\d{6}$/.test(otp)) {
      throw new Error(
        "Enter a valid six-digit OTP."
      );
    }

    const requestId =
      challenge.providerRequestId;

    if (!requestId) {
      throw new Error(
        "OTP request reference is missing. Request a new OTP."
      );
    }

    // Prevent simultaneous duplicate requests.

    const existingRequest =
      verificationRequests.get(requestId);

    if (existingRequest) {
      return existingRequest;
    }

    const verification = (async () => {
      await initializeSdk();

      if (!window.verifyOtp) {
        throw new Error(
          "MSG91 verification is unavailable."
        );
      }

      const result = await requestWithCallbacks(
        "verify the OTP",
        (success, failure) =>
          window.verifyOtp!(
            otp,
            success,
            failure,
            requestId
          )
      );

      return accessTokenFrom(result);
    })();

    verificationRequests.set(
      requestId,
      verification
    );

    try {
      return await verification;
    } finally {
      verificationRequests.delete(requestId);
    }
  },

  // ----------------------------------------
  // RESEND REAL MOBILE OTP
  // ----------------------------------------

  async retryOtp(
    challenge: OtpChallenge
  ): Promise<string> {
    await initializeSdk();

    const requestId =
      challenge.providerRequestId;

    if (!requestId || !window.retryOtp) {
      throw new Error(
        "OTP request reference is missing."
      );
    }

    if (verificationRequests.has(requestId)) {
      throw new Error(
        "Please wait until verification finishes."
      );
    }

    const result = await requestWithCallbacks(
      "resend the OTP",
      (success, failure) =>
        window.retryOtp!(
          "11",
          success,
          failure,
          requestId
        )
    );

    return (
      findString(result, [
        "reqId",
        "req_id",
        "requestId",
        "request_id",
      ]) ?? requestId
    );
  },
};

// ==========================================
// EXPORT ERROR HANDLER
// ==========================================

export function extractMsg91Error(
  error: unknown
): Error {
  return providerError(
    "complete the OTP request",
    error
  );
}