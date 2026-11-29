import { and, eq, isNull, or, type SQL } from "drizzle-orm";
import { theme as themeTable } from "@/db/schema";

/**
 * Aides communes de l'API v1 (lecture des thèmes pour les systèmes externes : TokiForge, Core…).
 *
 * `scope` : quels thèmes l'appelant veut lire.
 *   - mine   : ses propres thèmes (défaut, comportement historique) ;
 *   - system : les thèmes système (intégrés) ;
 *   - all    : les deux.
 */
export type ThemeScope = "mine" | "system" | "all";

export function parseScope(value: string | null): ThemeScope | null {
  if (value === null || value === "") return "mine";
  return value === "mine" || value === "system" || value === "all" ? value : null;
}

/** Filtre SQL des thèmes visibles pour (scope, utilisateur) ; les thèmes supprimés sont exclus sauf `includeDeleted`. */
export function themeVisibility(scope: ThemeScope, userId: string, includeDeleted: boolean): SQL {
  const mine = eq(themeTable.userId, userId);
  const system = eq(themeTable.source, "BUILT_IN");
  const owner = scope === "mine" ? mine : scope === "system" ? system : or(mine, system)!;
  return includeDeleted ? owner : and(owner, isNull(themeTable.deletedAt))!;
}

/** Colonnes publiques d'un thème pour l'API v1 (identiques partout : liste, détail, tombstones). */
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
} as const;

export const flagOn = (value: string | null): boolean => value === "1" || value === "true";
