import { NextResponse } from "next/server";
import { z } from "zod";
import { getAppSession } from "@/lib/session";
import { GUEST_COOKIE, GUEST_USERS, isGuestModeEnabled } from "@/lib/guest/users";

export const dynamic = "force-dynamic";

/**
 * Session courante vue par le studio (réelle ou fictive) + utilisateurs fictifs disponibles.
 * Futur : ce point est remplacé par l'appel au backend de session (même contrat côté client).
 */
export async function GET(req: Request) {
  const session = await getAppSession(req);
  return NextResponse.json({
    guestMode: isGuestModeEnabled(),
    session: session ? { user: session.user, isGuest: session.isGuest } : null,
    guestUsers: isGuestModeEnabled() ? GUEST_USERS : [],
  });
}

const switchSchema = z.object({ userId: z.string().min(1) });

/** Bascule vers un utilisateur fictif (pour tester la propriété des thèmes). */
export async function POST(req: Request) {
  if (!isGuestModeEnabled()) {
    return NextResponse.json({ error: "Guest mode disabled" }, { status: 404 });
  }
  const parsed = switchSchema.safeParse(await req.json().catch(() => null));
  const target = parsed.success ? GUEST_USERS.find((u) => u.id === parsed.data.userId) : undefined;
  if (!target) {
    return NextResponse.json({ error: "Unknown guest user" }, { status: 400 });
  }
  const res = NextResponse.json({ ok: true, user: target });
  res.cookies.set(GUEST_COOKIE, target.id, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && (process.env.BASE_URL ?? "").startsWith("https://"),
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
