import {
  createHmac,
  createPrivateKey,
  createPublicKey,
  randomBytes,
  sign as signBytes,
  timingSafeEqual,
  verify as verifyBytes,
} from "node:crypto";

export type OAuthProvider = "google" | "apple";

type OAuthState = {
  provider: OAuthProvider;
  state: string;
  nonce: string;
  origin: string;
  issuedAt: number;
};

export type OAuthIdentity = {
  provider: OAuthProvider;
  subject: string;
  email: string;
  name: string;
  imageUrl: string | null;
};

type Jwk = {
  kid?: string;
  kty?: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
};

export class OAuthConfigurationError extends Error {}
export class OAuthStateError extends Error {}

const stateLifetimeMs = 10 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getSigningSecret(): string {
  const secret = process.env.JWT_SECRET
    ?? (process.env.NODE_ENV === "production" ? undefined : "development-only-secret");
  if (!secret) throw new OAuthConfigurationError("JWT_SECRET must be configured.");
  return secret;
}

function parseJson(value: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(value);
  if (!isRecord(parsed)) throw new Error("Invalid identity provider response.");
  return parsed;
}

function providerSettings(provider: OAuthProvider) {
  const clientId = provider === "google"
    ? process.env.GOOGLE_CLIENT_ID
    : process.env.APPLE_CLIENT_ID;
  if (!clientId) throw new OAuthConfigurationError(`${provider} sign-in is not configured.`);

  if (provider === "google" && !process.env.GOOGLE_CLIENT_SECRET) {
    throw new OAuthConfigurationError("Google sign-in is not configured.");
  }
  if (provider === "apple" && (
    !process.env.APPLE_TEAM_ID
    || !process.env.APPLE_KEY_ID
    || !process.env.APPLE_PRIVATE_KEY
  )) {
    throw new OAuthConfigurationError("Apple sign-in is not configured.");
  }

  return { clientId };
}

export function getOAuthAllowedOrigins(): string[] {
  return (process.env.OAUTH_ALLOWED_ORIGINS ?? process.env.FRONTEND_URL ?? "http://localhost:5173")
    .split(",")
    .map((origin) => {
      try {
        return new URL(origin.trim()).origin;
      } catch {
        return "";
      }
    })
    .filter(Boolean);
}

