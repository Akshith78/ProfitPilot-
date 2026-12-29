import "dotenv/config";
import { randomBytes, randomUUID } from "node:crypto";
import express from "express";
import cors from "cors";
import Stripe from "stripe";
import { z } from "zod";
import { OrderStatus, PaymentStatus, Prisma } from "@prisma/client";
import { buildServiceCheckoutParams, findServiceOffer } from "./servicePayments";
import {
  authenticateOAuthCode,
  createAuthorizationUrl,
  createOAuthState,
  getAuthTokenSecret,
  getOAuthAllowedEmails,
  getOAuthAllowedOrigins,
  isOAuthEmailAllowed,
  type OAuthIdentity,
  verifyOAuthState,
  type OAuthProvider,
} from "./oauth";
import { getPrismaClient } from "./db";
import {
  createAuthSession,
  createCsrfToken,
  createWorkspaceForUser,
  findAuthSession,
  hashSessionToken,
  OAuthIdentityConflictError,
  sessionCookieName,
  sessionLifetimeSeconds,
  verifyCsrfToken,
  WorkspaceAlreadyExistsError,
  upsertOAuthUser,
} from "./saasAuth";

const app = express();
app.use(cors({
  origin: (origin, callback) => callback(null, !origin || getOAuthAllowedOrigins().includes(origin)),
  credentials: true,
  allowedHeaders: ["Content-Type", "X-CSRF-Token"],
}));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

const demoWorkspace = {
  id: "local-demo-workspace",
  name: "Northstar Studio",
  businessType: "Sample business",
  industry: "Software",
  businessSize: "1-10",
  currency: "USD",
  isDemo: true as const,
};
const demoCreatedAt = new Date("2025-01-01T00:00:00.000Z");
type DemoSession = {
  id: string;
  userId: string;
  activeWorkspaceId: string;
  activeMembership: { workspaceId: string; role: "OWNER"; workspace: typeof demoWorkspace };
  user: {
    id: string;
    email: string;
    name: string;
    imageUrl: null;
    createdAt: Date;
    memberships: Array<{ workspaceId: string; role: "OWNER"; workspace: typeof demoWorkspace }>;
  };
};
const demoSessions = new Map<string, { session: DemoSession; expiresAt: Date }>();

let stripeClient: Stripe | undefined;

function getStripeClient(): Stripe | undefined {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secretKey) return undefined;
  if (!stripeClient) stripeClient = new Stripe(secretKey);
  return stripeClient;
}

function getAllowedRequestOrigin(req: express.Request): string | undefined {
  const requestOrigin = req.get("origin");
  if (!requestOrigin) return undefined;
  try {
    const origin = new URL(requestOrigin).origin;
    if (origin !== requestOrigin || !getOAuthAllowedOrigins().includes(origin)) return undefined;
    return origin;
  } catch {
    return undefined;
  }
}

app.get("/api/health", (_req, res) => res.json({ status: "ok", service: "ProfitPilot AI" }));

function readCookie(req: express.Request, name: string): string | undefined {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return undefined;
  const prefix = `${name}=`;
  const cookie = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
  if (!cookie) return undefined;
  try {
    return decodeURIComponent(cookie.slice(prefix.length));
  } catch {
    return undefined;
  }
}

