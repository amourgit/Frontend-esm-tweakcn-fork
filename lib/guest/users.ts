/**
 * Sessions fictives (mode invité) — utilisables tant que le backend de session réel n'est pas branché.
 *
 * Le studio ne doit pas imposer de connexion pour être utilisé. Tant qu'aucune vraie session n'existe,
 * l'appelant est rattaché à un utilisateur FICTIF (stocké en base pour respecter les clés étrangères :
 * propriété des thèmes, auteurs des états/versions). On peut basculer d'un utilisateur à l'autre pour
 * tester la propriété (« chacun ne gère que ses thèmes »).
 *
 * Fichier sans dépendance serveur : importable côté client et côté serveur.
 */

export const GUEST_COOKIE = "egen_guest_user";

export interface GuestUser {
  id: string;
  name: string;
  email: string;
}

/** Le premier utilisateur est celui pris par défaut. */
export const GUEST_USERS: readonly GuestUser[] = [
  { id: "guest-alice", name: "Alice Fictive", email: "alice@guest.egen.local" },
  { id: "guest-bob", name: "Bob Fictif", email: "bob@guest.egen.local" },
  { id: "guest-carol", name: "Carol Fictive", email: "carol@guest.egen.local" },
];

/**
 * Mode invité actif sauf si STUDIO_GUEST_MODE vaut 0 / false / off (lu à l'exécution, pas au build).
 * À désactiver dès que l'authentification réelle (session du backend) est branchée.
 */
export function isGuestModeEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const raw = env.STUDIO_GUEST_MODE?.trim().toLowerCase();
  return !(raw === "0" || raw === "false" || raw === "off");
}

/** Utilisateur fictif désigné par le cookie ; à défaut (absent ou inconnu) le premier. */
export function resolveGuestUser(cookieValue?: string | null): GuestUser {
  return GUEST_USERS.find((u) => u.id === cookieValue) ?? GUEST_USERS[0];
}

export function isGuestUserId(id: string | null | undefined): boolean {
  return !!id && GUEST_USERS.some((u) => u.id === id);
}
