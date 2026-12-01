export const CARTO_LIGHT_TILE_URL =
  "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png";

export const CARTO_TILE_ATTRIBUTION =
  '&copy; OpenStreetMap contributors &copy; CARTO';

/**
 * Optional CARTO Basemaps key, one value per environment.
 * A development key must be restricted to localhost.
 * A production key must never be copied into local configuration.
 * An empty value keeps the existing provider URL unchanged.
 */
export function cartoTileUrl(rawKey: string | null | undefined): string {
  const key = rawKey?.trim() ?? "";
  if (!key) return CARTO_LIGHT_TILE_URL;
  return `${CARTO_LIGHT_TILE_URL}?key=${encodeURIComponent(key)}`;
}
