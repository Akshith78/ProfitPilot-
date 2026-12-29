import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign as signBytes } from "node:crypto";
import {
  authenticateOAuthCode,
  createOAuthState,
  createAuthorizationUrl,
  getOAuthAllowedEmails,
  getOAuthAllowedOrigins,
  isOAuthEmailAllowed,
  verifyOAuthState,
} from "../src/oauth";

test("OAuth state is signed, provider-bound, and limited to configured origins", (context) => {
  const previous = {
    JWT_SECRET: process.env.JWT_SECRET,
    OAUTH_ALLOWED_ORIGINS: process.env.OAUTH_ALLOWED_ORIGINS,
  };
  context.after(() => {
    if (previous.JWT_SECRET === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous.JWT_SECRET;
    if (previous.OAUTH_ALLOWED_ORIGINS === undefined) delete process.env.OAUTH_ALLOWED_ORIGINS;
    else process.env.OAUTH_ALLOWED_ORIGINS = previous.OAUTH_ALLOWED_ORIGINS;
  });

  process.env.JWT_SECRET = "oauth-unit-test-signing-secret";
  process.env.OAUTH_ALLOWED_ORIGINS = "http://localhost:5173";
  const { state, cookie } = createOAuthState("google", "http://localhost:5173");

  assert.equal(verifyOAuthState(cookie, state.state, "google").nonce, state.nonce);
  assert.deepEqual(getOAuthAllowedOrigins(), ["http://localhost:5173"]);
  assert.throws(() => verifyOAuthState(cookie, "altered-state", "google"));
  assert.throws(() => verifyOAuthState(cookie, state.state, "apple"));
});

test("OAuth email access is limited to the configured case-insensitive allowlist", (context) => {
  const previous = process.env.OAUTH_ALLOWED_EMAILS;
  context.after(() => {
    if (previous === undefined) delete process.env.OAUTH_ALLOWED_EMAILS;
    else process.env.OAUTH_ALLOWED_EMAILS = previous;
  });

  process.env.OAUTH_ALLOWED_EMAILS = "Owner@example.com, finance@example.com";
  assert.deepEqual(getOAuthAllowedEmails(), ["owner@example.com", "finance@example.com"]);
  assert.equal(isOAuthEmailAllowed("OWNER@EXAMPLE.COM"), true);
  assert.equal(isOAuthEmailAllowed("unlisted@example.com"), false);

  process.env.OAUTH_ALLOWED_EMAILS = "";
  assert.deepEqual(getOAuthAllowedEmails(), []);
  assert.equal(isOAuthEmailAllowed("owner@example.com"), false);
});

test("Google identity requires a verified email and returns the signed profile", async (context) => {
  const keys = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  context.after(() => {
    for (const key of keys) {
      const value = previous[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    globalThis.fetch = originalFetch;
  });

  process.env.GOOGLE_CLIENT_ID = "google-client-id";
  process.env.GOOGLE_CLIENT_SECRET = "google-client-secret";
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "google-test-key" };

  function createIdentityToken(emailVerified: boolean): string {
    const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: jwk.kid })).toString("base64url");
    const claims = Buffer.from(JSON.stringify({
      iss: "https://accounts.google.com",
      aud: process.env.GOOGLE_CLIENT_ID,
      exp: Math.floor(Date.now() / 1000) + 300,
      nonce: "test-nonce",
      sub: "google-account-id",
      email: "open-registration@example.com",
      email_verified: emailVerified,
      name: "Open Registration",
      picture: "https://lh3.googleusercontent.com/profile.jpg",
    })).toString("base64url");
    const signingInput = `${header}.${claims}`;
    const signature = signBytes("RSA-SHA256", Buffer.from(signingInput), privateKey).toString("base64url");
    return `${signingInput}.${signature}`;
  }

  let identityToken = createIdentityToken(true);
  globalThis.fetch = async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    const body = url.includes("/token")
      ? { id_token: identityToken }
      : { keys: [jwk] };
    return new Response(JSON.stringify(body), { status: 200 });
  };

  const identity = await authenticateOAuthCode(
    "google",
    "authorization-code",
    "http://localhost:5173/api/auth/google/callback",
    "test-nonce",
  );
  assert.equal(identity.email, "open-registration@example.com");
  assert.equal(identity.name, "Open Registration");
  assert.equal(identity.imageUrl, "https://lh3.googleusercontent.com/profile.jpg");

  identityToken = createIdentityToken(false);
  await assert.rejects(
    authenticateOAuthCode(
      "google",
      "authorization-code",
      "http://localhost:5173/api/auth/google/callback",
      "test-nonce",
    ),
    /Identity provider token claims are invalid/,
  );
});

test("Google and Apple authorization URLs bind provider callbacks to state and nonce", (context) => {
  const keys = [
    "JWT_SECRET",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "APPLE_CLIENT_ID",
    "APPLE_TEAM_ID",
    "APPLE_KEY_ID",
    "APPLE_PRIVATE_KEY",
  ] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  context.after(() => {
    for (const key of keys) {
      const value = previous[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  process.env.JWT_SECRET = "oauth-unit-test-signing-secret";
  process.env.GOOGLE_CLIENT_ID = "google-client-id";
  process.env.GOOGLE_CLIENT_SECRET = "google-client-secret";
  process.env.APPLE_CLIENT_ID = "apple-service-id";
  process.env.APPLE_TEAM_ID = "apple-team-id";
  process.env.APPLE_KEY_ID = "apple-key-id";
  process.env.APPLE_PRIVATE_KEY = "test-key";

  const googleState = createOAuthState("google", "http://localhost:5173").state;
  const googleUrl = new URL(createAuthorizationUrl(
    "google",
    googleState,
    "http://localhost:5173/api/auth/google/callback",
  ));
  assert.equal(googleUrl.origin, "https://accounts.google.com");
  assert.equal(googleUrl.searchParams.get("redirect_uri"), "http://localhost:5173/api/auth/google/callback");
  assert.equal(googleUrl.searchParams.get("state"), googleState.state);
  assert.equal(googleUrl.searchParams.get("nonce"), googleState.nonce);

  const appleState = createOAuthState("apple", "http://localhost:5173").state;
  const appleUrl = new URL(createAuthorizationUrl(
    "apple",
    appleState,
    "http://localhost:5173/api/auth/apple/callback",
  ));
  assert.equal(appleUrl.origin, "https://appleid.apple.com");
  assert.equal(appleUrl.searchParams.get("response_mode"), "form_post");
  assert.equal(appleUrl.searchParams.get("redirect_uri"), "http://localhost:5173/api/auth/apple/callback");
  assert.equal(appleUrl.searchParams.get("state"), appleState.state);
  assert.equal(appleUrl.searchParams.get("nonce"), appleState.nonce);
});
