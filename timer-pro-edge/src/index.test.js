import test from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import worker, { createSessionCookie, verifySessionCookie } from "./index.js";

const originalFetch = globalThis.fetch;
let entitlement;
let emailVerified;
let assetCalls;

function env() {
  return {
    SESSION_SECRET: "test-session-secret-at-least-32-characters",
    FIREBASE_WEB_API_KEY: "test-web-api-key",
    FIREBASE_AUTH_DOMAIN: "timer-pro-testes.firebaseapp.com",
    FIREBASE_DATABASE_URL: "https://timer-pro-testes-default-rtdb.firebaseio.com",
    FIREBASE_PROJECT_ID: "timer-pro-testes",
    FIREBASE_APP_ID: "test-app-id",
    STAGING_TEST_EMAIL: "test@example.com",
    ASSETS: { fetch: async request => { assetCalls++; return new Response("protected app asset: " + new URL(request.url).pathname); } }
  };
}
function mockFirebase() {
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.startsWith("https://identitytoolkit.googleapis.com/")) {
      return new Response(JSON.stringify({ users: [{ localId: "uid-premium-test", email: "test@example.com", emailVerified }] }), { status: 200 });
    }
    if (url.includes("/entitlements/uid-premium-test.json")) {
      return new Response(JSON.stringify(entitlement), { status: 200 });
    }
    throw new Error("Unexpected mocked fetch: " + url);
  };
}
test.beforeEach(() => { entitlement = { active: true, expiresAt: Date.now() + 60000 }; emailVerified = true; assetCalls = 0; mockFirebase(); });
test.after(() => { globalThis.fetch = originalFetch; });


test("premium status endpoint reports active and inactive entitlements through the gateway", async () => {
  const request = () => new Request("https://staging.example/premium/status", {
    method: "POST", headers: { origin: "https://staging.example", authorization: "Bearer valid-firebase-token" }
  });
  const active = await worker.fetch(request(), env());
  assert.equal(active.status, 200);
  const activeBody = await active.json();
  assert.equal(activeBody.active, true);
  assert.ok(activeBody.expiresAt > Date.now());

  entitlement = { active: false, expiresAt: Date.now() + 60000 };
  const inactive = await worker.fetch(request(), env());
  assert.equal(inactive.status, 200);
  assert.deepEqual(await inactive.json(), { active: false, expiresAt: null });

  entitlement = { active: true, expiresAt: Date.now() - 1000 };
  const expired = await worker.fetch(request(), env());
  assert.equal(expired.status, 200);
  assert.deepEqual(await expired.json(), { active: false, expiresAt: null });
});

test("premium status endpoint rejects unverified users and cross-origin requests", async () => {
  const request = (origin) => new Request("https://staging.example/premium/status", {
    method: "POST", headers: { origin, authorization: "Bearer valid-firebase-token" }
  });
  const crossOrigin = await worker.fetch(request("https://attacker.example"), env());
  assert.equal(crossOrigin.status, 403);
  emailVerified = false;
  const unverified = await worker.fetch(request("https://staging.example"), env());
  assert.equal(unverified.status, 401);
});

test("premium status endpoint reports Firebase lookup failures without hanging", async () => {
  globalThis.fetch = async input => {
    if (String(input).startsWith("https://identitytoolkit.googleapis.com/")) {
      return new Response(JSON.stringify({ users: [{ localId: "uid-premium-test", emailVerified: true }] }), { status: 200 });
    }
    return new Response("denied", { status: 403 });
  };
  const response = await worker.fetch(new Request("https://staging.example/premium/status", {
    method: "POST", headers: { origin: "https://staging.example", authorization: "Bearer valid-firebase-token" }
  }), env());
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "premium_validation_unavailable" });
});

test("does not serve the timer or assets without a signed session cookie", async () => {
  const response = await worker.fetch(new Request("https://staging.example/index.html", { headers: { accept: "text/html" } }), env());
  assert.equal(response.status, 401);
  assert.equal(assetCalls, 0);
});

test("keeps only the account page publicly reachable for login", async () => {
  const response = await worker.fetch(new Request("https://staging.example/conta.html"), env());
  assert.equal(response.status, 200);
  assert.match(await response.text(), /protected app asset/);
  assert.equal(assetCalls, 1);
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
  assert.equal(cookie.includes("firebase-test-id-token"), false);
  const value = cookie.split(";")[0].split("=").slice(1).join("=");
  const session = await verifySessionCookie(value, e.SESSION_SECRET);
  assert.equal(session.uid, "uid-premium-test");
  assert.equal(session.idToken, "valid-firebase-token");
});

