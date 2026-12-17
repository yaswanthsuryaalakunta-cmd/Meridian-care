import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

import {
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  HeartPulse,
  LoaderCircle,
  ShieldCheck,
  Stethoscope,
  ClipboardList,
  UserRound,
} from "lucide-react";

import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
} from "react-router-dom";

import { useAuth } from "./useAuth";
import { msg91Widget } from "./msg91Widget";

import {
  backendOtpProvider,
  dashboardPath,
  OtpApiError,
} from "./otpProvider";

import type { AuthDepartment, OtpChallenge } from "./otpProvider";

import "./AuthPage.css";

type AuthStage = "credentials" | "verification";

function errorMessage(
  error: unknown,
  fallback: string
): string {
  return error instanceof Error && error.message.trim()
    ? error.message
    : fallback;
}

function getNotice(state: unknown) {
  if (
    typeof state === "object" &&
    state !== null &&
    "notice" in state
  ) {
    const notice = (state as { notice?: unknown }).notice;

    return typeof notice === "string" ? notice : "";
  }

  return "";
}

export function AuthPage() {
  const location = useLocation();
  const navigate = useNavigate();

  const isRegister = location.pathname === "/register";

  const selectedRole = new URLSearchParams(
    location.search
  ).get("role");

  const registrationRole: "doctor" | "receptionist" | "patient" =
    selectedRole === "doctor" || selectedRole === "receptionist"
      ? selectedRole
      : "patient";
  const isDoctor = registrationRole === "doctor";
  const isReceptionist = registrationRole === "receptionist";
  const isPatient = registrationRole === "patient";

  const isStaff = isDoctor || isReceptionist;

  const portalTitle = isDoctor
    ? "Doctor Login"
    : isReceptionist
      ? "Receptionist Login"
      : isPatient
        ? "Patient Login"
        : "Welcome back";

  const portalDescription = isDoctor
    ? "Manage your patients, appointments and consultations."
    : isReceptionist
      ? "Manage hospital appointments and front-desk operations."
      : isPatient
        ? "Access your appointments, prescriptions and medical records."
        : "Sign in securely with your registered mobile number.";

  const PortalIcon = isDoctor
    ? Stethoscope
    : isReceptionist
      ? ClipboardList
      : UserRound;

  const loginPath = selectedRole
    ? `/login?role=${encodeURIComponent(selectedRole)}`
    : "/login";

  const {
    signIn,
    user,
    ready,
    restoreError,
  } = useAuth();

  const locked = useRef(false);

  const [stage, setStage] =
    useState<AuthStage>("credentials");

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [medicalRegistrationNumber, setMedicalRegistrationNumber] = useState("");
  const [specialization, setSpecialization] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [departments, setDepartments] = useState<AuthDepartment[]>([]);

  const [confirmPassword, setConfirmPassword] =
    useState("");

  const [otp, setOtp] = useState("");

  const [challenge, setChallenge] =
    useState<OtpChallenge | null>(null);

  const [loading, setLoading] = useState(false);

  const [message, setMessage] = useState(
    getNotice(location.state)
  );

  const [error, setError] = useState("");

  useEffect(() => {
    if (!isRegister || !isDoctor) return;
    let active = true;
    void backendOtpProvider.listDepartments()
      .then((items) => {
        if (active) setDepartments(items);
      })
      .catch((departmentError: unknown) => {
        if (active) {
          setError(errorMessage(departmentError, "Unable to load hospital departments."));
        }
      });
    return () => {
      active = false;
    };
  }, [isRegister, isDoctor]);

  if (!ready) {
    return (
      <main
        className="auth-page"
        aria-live="polite"
      >
        Checking your session…
      </main>
    );
  }

  if (user) {
    return (
      <Navigate
        to={dashboardPath(user.role)}
        replace
      />
    );
  }

  // Send OTP using MSG91

  async function sendWidgetOtp(
    pendingChallenge: OtpChallenge
  ): Promise<OtpChallenge> {
    try {
      const requestId =
        await msg91Widget.sendOtp(mobile);

      return await backendOtpProvider.recordProviderRequest(
        pendingChallenge,
        requestId
      );
    } catch (requestError) {
      try {
        await backendOtpProvider.failProviderRequest(
          pendingChallenge
        );
      } catch (cleanupError) {
        throw new Error(
          `${errorMessage(
            requestError,
            "Unable to send OTP."
          )} Verification cleanup also failed: ${errorMessage(
            cleanupError,
            "Unknown server error."
          )}`
        );
      }

      throw requestError;
    }
  }

  // Prevent duplicate requests

  function beginRequest() {
    if (locked.current) return false;

    locked.current = true;

    setLoading(true);
    setError("");
    setMessage("");

    return true;
  }

  function endRequest() {
    locked.current = false;
    setLoading(false);
  }

  // Login and registration

  async function submitCredentials(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!beginRequest()) return;

    try {
      if (
        isRegister &&
        password !== confirmPassword
      ) {
        throw new Error("Passwords do not match.");
      }

      const credentials = {
        email: email.trim(),
        mobile,
        password,
      };

      const registrationCredentials = isDoctor
        ? {
            ...credentials,
            name: name.trim(),
            role: "doctor" as const,
            ...(employeeId.trim() ? { employeeId: employeeId.trim() } : {}),
            departmentId,
            medicalRegistrationNumber: medicalRegistrationNumber.trim(),
            specialization: specialization.trim(),
          }
        : {
            ...credentials,
            name: name.trim(),
            role: isReceptionist ? "receptionist" as const : "patient" as const,
          };

      const pendingChallenge = isRegister
        ? await backendOtpProvider.register(registrationCredentials)
        : await backendOtpProvider.login(
            credentials
          );

      const activeChallenge =
        pendingChallenge.mode === "msg91-widget"
          ? await sendWidgetOtp(pendingChallenge)
          : pendingChallenge;

      setChallenge(activeChallenge);
      setOtp("");
      setStage("verification");

      setMessage(
        activeChallenge.mode === "development"
          ? activeChallenge.message ??
              "Check the backend terminal for the development OTP."
          : `A verification code was requested for ${activeChallenge.maskedMobile}. Delivery depends on MSG91 and your carrier.`
      );
    } catch (requestError) {
      setError(
        errorMessage(
          requestError,
          "Unable to start OTP verification."
        )
      );
    } finally {
      endRequest();
    }
  }

  // Verify OTP

  async function verifyOtp(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!challenge || !beginRequest()) return;

    try {
      const result =
        challenge.mode === "development"
          ? await backendOtpProvider.verify(
              challenge,
              otp
            )
          : await backendOtpProvider.verifyWidget(
              challenge,
              await msg91Widget.verifyOtp(
                challenge,
                otp
              )
            );

      // Registration completes after mobile verification.

      if (isRegister) {
        if (
          !result.registrationComplete ||
          result.accessToken ||
          !result.user ||
          result.user.status !== "active"
        ) {
          throw new Error(
            "The server did not confirm registration."
          );
        }

        setChallenge(null);
        setOtp("");
        setPassword("");
        setConfirmPassword("");
        setName("");
        setEmail("");
        setMobile("");
        setEmployeeId("");
        setMedicalRegistrationNumber("");
        setSpecialization("");
        setDepartmentId("");
        setMessage("");
        setStage("credentials");
        const notice = "Registration complete. Please sign in to your portal.";
        setMessage(notice);
        navigate(`/login?role=${encodeURIComponent(result.user.role)}`, {
          replace: true,
          state: { notice },
        });

        return;
      }

      // Authenticated user

      if (!result.user) {
        throw new Error(
          "The server did not create an authenticated session."
        );
      }

      signIn(result.user);

      // Redirect using the verified backend role

      navigate(
        dashboardPath(result.user.role),
        {
          replace: true,
        }
      );
    } catch (verificationError) {
      const alreadyConsumed =
        (verificationError instanceof OtpApiError &&
          [
            "CHALLENGE_NOT_ACTIVE",
            "OTP_EXPIRED",
            "OTP_ATTEMPTS_EXHAUSTED",
          ].includes(verificationError.code)) ||
        /(?:otp|code).*(?:already verified|already consumed|already used)/i.test(
          errorMessage(verificationError, "")
        );

      if (alreadyConsumed && !isRegister) {
        try {
          const restoredUser =
            await backendOtpProvider.me();

          signIn(restoredUser);

          navigate(
            dashboardPath(restoredUser.role),
            {
              replace: true,
            }
          );

          return;
        } catch (sessionError) {
          if (
            !(
              sessionError instanceof OtpApiError &&
              [
                "AUTH_REQUIRED",
                "INVALID_SESSION",
              ].includes(sessionError.code)
            )
          ) {
            setError(
              errorMessage(
                sessionError,
                "Unable to validate the completed sign-in."
              )
            );

            return;
          }
        }
      }

      if (alreadyConsumed) {
        setChallenge(null);
        setOtp("");
        setStage("credentials");

        setError(
          isRegister
            ? "This code has expired or was already used. Start registration again or sign in if your account was created."
            : "This code has expired or was already used. Start sign-in again to request a fresh code."
        );

        return;
      }

      setError(
        errorMessage(
          verificationError,
          "OTP verification failed."
        )
      );
    } finally {
      endRequest();
    }
  }

  // Resend OTP

  async function resendOtp() {
    if (!challenge || !beginRequest()) return;

    try {
      const nextChallenge =
        await backendOtpProvider.resend(challenge);

      let activeChallenge = nextChallenge;

      if (nextChallenge.mode === "msg91-widget") {
        try {
          const requestId =
            await msg91Widget.retryOtp(challenge);

          activeChallenge =
            await backendOtpProvider.recordProviderRequest(
              nextChallenge,
              requestId
            );
        } catch (requestError) {
          try {
            await backendOtpProvider.failProviderRequest(
              nextChallenge
            );
          } catch (cleanupError) {
            throw new Error(
              `${errorMessage(
                requestError,
                "Unable to resend OTP."
              )} Verification cleanup also failed: ${errorMessage(
                cleanupError,
                "Unknown server error."
              )}`
            );
          }

          throw requestError;
        }
      }

      setChallenge(activeChallenge);
      setOtp("");

      setMessage(
        activeChallenge.mode === "development"
          ? activeChallenge.message ??
              "A new development OTP is available in the backend terminal."
          : `A new OTP was requested for ${activeChallenge.maskedMobile}.`
      );
    } catch (requestError) {
      setError(
        errorMessage(
          requestError,
          "Unable to resend OTP."
        )
      );
    } finally {
      endRequest();
    }
  }

  // Change login details

  async function changeDetails() {
    if (!beginRequest()) return;

    try {
      if (challenge) {
        await backendOtpProvider.cancel(challenge);
      }

      setChallenge(null);
      setOtp("");
      setStage("credentials");
    } catch (cancelError) {
      setError(
        errorMessage(
          cancelError,
          "Unable to cancel verification."
        )
      );
    } finally {
      endRequest();
    }
  }

  return (
    <main className="auth-page">

      {/* Left side introduction */}

      <section className="auth-intro">

        <Link
          className="auth-brand"
          to="/"
          aria-label="Meridian Care home"
        >
          <span className="brand-icon">
            <HeartPulse size={23} />
          </span>

          <span>
            Meridian<span>Care</span>
          </span>
        </Link>

        <div className="auth-intro-copy">

          <p className="eyebrow">
            {isDoctor
              ? "DOCTOR WORKSPACE"
              : isReceptionist
                ? "HOSPITAL FRONT DESK"
                : "YOUR HEALTH, IN GOOD HANDS"}
          </p>

          <h1>
            {isDoctor
              ? "Better care starts with you."
              : isReceptionist
                ? "Connected hospital operations."
                : "Care that keeps you moving forward."}
          </h1>

          <p className="intro-description">
            {isDoctor
              ? "Manage consultations, patient records, prescriptions and your daily schedule in one secure workspace."
              : isReceptionist
                ? "Coordinate appointments, patient check-ins, billing and hospital services efficiently."
                : "A connected care experience for your appointments, health records and the people looking after you."}
          </p>

          <div className="trust-card">

            <ShieldCheck size={20} />

            <div>
              <strong>Private by design</strong>

              <span>
                Verified mobile access. Your care
                information stays protected.
              </span>
            </div>

          </div>

        </div>

        <div className="intro-footnote">
          MERIDIAN CARE HOSPITAL MANAGEMENT PORTAL
        </div>

      </section>

      {/* Right side authentication panel */}

      <section
        className="auth-panel"
        aria-label="Account access"
      >

        <div className="auth-card">

          <div className="auth-mobile-brand">

            <span className="brand-icon">
              <HeartPulse size={22} />
            </span>

            <span>
              Meridian<span>Care</span>
            </span>

          </div>

          {/* Back to common landing page */}

          {stage === "credentials" && (
            <Link
              to="/"
              className="text-action"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                marginBottom: "20px",
                textDecoration: "none",
              }}
            >
              <ArrowLeft size={17} />
              Back to portals
            </Link>
          )}

          {stage === "credentials" ? (
            <>

              {/* Portal heading */}

              <div className="auth-heading">

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "60px",
                    height: "60px",
                    borderRadius: "16px",
                    background: isDoctor
                      ? "#eff6ff"
                      : isReceptionist
                        ? "#e6f7f4"
                        : "#f3e8ff",
                    color: isDoctor
                      ? "#2563eb"
                      : isReceptionist
                        ? "#087f79"
                        : "#7c3aed",
                    marginBottom: "18px",
                  }}
                >
                  <PortalIcon size={30} />
                </div>

                <span className="eyebrow">
                  {isRegister
                    ? isStaff
                      ? "STAFF ACCOUNT"
                      : "PATIENT ACCOUNT"
                    : isDoctor
                      ? "DOCTOR PORTAL"
                      : isReceptionist
                        ? "RECEPTIONIST PORTAL"
                        : isPatient
                          ? "PATIENT PORTAL"
                          : "WELCOME TO MERIDIAN CARE"}
                </span>

                <h2>
                  {isRegister
                    ? "Create your account"
                    : portalTitle}
                </h2>

                <p>
                  {isRegister
                    ? "A quick verification keeps your account safe."
                    : portalDescription}
                </p>

              </div>

              {/* Authentication tabs */}

              <div
                className="auth-tabs"
                role="tablist"
                aria-label="Account action"
              >

                <Link
                  role="tab"
                  aria-selected={!isRegister}
                  className={
                    !isRegister ? "active" : ""
                  }
                  to={
                    isRegister
                      ? loginPath
                      : loginPath
                  }
                  replace
                >
                  Sign in
                </Link>

                <Link
                  role="tab"
                  aria-selected={isRegister}
                  className={isRegister ? "active" : ""}
                  to={`/register?role=${registrationRole}`}
                  replace
                >
                  Create account
                </Link>

              </div>

              {/* Login and registration form */}

              <form
                className="auth-form"
                onSubmit={submitCredentials}
              >

                {isRegister && (
                  <label>
                    Full name

                    <input
                      type="text"
                      autoComplete="name"
                      minLength={2}
                      maxLength={100}
                      value={name}
                      onChange={(event) =>
                        setName(event.target.value)
                      }
                      placeholder="Your full name"
                      required
                    />
                  </label>
                )}

                {isRegister && isDoctor && (
                  <>
                    <label>
                      Employee ID <span className="table-secondary">Optional for local demo</span>
                      <input
                        type="text"
                        autoComplete="off"
                        minLength={2}
                        maxLength={40}
                        value={employeeId}
                        onChange={(event) => setEmployeeId(event.target.value)}
                        placeholder="Hospital employee ID"
                      />
                    </label>
                    <label>
                      Department
                      <select
                        value={departmentId}
                        onChange={(event) => setDepartmentId(event.target.value)}
                        required
                      >
                        <option value="">Select your department</option>
                        {departments.map((department) => (
                          <option key={department.id} value={department.id}>
                            {department.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}

                {isRegister && isDoctor && (
                  <>
                    <label>
                      Medical registration number
                      <input
                        type="text"
                        autoComplete="off"
                        minLength={3}
                        maxLength={60}
                        value={medicalRegistrationNumber}
                        onChange={(event) => setMedicalRegistrationNumber(event.target.value)}
                        placeholder="Medical council registration number"
                        required
                      />
                    </label>
                    <label>
                      Specialization
                      <input
                        type="text"
                        minLength={2}
                        maxLength={100}
                        value={specialization}
                        onChange={(event) => setSpecialization(event.target.value)}
                        placeholder="e.g. Cardiology"
                        required
                      />
                    </label>
                  </>
                )}

                <label>
                  Email address

                  <input
                    type="email"
                    autoComplete="email"
                    maxLength={254}
                    value={email}
                    onChange={(event) =>
                      setEmail(event.target.value)
                    }
                    placeholder="you@example.com"
                    required
                  />
                </label>

                <label>
                  Mobile number

                  <span className="phone-field">

                    <span>+91</span>

                    <input
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel-national"
                      placeholder="10-digit number"
                      maxLength={10}
                      pattern="[6-9][0-9]{9}"
                      value={mobile}
                      onChange={(event) =>
                        setMobile(
                          event.target.value
                            .replace(/\D/g, "")
                            .slice(0, 10)
                        )
                      }
                      required
                    />

                  </span>
                </label>

                <label>
                  Password

                  <input
                    type="password"
                    autoComplete={
                      isRegister
                        ? "new-password"
                        : "current-password"
                    }
                    minLength={8}
                    maxLength={72}
                    value={password}
                    onChange={(event) =>
                      setPassword(event.target.value)
                    }
                    placeholder="At least 8 characters"
                    required
                  />
                </label>

                {isRegister && (
                  <label>
                    Confirm password

                    <input
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={72}
                      value={confirmPassword}
                      onChange={(event) =>
                        setConfirmPassword(
                          event.target.value
                        )
                      }
                      placeholder="Re-enter your password"
                      required
                    />
                  </label>
                )}

                <button
                  type="submit"
                  className="button-primary auth-submit"
                  disabled={loading}
                >

                  {loading && (
                    <LoaderCircle
                      className="spin"
                      size={18}
                    />
                  )}

                  {loading
                    ? "Please wait"
                    : isRegister
                      ? `Create ${registrationRole} account`
                      : "Continue with OTP"}

                  {!loading && (
                    <ArrowRight size={17} />
                  )}

                </button>

              </form>

              <p className="auth-note">
                {isRegister
                  ? isStaff
                    ? "Mobile OTP completes registration. In production, a verified hospital employee record is required for access to patient information."
                    : "Mobile OTP completes registration. You can sign in as soon as verification succeeds."
                  : "Your account role is confirmed by the hospital. Never share your password or OTP."}
              </p>

            </>
          ) : stage === "verification" ? (
            <>

              {/* OTP verification interface */}

              <div className="otp-heading-icon">
                <ShieldCheck size={24} />
              </div>

              <div className="auth-heading">

                <span className="eyebrow">
                  SECURE VERIFICATION
                </span>

                <h2>Check your phone</h2>

                <p>
                  Enter the six-digit code requested
                  for {challenge?.maskedMobile}.
                </p>

              </div>

              <form
                className="auth-form"
                onSubmit={verifyOtp}
              >

                <label htmlFor="otp-code">
                  Verification code
                </label>

                <input
                  id="otp-code"
                  className="otp-field"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="000000"
                  value={otp}
                  disabled={loading}
                  onChange={(event) =>
                    setOtp(
                      event.target.value
                        .replace(/\D/g, "")
                        .slice(0, 6)
                    )
                  }
                  required
                />

                <button
                  type="submit"
                  className="button-primary auth-submit"
                  disabled={loading}
                >

                  {loading ? (
                    <LoaderCircle
                      className="spin"
                      size={18}
                    />
                  ) : (
                    <CheckCircle2 size={18} />
                  )}

                  {loading
                    ? "Verifying"
                    : "Verify and continue"}

                </button>

              </form>

              <button
                className="text-action"
                type="button"
                disabled={loading}
                onClick={resendOtp}
              >
                Resend code
              </button>

              <button
                className="text-action muted"
                type="button"
                disabled={loading}
                onClick={changeDetails}
              >
                Change account details
              </button>

            </>
          ) : null}

          {/* Error messages */}

          {(error || restoreError) && (
            <div
              className="inline-alert error-alert"
              role="alert"
            >
              {error || restoreError}
            </div>
          )}

          {/* Success messages */}

          {message && (
            <div
              className="inline-alert success-alert"
              role="status"
            >
              {message}
            </div>
          )}

          <footer className="auth-footer">
            <ShieldCheck size={15} />
            Secure access to your care
          </footer>

        </div>

      </section>

    </main>
  );
}