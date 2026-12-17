import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { env } from "../config/env.js";

export interface IssuedDevelopmentOtp {
  code: string;
  hash: string;
}

class DevelopmentOtpService {
  issue(challengeId: string): IssuedDevelopmentOtp {
    this.assertDevelopmentMode();
    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    return {
      code,
      hash: this.hash(challengeId, code),
    };
  }

  verify(challengeId: string, code: string, storedHash?: string) {
    this.assertDevelopmentMode();
    if (!storedHash || !/^\d{6}$/.test(code)) {
      return false;
    }

    const actual = Buffer.from(this.hash(challengeId, code), "hex");
    const expected = Buffer.from(storedHash, "hex");
    return (
      actual.length === expected.length &&
      timingSafeEqual(actual, expected)
    );
  }

  log(challengeId: string, mobile: string, code: string) {
    this.assertDevelopmentMode();
    console.info(
      `[DEV OTP] challenge=${challengeId} mobile=+91*****${mobile.slice(-4)} otp=${code} expiresIn=${env.otpExpiresSeconds}s`
    );
  }

  private assertDevelopmentMode() {
    if (!env.devOtpEnabled || env.nodeEnv !== "development") {
      throw new Error("Development OTP is unavailable outside development mode.");
    }
  }

  private hash(challengeId: string, code: string) {
    return createHmac("sha256", env.jwtSecret)
      .update(`${challengeId}:${code}`)
      .digest("hex");
  }
}

export const developmentOtpService = new DevelopmentOtpService();
