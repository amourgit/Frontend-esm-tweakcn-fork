import type { EgenClient } from "@egen-civitas/esm-embed-client";

/**
 * État de la connexion au Core EGEN, partagé entre l'intégration (qui connecte) et les composants qui doivent
 * savoir s'ils sont embarqués (la page 404 : voir `components/egen/not-found-gate.tsx`).
 * - `pending` : connexion en cours (ou pas encore tentée) ;
 * - `connected` : un hôte EGEN répond ;
 * - `standalone` : pas de Core à qui parler (hors iframe, ou connexion impossible).
 */
export type EgenSessionState = "pending" | "connected" | "standalone";

export interface EgenSession {
  readonly state: EgenSessionState;
  readonly client: EgenClient | null;
}

const PENDING: EgenSession = Object.freeze({ state: "pending", client: null });
const STANDALONE: EgenSession = Object.freeze({ state: "standalone", client: null });

let session: EgenSession = PENDING;
const listeners = new Set<() => void>();

function publish(next: EgenSession): void {
  session = next;
  listeners.forEach((listener) => listener());
}

export const getEgenSession = (): EgenSession => session;
/** Instantané serveur (SSR) : la connexion n'existe qu'au navigateur. */
export const getServerEgenSession = (): EgenSession => PENDING;

export function subscribeEgenSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const setEgenConnected = (client: EgenClient): void =>
  publish(Object.freeze({ state: "connected", client }));
export const setEgenStandalone = (): void => publish(STANDALONE);
export const resetEgenSession = (): void => publish(PENDING);

/**
 * Contrat « page introuvable » : demande au Core d'afficher SA page 404 (`navigation.notFound`).
 * `true` si le Core a pris la main ; `false` si l'app doit afficher sa propre 404 (autonome, capacité refusée, erreur).
 */
export async function delegateNotFound(path: string): Promise<boolean> {
  const { client } = session;
  if (!client?.connected || !client.has("navigation")) return false;
  try {
    await client.navigation.notFound(path);
    return true;
  } catch {
    return false;
  }
}