function appendSessionCookie(res: express.Response, token: string, expiresAt: Date) {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  const parts = [
    `${sessionCookieName}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.min(maxAge, sessionLifetimeSeconds)}`,
  ];
  if (process.env.NODE_ENV === "production") parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(res: express.Response) {
  const parts = [`${sessionCookieName}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (process.env.NODE_ENV === "production") parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

async function getRequestSession(req: express.Request, res: express.Response) {
  const token = readCookie(req, sessionCookieName);
  if (!token) return null;
  const tokenHash = hashSessionToken(token);
  const demo = demoSessions.get(tokenHash);
  if (demo) {
    if (demo.expiresAt <= new Date()) {
      demoSessions.delete(tokenHash);
      clearSessionCookie(res);
      return null;
    }
    return { token, session: demo.session, isDemo: true };
  }
  const session = await findAuthSession(getPrismaClient(), token);
  if (!session) {
    clearSessionCookie(res);
    return null;
  }
  return { token, session, isDemo: false };
}

function hasValidCsrfRequest(req: express.Request, sessionToken: string): boolean {
  return Boolean(
    getAllowedRequestOrigin(req)
    && verifyCsrfToken(sessionToken, req.get("x-csrf-token"), getAuthTokenSecret()),
  );
}

function logOAuthFailure(provider: OAuthProvider, phase: string, error: unknown) {
  const details: { errorType?: string; category?: string; prismaCode?: string } = {};
  if (error instanceof Error) details.errorType = error.name;
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    details.prismaCode = error.code;
  } else if (error instanceof Error && error.message === "DATABASE_URL must be configured for database-backed features.") {
    details.category = "database_url_missing";
  } else if (error instanceof Error && error.name === "PrismaClientInitializationError") {
    details.category = "database_connection_or_configuration";
  }
  console.error(`${provider} OAuth ${phase} failed`, details);
}

async function requireWorkspaceMutation(req: express.Request, res: express.Response) {
  if (!getAllowedRequestOrigin(req)) {
    res.status(403).json({ error: "This site is not allowed to modify workspace data." });
    return null;
  }
  const authenticated = await getRequestSession(req, res);
  if (!authenticated) {
    res.status(401).json({ error: "Sign in to modify workspace data." });
    return null;
  }
  if (!hasValidCsrfRequest(req, authenticated.token)) {
    res.status(403).json({ error: "The workspace request could not be verified. Refresh and try again." });
    return null;
  }
  const membership = authenticated.session.activeMembership;
  if (!membership) {
    res.status(409).json({ error: "Complete workspace setup first." });
    return null;
  }
  if (membership.role !== "OWNER" && membership.role !== "ADMIN") {
    res.status(403).json({ error: "You do not have permission to modify this workspace." });
    return null;
  }
  if (authenticated.isDemo) {
    res.status(403).json({ error: "Demo workspace changes are kept in the current browser session." });
    return null;
  }
  return { workspaceId: membership.workspaceId };
}

function appendOAuthCookie(
  res: express.Response,
  name: string,
  value: string,
  maxAgeSeconds: number,
  sameSite: "Lax" | "None" = "Lax",
  secure = process.env.NODE_ENV === "production",
) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/api/auth",
    "HttpOnly",
    `Max-Age=${maxAgeSeconds}`,
    `SameSite=${sameSite}`,
  ];
  if (secure) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

function clearOAuthCookie(
  res: express.Response,
  name: string,
  sameSite: "Lax" | "None" = "Lax",
  secure = process.env.NODE_ENV === "production",
) {
  appendOAuthCookie(res, name, "", 0, sameSite, secure);
}

function parseOAuthProvider(value: string): OAuthProvider | undefined {
  return value === "google" || value === "apple" ? value : undefined;
}

function defaultFrontendOrigin(): string {
  try {
    return new URL(process.env.FRONTEND_URL ?? "http://localhost:5173").origin;
  } catch {
    return "http://localhost:5173";
  }
}

function oauthStateCookie(provider: OAuthProvider): string {
  return `profitpilot_oauth_state_${provider}`;
}

function oauthErrorRedirect(
  res: express.Response,
  provider: OAuthProvider,
  error: string,
  origin = defaultFrontendOrigin(),
) {
  const redirect = new URL("/", origin);
  redirect.searchParams.set("oauth_error", error);
  redirect.searchParams.set("provider", provider);
  res.redirect(302, redirect.toString());
}

app.post("/api/auth/:provider/start", (req, res) => {
  const provider = parseOAuthProvider(req.params.provider);
  if (!provider) return res.status(404).json({ error: "Unsupported sign-in provider." });
  if (!getOAuthAllowedEmails().length) {
    return res.status(503).json({ error: "Google sign-in is disabled until OAUTH_ALLOWED_EMAILS has an approved address." });
  }

  const request = z.object({ origin: z.url() }).safeParse(req.body);
  if (!request.success) return res.status(400).json({ error: "Invalid sign-in request." });
  const origin = new URL(request.data.origin).origin;
  if (origin !== request.data.origin || !getOAuthAllowedOrigins().includes(origin)) {
    return res.status(403).json({ error: "This app origin is not allowed for social sign-in." });
  }

  try {
    const { state, cookie } = createOAuthState(provider, origin);
    const redirectUri = new URL(`/api/auth/${provider}/callback`, origin).toString();
    const authorizationUrl = createAuthorizationUrl(provider, state, redirectUri);
    const cookieSameSite = provider === "apple" ? "None" : "Lax";
    const cookieSecure = provider === "apple" || process.env.NODE_ENV === "production";
    appendOAuthCookie(res, oauthStateCookie(provider), cookie, 600, cookieSameSite, cookieSecure);
    res.json({ authorizationUrl });
  } catch (error) {
    if (error instanceof Error) {
      return res.status(503).json({ error: error.message });
    }
    return res.status(503).json({ error: "Social sign-in is not configured." });
  }
});

async function completeOAuthCallback(
  provider: OAuthProvider,
  req: express.Request,
  res: express.Response,
) {
  const cookieName = oauthStateCookie(provider);
  const cookieSameSite = provider === "apple" ? "None" : "Lax";
  const cookieSecure = provider === "apple" || process.env.NODE_ENV === "production";
  const responseData = req.method === "POST" ? req.body : req.query;
  let state;
  try {
    state = verifyOAuthState(readCookie(req, cookieName), responseData.state, provider);
  } catch {
    clearOAuthCookie(res, cookieName, cookieSameSite, cookieSecure);
    return oauthErrorRedirect(res, provider, "state_invalid");
  }
  clearOAuthCookie(res, cookieName, cookieSameSite, cookieSecure);

  if (typeof responseData.error === "string") {
    return oauthErrorRedirect(res, provider, "access_denied", state.origin);
  }
  if (typeof responseData.code !== "string") {
    return oauthErrorRedirect(res, provider, "sign_in_failed", state.origin);
  }

  const redirectUri = new URL(`/api/auth/${provider}/callback`, state.origin).toString();
  let identity: OAuthIdentity;
  try {
    identity = await authenticateOAuthCode(provider, responseData.code, redirectUri, state.nonce);
  } catch (error) {
    logOAuthFailure(provider, "identity verification", error);
    return oauthErrorRedirect(res, provider, "sign_in_failed", state.origin);
  }
  if (!isOAuthEmailAllowed(identity.email)) {
    return oauthErrorRedirect(res, provider, "not_allowed", state.origin);
  }

  let session: Awaited<ReturnType<typeof createAuthSession>>;
  try {
    const prisma = getPrismaClient();
    const user = await upsertOAuthUser(prisma, identity);
    session = await createAuthSession(prisma, user.id);
  } catch (error) {
    logOAuthFailure(provider, "account persistence", error);
    if (error instanceof OAuthIdentityConflictError) {
      return oauthErrorRedirect(res, provider, "account_conflict", state.origin);
    }
    return oauthErrorRedirect(res, provider, "account_setup_failed", state.origin);
  }

  appendSessionCookie(res, session.token, session.expiresAt);
  const redirect = new URL("/", state.origin);
  redirect.searchParams.set("oauth", "success");
  return res.redirect(302, redirect.toString());
}

app.get("/api/auth/google/callback", (req, res) => completeOAuthCallback("google", req, res));
app.post("/api/auth/apple/callback", (req, res) => completeOAuthCallback("apple", req, res));

app.post("/api/auth/login", (req, res) => {
  if (!getAllowedRequestOrigin(req)) {
    return res.status(403).json({ error: "This site is not allowed to start demo sign-in." });
  }
  if (process.env.NODE_ENV === "production" && process.env.DEMO_LOGIN_ENABLED !== "true") {
    return res.status(404).json({ error: "Demo sign-in is disabled." });
  }

  const request = z.object({
    email: z.email(),
    password: z.string().min(1).max(128),
  }).strict().safeParse(req.body);
  if (!request.success) return res.status(400).json({ error: "Enter the demo email and password." });

  const demoEmail = (process.env.DEMO_LOGIN_EMAIL ?? "demo@profitpilot.ai").trim().toLowerCase();
  const demoPassword = process.env.DEMO_LOGIN_PASSWORD ?? "Demo1234!";
  if (request.data.email.trim().toLowerCase() !== demoEmail || request.data.password !== demoPassword) {
    return res.status(401).json({ error: "The demo email or password is incorrect." });
  }

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + sessionLifetimeSeconds * 1000);
  const membership = {
    workspaceId: demoWorkspace.id,
    role: "OWNER" as const,
    workspace: demoWorkspace,
  };
  const session: DemoSession = {
    id: randomUUID(),
    userId: "local-demo-user",
    activeWorkspaceId: demoWorkspace.id,
    activeMembership: membership,
    user: {
      id: "local-demo-user",
      email: demoEmail,
      name: "Alex Morgan",
      imageUrl: null,
      createdAt: demoCreatedAt,
      memberships: [membership],
    },
  };
  demoSessions.set(hashSessionToken(token), { session, expiresAt });
  appendSessionCookie(res, token, expiresAt);
  return res.json({ signedIn: true });
});

app.get("/api/auth/session", async (req, res, next) => {
  try {
    const authenticated = await getRequestSession(req, res);
    if (!authenticated) return res.status(401).json({ error: "Sign in to continue." });
    const { session, token } = authenticated;
    const workspaces = session.user.memberships.map(({ workspace, role }) => ({
      id: workspace.id,
      name: workspace.name,
      businessType: workspace.businessType,
      industry: workspace.industry,
      businessSize: workspace.businessSize,
      currency: workspace.currency,
      isDemo: workspace.isDemo,
      role,
    }));
    const activeWorkspace = workspaces.find(({ id }) => id === session.activeWorkspaceId) ?? null;
    return res.json({
      user: {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
        imageUrl: session.user.imageUrl,
        createdAt: session.user.createdAt,
      },
      workspaces,
      activeWorkspace,
      needsOnboarding: workspaces.length === 0,
      csrfToken: createCsrfToken(token, getAuthTokenSecret()),
    });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/auth/workspace", async (req, res, next) => {
  const origin = getAllowedRequestOrigin(req);
  if (!origin) return res.status(403).json({ error: "This site is not allowed to create a workspace." });

  const request = z.object({
    name: z.string().trim().min(2).max(100),
    businessType: z.string().trim().min(2).max(80),
    industry: z.string().trim().min(2).max(80),
    businessSize: z.enum(["solo", "1-10", "11-50", "51-200", "201+"]),
    currency: z.enum(["USD", "EUR", "GBP", "INR", "CAD", "AUD", "JPY"]),
  }).strict().safeParse(req.body);
  if (!request.success) return res.status(400).json({ error: "Enter valid business details to continue." });

  try {
    const authenticated = await getRequestSession(req, res);
    if (!authenticated) return res.status(401).json({ error: "Sign in to create a workspace." });
    if (!hasValidCsrfRequest(req, authenticated.token)) {
      return res.status(403).json({ error: "The workspace request could not be verified. Refresh and try again." });
    }

    try {
      const workspace = await createWorkspaceForUser(
        getPrismaClient(),
        authenticated.session.userId,
        authenticated.session.id,
        request.data,
      );
      return res.status(201).json({
        workspace: {
          id: workspace.id,
          name: workspace.name,
          businessType: workspace.businessType,
          industry: workspace.industry,
          businessSize: workspace.businessSize,
          currency: workspace.currency,
          role: "OWNER",
        },
      });
    } catch (error) {
      if (error instanceof WorkspaceAlreadyExistsError) {
        return res.status(409).json({ error: "A workspace is already associated with this account." });
      }
      throw error;
    }
  } catch (error) {
    return next(error);
  }
});

app.post("/api/auth/logout", async (req, res, next) => {
  try {
    const authenticated = await getRequestSession(req, res);
    if (!authenticated) {
      clearSessionCookie(res);
      return res.status(204).end();
    }
    if (!hasValidCsrfRequest(req, authenticated.token)) {
      return res.status(403).json({ error: "The sign-out request could not be verified. Refresh and try again." });
    }
    if (authenticated.isDemo) {
      demoSessions.delete(hashSessionToken(authenticated.token));
      clearSessionCookie(res);
      return res.status(204).end();
    }

    await getPrismaClient().authSession.deleteMany({
      where: { id: authenticated.session.id, userId: authenticated.session.userId },
    });
    clearSessionCookie(res);
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

function getDemoDashboard() {
  const now = new Date();
  const dateInMonth = (monthOffset: number, day: number) => (
    new Date(now.getFullYear(), now.getMonth() + monthOffset, day).toISOString()
  );
  return {
    workspace: demoWorkspace,
    sales: [
      { id: "demo-sale-1082", transactionId: "DEMO-1082", customer: "Apex Systems", products: ["Enterprise Suite"], status: "COMPLETED", paymentStatus: "PAID", total: 12450, quantity: 5, soldAt: dateInMonth(0, 4) },
      { id: "demo-sale-1081", transactionId: "DEMO-1081", customer: "Northstar Labs", products: ["Analytics Pro"], status: "CONFIRMED", paymentStatus: "PENDING", total: 8750, quantity: 7, soldAt: dateInMonth(0, 3) },
      { id: "demo-sale-1080", transactionId: "DEMO-1080", customer: "Vertex Retail", products: ["Cloud Storage"], status: "COMPLETED", paymentStatus: "PAID", total: 6320, quantity: 9, soldAt: dateInMonth(-1, 25) },
      { id: "demo-sale-1079", transactionId: "DEMO-1079", customer: "Brightworks", products: ["Team Bundle"], status: "COMPLETED", paymentStatus: "OVERDUE", total: 4190, quantity: 5, soldAt: dateInMonth(-1, 20) },
      { id: "demo-sale-1078", transactionId: "DEMO-1078", customer: "Summit Group", products: ["Enterprise Suite"], status: "COMPLETED", paymentStatus: "PAID", total: 11800, quantity: 5, soldAt: dateInMonth(-2, 14) },
    ],
    expenses: [
      { id: "demo-expense-301", category: "Payroll", description: "Monthly team payroll", amount: 18600, incurredAt: dateInMonth(0, 2) },
      { id: "demo-expense-300", category: "Marketing", description: "Campaign spend", amount: 8200, incurredAt: dateInMonth(-1, 2) },
      { id: "demo-expense-299", category: "Operations", description: "Software and utilities", amount: 5400, incurredAt: dateInMonth(-2, 2) },
      { id: "demo-expense-298", category: "Rent", description: "Office rent", amount: 3800, incurredAt: dateInMonth(-3, 2) },
    ],
    products: [
      { id: "demo-product-1", name: "Enterprise Suite", sku: "ENT-100", purchasePrice: 1320, sellingPrice: 2490, stockQuantity: 18, reorderLevel: 10 },
      { id: "demo-product-2", name: "Analytics Pro", sku: "ANL-220", purchasePrice: 720, sellingPrice: 1250, stockQuantity: 9, reorderLevel: 12 },
      { id: "demo-product-3", name: "Cloud Storage", sku: "CLD-310", purchasePrice: 330, sellingPrice: 690, stockQuantity: 42, reorderLevel: 15 },
      { id: "demo-product-4", name: "Team Bundle", sku: "TEM-405", purchasePrice: 510, sellingPrice: 890, stockQuantity: 6, reorderLevel: 10 },
    ],
    employees: [
      { id: "demo-employee-1", name: "Jamie Chen", email: "jamie@northstar.demo", role: "Sales", sales: 36400 },
      { id: "demo-employee-2", name: "Taylor Brooks", email: "taylor@northstar.demo", role: "Finance", sales: 0 },
    ],
  };
}

app.get("/api/dashboard", async (req, res, next) => {
  try {
    const authenticated = await getRequestSession(req, res);
    if (!authenticated) return res.status(401).json({ error: "Sign in to view the dashboard." });
    if (authenticated.isDemo) return res.json(getDemoDashboard());
    const membership = authenticated.session.activeMembership;
    if (!membership) return res.status(409).json({ error: "Complete workspace setup to view the dashboard." });

    const workspaceId = membership.workspaceId;
    const prisma = getPrismaClient();
    const [workspace, sales, expenses, products, employees] = await Promise.all([
      prisma.workspace.findUnique({
        where: { id: workspaceId },
        select: { id: true, name: true, currency: true },
      }),
      prisma.sale.findMany({
        where: { workspaceId },
        include: {
          customer: { select: { name: true } },
          items: {
            where: { workspaceId },
            include: { product: { select: { name: true } } },
          },
        },
        orderBy: { soldAt: "desc" },
        take: 100,
      }),
      prisma.expense.findMany({
        where: { workspaceId },
        orderBy: { incurredAt: "desc" },
        take: 100,
      }),
      prisma.product.findMany({
        where: { workspaceId },
        orderBy: { name: "asc" },
        take: 100,
      }),
      prisma.employee.findMany({
        where: { workspaceId },
        orderBy: { name: "asc" },
        take: 100,
        select: { id: true, name: true, email: true, department: true },
      }),
    ]);

    if (!workspace) return res.status(404).json({ error: "Workspace not found." });

    const revenue = sales
      .filter((sale) => sale.status !== "REFUNDED" && sale.status !== "CANCELLED")
      .reduce((sum, sale) => sum + Number(sale.total), 0);
    const expenseTotal = expenses.reduce((sum, expense) => sum + Number(expense.amount), 0);
    const outstanding = sales
      .filter((sale) => sale.paymentStatus === "PENDING" || sale.paymentStatus === "PARTIAL" || sale.paymentStatus === "OVERDUE")
      .reduce((sum, sale) => sum + Number(sale.total), 0);

    return res.json({
      workspace,
      kpis: {
        revenue,
        expenses: expenseTotal,
        grossProfit: revenue,
        netProfit: revenue - expenseTotal,
        profitMargin: revenue ? ((revenue - expenseTotal) / revenue) * 100 : 0,
        orders: sales.length,
        averageOrderValue: sales.length ? revenue / sales.length : 0,
        outstanding,
      },
      sales: sales.map((sale) => ({
        id: sale.id,
        transactionId: sale.transactionId,
        customer: sale.customer.name,
        products: sale.items.map(({ product }) => product.name),
        status: sale.status,
        paymentStatus: sale.paymentStatus,
        total: Number(sale.total),
        quantity: sale.items.reduce((sum, item) => sum + item.quantity, 0),
        soldAt: sale.soldAt,
      })),
      expenses: expenses.map((expense) => ({
        id: expense.id,
        category: expense.category,
        description: expense.description,
        amount: Number(expense.amount),
        incurredAt: expense.incurredAt,
      })),
      products: products.map((product) => ({
        id: product.id,
        name: product.name,
        sku: product.sku,
        purchasePrice: Number(product.purchasePrice),
        sellingPrice: Number(product.sellingPrice),
        stockQuantity: product.stockQuantity,
        reorderLevel: product.reorderLevel,
      })),
      employees: employees.map((employee) => ({
        id: employee.id,
        name: employee.name,
        email: employee.email,
        role: employee.department,
        sales: 0,
      })),
    });
  } catch (error) {
    return next(error);
  }
});

app.put("/api/workspace", async (req, res, next) => {
  const origin = getAllowedRequestOrigin(req);
  if (!origin) return res.status(403).json({ error: "This site is not allowed to update this workspace." });

  const request = z.object({
    name: z.string().trim().min(2).max(100),
    currency: z.enum(["USD", "EUR", "GBP", "INR", "CAD", "AUD", "JPY"]),
  }).strict().safeParse(req.body);
  if (!request.success) return res.status(400).json({ error: "Enter valid workspace details." });

  try {
    const authenticated = await getRequestSession(req, res);
    if (!authenticated) return res.status(401).json({ error: "Sign in to update this workspace." });
    const membership = authenticated.session.activeMembership;
    if (!membership) return res.status(409).json({ error: "Complete workspace setup first." });
    if (authenticated.isDemo) return res.status(403).json({ error: "Demo workspace preferences are temporary." });
    if (membership.role !== "OWNER" && membership.role !== "ADMIN") {
      return res.status(403).json({ error: "You do not have permission to update this workspace." });
    }
    if (!hasValidCsrfRequest(req, authenticated.token)) {
      return res.status(403).json({ error: "The workspace request could not be verified. Refresh and try again." });
    }

    const workspace = await getPrismaClient().workspace.update({
      where: { id: membership.workspaceId },
      data: request.data,
      select: { id: true, name: true, currency: true },
    });
    return res.json({ workspace });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/workspace/products", async (req, res, next) => {
  const request = z.object({
    name: z.string().trim().min(1).max(160),
    sku: z.string().trim().min(1).max(80),
    purchasePrice: z.number().nonnegative(),
    sellingPrice: z.number().positive(),
    stockQuantity: z.number().int().nonnegative(),
    reorderLevel: z.number().int().nonnegative(),
  }).strict().safeParse(req.body);
  if (!request.success) return res.status(400).json({ error: "Enter valid product details." });
  try {
    const context = await requireWorkspaceMutation(req, res);
    if (!context) return;
    await getPrismaClient().product.create({
      data: { ...request.data, workspaceId: context.workspaceId },
    });
    return res.status(201).json({ created: true });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/workspace/expenses", async (req, res, next) => {
  const request = z.object({
    category: z.string().trim().min(1).max(80),
    description: z.string().trim().min(1).max(240),
    amount: z.number().positive(),
    incurredAt: z.iso.datetime().optional(),
  }).strict().safeParse(req.body);
  if (!request.success) return res.status(400).json({ error: "Enter valid expense details." });
  try {
    const context = await requireWorkspaceMutation(req, res);
    if (!context) return;
    await getPrismaClient().expense.create({
      data: {
        workspaceId: context.workspaceId,
        category: request.data.category,
        description: request.data.description,
        amount: request.data.amount,
        incurredAt: request.data.incurredAt ? new Date(request.data.incurredAt) : new Date(),
      },
    });
    return res.status(201).json({ created: true });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/workspace/employees", async (req, res, next) => {
  const request = z.object({
    name: z.string().trim().min(1).max(160),
    email: z.email(),
    department: z.string().trim().min(1).max(80),
  }).strict().safeParse(req.body);
  if (!request.success) return res.status(400).json({ error: "Enter valid employee details." });
  try {
    const context = await requireWorkspaceMutation(req, res);
    if (!context) return;
    await getPrismaClient().employee.create({
      data: { ...request.data, workspaceId: context.workspaceId },
    });
    return res.status(201).json({ created: true });
  } catch (error) {
    return next(error);
  }
});

app.post("/api/workspace/sales", async (req, res, next) => {
  const request = z.object({
    customer: z.string().trim().min(1).max(160),
    product: z.string().trim().min(1).max(160),
    quantity: z.number().int().positive(),
    total: z.number().positive(),
    paymentStatus: z.enum(["Paid", "Pending", "Overdue", "Refunded"]),
  }).strict().safeParse(req.body);
  if (!request.success) return res.status(400).json({ error: "Enter valid sale details." });
  try {
    const context = await requireWorkspaceMutation(req, res);
    if (!context) return;
    const prisma = getPrismaClient();
    const product = await prisma.product.findFirst({
      where: { workspaceId: context.workspaceId, name: request.data.product },
      orderBy: { sku: "asc" },
      select: { id: true, sellingPrice: true },
    });
    if (!product) return res.status(404).json({ error: "Select a product from this workspace." });

    await prisma.$transaction(async (transaction) => {
      let customer = await transaction.customer.findFirst({
        where: { workspaceId: context.workspaceId, name: request.data.customer },
        select: { id: true },
      });
      if (!customer) {
        customer = await transaction.customer.create({
          data: { workspaceId: context.workspaceId, name: request.data.customer },
          select: { id: true },
        });
      }

      const paymentStatus = {
        Paid: PaymentStatus.PAID,
        Pending: PaymentStatus.PENDING,
        Overdue: PaymentStatus.OVERDUE,
        Refunded: PaymentStatus.REFUNDED,
      }[request.data.paymentStatus];
      const soldAt = new Date();
      const refunded = request.data.paymentStatus === "Refunded";
      await transaction.sale.create({
        data: {
          workspaceId: context.workspaceId,
          customerId: customer.id,
          transactionId: `ORD-${randomUUID()}`,
          status: refunded ? OrderStatus.REFUNDED : OrderStatus.COMPLETED,
          paymentStatus,
          total: request.data.total,
          soldAt,
          items: {
            create: {
              workspaceId: context.workspaceId,
              productId: product.id,
              quantity: request.data.quantity,
              unitPrice: Number(product.sellingPrice),
              discount: 0,
              tax: 0,
              total: request.data.total,
            },
          },
          payments: {
            create: {
              workspaceId: context.workspaceId,
              amount: refunded ? 0 : request.data.total,
              status: paymentStatus,
              paidAt: refunded || request.data.paymentStatus !== "Paid" ? null : soldAt,
            },
          },
        },
      });
    });
    return res.status(201).json({ created: true });
  } catch (error) {
    return next(error);
  }
});

app.patch("/api/workspace/sales/:id", async (req, res, next) => {
  const request = z.object({
    paymentStatus: z.enum(["Paid", "Pending", "Overdue", "Refunded"]),
  }).strict().safeParse(req.body);
  if (!request.success) return res.status(400).json({ error: "Select a valid payment status." });
  try {
    const context = await requireWorkspaceMutation(req, res);
    if (!context) return;
    const paymentStatus = {
      Paid: PaymentStatus.PAID,
      Pending: PaymentStatus.PENDING,
      Overdue: PaymentStatus.OVERDUE,
      Refunded: PaymentStatus.REFUNDED,
    }[request.data.paymentStatus];
    const refunded = request.data.paymentStatus === "Refunded";
    const updated = await getPrismaClient().$transaction(async (transaction) => {
      const sale = await transaction.sale.findFirst({
        where: { id: req.params.id, workspaceId: context.workspaceId },
        select: { total: true },
      });
      if (!sale) return false;
      const paidAt = !refunded && request.data.paymentStatus === "Paid" ? new Date() : null;
      await transaction.sale.updateMany({
        where: { id: req.params.id, workspaceId: context.workspaceId },
        data: {
          paymentStatus,
          status: refunded ? OrderStatus.REFUNDED : OrderStatus.COMPLETED,
        },
      });
      await transaction.payment.updateMany({
        where: { saleId: req.params.id, workspaceId: context.workspaceId },
        data: {
          status: paymentStatus,
          paidAt,
          amount: refunded ? 0 : Number(sale.total),
        },
      });
      return true;
    });
    if (!updated) return res.status(404).json({ error: "Sale not found in this workspace." });
    return res.json({ updated: true });
  } catch (error) {
    return next(error);
  }
});

app.patch("/api/workspace/products/:id/stock", async (req, res, next) => {
  const request = z.object({ delta: z.number().int().min(-1).max(1).refine((value) => value !== 0) }).strict().safeParse(req.body);
  if (!request.success) return res.status(400).json({ error: "Stock changes must be one unit at a time." });
  try {
    const context = await requireWorkspaceMutation(req, res);
    if (!context) return;
    const result = await getPrismaClient().product.updateMany({
      where: {
        id: req.params.id,
        workspaceId: context.workspaceId,
        ...(request.data.delta < 0 ? { stockQuantity: { gte: 1 } } : {}),
      },
      data: { stockQuantity: { increment: request.data.delta } },
    });
    if (!result.count) return res.status(404).json({ error: "Product not found or stock is already zero." });
    return res.json({ updated: true });
  } catch (error) {
    return next(error);
  }
});

app.delete("/api/workspace/:resource/:id", async (req, res, next) => {
  const resources = new Set(["sales", "expenses", "products", "employees"]);
  const resource = req.params.resource;
  if (!resources.has(resource)) {
    return res.status(404).json({ error: "Workspace record type not found." });
  }
  try {
    const context = await requireWorkspaceMutation(req, res);
    if (!context) return;
    const where = { id: req.params.id, workspaceId: context.workspaceId };
    const prisma = getPrismaClient();
    const deleted = resource === "sales"
      ? await prisma.sale.deleteMany({ where })
      : resource === "expenses"
        ? await prisma.expense.deleteMany({ where })
        : resource === "products"
          ? await prisma.product.deleteMany({ where })
          : await prisma.employee.deleteMany({ where });
    if (!deleted.count) return res.status(404).json({ error: "Record not found in this workspace." });
    return res.status(204).end();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return res.status(409).json({ error: "This record is still referenced by other workspace data." });
    }
    return next(error);
  }
});

app.post("/api/billing/checkout", async (req, res, next) => {
  const origin = getAllowedRequestOrigin(req);
  if (!origin) return res.status(403).json({ error: "This site is not allowed to start checkout." });

  const request = z.object({ serviceId: z.string().min(1).max(64) }).strict().safeParse(req.body);
  if (!request.success) return res.status(400).json({ error: "Select a valid service to continue." });

  const params = buildServiceCheckoutParams(request.data.serviceId, origin);
  if (!params) return res.status(400).json({ error: "That service is not available." });

  const stripe = getStripeClient();
  if (!stripe) {
    return res.status(503).json({ error: "Payments are not configured. Add STRIPE_SECRET_KEY to the backend environment." });
  }

  try {
    const session = await stripe.checkout.sessions.create(params);
    if (!session.url) {
      console.error("Stripe created a checkout session without a hosted URL.");
      return res.status(502).json({ error: "Stripe could not start checkout. Please try again later." });
    }
    return res.json({ url: session.url });
  } catch (error) {
    if (error instanceof Stripe.errors.StripeError) {
      console.error("Stripe Checkout creation failed:", error.message);
      return res.status(502).json({ error: "Stripe could not start checkout. Please try again later." });
    }
    return next(error);
  }
});

app.get("/api/billing/checkout-session/:sessionId", async (req, res, next) => {
  if (req.get("origin") && !getAllowedRequestOrigin(req)) {
    return res.status(403).json({ error: "This site is not allowed to check checkout status." });
  }

  const { sessionId } = req.params;
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) {
    return res.status(400).json({ error: "Invalid checkout session." });
  }

  const stripe = getStripeClient();
  if (!stripe) {
    return res.status(503).json({ error: "Payments are not configured. Add STRIPE_SECRET_KEY to the backend environment." });
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const offer = findServiceOffer(session.metadata?.service_id);
    if (!offer) return res.status(404).json({ error: "Checkout session not found." });
    return res.json({
      serviceName: offer.name,
      paymentStatus: session.payment_status,
      isSubscription: offer.billing === "monthly",
    });
  } catch (error) {
    if (error instanceof Stripe.errors.StripeError) {
      console.error("Stripe Checkout status lookup failed:", error.message);
      return res.status(502).json({ error: "Could not verify the payment status. Please try again." });
    }
    return next(error);
  }
});

app.post("/api/billing/portal", async (req, res, next) => {
  const origin = getAllowedRequestOrigin(req);
  if (!origin) return res.status(403).json({ error: "This site is not allowed to open subscription management." });

  const request = z.object({
    sessionId: z.string().regex(/^cs_(test|live)_[A-Za-z0-9]+$/),
  }).strict().safeParse(req.body);
  if (!request.success) return res.status(400).json({ error: "Invalid checkout session." });

  const stripe = getStripeClient();
  if (!stripe) {
    return res.status(503).json({ error: "Payments are not configured. Add STRIPE_SECRET_KEY to the backend environment." });
  }

  try {
    const checkout = await stripe.checkout.sessions.retrieve(request.data.sessionId);
    const offer = findServiceOffer(checkout.metadata?.service_id);
    const customerId = typeof checkout.customer === "string" ? checkout.customer : checkout.customer?.id;
    if (!offer || offer.billing !== "monthly" || checkout.status !== "complete" || checkout.payment_status !== "paid" || !customerId) {
      return res.status(404).json({ error: "An active subscription was not found for this checkout." });
    }

    const portal = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: `${new URL("/services.html", origin).toString()}#offers`,
    });
    return res.json({ url: portal.url });
  } catch (error) {
    if (error instanceof Stripe.errors.StripeError) {
      console.error("Stripe Billing Portal creation failed:", error.message);
      return res.status(502).json({ error: "Could not open subscription management. Please try again later." });
    }
    return next(error);
  }
});

app.use((_req, res) => res.status(404).json({ error: "Not found" }));
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("API request failed", error);
  if (res.headersSent) return;
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return res.status(409).json({ error: "A record with that unique value already exists in this workspace." });
  }
  return res.status(500).json({ error: "The request could not be completed." });
});

const port = Number(process.env.PORT || 4000);

export function handleVercelRequest(req: express.Request, res: express.Response) {
  const requestUrl = new URL(req.url, `https://${req.get("host") || "localhost"}`);
  const apiPath = requestUrl.searchParams.get("__path");
  if (apiPath !== null) {
    requestUrl.searchParams.delete("__path");
    const query = requestUrl.searchParams.toString();
    req.url = `/api/${apiPath}${query ? `?${query}` : ""}`;
  }
  return app(req, res);
}

if (require.main === module) {
  app.listen(port, () => console.log(`ProfitPilot API listening on http://localhost:${port}`));
}
