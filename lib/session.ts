import { headers as nextHeaders } from "next/headers";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { user as userTable } from "@/db/schema";
import { auth } from "@/lib/auth";
import { GUEST_COOKIE, isGuestModeEnabled, resolveGuestUser } from "@/lib/guest/users";

/** Identité résolue pour une requête : session réelle (better-auth) ou, à défaut, utilisateur fictif. */
export interface AppSession {
  user: {
    id: string;
    name: string;
    email: string;
    image: string | null;
    emailVerified: boolean;
    createdAt: Date;
    updatedAt: Date;
  };
  isGuest: boolean;
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Crée l'utilisateur fictif en base s'il manque (clés étrangères) ; idempotent. */
async function ensureGuestUser(guest: { id: string; name: string; email: string }) {
  const now = new Date();
  await db
    .insert(userTable)
    .values({
      id: guest.id,
      name: guest.name,
      email: guest.email,
      emailVerified: true,
      image: null,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
}

/**
 * Point d'entrée UNIQUE pour connaître l'appelant côté serveur.
 * 1) vraie session better-auth si elle existe ; 2) sinon, en mode invité, l'utilisateur fictif du cookie.
 */
export async function getAppSession(req?: NextRequest | Request): Promise<AppSession | null> {
  const requestHeaders = req?.headers ?? (await nextHeaders());

  const real = await auth.api.getSession({ headers: requestHeaders });
  if (real?.user?.id) {
    const u = real.user as Partial<AppSession["user"]> & { id: string };
    return {
      isGuest: false,
      user: {
        id: u.id,
        name: u.name ?? "",
        email: u.email ?? "",
        image: u.image ?? null,
        emailVerified: u.emailVerified ?? false,
        createdAt: u.createdAt ?? new Date(),
        updatedAt: u.updatedAt ?? new Date(),
      },
    };
  }

  if (!isGuestModeEnabled()) return null;

  const guest = resolveGuestUser(readCookie(requestHeaders.get("cookie"), GUEST_COOKIE));
  await ensureGuestUser(guest);
  const now = new Date();
  return {
    isGuest: true,
    user: {
      id: guest.id,
      name: guest.name,
      email: guest.email,
      image: null,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    },
  };
}
