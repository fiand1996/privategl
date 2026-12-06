import { existsSync, readdirSync } from "node:fs";
import { copyFile, rename, unlink } from "node:fs/promises";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import { BadRequestError, ForbiddenError } from "../../../common/errors/index.js";

export function isReadOnlyFsError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  return code === "EROFS" || code === "EACCES" || code === "EPERM";
}

export async function moveFileSafely(src: string, dest: string): Promise<void> {
  try {
    await rename(src, dest);
  } catch (err: unknown) {
    if ((err as { code?: string })?.code === "EXDEV") {
      await copyFile(src, dest);
      await unlink(src);
      return;
    }
    throw err;
  }
}

/**
 * Resolves a relative subpath inside `rootDir`, preserving the exact raw bytes
 * on disk while falling back to NFC-equivalent directory matching if the client
 * sent a differently normalized Unicode form (e.g. NFC vs macOS NFD).
 */
export function resolveDiskSubpath(rootDir: string, targetSubPath?: string): string {
  const candidate = targetSubPath ? resolve(rootDir, targetSubPath) : rootDir;

  // Strict security whitelist: prevent path traversal attacks (including sibling-prefix bypass)
  if (candidate !== rootDir && !candidate.startsWith(rootDir + sep)) {
    throw new ForbiddenError("Access Denied: Path traversal attempt outside library root");
  }

  if (existsSync(candidate)) {
    return candidate;
  }

  if (!targetSubPath) {
    throw new BadRequestError(`Path does not exist on disk: ${candidate}`);
  }

  const relSegments = relative(rootDir, candidate).split(sep).filter(Boolean);
  let currentDir = rootDir;

  for (let i = 0; i < relSegments.length; i++) {
    const seg = relSegments[i]!;
    const direct = join(currentDir, seg);
    if (existsSync(direct)) {
      currentDir = direct;
      continue;
    }

    const segNfc = seg.normalize("NFC");
    let matchedName: string | null = null;
    try {
      const entries = readdirSync(currentDir, { withFileTypes: true });
      const needDir = i < relSegments.length - 1;
      for (const entry of entries) {
        if (needDir && !entry.isDirectory()) continue;
        if (entry.name.normalize("NFC") === segNfc) {
          matchedName = entry.name;
          break;
        }
      }
    } catch {
      // ignore read failure and fall through to BadRequestError
    }

    if (!matchedName) {
      throw new BadRequestError(`Path does not exist on disk: ${candidate}`);
    }
    currentDir = join(currentDir, matchedName);
  }

  if (currentDir !== rootDir && !currentDir.startsWith(rootDir + sep)) {
    throw new ForbiddenError("Access Denied: Path traversal attempt outside library root");
  }

  return currentDir;
}

export function resolveUniqueFilePath(
  dirPath: string,
  desiredFilename: string
): { destPath: string; finalFilename: string; renamed: boolean } {
  const cleanName = basename(desiredFilename);
  const ext = extname(cleanName);
  const stem = basename(cleanName, ext);

  let candidate = cleanName;
  let counter = 1;
  while (existsSync(join(dirPath, candidate))) {
    candidate = `${stem} (${counter})${ext}`;
    counter++;
  }

  return {
    destPath: join(dirPath, candidate),
    finalFilename: candidate,
    renamed: candidate !== cleanName,
  };
}
