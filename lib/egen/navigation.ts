/**
 * Chemin « vu par le Core » : chemin + requête de la page courante de l'app (le Core le reflète dans son URL pour
 * l'actualisation, le retour/avance et les liens partageables).
 */
export function currentPath(pathname: string | null, search: string | null | undefined): string {
  const path = pathname && pathname.startsWith("/") ? pathname : "/";
  const query = (search ?? "").replace(/^\?/, "");
  return query ? `${path}?${query}` : path;
}
