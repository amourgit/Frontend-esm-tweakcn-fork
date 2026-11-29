import { and, eq, isNull, ne, or, type SQL } from "drizzle-orm";
import { theme as themeTable, user as userTable } from "@/db/schema";
import { canRead } from "@/lib/themes/permissions";

/**
 * Aides communes de l'API v1 (lecture des thèmes pour les systèmes externes : TokiForge, Core…).
 *
 * `scope` : quels thèmes l'appelant veut lire.
 *   - mine   : ses propres thèmes (défaut, comportement historique) — jeton d'utilisateur ;
 *   - system : les thèmes système (intégrés) ;
 *   - users  : les thèmes de TOUS les utilisateurs (sans les thèmes système) — exige `themes:read:all` (application de service) ;
 *   - all    : tout ce que le jeton peut lire : ses thèmes + système, ou — avec `themes:read:all` — absolument tous.
 */
export type ThemeScope = "mine" | "system" | "users" | "all";

/** Ce qu'un jeton permet de lire : ses thèmes (utilisateur) ou ceux de tous (service). */
export interface ThemeAccess {
  userId: string | null;
  readAll: boolean;
}

export function parseScope(value: string | null): ThemeScope | null {
  if (value === null || value === "") return "mine";
  return value === "mine" || value === "system" || value === "users" || value === "all" ? value : null;
}

/** Combinaison portée/jeton refusée, avec le code OAuth et le statut HTTP à renvoyer ; null si elle est permise. */
export function scopeProblem(scope: ThemeScope, access: ThemeAccess): { error: string; message: string; status: number } | null {
  if (scope === "users" && !access.readAll) {
    return { error: "insufficient_scope", message: "scope=users requires the themes:read:all scope", status: 403 };
  }
  if (scope === "mine" && !access.userId) {
    return { error: "invalid_request", message: "scope=mine requires a user token (use scope=users or all)", status: 400 };
  }
  return null;
}

/** Filtre SQL des thèmes visibles ; les thèmes supprimés sont exclus sauf `includeDeleted`. */
export function themeVisibility(scope: ThemeScope, access: ThemeAccess, includeDeleted: boolean): SQL | undefined {
  const mine = access.userId ? eq(themeTable.userId, access.userId) : undefined;
  const system = eq(themeTable.source, "BUILT_IN");
  let owner: SQL | undefined;
  if (scope === "mine") owner = mine;
  else if (scope === "system") owner = system;
  else if (scope === "users") owner = ne(themeTable.source, "BUILT_IN");
  else owner = access.readAll ? undefined : mine ? or(mine, system) : system;
  return includeDeleted ? owner : and(owner, isNull(themeTable.deletedAt));
}

/** Lecture d'un thème précis : le sien, un thème système, ou n'importe lequel avec `themes:read:all`. */
export function canReadTheme(row: Parameters<typeof canRead>[0], access: ThemeAccess): boolean {
  return access.readAll || canRead(row, access.userId);
}

/** Colonnes publiques d'un thème pour l'API v1 (identiques partout : liste, détail, tombstones), plus l'auteur. */
export const publicThemeColumns = {
  id: themeTable.id,
  name: themeTable.name,
  description: themeTable.description,
  source: themeTable.source,
  isDefault: themeTable.isDefault,
  version: themeTable.currentVersion,
  revision: themeTable.currentRevision,
  metadata: themeTable.metadata,
  styles: themeTable.styles,
  createdAt: themeTable.createdAt,
  updatedAt: themeTable.updatedAt,
  deletedAt: themeTable.deletedAt,
  authorId: themeTable.userId,
  authorName: userTable.name,
} as const;

/** Forme publique : l'auteur est un objet `{ id, name }` (null pour un thème système). */
export function shapeTheme<T extends { authorId: string | null; authorName: string | null }>(row: T) {
  const { authorId, authorName, ...rest } = row;
  return { ...rest, author: authorId ? { id: authorId, name: authorName } : null };
}

export const flagOn = (value: string | null): boolean => value === "1" || value === "true";
