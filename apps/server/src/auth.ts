import { trustedOrigins, origin } from "./config.js";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer } from "better-auth/plugins";
import { getDb, user, session, account, verification } from "@twiggy/database";

const secret =
  process.env.BETTER_AUTH_SECRET ??
  "dev-only-insecure-secret-change-in-production-32ch";

export function createAuth(databaseUrl?: string) {
  const db = getDb();
  void databaseUrl;

  return betterAuth({
    secret,
    baseURL: origin ?? process.env.BETTER_AUTH_URL ?? `http://localhost:${process.env.PORT ?? 3001}`,
    trustedOrigins,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user, session, account, verification },
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      minPasswordLength: 6,
    },
    plugins: [bearer()],
    session: {
      expiresIn: 60 * 60 * 24 * 14, // 14 days
      updateAge: 60 * 60 * 24,
    },
  });
}

export type AuthInstance = ReturnType<typeof createAuth>;
