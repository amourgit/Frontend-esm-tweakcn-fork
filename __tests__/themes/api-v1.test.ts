import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { defaultThemeState } from "@/config/theme";
import * as themes from "@/lib/themes";
import { createTestDb } from "./db-helper";

const h = vi.hoisted(() => ({ db: null as unknown, userId: "alice", scopes: ["themes:read"] }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/oauth", async (orig) => ({
  ...(await orig<typeof import("@/lib/oauth")>()),
  requireAuth: async (_req: unknown, scope: string) =>
    h.scopes.includes(scope)
      ? { tokenData: { userId: h.userId, scopes: h.scopes }, error: null }
      : { tokenData: null, error: Response.json({ error: "insufficient_scope" }, { status: 403 }) },
}));

import { GET as listThemes } from "@/app/api/v1/themes/route";
import { GET as getTheme } from "@/app/api/v1/themes/[themeId]/route";
import { GET as listVersions } from "@/app/api/v1/themes/[themeId]/versions/route";
import { GET as listRevisions } from "@/app/api/v1/themes/[themeId]/revisions/route";

let db: Awaited<ReturnType<typeof createTestDb>>["db"];
const styles = defaultThemeState.styles;
const req = (path: string) => new NextRequest(`http://localhost${path}`);
const ctx = (themeId: string) => ({ params: Promise.resolve({ themeId }) });
const json = async (r: Response) => (await r.json()) as { data: any[] & Record<string, any> };

async function user(id: string) {
  const now = new Date();
  await db.insert(schema.user).values({ id, name: id.toUpperCase(), email: `${id}@x.test`, emailVerified: true, image: null, createdAt: now, updatedAt: now }).onConflictDoNothing();
}

beforeEach(async () => {
  ({ db } = await createTestDb());
  h.db = db;
  h.userId = "alice";
  h.scopes = ["themes:read"];
  await user("alice");
  await user("bob");
  const now = new Date();
  await db.insert(schema.theme).values({
    id: "sys-1", userId: null, source: "BUILT_IN", name: "Système", description: null, styles, metadata: {}, isDefault: false,
    currentRevision: 1, currentVersion: null, deletedAt: null, createdAt: now, updatedAt: now,
  } as never);
});

describe("API v1 — portée, suppressions, historique", () => {
  it("scope=mine (défaut, inchangé) ne renvoie que ses thèmes ; system les thèmes intégrés ; all les deux ; scope invalide : 400", async () => {
    await themes.createTheme(db as never, { actorId: "alice", name: "A1", styles } as never);
    await themes.createTheme(db as never, { actorId: "bob", name: "B1", styles } as never);
    const ids = async (q: string) => (await json(await listThemes(req(`/api/v1/themes${q}`)))).data.map((t) => t.name).sort();
    expect(await ids("")).toEqual(["A1"]);
    expect(await ids("?scope=mine")).toEqual(["A1"]);
    expect(await ids("?scope=system")).toEqual(["Système"]);
    expect(await ids("?scope=all")).toEqual(["A1", "Système"]);
    expect((await listThemes(req("/api/v1/themes?scope=everything"))).status).toBe(400);
  });

  it("chaque thème expose source, isDefault et deletedAt", async () => {
    await themes.createTheme(db as never, { actorId: "alice", name: "A1", styles } as never);
    const [t] = (await json(await listThemes(req("/api/v1/themes?scope=all")))).data.filter((x) => x.name === "A1");
    expect(t).toMatchObject({ source: "USER", isDefault: false, deletedAt: null });
  });

  it("une suppression est signalée (include_deleted) et apparaît dans updated_since ; sans le paramètre, le thème disparaît", async () => {
    const { theme } = await themes.createTheme(db as never, { actorId: "alice", name: "A1", styles } as never);
    const before = new Date(Date.now() - 1000).toISOString();
    await themes.softDeleteTheme(db as never, theme.id, "alice");
    expect((await json(await listThemes(req("/api/v1/themes")))).data).toEqual([]);
    const withDeleted = (await json(await listThemes(req(`/api/v1/themes?include_deleted=1&updated_since=${encodeURIComponent(before)}`)))).data;
    expect(withDeleted).toHaveLength(1);
    expect(withDeleted[0].deletedAt).toBeTruthy();
    expect((await getTheme(req(`/api/v1/themes/${theme.id}`), ctx(theme.id))).status).toBe(404);
    expect((await getTheme(req(`/api/v1/themes/${theme.id}?include_deleted=1`), ctx(theme.id))).status).toBe(200);
  });

  it("un thème système est lisible individuellement ; celui d'un autre utilisateur reste invisible", async () => {
    const { theme } = await themes.createTheme(db as never, { actorId: "bob", name: "B1", styles } as never);
    expect((await getTheme(req("/api/v1/themes/sys-1"), ctx("sys-1"))).status).toBe(200);
    expect((await getTheme(req(`/api/v1/themes/${theme.id}`), ctx(theme.id))).status).toBe(404);
    expect((await listVersions(req(`/api/v1/themes/${theme.id}/versions`), ctx(theme.id))).status).toBe(404);
    expect((await listRevisions(req(`/api/v1/themes/${theme.id}/revisions`), ctx(theme.id))).status).toBe(404);
  });

  it("versions : ordre croissant, notes, auteur et contenu de l'état étiqueté", async () => {
    const { theme } = await themes.createTheme(db as never, { actorId: "alice", name: "A1", styles, message: "init" } as never);
    const changed = { ...styles, light: { ...styles.light, primary: "#123456" } };
    await themes.saveRevision(db as never, theme.id, "alice", { styles: changed, message: "primary" } as never);
    await themes.createVersion(db as never, theme.id, "alice", { notes: "Palette bleue" } as never);
    const v = (await json(await listVersions(req(`/api/v1/themes/${theme.id}/versions`), ctx(theme.id)))).data;
    expect(v.map((x) => x.version)).toEqual([1, 2]);
    expect(v[1]).toMatchObject({ notes: "Palette bleue", createdBy: { id: "alice", name: "ALICE" } });
    expect(v[1].styles.light.primary).toBe("#123456");
    expect(v[0].styles.light.primary).toBe(styles.light.primary);
  });

  it("révisions : historique complet, contenu sur demande seulement", async () => {
    const { theme } = await themes.createTheme(db as never, { actorId: "alice", name: "A1", styles, message: "init" } as never);
    await themes.saveRevision(db as never, theme.id, "alice", { styles: { ...styles, light: { ...styles.light, primary: "#111111" } }, message: "m2" } as never);
    const plain = (await json(await listRevisions(req(`/api/v1/themes/${theme.id}/revisions`), ctx(theme.id)))).data;
    expect(plain.map((r) => r.revision)).toEqual([1, 2]);
    expect(plain[1]).toMatchObject({ parentRevision: 1, message: "m2", origin: "SAVE" });
    expect(plain[0].styles).toBeUndefined();
    const full = (await json(await listRevisions(req(`/api/v1/themes/${theme.id}/revisions?include=styles`), ctx(theme.id)))).data;
    expect(full[1].styles.light.primary).toBe("#111111");
  });

  it("portée OAuth requise", async () => {
    h.scopes = ["profile:read"];
    expect((await listThemes(req("/api/v1/themes"))).status).toBe(403);
  });
});