export function getOAuthAllowedEmails(): string[] {
  return (process.env.OAUTH_ALLOWED_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function isOAuthEmailAllowed(email: string): boolean {
  return getOAuthAllowedEmails().includes(email.trim().toLowerCase());
}

export function createOAuthState(provider: OAuthProvider, origin: string) {
  const state: OAuthState = {
    provider,
    state: randomBytes(32).toString("base64url"),
    nonce: randomBytes(32).toString("base64url"),
    origin,
    issuedAt: Date.now(),
  };
  const encoded = Buffer.from(JSON.stringify(state)).toString("base64url");
  const signature = createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  return { state, cookie: `${encoded}.${signature}` };
}

export function verifyOAuthState(
  cookie: string | undefined,
  submittedState: unknown,
  expectedProvider: OAuthProvider,
): OAuthState {
  if (!cookie || typeof submittedState !== "string") throw new OAuthStateError("OAuth state is missing.");
  const [encoded, suppliedSignature, extra] = cookie.split(".");
  if (!encoded || !suppliedSignature || extra !== undefined) throw new OAuthStateError("OAuth state is invalid.");

  const expectedSignature = createHmac("sha256", getSigningSecret()).update(encoded).digest();
  const actualSignature = Buffer.from(suppliedSignature, "base64url");
  if (actualSignature.length !== expectedSignature.length || !timingSafeEqual(actualSignature, expectedSignature)) {
    throw new OAuthStateError("OAuth state is invalid.");
  }

  let state: OAuthState;
  try {
    const parsed = parseJson(Buffer.from(encoded, "base64url").toString("utf8"));
    if (
      parsed.provider !== expectedProvider
      || typeof parsed.state !== "string"
      || typeof parsed.nonce !== "string"
      || typeof parsed.origin !== "string"
      || typeof parsed.issuedAt !== "number"
    ) {
      throw new OAuthStateError("OAuth state is invalid.");
    }
    state = parsed as OAuthState;
  } catch {
    throw new OAuthStateError("OAuth state is invalid.");
  }

  if (
    state.state !== submittedState
    || Date.now() - state.issuedAt > stateLifetimeMs
    || state.issuedAt > Date.now() + 60_000
    || !getOAuthAllowedOrigins().includes(state.origin)
  ) {
    throw new OAuthStateError("OAuth state is invalid or expired.");
  }
  return state;
}

export function createAuthorizationUrl(
  provider: OAuthProvider,
  state: OAuthState,
  redirectUri: string,
): string {
  const { clientId } = providerSettings(provider);
  const endpoint = provider === "google"
    ? "https://accounts.google.com/o/oauth2/v2/auth"
    : "https://appleid.apple.com/auth/authorize";
  const url = new URL(endpoint);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", provider === "google" ? "openid email profile" : "name email");
  url.searchParams.set("state", state.state);
  url.searchParams.set("nonce", state.nonce);

  if (provider === "google") {
    url.searchParams.set("prompt", "select_account");
  } else {
    url.searchParams.set("response_mode", "form_post");
  }
  return url.toString();
}

function createAppleClientSecret(clientId: string): string {
  const teamId = process.env.APPLE_TEAM_ID;
  const keyId = process.env.APPLE_KEY_ID;
  const rawPrivateKey = process.env.APPLE_PRIVATE_KEY;
  if (!teamId || !keyId || !rawPrivateKey) throw new OAuthConfigurationError("Apple sign-in is not configured.");

  const encode = (value: string) => Buffer.from(value).toString("base64url");
  const issuedAt = Math.floor(Date.now() / 1000);
  const header = encode(JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" }));
  const payload = encode(JSON.stringify({
    iss: teamId,
    iat: issuedAt,
    exp: issuedAt + 300,
    aud: "https://appleid.apple.com",
    sub: clientId,
  }));
  const signingInput = `${header}.${payload}`;
  const key = createPrivateKey(rawPrivateKey.replace(/\\n/g, "\n"));
  const signature = signBytes("sha256", Buffer.from(signingInput), {
    key,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  return `${signingInput}.${signature}`;
}

async function exchangeCode(
  provider: OAuthProvider,
  code: string,
  redirectUri: string,
  clientId: string,
): Promise<string> {
  const tokenUrl = provider === "google"
    ? "https://oauth2.googleapis.com/token"
    : "https://appleid.apple.com/auth/token";
  const clientSecret = provider === "google"
    ? process.env.GOOGLE_CLIENT_SECRET
    : createAppleClientSecret(clientId);

  if (!clientSecret) throw new OAuthConfigurationError(`${provider} sign-in is not configured.`);
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const result = parseJson(await response.text());
  if (!response.ok || typeof result.id_token !== "string") {
    throw new Error("Identity provider token exchange failed.");
  }
  return result.id_token;
}

async function verifyIdentityToken(
  provider: OAuthProvider,
  token: string,
  clientId: string,
  expectedNonce: string,
): Promise<OAuthIdentity> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Identity provider returned an invalid token.");
  const header = parseJson(Buffer.from(parts[0], "base64url").toString("utf8"));
  const claims = parseJson(Buffer.from(parts[1], "base64url").toString("utf8"));
  if (header.alg !== "RS256" || typeof header.kid !== "string") {
    throw new Error("Identity provider token algorithm is not accepted.");
  }

  const jwksUrl = provider === "google"
    ? "https://www.googleapis.com/oauth2/v3/certs"
    : "https://appleid.apple.com/auth/keys";
  const jwksResponse = await fetch(jwksUrl, { signal: AbortSignal.timeout(10_000) });
  if (!jwksResponse.ok) throw new Error("Could not verify the identity provider token.");
  const jwksBody = parseJson(await jwksResponse.text());
  const keys = Array.isArray(jwksBody.keys) ? jwksBody.keys.filter(isRecord) as Jwk[] : [];
  const jwk = keys.find((candidate) => (
    candidate.kid === header.kid
    && candidate.kty === "RSA"
    && typeof candidate.n === "string"
    && typeof candidate.e === "string"
    && (!candidate.use || candidate.use === "sig")
  ));
  if (!jwk || typeof jwk.n !== "string" || typeof jwk.e !== "string") {
    throw new Error("Could not verify the identity provider token.");
  }

  const publicKey = createPublicKey({
    key: { kty: "RSA", n: jwk.n, e: jwk.e },
    format: "jwk",
  });
  const signedData = Buffer.from(`${parts[0]}.${parts[1]}`);
  const signature = Buffer.from(parts[2], "base64url");
  if (!verifyBytes("RSA-SHA256", signedData, publicKey, signature)) {
    throw new Error("Identity provider token signature is invalid.");
  }

  const issuer = provider === "google" ? claims.iss : "https://appleid.apple.com";
  const validIssuers = provider === "google"
    ? ["https://accounts.google.com", "accounts.google.com"]
    : ["https://appleid.apple.com"];
  const audienceMatches = claims.aud === clientId
    || (Array.isArray(claims.aud) && claims.aud.includes(clientId));
  const now = Math.floor(Date.now() / 1000);
  if (
    typeof issuer !== "string"
    || !validIssuers.includes(issuer)
    || !audienceMatches
    || typeof claims.exp !== "number"
    || claims.exp <= now
    || typeof claims.nonce !== "string"
    || claims.nonce !== expectedNonce
    || typeof claims.sub !== "string"
    || typeof claims.email !== "string"
    || !(claims.email_verified === true || claims.email_verified === "true")
  ) {
    throw new Error("Identity provider token claims are invalid.");
  }

  return {
    provider,
    subject: claims.sub,
    email: claims.email.trim().toLowerCase(),
    name: typeof claims.name === "string" ? claims.name : claims.email.split("@")[0],
    imageUrl: getVerifiedImageUrl(claims.picture),
  };
}

function getVerifiedImageUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export async function authenticateOAuthCode(
  provider: OAuthProvider,
  code: string,
  redirectUri: string,
  nonce: string,
): Promise<OAuthIdentity> {
  const { clientId } = providerSettings(provider);
  const identityToken = await exchangeCode(provider, code, redirectUri, clientId);
  return verifyIdentityToken(provider, identityToken, clientId, nonce);
}

export function getAuthTokenSecret(): string {
  return getSigningSecret();
}
