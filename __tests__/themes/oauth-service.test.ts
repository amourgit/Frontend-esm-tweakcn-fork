import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { defaultThemeState } from "@/config/theme";
import * as themes from "@/lib/themes";
import { hashSecret } from "@/lib/oauth";
import { createTestDb } from "./db-helper";

const h = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/db", () => ({ get db() { return h.db; } }));
vi.mock("@/lib/session", () => ({ getAppSession: async () => ({ user: { id: "alice" }, isGuest: false }) }));

import { POST as token } from "@/app/api/oauth/token/route";
import { GET as authorize } from "@/app/api/oauth/authorize/route";
import { GET as listThemes } from "@/app/api/v1/themes/route";
import { GET as getTheme } from "@/app/api/v1/themes/[themeId]/route";
import { GET as listVersions } from "@/app/api/v1/themes/[themeId]/versions/route";
import { GET as me } from "@/app/api/v1/me/route";

let db: Awaited<ReturnType<typeof createTestDb>>["db"];
const styles = defaultThemeState.styles;
const SECRET = "service-secret";

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return new NextRequest("http://localhost/api/oauth/token", { method: "POST", body: f });
};
const get = (path: string, bearer?: string) =>
  new NextRequest(`http://localhost${path}`, { headers: bearer ? { authorization: `Bearer ${bearer}` } : {} });
const ctx = (themeId: string) => ({ params: Promise.resolve({ themeId }) });

async function user(id: string) {
  const now = new Date();
  await db.insert(schema.user).values({ id, name: id.toUpperCase(), email: `${id}@x.test`, emailVerified: true, image: null, createdAt: now, updatedAt: now }).onConflictDoNothing();
}
async function app(clientId: string, over: Partial<typeof schema.oauthApp.$inferInsert> = {}) {
  const now = new Date();
  await db.insert(schema.oauthApp).values({
    id: `app-${clientId}`, name: clientId, clientId, clientSecretHash: await hashSecret(SECRET),
    redirectUris: ["http://localhost:4000/cb"], scopes: ["themes:read", "profile:read"], isActive: true, isService: false,
    createdAt: now, updatedAt: now, ...over,
  });
}
const serviceToken = async (scope?: string) => {
  const r = await token(form({ grant_type: "client_credentials", client_id: "svc", client_secret: SECRET, ...(scope ? { scope } : {}) }));
  return { status: r.status, body: await r.json() };
};

beforeEach(async () => {
  ({ db } = await createTestDb());
  h.db = db;
  await user("alice");
  await user("bob");
  await app("svc", { isService: true, redirectUris: [], scopes: ["themes:read:all"] });
  await app("web");
  await themes.createTheme(db as never, { actorId: "alice", name: "A1", styles } as never);
  await themes.createTheme(db as never, { actorId: "bob", name: "B1", styles } as never);
  const now = new Date();
  await db.insert(schema.theme).values({
    id: "sys-1", userId: null, source: "BUILT_IN", name: "Système", description: null, styles, metadata: {}, isDefault: false,
    currentRevision: 1, currentVersion: null, deletedAt: null, createdAt: now, updatedAt: now,
  } as never);
});

describe("client_credentials : application de service (serveur à serveur)", () => {
  it("délivre un jeton sans utilisateur ni jeton de renouvellement, valable 1 h", async () => {
    const { status, body } = await serviceToken();
    expect(status).toBe(200);
    expect(body).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "themes:read:all" });
    expect(body.refresh_token).toBeUndefined();
    const rows = await db.select().from(schema.oauthToken);
    expect(rows[0]).toMatchObject({ userId: null, refreshTokenHash: null });
  });

  it("refusé : secret incorrect (401), application non service, portée non accordée", async () => {
    const bad = await token(form({ grant_type: "client_credentials", client_id: "svc", client_secret: "nope" }));
    expect(bad.status).toBe(401);
    const notService = await token(form({ grant_type: "client_credentials", client_id: "web", client_secret: SECRET }));
    expect(notService.status).toBe(400);
    expect((await notService.json()).error).toBe("unauthorized_client");
    expect((await serviceToken("profile:read")).body.error).toBe("invalid_scope");
    expect((await serviceToken("themes:read:all themes:read")).body.error).toBe("invalid_scope"); // pas accordé à l'application
  });

  it("une application de service ne peut pas passer par l'autorisation d'un utilisateur", async () => {
    const code = await token(form({ grant_type: "authorization_code", client_id: "svc", client_secret: SECRET, code: "x", redirect_uri: "http://localhost:4000/cb" }));
    expect((await code.json()).error).toBe("unauthorized_client");
    const refresh = await token(form({ grant_type: "refresh_token", client_id: "svc", client_secret: SECRET, refresh_token: "x" }));
    expect((await refresh.json()).error).toBe("unauthorized_client");
    const auth = await authorize(get("/api/oauth/authorize?client_id=svc&redirect_uri=http://localhost:4000/cb&response_type=code&scope=themes:read:all"));
    expect((await auth.json()).error).toBe("unauthorized_client");
  });

  it("la portée themes:read:all ne s'obtient jamais par l'écran d'autorisation d'un utilisateur", async () => {
    const r = await authorize(get("/api/oauth/authorize?client_id=web&redirect_uri=http://localhost:4000/cb&response_type=code&scope=themes:read:all"));
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe("invalid_scope");
  });
});