test("serves protected files only while the Firebase entitlement remains active", async () => {
  const e = env();
  const sessionCookie = await createSessionCookie("uid-premium-test", "firebase-test-id-token", e.SESSION_SECRET);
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
  const expired = await createSessionCookie("uid-premium-test", "firebase-test-id-token", e.SESSION_SECRET, Date.now() - 700000);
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
  const sessionCookie = await createSessionCookie("uid-premium-test", "firebase-test-id-token", e.SESSION_SECRET);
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

test("does not issue a session when Firebase entitlement is inactive", async () => {
  entitlement = { active: false, expiresAt: Date.now() + 60000 };
  const response = await worker.fetch(new Request("https://staging.example/session", {
    method: "POST", headers: { origin: "https://staging.example", authorization: "Bearer valid-firebase-token" }
  }), env());
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("set-cookie"), null);
});



test("does not issue a session when the Firebase email is not verified", async () => {
  emailVerified = false;
  const response = await worker.fetch(new Request("https://staging.example/session", {
    method: "POST", headers: { origin: "https://staging.example", authorization: "Bearer valid-firebase-token" }
  }), env());
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "invalid_or_unverified_account" });
  assert.equal(response.headers.get("set-cookie"), null);
});

test("does not issue a session when the Premium entitlement has expired", async () => {
  entitlement = { active: true, expiresAt: Date.now() - 1000 };
  const response = await worker.fetch(new Request("https://staging.example/session", {
    method: "POST", headers: { origin: "https://staging.example", authorization: "Bearer valid-firebase-token" }
  }), env());
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "premium_required" });
  assert.equal(response.headers.get("set-cookie"), null);
});

test("refuses production or non-staging Firebase configuration", async () => {
  const e = env();
  e.FIREBASE_PROJECT_ID = "timer-do-palestrante";
  e.FIREBASE_AUTH_DOMAIN = "timer-do-palestrante.firebaseapp.com";
  e.FIREBASE_DATABASE_URL = "https://timer-do-palestrante-default-rtdb.firebaseio.com";
  const publicConfig = await worker.fetch(new Request("https://staging.example/public-config"), e);
  assert.equal(publicConfig.status, 503);
  assert.deepEqual(await publicConfig.json(), { error: "firebase_staging_project_mismatch" });

  const cookie = await createSessionCookie("uid-premium-test", "firebase-test-id-token", e.SESSION_SECRET);
  const protectedAsset = await worker.fetch(new Request("https://staging.example/index.html", {
    headers: { cookie: "timer_pro_session=" + cookie }
  }), e);
  assert.equal(protectedAsset.status, 503);
  assert.equal(assetCalls, 0);
});

test("gateway Firebase sync uses only server-provided staging config", async () => {
  const source = await readFile(new URL("../site/firebase-sync.js", import.meta.url), "utf8");
  assert.match(source, /fetch\('\/public-config'/);
  assert.doesNotMatch(source, /timer-do-palestrante-default-rtdb|timer-do-palestrante\.firebaseapp\.com|AIzaSyDUaOfW2_IvhbyFJdqUnurFzg6Un7eJ55E/);
  assert.match(source, /config\.readOnly=true/);
});


test("staging Premium test tools are visible only to the configured verified account", async () => {
  const request = (token = "valid-firebase-token") => new Request("https://staging.example/__staging/premium/test-access", {
    method: "POST", headers: { origin: "https://staging.example", authorization: "Bearer " + token }
  });
  const allowed = await worker.fetch(request(), env());
  assert.deepEqual(await allowed.json(), { allowed: true });

  const e = env();
  e.STAGING_TEST_EMAIL = "someone-else@example.com";
  const denied = await worker.fetch(request(), e);
  assert.deepEqual(await denied.json(), { allowed: false });

  emailVerified = false;
  const unverified = await worker.fetch(request(), env());
  assert.deepEqual(await unverified.json(), { allowed: false });
});

test("staging Premium grant fails closed when the staging-only admin credential is absent", async () => {
  const response = await worker.fetch(new Request("https://staging.example/__staging/premium/grant", {
    method: "POST", headers: { origin: "https://staging.example", authorization: "Bearer valid-firebase-token" }
  }), env());
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "staging_premium_test_failed" });
});
