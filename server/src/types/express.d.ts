import type { AppRole } from "../config/env.js";

declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
        role: AppRole;
        sessionId: string;
        hospitalId: string;
        phoneVerified: boolean;
        staffIdentityVerified: boolean;
      };
    }
  }
}

export {};