describe("API v1 avec un jeton de service (themes:read:all)", () => {
  it("lit les thèmes de TOUS les utilisateurs et les thèmes système, avec leur auteur", async () => {
    const t = (await serviceToken()).body.access_token as string;
    const all = (await (await listThemes(get("/api/v1/themes?scope=all", t))).json()).data as any[];
    expect(all.map((x) => x.name).sort()).toEqual(["A1", "B1", "Système"]);
    const byName = Object.fromEntries(all.map((x) => [x.name, x]));
    expect(byName.A1.author).toEqual({ id: "alice", name: "ALICE" });
    expect(byName.B1.author).toEqual({ id: "bob", name: "BOB" });
    expect(byName["Système"].author).toBeNull();
    const users = (await (await listThemes(get("/api/v1/themes?scope=users", t))).json()).data as any[];
    expect(users.map((x) => x.name).sort()).toEqual(["A1", "B1"]);
    const sys = (await (await listThemes(get("/api/v1/themes?scope=system", t))).json()).data as any[];
    expect(sys.map((x) => x.name)).toEqual(["Système"]);
  });

  it("lecture individuelle, versions : possibles pour n'importe quel thème ; scope=mine n'a pas de sens pour un service", async () => {
    const t = (await serviceToken()).body.access_token as string;
    const bobId = ((await db.select().from(schema.theme)).find((x) => x.name === "B1"))!.id;
    expect((await getTheme(get(`/api/v1/themes/${bobId}`, t), ctx(bobId))).status).toBe(200);
    expect((await listVersions(get(`/api/v1/themes/${bobId}/versions`, t), ctx(bobId))).status).toBe(200);
    expect((await listThemes(get("/api/v1/themes?scope=mine", t))).status).toBe(400);
    expect((await listThemes(get("/api/v1/themes", t))).status).toBe(400); // défaut = mine
  });

  it("un jeton d'utilisateur reste limité à ses thèmes : scope=users refusé (403), thème d'autrui introuvable", async () => {
    const userTok = "user-token";
    const { generateSecureToken, hashToken } = await import("@/lib/oauth");
    void generateSecureToken;
    await db.insert(schema.oauthToken).values({
      id: "t1", accessTokenHash: hashToken(userTok), refreshTokenHash: null, appId: "app-web", userId: "alice", scopes: ["themes:read"],
      accessTokenExpiresAt: new Date(Date.now() + 3600_000), refreshTokenExpiresAt: null, createdAt: new Date(), updatedAt: new Date(),
    });
    expect((await listThemes(get("/api/v1/themes?scope=users", userTok))).status).toBe(403);
    const mine = (await (await listThemes(get("/api/v1/themes?scope=all", userTok))).json()).data as any[];
    expect(mine.map((x) => x.name).sort()).toEqual(["A1", "Système"]);
    const bobId = ((await db.select().from(schema.theme)).find((x) => x.name === "B1"))!.id;
    expect((await getTheme(get(`/api/v1/themes/${bobId}`, userTok), ctx(bobId))).status).toBe(404);
  });

  it("jeton expiré ou révoqué : 401 ; /me refusé à un service (pas d'utilisateur)", async () => {
    const t = (await serviceToken()).body.access_token as string;
    expect((await me(get("/api/v1/me", t))).status).toBe(403); // portée profile:read absente
    await db.update(schema.oauthToken).set({ revokedAt: new Date() });
    expect((await listThemes(get("/api/v1/themes?scope=all", t))).status).toBe(401);
    const t2 = (await serviceToken()).body.access_token as string;
    await db.update(schema.oauthToken).set({ accessTokenExpiresAt: new Date(Date.now() - 1000) });
    expect((await listThemes(get("/api/v1/themes?scope=all", t2))).status).toBe(401);
  });
});
