import { describe, expect, it } from "vitest";

import { currentPath } from "@/lib/egen/navigation";

describe("currentPath : page courante annoncée au Core", () => {
  it("chemin seul, avec requête, et valeurs par défaut", () => {
    expect(currentPath("/editor/theme", "")).toBe("/editor/theme");
    expect(currentPath("/editor/theme", "?tab=colors")).toBe("/editor/theme?tab=colors");
    expect(currentPath("/themes", "sort=new")).toBe("/themes?sort=new");
    expect(currentPath(null, null)).toBe("/");
    expect(currentPath("relatif", undefined)).toBe("/");
  });
});
