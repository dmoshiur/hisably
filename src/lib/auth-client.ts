"use client";

import { createAuthClient } from "better-auth/react";

// Use the current origin so the same build works on Vercel, a custom domain,
// and a packaged phone app without embedding a localhost URL.
export const authClient = createAuthClient();

export const { signIn, signUp, signOut, useSession } = authClient;

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  image?: string | null;
  emailVerified?: boolean;
};
