"use client";

import { connectToEgen, type EgenClient } from "@egen-civitas/esm-embed-client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

import { EGEN_MODULE_NAME } from "@/lib/egen/manifest";
import { currentPath } from "@/lib/egen/navigation";
import { setCoreNotifier } from "@/lib/egen/notify-bridge";
import { resetEgenSession, setEgenConnected, setEgenStandalone } from "@/lib/egen/session";

/** Capacités demandées au Core (l'opérateur approuve le plafond ; le refus est géré sans erreur). */
const CAPABILITIES = ["locale", "navigation", "notifications", "events"] as const;

async function loadHostOrigins(): Promise<string[]> {
  try {
    const response = await fetch("/api/egen/host-origins", { cache: "no-store" });
    const body = (await response.json()) as { hostOrigins?: unknown };
    return Array.isArray(body.hostOrigins)
      ? body.hostOrigins.filter((o): o is string => typeof o === "string")
      : [];
  } catch {
    return [];
  }
}

/**
 * Intégration au Core EGEN via le SDK `esm-embed-client` (protocole v2). Ne rend rien ; sans effet hors iframe.
 * - navigation partagée : annonce la page courante, applique les `goto` du Core avec le routeur Next ;
 * - langue : suit la langue de l'interface du Core ;
 * - notifications : le Core est l'afficheur (un seul toast, jamais de doublon).
 */
export function EgenIntegration() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const clientRef = useRef<EgenClient | null>(null);
  // `notify` du SDK : à appeler à chaque changement de page côté app (voir `egen.navigation.bind`).
  const notifyRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (window.self === window.top) {
      setEgenStandalone(); // hors du Core : mode autonome, rien à connecter
      return;
    }
    let cancelled = false;
    const offs: Array<() => void> = [];
    // `onChange` / `onGoto` renvoient une promesse de désabonnement : on la résout au nettoyage.
    const track = (unsubscribe: Promise<() => void>) => {
      offs.push(
        () =>
          void unsubscribe.then(
            (off) => off(),
            () => undefined
          )
      );
    };

    void (async () => {
      const hostOrigins = await loadHostOrigins();
      if (cancelled) return;
      if (hostOrigins.length === 0) return setEgenStandalone(); // embarquée sans origine publiée : pas de Core à qui parler
      const egen = await connectToEgen({
        moduleName: EGEN_MODULE_NAME,
        hostOrigins,
        capabilities: [...CAPABILITIES],
      });
      if (cancelled) {
        egen.close();
        return;
      }
      clientRef.current = egen;
      if (!egen.connected) return setEgenStandalone();
      setEgenConnected(egen);

      if (egen.coreDisplaysNotifications) {
        setCoreNotifier((toast) => void egen.notify(toast).catch(() => undefined));
      }
      if (egen.has("locale")) {
        const apply = (locale: string) => {
          if (locale) document.documentElement.lang = locale;
        };
        void egen.locale.get().then(apply, () => undefined);
        track(egen.locale.onChange(apply));
      }
      if (egen.has("navigation")) {
        // Navigation partagée dans les deux sens : une seule implémentation, celle du SDK. Les pages inconnues ne passent
        // pas par `isKnown` : Next rend `app/not-found.tsx`, dont la porte (`NotFoundGate`) délègue la 404 au Core.
        const stop = await egen.navigation.bind({
          current: () => currentPath(window.location.pathname, window.location.search),
          go: (path) => router.push(path),
          watch: (notify) => {
            notifyRef.current = notify;
            return () => {
              notifyRef.current = null;
            };
          },
          title: () => document.title,
        });
        if (cancelled) stop();
        else offs.push(stop);
      }
    })();

    return () => {
      cancelled = true;
      resetEgenSession();
      setCoreNotifier(null);
      offs.forEach((off) => off());
      clientRef.current?.close();
      clientRef.current = null;
    };
  }, [router]);

  // Changement de route côté app (clic, retour, redirection) : le SDK annonce la page courante au Core.
  useEffect(() => {
    notifyRef.current?.();
  }, [pathname, search]);

  return null;
}
