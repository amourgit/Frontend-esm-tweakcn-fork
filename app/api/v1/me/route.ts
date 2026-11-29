import { db } from "@/db";
import { user as userTable } from "@/db/schema";
import { oauthError, requireAuth } from "@/lib/oauth";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, "profile:read");
  if (auth.error) return auth.error;

  // Un jeton d'application de service n'agit pas au nom d'un utilisateur.
  if (!auth.tokenData.userId) return oauthError("invalid_token", "This token is not bound to a user", 403);

  const [profile] = await db
    .select({
      id: userTable.id,
      name: userTable.name,
      email: userTable.email,
      image: userTable.image,
    })
    .from(userTable)
    .where(eq(userTable.id, auth.tokenData.userId))
    .limit(1);

  if (!profile) {
    return oauthError("invalid_token", "User not found", 401);
  }

  return Response.json({ data: profile });
}
