"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import { currentPath } from "@/lib/egen/navigation";
import {
  delegateNotFound,
  getEgenSession,
  getServerEgenSession,
  subscribeEgenSession,
} from "@/lib/egen/session";

/** Dans une iframe, la 404 de l'app reste masquée tant que le Core n'a pas répondu : jamais d'éclair de 404 locale. */
const HIDE_WHEN_EMBEDDED =
  "html.egen-embedded [data-egen-not-found]:not([data-egen-visible]){visibility:hidden}";
/** Exécuté pendant l'analyse du HTML (avant le premier affichage) : marque le document comme embarqué. */
const MARK_EMBEDDED =
  "try{if(window.self!==window.top)document.documentElement.classList.add('egen-embedded')}catch(e){document.documentElement.classList.add('egen-embedded')}";

/**
 * Contrat « page introuvable » (docs/integration-apps/17 §5 quater du Core) : embarquée, l'app ne montre JAMAIS sa
 * propre 404 — elle demande au Core d'afficher la sienne. Autonome, ou si le Core ne peut pas la prendre en charge
 * (capacité refusée, erreur), la 404 de l'app s'affiche normalement.
 */
export function NotFoundGate({ children }: { children: ReactNode }) {
  const session = useSyncExternalStore(subscribeEgenSession, getEgenSession, getServerEgenSession);
  const [delegation, setDelegation] = useState<"idle" | "done" | "failed">("idle");

  useEffect(() => {
    if (session.state !== "connected") return;
    let cancelled = false;
    void delegateNotFound(currentPath(window.location.pathname, window.location.search)).then(
      (taken) => {
        if (!cancelled) setDelegation(taken ? "done" : "failed");
      }
    );
    return () => {
      cancelled = true;
    };
  }, [session]);

  const showOwn404 = session.state === "standalone" || delegation === "failed";

  return (
    <div data-egen-not-found data-egen-visible={showOwn404 ? "" : undefined}>
      <style>{HIDE_WHEN_EMBEDDED}</style>
      <script dangerouslySetInnerHTML={{ __html: MARK_EMBEDDED }} />
      {children}
    </div>
  );
}
