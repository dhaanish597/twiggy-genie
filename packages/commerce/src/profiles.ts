import { serialized } from "./transactions.js";
import { CITY_CENTRES, ERROR_CODES, TwiggyError, type City, type Diet } from "@twiggy/shared";
import {
  addresses,
  and,
  confirmations,
  desc,
  eq,
  inArray,
  profiles,
  sql,
  type Database,
} from "@twiggy/database";
import { ensureUserInitialized, generateId } from "./auth-tokens.js";

export interface ResolvedUserContext {
  userId: string;
  profile: {
    diet: Diet;
    allergens: string[];
    defaultBudgetInr: number | null;
    preferredSpiceMin: number | null;
    preferredSpiceMax: number | null;
    city: City;
    onboardingCompleted: boolean;
    version: number;
  };
  address: {
    id: string;
    label: string;
    line1: string;
    city: City;
    lat: number;
    lng: number;
    version: number;
  };
}

export async function invalidateUserPendingConfirmations(
  db: Database,
  userId: string,
  reason: string,
): Promise<void> {
  await db
    .update(confirmations)
    .set({ stage: "INVALIDATED", invalidatedReason: reason })
    .where(
      and(
        eq(confirmations.userId, userId),
        inArray(confirmations.stage, ["PENDING", "FIRST_APPROVED", "READY_FOR_ORDER"]),
      ),
    );
}

export async function getUserContext(db: Database, userId: string): Promise<ResolvedUserContext> {
  await ensureUserInitialized(db, userId);

  const [prof] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);

  if (!prof) {
    throw new TwiggyError({
      code: ERROR_CODES.NOT_FOUND,
      message: "User profile not found.",
      httpStatus: 404,
    });
  }

  const addrRows = await db
    .select()
    .from(addresses)
    .where(eq(addresses.userId, userId))
    .orderBy(desc(addresses.isDefault), desc(addresses.updatedAt))
    .limit(1);

  const city = (CITY_CENTRES[prof.city as City] ? prof.city : "Bengaluru") as City;
  const centre = CITY_CENTRES[city];
  const addr = addrRows[0];

  return {
    userId,
    profile: {
      diet: prof.diet as Diet,
      allergens: prof.allergens ?? [],
      defaultBudgetInr: prof.defaultBudgetInr ?? null,
      preferredSpiceMin: prof.preferredSpiceMin ?? null,
      preferredSpiceMax: prof.preferredSpiceMax ?? null,
      city,
      onboardingCompleted: prof.onboardingCompleted,
      version: prof.version,
    },
    address: addr
      ? {
          id: addr.id,
          label: addr.label,
          line1: addr.line1,
          city: (CITY_CENTRES[addr.city as City] ? addr.city : city) as City,
          lat: addr.lat,
          lng: addr.lng,
          version: addr.version,
        }
      : {
          id: "default",
          label: "Default",
          line1: centre.label,
          city,
          lat: centre.lat,
          lng: centre.lng,
          version: 1,
        },
  };
}

