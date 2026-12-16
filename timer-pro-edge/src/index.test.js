import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import worker, { createSessionCookie, verifySessionCookie } from "./src/index.js";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const privatePem = privateKey.export({ type: "pkcs8", format: "pem" });
const originalFetch = globalThis.fetch;
let entitlement;
let assetCalls;

function env() {
  return {
    SESSION_SECRET: "test-session-secret-at-least-32-characters",
    FIREBASE_WEB_API_KEY: "test-web-api-key",
    FIREBASE_AUTH_DOMAIN: "timer-pro-testes.firebaseapp.com",
    FIREBASE_DATABASE_URL: "https://timer-pro-testes-default-rtdb.firebaseio.com",
    FIREBASE_PROJECT_ID: "timer-pro-testes",
    FIREBASE_APP_ID: "test-app-id",
    FIREBASE_SERVICE_ACCOUNT_EMAIL: "timer-pro-testes@test.iam.gserviceaccount.com",
    FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY: privatePem,
    ASSETS: { fetch: async request => { assetCalls++; return new Response("protected app asset: " + new URL(request.url).pathname); } }
  };
}
function mockFirebase() {
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.startsWith("https://identitytoolkit.googleapis.com/")) {
      return new Response(JSON.stringify({ users: [{ localId: "uid-premium-test", email: "test@example.com", emailVerified: true }] }), { status: 200 });
    }
    if (url === "https://oauth2.googleapis.com/token") {
      return new Response(JSON.stringify({ access_token: "admin-test-token", expires_in: 3600 }), { status: 200 });
    }
    if (url.includes("/entitlements/uid-premium-test.json")) {
      return new Response(JSON.stringify(entitlement), { status: 200 });
    }
    throw new Error("Unexpected mocked fetch: " + url);
  };
}
test.beforeEach(() => { entitlement = { active: true, expiresAt: Date.now() + 60000 }; assetCalls = 0; mockFirebase(); });
test.after(() => { globalThis.fetch = originalFetch; });

test("does not serve the timer or assets without a signed session cookie", async () => {
  const response = await worker.fetch(new Request("https://staging.example/index.html", { headers: { accept: "text/html" } }), env());
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "https://staging.example/conta.html");
  assert.equal(assetCalls, 0);
});

test("does not create a session from a cross-origin request", async () => {
  const response = await worker.fetch(new Request("https://staging.example/session", {
    method: "POST", headers: { origin: "https://attacker.example", authorization: "Bearer firebase-token" }
  }), env());
  assert.equal(response.status, 403);
});

test("issues a secure HttpOnly session only after Firebase identity and Premium checks", async () => {
  const e = env();
  const response = await worker.fetch(new Request("https://staging.example/session", {
    method: "POST", headers: { origin: "https://staging.example", authorization: "Bearer valid-firebase-token" }
  }), e);
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Strict/);
  const value = cookie.split(";")[0].split("=").slice(1).join("=");
  const session = await verifySessionCookie(value, e.SESSION_SECRET);
  assert.equal(session.uid, "uid-premium-test");
});

test("serves protected files only while the Firebase entitlement remains active", async () => {
  const e = env();
  const sessionCookie = await createSessionCookie("uid-premium-test", e.SESSION_SECRET);
  const allowed = await worker.fetch(new Request("https://staging.example/index.html", { headers: { cookie: "timer_pro_session=" + sessionCookie } }), e);
  assert.equal(allowed.status, 200);
  assert.match(await allowed.text(), /protected app asset/);
  assert.equal(assetCalls, 1);

  entitlement = { active: false, expiresAt: Date.now() + 60000 };
  const denied = await worker.fetch(new Request("https://staging.example/index.html", { headers: { cookie: "timer_pro_session=" + sessionCookie } }), e);
  assert.equal(denied.status, 403);
  assert.equal(assetCalls, 1);
});

test("expired, altered, or malformed session cookies never authorize assets", async () => {
  const e = env();
  const expired = await createSessionCookie("uid-premium-test", e.SESSION_SECRET, Date.now() - 700000);
  const altered = expired.slice(0, -1) + (expired.endsWith("a") ? "b" : "a");
  for (const cookie of [expired, altered, "not-a-session"]) {
    const response = await worker.fetch(new Request("https://staging.example/firebase-sync.js", {
      headers: { cookie: "timer_pro_session=" + cookie }
    }), e);
    assert.equal(response.status, 401);
  }
  assert.equal(assetCalls, 0);
});

test("periodic session validation rejects an entitlement revoked after login", async () => {
  const e = env();
  const sessionCookie = await createSessionCookie("uid-premium-test", e.SESSION_SECRET);
  const allowed = await worker.fetch(new Request("https://staging.example/session/validate", {
    headers: { cookie: "timer_pro_session=" + sessionCookie }
  }), e);
  assert.equal(allowed.status, 200);
  entitlement = { active: false, expiresAt: Date.now() + 60000 };
  const denied = await worker.fetch(new Request("https://staging.example/session/validate", {
    headers: { cookie: "timer_pro_session=" + sessionCookie }
  }), e);
  assert.equal(denied.status, 403);
});
