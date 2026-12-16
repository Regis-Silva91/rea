const SESSION_COOKIE = "timer_pro_session";
const SESSION_TTL_SECONDS = 600;

const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
});
const base64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_");
const decodeBase64url = (value) => {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(normalized + "=".repeat((4 - normalized.length % 4) % 4)), c => c.charCodeAt(0));
};
const noStoreHeaders = (headers) => {
  const out = new Headers(headers);
  out.set("cache-control", "private, no-store, no-cache, max-age=0");
  out.set("pragma", "no-cache");
  out.set("x-content-type-options", "nosniff");
  out.set("referrer-policy", "same-origin");
  return out;
};
function cookieValue(request, name) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}
async function encryptionKey(secret) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
async function createSessionCookie(uid, idToken, secret, now = Date.now()) {
  const payload = new TextEncoder().encode(JSON.stringify({
    uid,
    idToken,
    exp: Math.floor(now / 1000) + SESSION_TTL_SECONDS
  }));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await encryptionKey(secret);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, payload);
  const combined = new Uint8Array(iv.length + encrypted.byteLength);
  combined.set(iv);
  combined.set(new Uint8Array(encrypted), iv.length);
  return base64url(combined);
}
async function verifySessionCookie(value, secret, now = Date.now()) {
  if (!value || !secret) return null;
  try {
    const combined = decodeBase64url(value);
    if (combined.length < 29) return null;
    const iv = combined.slice(0, 12);
    const ciphertext = combined.slice(12);
    const key = await encryptionKey(secret);
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    const payload = JSON.parse(new TextDecoder().decode(plaintext));
    if (typeof payload.uid !== "string" || !payload.uid || typeof payload.idToken !== "string" || !payload.idToken ||
        !Number.isInteger(payload.exp) || payload.exp <= Math.floor(now / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}
function validateStagingFirebaseConfig(env) {
  if (env.FIREBASE_PROJECT_ID !== "timer-pro-testes" ||
      env.FIREBASE_AUTH_DOMAIN !== "timer-pro-testes.firebaseapp.com" ||
      !env.FIREBASE_DATABASE_URL) {
    throw new Error("Gateway staging must use the timer-pro-testes Firebase project");
  }
  let database;
  try { database = new URL(env.FIREBASE_DATABASE_URL); }
  catch { throw new Error("Firebase staging database URL is invalid"); }
  if (database.protocol !== "https:" ||
      database.hostname !== "timer-pro-testes-default-rtdb.firebaseio.com" ||
      (database.pathname !== "/" && database.pathname !== "")) {
    throw new Error("Gateway staging database URL does not match timer-pro-testes");
  }
  if (!env.FIREBASE_WEB_API_KEY || !env.FIREBASE_APP_ID) {
    throw new Error("Firebase staging public configuration is incomplete");
  }
  return true;
}
async function verifyFirebaseIdToken(idToken, env) {
  validateStagingFirebaseConfig(env);
  if (!env.FIREBASE_WEB_API_KEY) throw new Error("Firebase Web API key is not configured");
  const response = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(env.FIREBASE_WEB_API_KEY), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken })
  });
  if (!response.ok) return null;
  const result = await response.json();
  const user = result.users?.[0];
  if (!user?.localId || user.emailVerified !== true) return null;
  return { uid: user.localId, email: user.email || "" };
}
async function readEntitlement(uid, idToken, env) {
  validateStagingFirebaseConfig(env);
  if (!env.FIREBASE_DATABASE_URL) throw new Error("Firebase database URL is not configured");
  let databaseUrl = env.FIREBASE_DATABASE_URL;
  while (databaseUrl.endsWith("/")) databaseUrl = databaseUrl.slice(0, -1);
  const url = databaseUrl + "/entitlements/" + encodeURIComponent(uid) + ".json?auth=" + encodeURIComponent(idToken);
  const response = await fetch(url, { headers: { "cache-control": "no-store" } });
  if (!response.ok) throw new Error("Firebase entitlement lookup failed: " + response.status);
  return response.json();
}
async function hasPremium(uid, idToken, env, now = Date.now()) {
  const value = await readEntitlement(uid, idToken, env);
  return !!(value && value.active === true && Number.isFinite(Number(value.expiresAt)) && Number(value.expiresAt) > now);
}

