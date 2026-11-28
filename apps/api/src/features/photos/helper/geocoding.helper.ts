const regionDisplayNames = new Intl.DisplayNames(["en"], { type: "region" });

export function formatCountryName(countryCode: string): string {
  const code = countryCode.trim().toUpperCase();
  if (!code) return "Unknown";
  try {
    return regionDisplayNames.of(code) || code;
  } catch {
    return code;
  }
}

export function normalizeCoordinateKey(latitude: number, longitude: number): string {
  // ~110m grid key to avoid redundant spatial lookups for photos taken at the same spot
  return `${latitude.toFixed(3)},${longitude.toFixed(3)}`;
}

export function isValidGpsCoordinate(
  latitude: number | null,
  longitude: number | null
): boolean {
  if (typeof latitude !== "number" || typeof longitude !== "number") return false;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return false;
  if (Math.abs(latitude) < 0.0001 && Math.abs(longitude) < 0.0001) return false;
  return true;
}

export function extractAdminName(
  code: string | { name?: string } | null | undefined
): string | null {
  if (!code) return null;
  if (typeof code === "string") {
    const trimmed = code.trim();
    return trimmed && !/^\d+$/.test(trimmed) ? trimmed : null;
  }
  return code.name?.trim() || null;
}

export function formatLocationDisplay(
  city: string,
  state: string | null,
  country: string
): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const part of [city, state, country !== "Unknown" ? country : null]) {
    if (!part) continue;
    const normalized = part.trim();
    const key = normalized.toLowerCase();
    if (!normalized || seen.has(key)) continue;
    seen.add(key);
    parts.push(normalized);
  }
  return parts.join(", ");
}
