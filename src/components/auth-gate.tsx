"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useSession, type SessionUser } from "@/lib/auth-client";
import { AuthScreen } from "./auth-screen";
import { HisablyApp } from "./hisably-app";

const PROFILE_KEY = "hisably_offline_profile";

export function AuthGate() {
  const { data: session, isPending, refetch } = useSession();
  const [cachedUser, setCachedUser] = useState<SessionUser | null>(null);
  const [manualUser, setManualUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = localStorage.getItem(PROFILE_KEY);
        if (saved) setCachedUser(JSON.parse(saved) as SessionUser);
      } catch {
        localStorage.removeItem(PROFILE_KEY);
      }
      setReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!session?.user) return;
    const user = session.user as SessionUser;
    const timer = window.setTimeout(() => {
      setCachedUser(user);
      localStorage.setItem(PROFILE_KEY, JSON.stringify({ id: user.id, email: user.email, name: user.name, image: user.image }));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [session?.user]);

  function authenticated(user: SessionUser) {
    setManualUser(user);
    setCachedUser(user);
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ id: user.id, email: user.email, name: user.name, image: user.image }));
  }

  function signedOut() {
    setManualUser(null);
    setCachedUser(null);
    localStorage.removeItem(PROFILE_KEY);
    void refetch();
  }

  if (!ready || (isPending && !session && !manualUser && typeof navigator !== "undefined" && navigator.onLine)) {
    return (
      <div className="loading-screen">
        <Image src="/icon-192.png" alt="Hisably logo" width={72} height={72} className="loading-logo" unoptimized />
        <span>Opening Hisably…</span>
      </div>
    );
  }

  const offline = typeof navigator !== "undefined" && !navigator.onLine;
  const user = (session?.user as SessionUser | undefined) || manualUser || (offline ? cachedUser : null);
  if (user) {
    return <HisablyApp key={user.id} user={user} onlineSession={Boolean(session?.user || manualUser)} onSignedOut={signedOut} />;
  }
  return <AuthScreen onAuthenticated={authenticated} />;
}