export const updateUserProfile = serialized(async function updateUserProfile(
  db: Database,
  userId: string,
  input: {
    diet?: Diet;
    allergens?: string[];
    defaultBudgetInr?: number | null;
    preferredSpiceMin?: number | null;
    preferredSpiceMax?: number | null;
    city?: City;
    onboardingCompleted?: boolean;
  },
): Promise<ResolvedUserContext> {
  await ensureUserInitialized(db, userId);

  await db
    .update(profiles)
    .set({
      ...(input.diet !== undefined ? { diet: input.diet } : {}),
      ...(input.allergens !== undefined ? { allergens: input.allergens } : {}),
      ...(input.defaultBudgetInr !== undefined ? { defaultBudgetInr: input.defaultBudgetInr } : {}),
      ...(input.preferredSpiceMin !== undefined ? { preferredSpiceMin: input.preferredSpiceMin } : {}),
      ...(input.preferredSpiceMax !== undefined ? { preferredSpiceMax: input.preferredSpiceMax } : {}),
      ...(input.city !== undefined ? { city: input.city } : {}),
      ...(input.onboardingCompleted !== undefined ? { onboardingCompleted: input.onboardingCompleted } : {}),
      version: sql`${profiles.version} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(profiles.userId, userId));

  // Switch delivery city without overwriting a previously saved street address.
  if (input.city) {
    const centre = CITY_CENTRES[input.city];
    const [defaultAddr] = await db
      .select()
      .from(addresses)
      .where(and(eq(addresses.userId, userId), eq(addresses.isDefault, true)))
      .limit(1);
    if (defaultAddr && defaultAddr.city !== input.city) {
      await db.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, userId));
      const [saved] = await db
        .select()
        .from(addresses)
        .where(and(eq(addresses.userId, userId), eq(addresses.city, input.city)))
        .orderBy(desc(addresses.updatedAt))
        .limit(1);
      if (saved) {
        await db
          .update(addresses)
          .set({
            isDefault: true,
            version: sql`${addresses.version} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(addresses.id, saved.id));
      } else {
        await db.insert(addresses).values({
          id: generateId("addr"),
          userId,
          label: "Default",
          city: input.city,
          line1: centre.label,
          lat: centre.lat,
          lng: centre.lng,
          isDefault: true,
          version: 1,
        });
      }
    }
  }

  await invalidateUserPendingConfirmations(db, userId, "PROFILE_CHANGED");
  return getUserContext(db, userId);
});

export async function listUserAddresses(db: Database, userId: string) {
  await ensureUserInitialized(db, userId);
  return db
    .select()
    .from(addresses)
    .where(eq(addresses.userId, userId))
    .orderBy(desc(addresses.isDefault), desc(addresses.updatedAt));
}

export const createUserAddress = serialized(async function createUserAddress(
  db: Database,
  userId: string,
  input: {
    label: string;
    line1: string;
    city: City;
    lat?: number;
    lng?: number;
    isDefault?: boolean;
  },
) {
  await ensureUserInitialized(db, userId);
  const centre = CITY_CENTRES[input.city];
  const lat = input.lat ?? centre.lat;
  const lng = input.lng ?? centre.lng;
  const id = generateId("addr");

  if (input.isDefault) {
    await db.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, userId));
  }

  const [created] = await db
    .insert(addresses)
    .values({
      id,
      userId,
      label: input.label,
      line1: input.line1,
      city: input.city,
      lat,
      lng,
      isDefault: input.isDefault ?? false,
      version: 1,
    })
    .returning();

  if (input.isDefault) {
    await db
      .update(profiles)
      .set({ city: input.city, version: sql`${profiles.version} + 1`, updatedAt: new Date() })
      .where(eq(profiles.userId, userId));
    await invalidateUserPendingConfirmations(db, userId, "ADDRESS_CHANGED");
  }

  return created;
});

export const setDefaultUserAddress = serialized(async function setDefaultUserAddress(
  db: Database,
  userId: string,
  addressId: string,
) {
  const [target] = await db
    .select()
    .from(addresses)
    .where(and(eq(addresses.id, addressId), eq(addresses.userId, userId)))
    .limit(1);

  if (!target) {
    throw new TwiggyError({
      code: ERROR_CODES.NOT_FOUND,
      message: "Address not found for this user.",
      httpStatus: 404,
    });
  }

  await db.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, userId));

  const [updated] = await db
    .update(addresses)
    .set({ isDefault: true, version: sql`${addresses.version} + 1`, updatedAt: new Date() })
    .where(and(eq(addresses.id, addressId), eq(addresses.userId, userId)))
    .returning();

  await db
    .update(profiles)
    .set({ city: target.city, version: sql`${profiles.version} + 1`, updatedAt: new Date() })
    .where(eq(profiles.userId, userId));

  await invalidateUserPendingConfirmations(db, userId, "ADDRESS_CHANGED");
  return updated;
});
