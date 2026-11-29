import { asc, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { db } from "@/db";
import { theme as themeTable, themeRevision, themeVersion, user as userTable } from "@/db/schema";
import { canReadTheme } from "@/lib/api-v1";
import { oauthError, requireAuth, themeAccessOf } from "@/lib/oauth";

/**
 * Versions publiées d'un thème (étiquettes numérotées posées sur un état), de la plus ancienne à la plus récente,
 * avec leurs notes, leur auteur et le contenu (`styles`) de l'état étiqueté. Lisible pour ses propres thèmes et
 * pour les thèmes système.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ themeId: string }> }) {
  const auth = await requireAuth(req, "themes:read");
  if (auth.error) return auth.error;
  const { themeId } = await params;

  const [theme] = await db.select().from(themeTable).where(eq(themeTable.id, themeId)).limit(1);
  if (!theme || theme.deletedAt || !canReadTheme(theme, themeAccessOf(auth.tokenData))) return oauthError("not_found", "Theme not found", 404);

  const rows = await db
    .select({
      version: themeVersion.version,
      revision: themeRevision.revision,
      notes: themeVersion.notes,
      createdAt: themeVersion.createdAt,
      createdById: themeVersion.createdBy,
      createdByName: userTable.name,
      name: themeRevision.name,
      description: themeRevision.description,
      metadata: themeRevision.metadata,
      styles: themeRevision.styles,
    })
    .from(themeVersion)
    .innerJoin(themeRevision, eq(themeVersion.revisionId, themeRevision.id))
    .leftJoin(userTable, eq(themeVersion.createdBy, userTable.id))
    .where(eq(themeVersion.themeId, themeId))
    .orderBy(asc(themeVersion.version));

  const data = rows.map(({ createdById, createdByName, ...v }) => ({
    ...v,
    createdBy: createdById ? { id: createdById, name: createdByName } : null,
  }));
  return Response.json({ data }, { headers: { "Cache-Control": "private, no-cache" } });
}
