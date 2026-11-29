import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { defaultThemeState } from "@/config/theme";
import { GUEST_COOKIE, GUEST_USERS, isGuestModeEnabled, resolveGuestUser } from "@/lib/guest/users";
import { createTestDb } from "./db-helper";

// Sessions fictives : aucune vraie session (better-auth renvoie null), le mode invité est actif.
const h = vi.hoisted(() => ({ db: null as unknown, cookie: "" }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: async () => null } } }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(h.cookie ? { cookie: h.cookie } : {}),
}));

import { getAppSession } from "@/lib/session";
import {
  createTheme,
  createThemeVersion,
  deleteTheme,
  getThemeDetails,
  getThemeRevisions,
  getThemes,
  restoreThemeRevision,
  saveThemeState,
} from "@/actions/themes";
import { deleteAccount } from "@/actions/account";

const styles = defaultThemeState.styles;
const changed = {
  ...styles,
  light: { ...styles.light, primary: "#123456" },
};
let db: ReturnType<typeof drizzle<typeof schema>>;

const as = (id: string | null) => {
  h.cookie = id ? `${GUEST_COOKIE}=${id}` : "";
};

beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv("STUDIO_GUEST_MODE", "1");
  ({ db } = await createTestDb());
  h.db = db;
  as(null);
});

describe("mode invité — résolution de la session", () => {
  it("est actif par défaut et se désactive par STUDIO_GUEST_MODE=0|false|off", () => {
    expect(isGuestModeEnabled({})).toBe(true);
    expect(isGuestModeEnabled({ STUDIO_GUEST_MODE: "1" })).toBe(true);
    for (const v of ["0", "false", "OFF", " off "]) expect(isGuestModeEnabled({ STUDIO_GUEST_MODE: v })).toBe(false);
  });

  it("choisit l'utilisateur du cookie, sinon le premier ; ignore un cookie inconnu", () => {
    expect(resolveGuestUser(undefined).id).toBe(GUEST_USERS[0].id);
    expect(resolveGuestUser("guest-bob").id).toBe("guest-bob");
    expect(resolveGuestUser("root").id).toBe(GUEST_USERS[0].id);
  });

  it("donne une session sans connexion et crée l'utilisateur fictif en base (idempotent)", async () => {
    const s1 = await getAppSession();
    expect(s1?.isGuest).toBe(true);
    expect(s1?.user.id).toBe("guest-alice");
    await getAppSession();
    const rows = await db.select().from(schema.user).where(eq(schema.user.id, "guest-alice"));
    expect(rows).toHaveLength(1);
    as("guest-bob");
    expect((await getAppSession())?.user.id).toBe("guest-bob");
  });

  it("sans mode invité : pas de session (connexion exigée)", async () => {
    vi.stubEnv("STUDIO_GUEST_MODE", "0");
    expect(await getAppSession()).toBeNull();
  });
});

describe("mode invité — cycle de vie complet des thèmes (sans connexion)", () => {
  it("créer → modifier (états) → versionner → restaurer → supprimer", async () => {
    const created = await createTheme({ name: "Mon thème", description: "d", styles });
    expect(created.success).toBe(true);
    const id = (created as unknown as { data: { id: string } }).data.id;

    const mine = await getThemes();
    expect(mine.map((t) => t.id)).toContain(id);

    await saveThemeState({ id, styles: changed, message: "primary" });
    const revs = await getThemeRevisions(id);
    expect(revs.length).toBe(2);

    await createThemeVersion({ themeId: id, notes: "v1" });
    const details = await getThemeDetails(id);
    expect(details.author.id).toBe("guest-alice");
    expect(details.currentVersion).toBe(2); // la création pose la version 1, la suivante est la 2

    await restoreThemeRevision(id, 1);
    expect((await getThemeRevisions(id)).length).toBe(3);

    await deleteTheme(id);
    expect((await getThemes()).map((t) => t.id)).not.toContain(id);
  });

  it("propriété : un autre utilisateur fictif ne voit ni ne modifie ce thème", async () => {
    as("guest-alice");
    const id = ((await createTheme({ name: "Privé", styles })) as unknown as { data: { id: string } }).data.id;
    as("guest-bob");
    expect((await getThemes()).map((t) => t.id)).not.toContain(id);
    await expect(saveThemeState({ id, styles: changed })).rejects.toBeTruthy();
    await expect(deleteTheme(id)).rejects.toBeTruthy();
    as("guest-alice");
    expect((await getThemes()).map((t) => t.id)).toContain(id);
  });

  it("les comptes fictifs ne peuvent pas être supprimés", async () => {
    const res = await deleteAccount();
    expect(res.success).toBe(false);
    const rows = await db.select().from(schema.user).where(eq(schema.user.id, "guest-alice"));
    expect(rows).toHaveLength(1);
  });
});

describe("mode invité — données personnalisées conservées de bout en bout", () => {
  it("clés d'extension, groupe de tokens personnalisé et meta structurée survivent à création, états, version et lecture", async () => {
    const ext = { billing: { plan: "pro", seats: 12 } };
    const tokens = { brand: { logo: { height: "32px" } }, meta: { owner: { team: "design" } } };
    const withExt = { ...styles, tokens, ...ext } as never;
    const created = await createTheme({ name: "Riche", styles: withExt });
    expect(created.success).toBe(true);
    const id = (created as unknown as { data: { id: string } }).data.id;

    await saveThemeState({ id, styles: { ...(withExt as object), billing: { plan: "pro", seats: 13 } } as never, message: "seats" });
    await createThemeVersion({ themeId: id, notes: "v" });

    const rows = await db.select().from(schema.theme).where(eq(schema.theme.id, id));
    const stored = rows[0].styles as Record<string, unknown>;
    expect(stored.billing).toEqual({ plan: "pro", seats: 13 });
    expect(stored.tokens).toEqual(tokens);
  });
});

