import crypto from "node:crypto";
import { lockUser } from "./transactions.js";
import {
  CITY_CENTRES,
  ERROR_CODES,
  TwiggyError,
  evalTokenRequestSchema,
  type City,
  type Diet,
} from "@twiggy/shared";
import { addresses, apiTokens, eq, profiles, user, and, isNull, gt, type Database } from "@twiggy/database";

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(10).toString("hex")}`;
}

export function generateOpaqueToken(): string {
  return `tg_${crypto.randomBytes(24).toString("base64url")}`;
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export interface IssuedTokenResult {
  token: string;
  tokenId: string;
  userId: string;
  expiresAt: Date;
}

export async function createApiToken(
  db: Database,
  params: {
    userId: string;
    scope: "mcp" | "eval" | "internal_chat";
    label?: string;
    ttlSeconds?: number;
  },
): Promise<IssuedTokenResult> {
  const rawToken = generateOpaqueToken();
  const tokenHash = hashToken(rawToken);
  const tokenId = generateId("tok");
  const ttl = params.ttlSeconds ?? 60 * 60 * 24 * 30; // 30 days default for eval/mcp
  const expiresAt = new Date(Date.now() + ttl * 1000);

  await db.insert(apiTokens).values({
    id: tokenId,
    userId: params.userId,
    tokenHash,
    tokenPrefix: rawToken.slice(0, 10),
    label: params.label ?? params.scope,
    scope: params.scope,
    expiresAt,
  });

  return { token: rawToken, tokenId, userId: params.userId, expiresAt };
}

export async function resolveUserByBearerToken(
  db: Database,
  rawToken: string,
): Promise<{ userId: string; scope: string; tokenId: string; isEvalUser: boolean } | null> {
  if (!rawToken || rawToken.length < 12) return null;
  const tokenHash = hashToken(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      tokenId: apiTokens.id,
      userId: apiTokens.userId,
      scope: apiTokens.scope,
      isEvalUser: user.isEvalUser,
    })
    .from(apiTokens)
    .innerJoin(user, eq(apiTokens.userId, user.id))
    .where(and(eq(apiTokens.tokenHash, tokenHash), isNull(apiTokens.revokedAt), gt(apiTokens.expiresAt, now)))
    .limit(1);

  const match = rows[0];
  if (!match) return null;

  // Fire-and-forget last_used_at update
  db.update(apiTokens)
    .set({ lastUsedAt: now })
    .where(eq(apiTokens.id, match.tokenId))
    .catch(() => {});

  return match;
}

/**
 * Ensures every user has a profile and a default address (using deterministic city-centre coords if absent).
 */
export async function ensureUserInitialized(
  db: Database,
  userId: string,
  defaults?: {
    diet?: Diet;
    allergens?: string[];
    city?: City;
    defaultBudgetInr?: number | null;
    addressLine1?: string;
    onboardingCompleted?: boolean;
  },
): Promise<void> {
  const city: City = defaults?.city ?? "Bengaluru";
  const centre = CITY_CENTRES[city];

  const [ready] = await db
    .select({ userId: profiles.userId })
    .from(profiles)
    .innerJoin(addresses, eq(profiles.userId, addresses.userId))
    .where(and(eq(profiles.userId, userId), eq(addresses.isDefault, true)))
    .limit(1);
  if (ready) return;

  // New accounts may load profile, menu and cart concurrently. Check again after
  // acquiring the account lock so exactly one default address is created.
  await db.transaction(async (db) => {
    await lockUser(db, userId);
    await db
      .insert(profiles)
      .values({
        userId,
        diet: defaults?.diet ?? "veg",
        allergens: defaults?.allergens ?? [],
        defaultBudgetInr: defaults?.defaultBudgetInr ?? null,
        city,
        onboardingCompleted: defaults?.onboardingCompleted ?? false,
        version: 1,
      })
      .onConflictDoNothing();

    const existingAddr = await db
      .select({ id: addresses.id })
      .from(addresses)
      .where(and(eq(addresses.userId, userId), eq(addresses.isDefault, true)))
      .limit(1);

    if (existingAddr.length === 0) {
      await db.insert(addresses).values({
        id: generateId("addr"),
        userId,
        label: "Default",
        line1: defaults?.addressLine1 ?? centre.label,
        city,
        lat: centre.lat,
        lng: centre.lng,
        isDefault: true,
        version: 1,
      });
    }
  });
}

/**
 * Implements the mandatory `POST /api/eval/token` contract.
 * Creates a brand-new isolated user, profile, deterministic city-centre address, and hashed Bearer token on EVERY call.
 */
export async function createEvalUserWithToken(
  db: Database,
  rawBody: unknown,
): Promise<{
  token: string;
  userId: string;
  profile: {
    diet: Diet;
    allergens: string[];
    city: City;
    defaultBudgetInr: number | null;
  };
  address: {
    city: City;
    lat: number;
    lng: number;
    label: string;
  };
}> {
  const parsed = evalTokenRequestSchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    throw new TwiggyError({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      httpStatus: 400,
    });
  }

  const { diet, allergens, city, budget, label } = parsed.data;
  const userId = generateId("eval");
  const email = `${userId}@eval.twiggy.local`;
  const centre = CITY_CENTRES[city];

  return db.transaction(async (db) => {
    await db.insert(user).values({
      id: userId,
      name: label ? `Eval (${label})` : `Eval User ${userId.slice(-6)}`,
      email,
      emailVerified: true,
      isEvalUser: true,
    });

    await ensureUserInitialized(db, userId, {
      diet,
      allergens,
      city,
      defaultBudgetInr: budget ?? null,
      addressLine1: centre.label,
      onboardingCompleted: true,
    });

    const issued = await createApiToken(db, {
      userId,
      scope: "eval",
      label: label ?? "eval-token",
      ttlSeconds: 60 * 60 * 24 * 14,
    });

    return {
      token: issued.token,
      userId,
      profile: {
        diet,
        allergens,
        city,
        defaultBudgetInr: budget ?? null,
      },
      address: {
        city,
        lat: centre.lat,
        lng: centre.lng,
        label: centre.label,
      },
    };
  });
}