function encodeBase64UrlText(value) {
  return base64url(new TextEncoder().encode(value));
}
async function firebaseAdminAccessToken(env) {
  if (!env.FIREBASE_STAGING_SERVICE_ACCOUNT_JSON) throw new Error("Staging service account secret is not configured");
  let account;
  try { account = JSON.parse(env.FIREBASE_STAGING_SERVICE_ACCOUNT_JSON); }
  catch { throw new Error("Staging service account secret is invalid JSON"); }
  if (account.project_id !== "timer-pro-testes" || !account.client_email || !account.private_key) {
    throw new Error("Service account is not scoped to the staging Firebase project");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = encodeBase64UrlText(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = encodeBase64UrlText(JSON.stringify({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/firebase.database",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 300
  }));
  const unsigned = header + "." + claims;
  const pem = account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\\s/g, "");
  const keyBytes = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", keyBytes, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const assertion = unsigned + "." + base64url(signature);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=" + encodeURIComponent(assertion)
  });
  if (!response.ok) throw new Error("Staging Firebase admin token exchange failed");
  const result = await response.json();
  if (typeof result.access_token !== "string" || !result.access_token) throw new Error("Staging Firebase admin token was not returned");
  return result.access_token;
}
async function adminDatabaseRequest(path, accessToken, env, options = {}) {
  validateStagingFirebaseConfig(env);
  const base = env.FIREBASE_DATABASE_URL.replace(/\/+$/, "");
  const response = await fetch(base + "/" + path + ".json?access_token=" + encodeURIComponent(accessToken), {
    ...options,
    headers: { "content-type": "application/json", ...(options.headers || {}) }
  });
  if (!response.ok) throw new Error("Staging Firebase admin database request failed: " + response.status);
  if (response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}
async function stagingTestAccess(request, env) {
  const url = new URL(request.url);
  if (request.headers.get("origin") !== url.origin) return json({ error: "invalid_origin" }, 403);
  if (!env.STAGING_TEST_EMAIL) return json({ allowed: false });
  const match = (request.headers.get("authorization") || "").match(/^Bearer\\s+(.+)$/i);
  if (!match) return json({ allowed: false });
  try {
    const user = await verifyFirebaseIdToken(match[1].trim(), env);
    return json({ allowed: !!user && user.email.toLowerCase() === env.STAGING_TEST_EMAIL.trim().toLowerCase() });
  } catch {
    return json({ allowed: false });
  }
}
async function stagingPremiumTest(request, env, action) {
  const url = new URL(request.url);
  if (request.headers.get("origin") !== url.origin) return json({ error: "invalid_origin" }, 403);
  if (!env.STAGING_TEST_EMAIL) return json({ error: "staging_test_email_not_configured" }, 503);
  const authorization = request.headers.get("authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) return json({ error: "missing_firebase_token" }, 401);
  try {
    const user = await verifyFirebaseIdToken(match[1].trim(), env);
    if (!user || user.email.toLowerCase() !== env.STAGING_TEST_EMAIL.trim().toLowerCase()) {
      return json({ error: "staging_test_account_not_allowed" }, 403);
    }
    const accessToken = await firebaseAdminAccessToken(env);
    const uid = user.uid;
    const backupPath = "stagingPremiumTestBackups/" + encodeURIComponent(uid);
    const entitlementPath = "entitlements/" + encodeURIComponent(uid);
    if (action === "grant") {
      const existingBackup = await adminDatabaseRequest(backupPath, accessToken, env);
      if (existingBackup !== null) return json({ error: "staging_test_grant_already_exists" }, 409);
      const previous = await adminDatabaseRequest(entitlementPath, accessToken, env);
      await adminDatabaseRequest(backupPath, accessToken, env, {
        method: "PUT",
        body: JSON.stringify({ existed: previous !== null, previous, createdAt: Date.now() })
      });
      const expiresAt = Date.now() + 60 * 60 * 1000;
      await adminDatabaseRequest(entitlementPath, accessToken, env, {
        method: "PUT",
        body: JSON.stringify({ active: true, expiresAt, source: "staging-manual-test" })
      });
      return json({ ok: true, active: true, expiresAt, durationMinutes: 60 });
    }
    const backup = await adminDatabaseRequest(backupPath, accessToken, env);
    if (backup === null) return json({ error: "staging_test_backup_not_found" }, 409);
    if (backup.existed) {
      await adminDatabaseRequest(entitlementPath, accessToken, env, { method: "PUT", body: JSON.stringify(backup.previous) });
    } else {
      await adminDatabaseRequest(entitlementPath, accessToken, env, { method: "DELETE" });
    }
    await adminDatabaseRequest(backupPath, accessToken, env, { method: "DELETE" });
    return json({ ok: true, restored: true });
  } catch (error) {
    console.error("Staging Premium test operation failed:", String(error.message || error));
    return json({ error: "staging_premium_test_failed" }, 503);
  }
}

async function serveAsset(request, env) {
  const response = await env.ASSETS.fetch(request);
  const headers = noStoreHeaders(response.headers);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
function unauthenticated(request) {
  if (request.mode === "navigate") return Response.redirect(new URL("/conta.html", request.url), 302);
  return json({ error: "authentication_required", message: "Entre na sua conta para acessar o Timer Pro." }, 401);
}
function forbidden(request) {
  if (request.mode === "navigate") return Response.redirect(new URL("/conta.html?access=inactive", request.url), 302);
  return json({ error: "premium_required", message: "É necessária uma assinatura Premium ativa." }, 403);
}
async function createSession(request, env) {
  const url = new URL(request.url);
  if (request.headers.get("origin") !== url.origin) return json({ error: "invalid_origin" }, 403);
  const authorization = request.headers.get("authorization") || "";
  const separator = authorization.indexOf(" ");
  if (separator < 1 || authorization.slice(0, separator).toLowerCase() !== "bearer") return json({ error: "missing_firebase_token" }, 401);
  const idToken = authorization.slice(separator + 1).trim();
  if (!idToken) return json({ error: "missing_firebase_token" }, 401);
  try {
    if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) throw new Error("Session encryption secret is missing or too short");
    const user = await verifyFirebaseIdToken(idToken, env);
    if (!user) return json({ error: "invalid_or_unverified_account" }, 401);
    if (!(await hasPremium(user.uid, idToken, env))) return json({ error: "premium_required" }, 403);
    const cookie = await createSessionCookie(user.uid, idToken, env.SESSION_SECRET);
    return json({ ok: true, expiresIn: SESSION_TTL_SECONDS }, 200, {
      "set-cookie": SESSION_COOKIE + "=" + cookie + "; Path=/; Max-Age=" + SESSION_TTL_SECONDS + "; HttpOnly; Secure; SameSite=Strict"
    });
  } catch (error) {
    console.error("Session creation failed:", String(error.message || error));
    return json({ error: "session_validation_failed" }, 503);
  }
}
async function premiumStatus(request, env) {
  const url = new URL(request.url);
  if (request.headers.get("origin") !== url.origin) return json({ error: "invalid_origin" }, 403);
  const authorization = request.headers.get("authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) return json({ error: "missing_firebase_token" }, 401);
  try {
    const idToken = match[1].trim();
    const user = await verifyFirebaseIdToken(idToken, env);
    if (!user) return json({ error: "invalid_or_unverified_account" }, 401);
    const value = await readEntitlement(user.uid, idToken, env);
    const expiresAt = Number(value?.expiresAt);
    const active = !!(value && value.active === true && Number.isFinite(expiresAt) && expiresAt > Date.now());
    return json({ active, expiresAt: active ? expiresAt : null });
  } catch (error) {
    console.error("Premium status lookup failed:", String(error.message || error));
    return json({ error: "premium_validation_unavailable" }, 503);
  }
}
async function validateSession(request, env) {
  const session = await verifySessionCookie(cookieValue(request, SESSION_COOKIE), env.SESSION_SECRET);
  if (!session) return json({ error: "authentication_required" }, 401);
  try {
    if (!(await hasPremium(session.uid, session.idToken, env))) return json({ error: "premium_required" }, 403);
    return json({ ok: true });
  } catch (error) {
    console.error("Session revalidation failed:", String(error.message || error));
    return json({ error: "premium_validation_unavailable" }, 503);
  }
}
export { createSessionCookie, verifySessionCookie, verifyFirebaseIdToken, hasPremium };
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = decodeURIComponent(url.pathname).replace(/\/+$/, "").toLowerCase() || "/";
    if (request.method === "GET" && pathname === "/health") return json({ service: "timer-pro-edge-staging", status: "ok" });
    if (request.method === "GET" && pathname === "/public-config") {
      const required = ["FIREBASE_WEB_API_KEY", "FIREBASE_AUTH_DOMAIN", "FIREBASE_DATABASE_URL", "FIREBASE_PROJECT_ID", "FIREBASE_APP_ID"];
      if (required.some(key => !env[key])) return json({ error: "firebase_public_config_incomplete" }, 503);
      try { validateStagingFirebaseConfig(env); }
      catch { return json({ error: "firebase_staging_project_mismatch" }, 503); }
      return json({
        apiKey: env.FIREBASE_WEB_API_KEY,
        authDomain: env.FIREBASE_AUTH_DOMAIN,
        databaseURL: env.FIREBASE_DATABASE_URL,
        projectId: env.FIREBASE_PROJECT_ID,
        storageBucket: env.FIREBASE_STORAGE_BUCKET || "",
        messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID || "",
        appId: env.FIREBASE_APP_ID
      });
    }
    if (request.method === "GET" && pathname === "/conta") {
      const assetUrl = new URL("/conta.html" + url.search, url);
      return serveAsset(new Request(assetUrl, { method: "GET", headers: request.headers }), env);
    }
    if (request.method === "GET" && pathname === "/conta.html") return serveAsset(request, env);
    if (request.method === "POST" && pathname === "/__staging/premium/test-access") return stagingTestAccess(request, env);\n    if (request.method === "POST" && pathname === "/__staging/premium/grant") return stagingPremiumTest(request, env, "grant");
    if (request.method === "POST" && pathname === "/__staging/premium/restore") return stagingPremiumTest(request, env, "restore");
    if (request.method === "POST" && pathname === "/premium/status") return premiumStatus(request, env);
    if (request.method === "POST" && pathname === "/session") return createSession(request, env);
    if (request.method === "GET" && pathname === "/session/validate") return validateSession(request, env);
    if (request.method === "POST" && pathname === "/logout") {
      return json({ ok: true }, 200, { "set-cookie": SESSION_COOKIE + "=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict" });
    }
    if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "method_not_allowed" }, 405);
    const session = await verifySessionCookie(cookieValue(request, SESSION_COOKIE), env.SESSION_SECRET);
    if (!session) return unauthenticated(request);
    try {
      if (!(await hasPremium(session.uid, session.idToken, env))) return forbidden(request);
    } catch (error) {
      console.error("Premium check failed:", String(error.message || error));
      return json({ error: "premium_validation_unavailable" }, 503);
    }
    return serveAsset(request, env);
  }
};
