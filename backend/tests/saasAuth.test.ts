import test from "node:test";
import assert from "node:assert/strict";
import {
  createCsrfToken,
  hashSessionToken,
  verifyCsrfToken,
} from "../src/saasAuth";

test("opaque session tokens are hashed before storage", () => {
  const token = "random-opaque-session-token";
  const hash = hashSessionToken(token);
  assert.notEqual(hash, token);
  assert.match(hash, /^[a-f0-9]{64}$/);
});

test("CSRF tokens are bound to both the session and signing secret", () => {
  const sessionToken = "session-token";
  const secret = "test-signing-secret";
  const csrfToken = createCsrfToken(sessionToken, secret);

  assert.equal(verifyCsrfToken(sessionToken, csrfToken, secret), true);
  assert.equal(verifyCsrfToken("another-session", csrfToken, secret), false);
  assert.equal(verifyCsrfToken(sessionToken, csrfToken, "another-secret"), false);
  assert.equal(verifyCsrfToken(sessionToken, undefined, secret), false);
});

