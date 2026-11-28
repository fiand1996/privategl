import { extname, posix, sep } from "node:path";

export function sanitizeZipFilename(rawName: string, fallback = "media"): string {
  const base = rawName.replace(/\.zip$/i, "").trim();
  const withoutControlChars = Array.from(base, (ch) =>
    ch.charCodeAt(0) < 32 ? "_" : ch
  ).join("");
  const cleaned = withoutControlChars.replace(/[<>:"/\\|?*]+/g, "_").trim();
  return `${cleaned || fallback}.zip`;
}

export function buildContentDisposition(filename: string): string {
  const asciiFallback = filename.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
  const encoded = encodeURIComponent(filename);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export function deduplicateEntryName(rawEntryName: string, usedNames: Set<string>): string {
  // Always use POSIX forward slashes inside ZIP archives
  const normalized = rawEntryName.split(sep).join("/").replace(/^\/+/, "");
  if (!usedNames.has(normalized)) {
    usedNames.add(normalized);
    return normalized;
  }

  const dir = posix.dirname(normalized);
  const base = posix.basename(normalized);
  const ext = extname(base);
  const stem = base.slice(0, base.length - ext.length);

  let counter = 1;
  while (true) {
    const candidateBase = `${stem} (${counter})${ext}`;
    const candidate = dir === "." ? candidateBase : `${dir}/${candidateBase}`;
    if (!usedNames.has(candidate)) {
      usedNames.add(candidate);
      return candidate;
    }
    counter++;
  }
}
