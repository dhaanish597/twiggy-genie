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
    baseURL: process.env.BETTER_AUTH_URL ?? `http://localhost:${process.env.PORT ?? 3001}`,
    trustedOrigins: [
      "http://localhost:5173",
      "http://localhost:3001",
      "http://127.0.0.1:5173",
      "http://127.0.0.1:3001",
      ...(process.env.PUBLIC_APP_URL ? [process.env.PUBLIC_APP_URL] : []),
    ],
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
