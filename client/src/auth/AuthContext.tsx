import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { backendOtpProvider } from "./otpProvider";
import { OtpApiError } from "./otpProvider";
import type { VerifiedUser } from "./otpProvider";
import { AuthContext } from "./useAuth";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<VerifiedUser | null>(null);
  const [ready, setReady] = useState(false);
  const [restoreError, setRestoreError] = useState("");

  useEffect(() => {
    let active = true;
    void backendOtpProvider
      .me()
      .then((restoredUser) => {
        if (active) setUser(restoredUser);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (
          error instanceof OtpApiError &&
          ["AUTH_REQUIRED", "INVALID_SESSION"].includes(error.code)
        ) {
          setUser(null);
          return;
        }
        setRestoreError(
          error instanceof Error
            ? error.message
            : "Unable to validate the saved session."
        );
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  function signIn(verifiedUser: VerifiedUser) {
    setUser(verifiedUser);
    setRestoreError("");
  }

  async function signOut() {
    await backendOtpProvider.logout();
    setUser(null);
    setRestoreError("");
  }

  const value = { user, ready, restoreError, signIn, signOut };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
