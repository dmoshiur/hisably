import { betterAuth } from "better-auth";
import { LibsqlDialect } from "@libsql/kysely-libsql";

const databaseUrl = process.env.TURSO_DATABASE_URL;
const authSecret = process.env.BETTER_AUTH_SECRET;

if (!databaseUrl) {
  throw new Error("TURSO_DATABASE_URL is required. Copy .env.example to .env.local and configure it.");
}
if (!authSecret || authSecret.length < 32) {
  throw new Error("BETTER_AUTH_SECRET is required and must contain at least 32 characters.");
}

// LibsqlDialect uses the libSQL client for both remote Turso URLs and local
// file URLs, so development and production execute the same SQL dialect.
const dialect = new LibsqlDialect({
  url: databaseUrl,
  authToken: process.env.TURSO_AUTH_TOKEN,
});

const appUrl =
  process.env.BETTER_AUTH_URL ||
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");
const publicUrl = process.env.NEXT_PUBLIC_APP_URL;
const trustedOrigins = Array.from(
  new Set([appUrl, publicUrl, process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : ""].filter((origin): origin is string => Boolean(origin))),
);

const google =
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ? {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        },
      }
    : {};

export const auth = betterAuth({
  baseURL: appUrl,
  secret: authSecret,
  database: {
    dialect,
    type: "sqlite",
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    requireEmailVerification: false,
  },
  socialProviders: google,
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60,
    },
  },
  trustedOrigins,
});

export type Auth = typeof auth;
