import { createContext, useContext } from "react";
import type { VerifiedUser } from "./otpProvider";

export interface AuthContextValue {
  user: VerifiedUser | null;
  ready: boolean;
  restoreError: string;
  signIn: (user: VerifiedUser) => void;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider.");
  return context;
}
