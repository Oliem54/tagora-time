const FILE_NAME = /^(recto|verso)-\d+\.(jpg|jpeg|png|webp)$/;

export function permisPhotoObjectPrefix(employeeId: number) {
  return `permis/${employeeId}/`;
}

export function permisPhotoDeletionAllowed(employeeId: number, path: string) {
  if (!Number.isInteger(employeeId) || employeeId < 1) return false;
  const normalized = path.trim().replace(/^\/+/, "");
  if (normalized.includes("..") || normalized.includes("\\")) return false;
  const prefix = permisPhotoObjectPrefix(employeeId);
  if (!normalized.startsWith(prefix)) return false;
  return FILE_NAME.test(normalized.slice(prefix.length));
}

function normalizePermisPath(value: string) {
  let path = value.split("?")[0] ?? "";
  try {
    path = decodeURIComponent(path);
  } catch {
    return null;
  }
  return path.replace(/^\/+/, "");
}

export function permisPhotoPathFromReference(employeeId: number, value: string) {
  const trimmed = value.trim();
  const candidates: string[] = [];
  try {
    const parsed = new URL(trimmed, "https://horora.local");
    const queryPath = parsed.searchParams.get("path");
    if (queryPath) candidates.push(queryPath);
  } catch {
    // A raw storage path is handled below.
  }
  const marker = "/photos-dossiers/";
  const markerAt = trimmed.indexOf(marker);
  if (markerAt >= 0) candidates.push(trimmed.slice(markerAt + marker.length));
  candidates.push(trimmed);
  for (const candidate of candidates) {
    const path = normalizePermisPath(candidate);
    if (path && permisPhotoDeletionAllowed(employeeId, path)) return path;
  }
  return null;
}
