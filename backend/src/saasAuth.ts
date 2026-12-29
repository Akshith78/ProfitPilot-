import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import {
  OAuthProvider as DatabaseOAuthProvider,
  Prisma,
  PrismaClient,
  WorkspaceRole,
} from "@prisma/client";
import type { OAuthIdentity } from "./oauth";

export const sessionCookieName = process.env.NODE_ENV === "production"
  ? "__Host-profitpilot_session"
  : "profitpilot_session";
export const sessionLifetimeSeconds = 60 * 60 * 24 * 30;

export class OAuthIdentityConflictError extends Error {}
export class WorkspaceAlreadyExistsError extends Error {}

function databaseProvider(provider: OAuthIdentity["provider"]): DatabaseOAuthProvider {
  return provider === "google" ? DatabaseOAuthProvider.GOOGLE : DatabaseOAuthProvider.APPLE;
}

function isUniqueConstraintError(error: unknown): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createCsrfToken(sessionToken: string, signingSecret: string): string {
  return createHmac("sha256", signingSecret).update(sessionToken).digest("base64url");
}

export function verifyCsrfToken(
  sessionToken: string,
  suppliedToken: string | undefined,
  signingSecret: string,
): boolean {
  if (!suppliedToken) return false;
  const expected = Buffer.from(createCsrfToken(sessionToken, signingSecret));
  const supplied = Buffer.from(suppliedToken);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

export async function upsertOAuthUser(
  prisma: PrismaClient,
  identity: OAuthIdentity,
) {
  const provider = databaseProvider(identity.provider);
  const email = identity.email.trim().toLowerCase();
  const accountKey = {
    provider_providerAccountId: {
      provider,
      providerAccountId: identity.subject,
    },
  };

  try {
    return await prisma.$transaction(async (transaction) => {
      const account = await transaction.oAuthAccount.findUnique({
        where: accountKey,
      });

      if (account) {
        const conflictingUser = await transaction.user.findUnique({ where: { email } });
        if (conflictingUser && conflictingUser.id !== account.userId) {
          throw new OAuthIdentityConflictError("This verified email is already linked to another account.");
        }
        return transaction.user.update({
          where: { id: account.userId },
          data: { email, name: identity.name, imageUrl: identity.imageUrl },
        });
      }

      const existingUser = await transaction.user.findUnique({ where: { email } });
      if (existingUser) {
        await transaction.oAuthAccount.create({
          data: {
            provider,
            providerAccountId: identity.subject,
            userId: existingUser.id,
          },
        });
        return transaction.user.update({
          where: { id: existingUser.id },
          data: { name: identity.name, imageUrl: identity.imageUrl },
        });
      }

      return transaction.user.create({
        data: {
          email,
          name: identity.name,
          imageUrl: identity.imageUrl,
          oauthAccounts: {
            create: {
              provider,
              providerAccountId: identity.subject,
            },
          },
        },
      });
    });
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;

    const account = await prisma.oAuthAccount.findUnique({
      where: accountKey,
      include: { user: true },
    });
    if (!account || account.user.email !== email) throw error;

    return prisma.user.update({
      where: { id: account.userId },
      data: { name: identity.name, imageUrl: identity.imageUrl },
    });
  }
}

export async function createAuthSession(
  prisma: PrismaClient,
  userId: string,
  activeWorkspaceId?: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + sessionLifetimeSeconds * 1000);
  const membership = await prisma.workspaceMembership.findFirst({
    where: { userId, ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}) },
    orderBy: { createdAt: "asc" },
    select: { workspaceId: true },
  });
  if (activeWorkspaceId && !membership) {
    throw new Error("The requested active workspace is not associated with this account.");
  }
  await prisma.authSession.create({
    data: {
      tokenHash: hashSessionToken(token),
      userId,
      activeWorkspaceId: membership?.workspaceId,
      expiresAt,
    },
  });
  return { token, expiresAt };
}

export async function findAuthSession(prisma: PrismaClient, token: string) {
  const session = await prisma.authSession.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: {
      user: {
        include: {
          memberships: {
            include: { workspace: true },
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
  });

  if (!session) return null;
  if (session.expiresAt <= new Date()) {
    await prisma.authSession.delete({ where: { id: session.id } });
    return null;
  }

  const membership = session.activeWorkspaceId
    ? session.user.memberships.find((item) => item.workspaceId === session.activeWorkspaceId)
    : undefined;

  if (session.activeWorkspaceId && !membership) {
    await prisma.authSession.update({
      where: { id: session.id },
      data: { activeWorkspaceId: null },
    });
    session.activeWorkspaceId = null;
  }

  await prisma.authSession.update({
    where: { id: session.id },
    data: { lastSeenAt: new Date() },
  });

  return { ...session, activeMembership: membership ?? null };
}

export async function createWorkspaceForUser(
  prisma: PrismaClient,
  userId: string,
  sessionId: string,
  input: {
    name: string;
    businessType: string;
    industry: string;
    businessSize: string;
    currency: string;
  },
) {
  return prisma.$transaction(async (transaction) => {
    const existingMembership = await transaction.workspaceMembership.findFirst({
      where: { userId },
      select: { id: true },
    });
    if (existingMembership) throw new WorkspaceAlreadyExistsError();

    const workspace = await transaction.workspace.create({
      data: {
        name: input.name,
        businessType: input.businessType,
        industry: input.industry,
        businessSize: input.businessSize,
        currency: input.currency,
        memberships: {
          create: {
            userId,
            role: WorkspaceRole.OWNER,
          },
        },
      },
    });

    const updatedSession = await transaction.authSession.updateMany({
      where: { id: sessionId, userId, activeWorkspaceId: null },
      data: { activeWorkspaceId: workspace.id },
    });
    if (updatedSession.count !== 1) throw new WorkspaceAlreadyExistsError();

    return workspace;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
