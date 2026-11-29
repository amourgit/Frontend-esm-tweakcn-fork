import { describe, expect, it } from "vitest";
import { defaultThemeState } from "@/config/theme";
import { themeStylesInputSchema } from "@/types/theme";
import { extensionsOf, extensionsProblem } from "@/utils/extensions";
import { mergePresetWithDefaults } from "@/utils/theme-merge";
import { buildEgenTokensDocument, mergeImportedStyles, minimizeStyles, parseEgenTokensDocument } from "@/utils/tokens/export-json";
import { getTokenVars } from "@/utils/tokens/css-vars";
import { resolveTheme } from "@/utils/tokens/resolve";
import type { ThemeStyles } from "@/types/theme";

const ext = { billing: { plan: "pro", seats: 12 }, "x-tenant": ["a", "b"] };
const custom = { brand: { logo: { height: "32px" } }, meta: { owner: { team: "design" } } };
const rich = (): ThemeStyles =>
  ({ light: { ...defaultThemeState.styles.light }, dark: { ...defaultThemeState.styles.dark }, tokens: custom, ...ext }) as ThemeStyles;

describe("clés d'extension : conservées partout où un thème circule", () => {
  it("le schéma de sauvegarde ne supprime plus les clés inconnues (zod les effaçait en silence)", () => {
    const r = themeStylesInputSchema.safeParse(rich());
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(extensionsOf(r.data)).toEqual(ext);
    expect(r.data.tokens).toEqual(custom); // groupe personnalisé et meta structurée aussi
  });

  it("noms et contenus contrôlés (pas de clé dangereuse, pas de valeur non JSON, taille bornée)", () => {
    const bad = (extra: Record<string, unknown>) => themeStylesInputSchema.safeParse({ ...rich(), ...extra }).success;
    expect(bad({ "Bad Key": 1 })).toBe(false);
    expect(bad({ ok: { fn: () => 1 } })).toBe(false);
    expect(bad({ big: "x".repeat(300 * 1024) })).toBe(false);
    expect(extensionsProblem(JSON.parse('{"ext":{"__proto__":{"x":1}}}'))).toMatch(/key not allowed/);
  });

  it("charger un thème enregistré dans l'éditeur garde ses extensions (mergePresetWithDefaults)", () => {
    const merged = mergePresetWithDefaults({ light: {}, dark: {}, tokens: custom, ...ext });
    expect(extensionsOf(merged)).toEqual(ext);
    expect(merged.tokens).toEqual(custom);
  });

  it("un groupe de tokens personnalisé produit ses variables CSS", () => {
    const vars = Object.fromEntries(getTokenVars(rich()));
    expect(vars["--brand-logo-height"]).toBe("32px");
    expect(resolveTheme(rich()).tokens.brand).toEqual({ logo: { height: "32px" } });
  });

  it("document egen-tokens.json : export puis import sans perte ; minimisation et fusion les respectent", () => {
    const doc = buildEgenTokensDocument(rich());
    expect(doc.extensions).toEqual(ext);
    const parsed = parseEgenTokensDocument(JSON.parse(JSON.stringify(doc)));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(extensionsOf(parsed.styles)).toEqual(ext);
    expect((parsed.styles.tokens as Record<string, unknown>).brand).toEqual(custom.brand);
    expect(extensionsOf(minimizeStyles(rich()))).toEqual(ext);
    const merged = mergeImportedStyles(rich(), { light: {}, dark: {}, extra: { v: 1 } } as unknown as ThemeStyles);
    expect(extensionsOf(merged)).toEqual({ ...ext, extra: { v: 1 } });
  });

  it("sans extension : le document ne change pas (parité avec les fixtures existantes)", () => {
    const plain = { light: { ...defaultThemeState.styles.light }, dark: { ...defaultThemeState.styles.dark } } as ThemeStyles;
    expect(Object.keys(buildEgenTokensDocument(plain))).not.toContain("extensions");
  });

  it("import refusé si « extensions » est invalide", () => {
    expect(parseEgenTokensDocument({ light: {}, extensions: { "Bad Key": 1 } }).ok).toBe(false);
    expect(parseEgenTokensDocument({ light: {}, extensions: [1] }).ok).toBe(false);
  });
});
