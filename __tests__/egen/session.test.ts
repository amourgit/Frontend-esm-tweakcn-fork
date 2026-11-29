import { afterEach, describe, expect, it, vi } from "vitest";

import {
  delegateNotFound,
  getEgenSession,
  getServerEgenSession,
  resetEgenSession,
  setEgenConnected,
  setEgenStandalone,
  subscribeEgenSession,
} from "@/lib/egen/session";

afterEach(() => resetEgenSession());

const client = (over: Record<string, unknown> = {}) =>
  ({
    connected: true,
    has: (cap: string) => cap === "navigation",
    navigation: { notFound: vi.fn(async () => undefined) },
    ...over,
  }) as never;

describe("session EGEN", () => {
  it("démarre en attente ; l'instantané serveur est toujours en attente (SSR)", () => {
    expect(getEgenSession().state).toBe("pending");
    expect(getServerEgenSession().state).toBe("pending");
    expect(getServerEgenSession()).toBe(getServerEgenSession()); // référence stable (useSyncExternalStore)
  });

  it("notifie les abonnés à chaque changement d'état, et plus après désabonnement", () => {
    const listener = vi.fn();
    const off = subscribeEgenSession(listener);
    setEgenStandalone();
    expect(getEgenSession().state).toBe("standalone");
    setEgenConnected(client());
    expect(getEgenSession().state).toBe("connected");
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    resetEgenSession();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("delegateNotFound : contrat « page introuvable »", () => {
  it("connecté : le Core prend la main, avec le chemin signalé", async () => {
    const c = client();
    setEgenConnected(c);
    await expect(delegateNotFound("/themes/inconnu")).resolves.toBe(true);
    expect((c as unknown as { navigation: { notFound: ReturnType<typeof vi.fn> } }).navigation.notFound).toHaveBeenCalledWith("/themes/inconnu");
  });

  it("autonome ou en attente : l'app garde sa 404", async () => {
    await expect(delegateNotFound("/x")).resolves.toBe(false);
    setEgenStandalone();
    await expect(delegateNotFound("/x")).resolves.toBe(false);
  });

  it("capacité navigation refusée, hôte non connecté ou erreur : l'app garde sa 404", async () => {
    setEgenConnected(client({ has: () => false }));
    await expect(delegateNotFound("/x")).resolves.toBe(false);
    setEgenConnected(client({ connected: false }));
    await expect(delegateNotFound("/x")).resolves.toBe(false);
    setEgenConnected(client({ navigation: { notFound: vi.fn(async () => Promise.reject(new Error("RATE_LIMITED"))) } }));
    await expect(delegateNotFound("/x")).resolves.toBe(false);
  });
});
