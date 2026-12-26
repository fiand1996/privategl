/**
 * Formats lowercase/snake_case WD-Tagger character slugs into clean Title Case names
 * (e.g. "hu_tao_(genshin_impact)" -> "Hu Tao (Genshin Impact)").
 */
export function formatCharacterDisplayName(rawName: string): string {
  const spaced = rawName.replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (!spaced) return "";
  return spaced.replace(/(^|[\s\-(/])([a-z])/g, (_match, prefix: string, ch: string) => {
    return `${prefix}${ch.toUpperCase()}`;
  });
}
