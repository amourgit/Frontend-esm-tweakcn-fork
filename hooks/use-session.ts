"use client";

import { useQuery } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";

export interface StudioSessionUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
}

export interface StudioSessionData {
  user: StudioSessionUser;
  isGuest: boolean;
}

export const STUDIO_SESSION_KEY = ["studio-session"] as const;

interface SessionPayload {
  guestMode: boolean;
  session: StudioSessionData | null;
  guestUsers: StudioSessionUser[];
}

async function fetchStudioSession(): Promise<SessionPayload> {
  const res = await fetch("/api/guest/session", { cache: "no-store", credentials: "same-origin" });
  if (!res.ok) throw new Error(`Session request failed (${res.status})`);
  return res.json();
}

/**
 * Session côté client — remplace `authClient.useSession()` partout dans le studio.
 * Vraie session si présente ; sinon session fournie par le serveur (utilisateur fictif en mode invité).
 */
export function useSession(): {
  data: StudioSessionData | null;
  isPending: boolean;
  guestUsers: StudioSessionUser[];
  isGuestMode: boolean;
} {
  const real = authClient.useSession();
  const hasReal = !!real.data?.user;

  const query = useQuery({
    queryKey: STUDIO_SESSION_KEY,
    queryFn: fetchStudioSession,
    enabled: !real.isPending && !hasReal,
    staleTime: 60_000,
    retry: 1,
  });

  if (hasReal && real.data) {
    const u = real.data.user;
    return {
      data: { user: { id: u.id, name: u.name, email: u.email, image: u.image }, isGuest: false },
      isPending: false,
      guestUsers: [],
      isGuestMode: false,
    };
  }

  return {
    data: query.data?.session ?? null,
    isPending: real.isPending || (query.isLoading && !query.data),
    guestUsers: query.data?.guestUsers ?? [],
    isGuestMode: !!query.data?.guestMode,
  };
}

/** Bascule vers un utilisateur fictif puis recharge (stores et données dépendent de l'identité). */
export async function switchGuestUser(userId: string): Promise<void> {
  const res = await fetch("/api/guest/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ userId }),
  });
  if (!res.ok) throw new Error("Could not switch guest user");
  window.location.reload();
}
