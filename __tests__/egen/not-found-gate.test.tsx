// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NotFoundGate } from "@/components/egen/not-found-gate";
import { resetEgenSession, setEgenConnected, setEgenStandalone } from "@/lib/egen/session";

const client = (notFound = vi.fn(async () => undefined), has = true) => ({ connected: true, has: () => has, navigation: { notFound } }) as never;
const wrapper = (container: HTMLElement) => container.querySelector("[data-egen-not-found]") as HTMLElement;
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

beforeEach(() => {
  window.history.replaceState({}, "", "/themes/inconnu?a=1");
});
afterEach(() => {
  cleanup();
  resetEgenSession();
});

describe("NotFoundGate : la 404 de l'app n'apparaît jamais embarquée", () => {
  it("embarquée et connectée : demande la 404 du Core avec le chemin courant, ne montre pas la sienne", async () => {
    const notFound = vi.fn(async () => undefined);
    const { container } = render(
      <NotFoundGate>
        <p>404 de l'app</p>
      </NotFoundGate>
    );
    await act(async () => setEgenConnected(client(notFound)));
    await flush();
    expect(notFound).toHaveBeenCalledWith("/themes/inconnu?a=1");
    expect(wrapper(container).hasAttribute("data-egen-visible")).toBe(false);
  });

  it("en attente de la connexion : rien n'est demandé, la 404 reste masquée (pas d'éclair)", async () => {
    const { container } = render(
      <NotFoundGate>
        <p>404 de l'app</p>
      </NotFoundGate>
    );
    await flush();
    expect(wrapper(container).hasAttribute("data-egen-visible")).toBe(false);
    expect(container.querySelector("style")?.textContent).toContain("html.egen-embedded [data-egen-not-found]:not([data-egen-visible])");
  });

  it("autonome : la 404 de l'app s'affiche", async () => {
    const { container } = render(
      <NotFoundGate>
        <p>404 de l'app</p>
      </NotFoundGate>
    );
    await act(async () => setEgenStandalone());
    expect(wrapper(container).hasAttribute("data-egen-visible")).toBe(true);
    expect(container.textContent).toContain("404 de l'app");
  });

  it("le Core ne peut pas la prendre (capacité refusée ou erreur) : repli sur la 404 de l'app", async () => {
    for (const c of [client(undefined, false), client(vi.fn(async () => Promise.reject(new Error("RATE_LIMITED"))))]) {
      const { container, unmount } = render(
        <NotFoundGate>
          <p>404 de l'app</p>
        </NotFoundGate>
      );
      await act(async () => setEgenConnected(c));
      await flush();
      expect(wrapper(container).hasAttribute("data-egen-visible")).toBe(true);
      unmount();
      resetEgenSession();
    }
  });

  it("marque le document comme embarqué dès l'analyse du HTML (script bloquant)", () => {
    const { container } = render(
      <NotFoundGate>
        <p>x</p>
      </NotFoundGate>
    );
    const script = container.querySelector("script")?.innerHTML ?? "";
    expect(script).toContain("window.self!==window.top");
    expect(script).toContain("egen-embedded");
  });
});
