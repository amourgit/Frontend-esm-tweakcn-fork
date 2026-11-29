import { db } from "@/db";
import { theme as themeTable, user as userTable } from "@/db/schema";
import { oauthError, requireAuth, themeAccessOf } from "@/lib/oauth";
import { and, desc, eq, gt } from "drizzle-orm";
import { flagOn, parseScope, publicThemeColumns, scopeProblem, shapeTheme, themeVisibility } from "@/lib/api-v1";
import { createHash } from "crypto";
import { NextRequest } from "next/server";

/**
 * Liste les thèmes de l'utilisateur autorisé, du plus récemment modifié au plus ancien.
 * ?updated_since=<date ISO 8601> : ne renvoie que les thèmes créés/modifiés strictement après cette date
 * (permet à un système externe de détecter les nouvelles versions sans tout relire).
 * ?scope=mine|system|users|all : ses thèmes (défaut), les thèmes système, ceux de tous les utilisateurs (`themes:read:all`),
 * ou tout ce que le jeton peut lire.
 * ?include_deleted=1 : inclut les thèmes supprimés (`deletedAt` renseigné ; la suppression bumpe `updatedAt`, donc
 * `updated_since` la signale) — permet à un système externe de propager les suppressions.
 * Un ETag est fourni ; If-None-Match identique → 304.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, "themes:read");
  if (auth.error) return auth.error;

  const scope = parseScope(req.nextUrl.searchParams.get("scope"));
  if (!scope) return oauthError("invalid_request", "scope must be mine, system, users or all", 400);
  const access = themeAccessOf(auth.tokenData);
  const problem = scopeProblem(scope, access);
  if (problem) return oauthError(problem.error, problem.message, problem.status);
  const includeDeleted = flagOn(req.nextUrl.searchParams.get("include_deleted"));
  const filters = [themeVisibility(scope, access, includeDeleted)];

  const updatedSince = req.nextUrl.searchParams.get("updated_since");
  if (updatedSince) {
    const since = new Date(updatedSince);
    if (Number.isNaN(since.getTime())) {
      return oauthError("invalid_request", "updated_since must be an ISO 8601 date", 400);
    }
    filters.push(gt(themeTable.updatedAt, since));
  }

  const themes = await db
    .select(publicThemeColumns)
    .from(themeTable)
    .leftJoin(userTable, eq(themeTable.userId, userTable.id))
    .where(and(...filters))
    .orderBy(desc(themeTable.updatedAt), themeTable.id);

  const etag = `"${createHash("sha256")
    .update(themes.map((t) => `${t.id}:${t.revision}:${t.updatedAt.toISOString()}`).join("|"))
    .digest("hex")
    .slice(0, 32)}"`;

  if (req.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag } });
  }

  return Response.json(
    { data: themes.map(shapeTheme) },
    { headers: { ETag: etag, "Cache-Control": "private, no-cache" } }
  );
}
