import { db } from "@/db";
import { theme as themeTable, user as userTable } from "@/db/schema";
import { oauthError, requireAuth, themeAccessOf } from "@/lib/oauth";
import { and, eq } from "drizzle-orm";
import { flagOn, publicThemeColumns, shapeTheme, themeVisibility } from "@/lib/api-v1";
import { createHash } from "crypto";
import { NextRequest } from "next/server";

export async function GET(req: NextRequest, { params }: { params: Promise<{ themeId: string }> }) {
  const auth = await requireAuth(req, "themes:read");
  if (auth.error) return auth.error;

  const { themeId } = await params;

  const includeDeleted = flagOn(req.nextUrl.searchParams.get("include_deleted"));
  const [theme] = await db
    .select(publicThemeColumns)
    .from(themeTable)
    .leftJoin(userTable, eq(themeTable.userId, userTable.id))
    .where(and(eq(themeTable.id, themeId), themeVisibility("all", themeAccessOf(auth.tokenData), includeDeleted)))
    .limit(1);

  if (!theme) {
    return oauthError("not_found", "Theme not found", 404);
  }

  const etag = `"${createHash("sha256")
    .update(`${theme.id}:${theme.revision}:${theme.updatedAt.toISOString()}`)
    .digest("hex")
    .slice(0, 32)}"`;

  if (req.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag } });
  }

  return Response.json(
    { data: shapeTheme(theme) },
    { headers: { ETag: etag, "Cache-Control": "private, no-cache" } }
  );
}
