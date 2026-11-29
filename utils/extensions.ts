/**
 * Clés d'extension d'un thème : tout ce qu'il porte au premier niveau en plus de `light`, `dark` et `tokens`
 * (données propres à un déploiement, ou à une version plus récente du format). Elles sont CONSERVÉES partout où
 * un thème circule (sauvegarde, état, version, export, API v1, synchronisation vers TokiForge) mais jamais rendues en CSS.
 *
 * Mêmes règles que `extensionsOf` / `validateExtensions` du noyau TokiForge (packages/core/src/theme-styles.ts).
 * Module pur : utilisable côté client, serveur et scripts.
 */
export const EXTENSION_KEY_RE = /^[a-z][A-Za-z0-9_-]{0,63}$/;
const CORE_KEYS = new Set(["light", "dark", "tokens"]);
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_DEPTH = 8;
const MAX_KEY_LENGTH = 128;
const MAX_STRING_LENGTH = 16384;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

/** Clés d'extension d'un thème (hors `light`, `dark`, `tokens`). */
export function extensionsOf(styles: unknown): Record<string, unknown> {
  if (!isPlainObject(styles)) return {};
  return Object.fromEntries(Object.entries(styles).filter(([k]) => !CORE_KEYS.has(k)));
}

/** null si la valeur est du JSON pur et sans danger (profondeur, clés, nombres, chaînes bornés), sinon le motif. */
export function jsonProblem(value: unknown, depth = MAX_DEPTH, path = ""): string | null {
  if (value === null || typeof value === "boolean") return null;
  if (typeof value === "number") return Number.isFinite(value) ? null : `${path || "value"}: finite number expected`;
  if (typeof value === "string") return value.length <= MAX_STRING_LENGTH ? null : `${path || "value"}: string too long`;
  if (depth <= 0) return `${path || "value"}: too deep`;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const p = jsonProblem(value[i], depth - 1, `${path}[${i}]`);
      if (p) return p;
    }
    return null;
  }
  if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(k) || k.length === 0 || k.length > MAX_KEY_LENGTH) return `${path ? `${path}.` : ""}${k.slice(0, 40)}: key not allowed`;
      const p = jsonProblem(v, depth - 1, path ? `${path}.${k}` : k);
      if (p) return p;
    }
    return null;
  }
  return `${path || "value"}: not JSON`;
}

/** Premier problème trouvé dans les clés d'extension d'un thème, ou null. */
export function extensionsProblem(styles: unknown): string | null {
  for (const [key, value] of Object.entries(extensionsOf(styles))) {
    if (!EXTENSION_KEY_RE.test(key)) return `"${key.slice(0, 40)}": invalid extension key (a-z, digits, - and _, 64 chars max)`;
    const problem = jsonProblem(value);
    if (problem) return `extension "${key}": ${problem}`;
  }
  return null;
}
