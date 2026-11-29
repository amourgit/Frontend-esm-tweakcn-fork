// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
let pathname = "/editor/theme";
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(search),
}));

let adapter: any;
const stop = vi.fn();
const egen: any = {
  connected: true,
  coreDisplaysNotifications: false,
  has: (cap: string) => cap === "navigation",
  close: vi.fn(),
  navigation: {
    bind: vi.fn(async (a: unknown) => {
      adapter = a;
      return stop;
    }),
  },
};
const connectToEgen = vi.fn(async () => egen);
vi.mock("@egen-civitas/esm-embed-client", () => ({ connectToEgen: (...args: unknown[]) => (connectToEgen as any)(...args) }));

import { EgenIntegration } from "@/components/egen/egen-integration";
import { getEgenSession, resetEgenSession } from "@/lib/egen/session";

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const originsFetch = (hostOrigins: string[]) => vi.fn(async () => ({ json: async () => ({ hostOrigins }) }));

function embed(inIframe: boolean) {
  Object.defineProperty(window, "top", { value: inIframe ? {} : window, configurable: true });
}

beforeEach(() => {
  embed(true);
  pathname = "/editor/theme";
  search = "";
  window.history.replaceState({}, "", "/editor/theme");
  vi.stubGlobal("fetch", originsFetch(["https://egen.exemple.org"]));
});
afterEach(() => {
  cleanup();
  resetEgenSession();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  embed(false);
});

describe("EgenIntegration : navigation partagée par le SDK (navigation.bind)", () => {
  it("hors iframe : aucune connexion, l'app est autonome", async () => {
    embed(false);
    render(<EgenIntegration />);
    await flush();
    expect(connectToEgen).not.toHaveBeenCalled();
    expect(getEgenSession().state).toBe("standalone");
  });

  it("embarquée sans origine publiée : autonome (pas de Core à qui parler)", async () => {
    vi.stubGlobal("fetch", originsFetch([]));
    render(<EgenIntegration />);
    await flush();
    expect(connectToEgen).not.toHaveBeenCalled();
    expect(getEgenSession().state).toBe("standalone");
  });

  it("connecte et confie toute la navigation au SDK : une seule implémentation", async () => {
    render(<EgenIntegration />);
    await flush();
    expect(connectToEgen).toHaveBeenCalledWith(expect.objectContaining({ moduleName: "@civitas/esm-tweakcn-app", hostOrigins: ["https://egen.exemple.org"] }));
    expect(egen.navigation.bind).toHaveBeenCalledTimes(1);
    expect(getEgenSession().state).toBe("connected");
  });

  it("adaptateur : page courante, routeur Next pour les goto, titre du document", async () => {
    render(<EgenIntegration />);
    await flush();
    window.history.replaceState({}, "", "/themes?sort=new");
    expect(adapter.current()).toBe("/themes?sort=new");
    adapter.go("/editor/theme?x=1");
    expect(push).toHaveBeenCalledWith("/editor/theme?x=1");
    document.title = "Theme Studio";
    expect(adapter.title()).toBe("Theme Studio");
    expect(adapter.isKnown).toBeUndefined(); // 404 : portée par app/not-found.tsx (NotFoundGate)
  });

  it("un changement de route Next prévient le SDK (watch → notify), qui annonce la page au Core", async () => {
    const view = render(<EgenIntegration />);
    await flush();
    const notify = vi.fn();
    const unwatch = adapter.watch(notify);
    notify.mockClear();
    pathname = "/themes";
    view.rerender(<EgenIntegration />);
    await flush();
    expect(notify).toHaveBeenCalled();
    unwatch();
    notify.mockClear();
    pathname = "/settings";
    view.rerender(<EgenIntegration />);
    await flush();
    expect(notify).not.toHaveBeenCalled(); // désabonné : plus d'annonce
  });

  it("au démontage : navigation arrêtée, client fermé", async () => {
    const view = render(<EgenIntegration />);
    await flush();
    view.unmount();
    expect(stop).toHaveBeenCalled();
    expect(egen.close).toHaveBeenCalled();
  });
});
