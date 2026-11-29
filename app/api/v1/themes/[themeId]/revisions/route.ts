import { asc, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { db } from "@/db";
import { theme as themeTable, themeRevision, themeVersion, user as userTable } from "@/db/schema";
import { canReadTheme } from "@/lib/api-v1";
import { oauthError, requireAuth, themeAccessOf } from "@/lib/oauth";

/**
 * Historique complet des états (révisions) d'un thème, du plus ancien au plus récent : message, origine, auteur,
 * empreinte de contenu, version éventuelle posée dessus. ?include=styles ajoute le contenu de chaque état
 * (volumineux : à demander seulement pour archiver).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ themeId: string }> }) {
  const auth = await requireAuth(req, "themes:read");
  if (auth.error) return auth.error;
  const { themeId } = await params;
  const withStyles = req.nextUrl.searchParams.get("include") === "styles";

  const [theme] = await db.select().from(themeTable).where(eq(themeTable.id, themeId)).limit(1);
  if (!theme || theme.deletedAt || !canReadTheme(theme, themeAccessOf(auth.tokenData))) return oauthError("not_found", "Theme not found", 404);

  const rows = await db
    .select({
      revision: themeRevision.revision,
      parentRevision: themeRevision.parentRevision,
      name: themeRevision.name,
      description: themeRevision.description,
      metadata: themeRevision.metadata,
      message: themeRevision.message,
      origin: themeRevision.origin,
      contentHash: themeRevision.contentHash,
      createdAt: themeRevision.createdAt,
      createdById: themeRevision.createdBy,
      createdByName: userTable.name,
      version: themeVersion.version,
      styles: themeRevision.styles,
    })
    .from(themeRevision)
    .leftJoin(userTable, eq(themeRevision.createdBy, userTable.id))
    .leftJoin(themeVersion, eq(themeVersion.revisionId, themeRevision.id))
    .where(eq(themeRevision.themeId, themeId))
    .orderBy(asc(themeRevision.revision));

  const data = rows.map(({ createdById, createdByName, styles, ...r }) => ({
    ...r,
    createdBy: createdById ? { id: createdById, name: createdByName } : null,
    ...(withStyles ? { styles } : {}),
  }));
  return Response.json({ data }, { headers: { "Cache-Control": "private, no-cache" } });
}
