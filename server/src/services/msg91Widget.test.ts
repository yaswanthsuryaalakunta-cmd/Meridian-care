import assert from "node:assert/strict";
import test from "node:test";

process.env.NODE_ENV = "test";
process.env.MSG91_SEND_ENABLED = "true";
process.env.MSG91_AUTH_KEY = "test-server-auth-key";
process.env.MSG91_WIDGET_ID = "test-widget";
process.env.MSG91_WIDGET_PUBLIC_TOKEN = "test-public-widget-token";

const { msg91WidgetService } = await import("./msg91Widget.js");
const { AppError } = await import("../utils/errors.js");

test("validates a provider token and returns the verified mobile identifier", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://api.msg91.com/api/v5/widget/verifyAccessToken");
    assert.equal(new Headers(init?.headers).get("authkey"), "test-server-auth-key");
    assert.deepEqual(JSON.parse(String(init?.body)), { "access-token": "verified-token" });
    return new Response(
      JSON.stringify({ type: "success", data: { identifier: "919876543210" } }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };
  try {
    assert.equal(await msg91WidgetService.verifyAccessToken("verified-token"), "919876543210");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("extracts a verified Indian mobile number from MSG91's success message", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ type: "success", message: "+91 98765-43210" }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  try {
    assert.equal(
      await msg91WidgetService.verifyAccessToken("verified-token"),
      "919876543210"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("does not treat a generic success message as a verified mobile identifier", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ type: "success", message: "OTP verified successfully" }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  try {
    await assert.rejects(
      msg91WidgetService.verifyAccessToken("verified-token"),
      (error: unknown) =>
        error instanceof AppError &&
        error.statusCode === 502 &&
        error.code === "MSG91_INVALID_RESPONSE"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects a provider token that MSG91 does not accept", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ type: "error" }), {
      status: 401,
      headers: { "content-type": "application/json" },
    });
  try {
    await assert.rejects(
      msg91WidgetService.verifyAccessToken("invalid-token"),
      (error: unknown) =>
        error instanceof AppError &&
        error.statusCode === 401 &&
        error.code === "MSG91_ACCESS_TOKEN_INVALID"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("reports provider connectivity failures without returning a successful fallback", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("offline");
  };
  try {
    await assert.rejects(
      msg91WidgetService.verifyAccessToken("verified-token"),
      (error: unknown) =>
        error instanceof AppError &&
        error.statusCode === 502 &&
        error.code === "MSG91_UNREACHABLE"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
