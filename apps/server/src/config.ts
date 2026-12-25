export const production = process.env.NODE_ENV === "production";
const publicUrl = process.env.PUBLIC_APP_URL || process.env.RENDER_EXTERNAL_URL;
export const origin = publicUrl && new URL(publicUrl).origin;
export const trustedOrigins = production ? [origin!] : [
  "http://localhost:5173", "http://localhost:3001",
  "http://127.0.0.1:5173", "http://127.0.0.1:3001",
  "http://127.0.0.1:3011", ...(origin ? [origin] : []),
];
if (production) {
  if (!origin?.startsWith("https://") || !process.env.DATABASE_URL ||
      (process.env.BETTER_AUTH_SECRET?.length ?? 0) < 32 ||
      process.env.BETTER_AUTH_SECRET?.startsWith("replace-with")) {
    throw new Error("Production requires HTTPS public origin, DATABASE_URL and a strong BETTER_AUTH_SECRET");
  }
  if (process.env.HIGH_VALUE_THRESHOLD_INR && process.env.HIGH_VALUE_THRESHOLD_INR !== "2000") {
    throw new Error("Competition threshold must remain ₹2000");
  }
}
