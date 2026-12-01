import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CARTO_LIGHT_TILE_URL,
  CARTO_TILE_ATTRIBUTION,
  cartoTileUrl,
} from "@/app/lib/livraisons/carto-basemap.shared";

describe("CARTO basemap configuration", () => {
  it("keeps the current provider and attribution when no key is configured", () => {
    expect(cartoTileUrl(undefined)).toBe(CARTO_LIGHT_TILE_URL);
    expect(cartoTileUrl("   ")).toBe(CARTO_LIGHT_TILE_URL);
    expect(CARTO_TILE_ATTRIBUTION).toContain("OpenStreetMap");
    expect(CARTO_TILE_ATTRIBUTION).toContain("CARTO");
    expect(CARTO_LIGHT_TILE_URL).toContain("basemaps.cartocdn.com");
  });

  it("adds only an environment key and never a second provider", () => {
    expect(cartoTileUrl("localhost-development-key")).toBe(
      `${CARTO_LIGHT_TILE_URL}?key=localhost-development-key`
    );
    const map = readFileSync("src/app/components/livraisons/DayOperationsMap.tsx", "utf8");
    expect(map).toContain("cartoTileUrl(process.env.NEXT_PUBLIC_HORORA_CARTO_BASEMAP_KEY)");
    expect(map).toContain("CARTO_TILE_ATTRIBUTION");
    expect(map).not.toContain("tile.openstreetmap.org");
  });
});
