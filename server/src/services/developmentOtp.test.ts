import assert from "node:assert/strict";
import test from "node:test";

test("development OTP is six digits and its keyed hash verifies", async () => {
  process.env.NODE_ENV = "development";
  process.env.DEV_OTP_ENABLED = "true";
  process.env.MSG91_SEND_ENABLED = "false";
  const { developmentOtpService } = await import("./developmentOtp.js");

  const challengeId = "test-challenge";
  const issued = developmentOtpService.issue(challengeId);

  assert.ok(/^\d{6}$/.test(issued.code));
  assert.equal(issued.hash.length, 64);
  assert.notEqual(issued.hash, issued.code);
  assert.equal(
    developmentOtpService.verify(challengeId, issued.code, issued.hash),
    true
  );
  const incorrectCode = issued.code === "000000" ? "000001" : "000000";
  assert.equal(
    developmentOtpService.verify(challengeId, incorrectCode, issued.hash),
    false
  );
  assert.equal(
    developmentOtpService.verify("different-challenge", issued.code, issued.hash),
    false
  );
});
