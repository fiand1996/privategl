import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { copyFile, cp, readdir, rename, rm, unlink } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { BadRequestError, ForbiddenError } from "../../../common/errors/index.js";

const OS_JUNK_FILENAMES = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);

export function isReadOnlyFsError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  return code === "EROFS" || code === "EACCES" || code === "EPERM";
}

export function isCaseInsensitiveFs(): boolean {
  return process.platform === "darwin" || process.platform === "win32";
}

export function pathsEqualForFs(a: string, b: string): boolean {
  const normA = resolve(a).normalize("NFC");
  const normB = resolve(b).normalize("NFC");
  if (normA === normB) return true;
  if (isCaseInsensitiveFs()) {
    return normA.toLowerCase() === normB.toLowerCase();
  }
  return false;
}

export function isSameOrDescendantPath(ancestorDir: string, candidateDir: string): boolean {
  if (pathsEqualForFs(ancestorDir, candidateDir)) return true;
  const normAncestor = resolve(ancestorDir).normalize("NFC");
  const normCandidate = resolve(candidateDir).normalize("NFC");
  if (isCaseInsensitiveFs()) {
    const ancLower = normAncestor.toLowerCase();
    const candLower = normCandidate.toLowerCase();
    return candLower.startsWith(ancLower.endsWith(sep) ? ancLower : ancLower + sep);
  }
  return normCandidate.startsWith(normAncestor.endsWith(sep) ? normAncestor : normAncestor + sep);
}

export function validateSegmentName(rawName: string, label: string): string {
  const cleanName = rawName.trim();
  if (
    !cleanName ||
    cleanName === "." ||
    cleanName === ".." ||
    cleanName.startsWith(".") ||
    cleanName.includes("/") ||
    cleanName.includes("\\") ||
    cleanName.includes("\0")
  ) {
    throw new BadRequestError(`Invalid ${label}`);
  }
  if (Buffer.byteLength(cleanName, "utf8") > 255) {
    throw new BadRequestError(`${label} exceeds maximum 255-byte filesystem limit`);
  }
  return cleanName;
}

export async function moveFileSafely(src: string, dest: string): Promise<void> {
  if (pathsEqualForFs(src, dest) && src !== dest) {
    const tempPath = join(dirname(src), `.tmp-rename-${randomUUID()}${extname(src)}`);
    await rename(src, tempPath);
    try {
      await rename(tempPath, dest);
    } catch (err) {
      await rename(tempPath, src).catch(() => {});
      throw err;
    }
    return;
  }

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

export async function moveDirectorySafely(
  srcDir: string,
  destDir: string
): Promise<{ finalizeSourceCleanup: () => Promise<void> }> {
  if (pathsEqualForFs(srcDir, destDir) && srcDir !== destDir) {
    const tempDir = join(dirname(srcDir), `.tmp-dir-${randomUUID()}`);
    await rename(srcDir, tempDir);
    try {
      await rename(tempDir, destDir);
    } catch (err) {
      await rename(tempDir, srcDir).catch(() => {});
      throw err;
    }
    return { finalizeSourceCleanup: async () => {} };
  }

  try {
    await rename(srcDir, destDir);
    return { finalizeSourceCleanup: async () => {} };
  } catch (err: unknown) {
    if ((err as { code?: string })?.code === "EXDEV") {
      await cp(srcDir, destDir, {
        recursive: true,
        preserveTimestamps: true,
        errorOnExist: true,
      });
      return {
        finalizeSourceCleanup: async () => {
          await rm(srcDir, { recursive: true, force: true });
        },
      };
    }
    throw err;
  }
}

export interface DirectoryTreeInspection {
  subdirectoriesCount: number;
  mediaFileCount: number;
  nonMediaFiles: string[];
  osJunkCount: number;
}

export async function inspectDirectoryTree(
  rootDir: string,
  isSupportedMediaExt: (ext: string) => boolean
): Promise<DirectoryTreeInspection> {
  let subdirectoriesCount = 0;
  let mediaFileCount = 0;
  let osJunkCount = 0;
  const nonMediaFiles: string[] = [];

  const stack = [rootDir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const fullPath = join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".")) {
          osJunkCount++;
        } else {
          subdirectoriesCount++;
          stack.push(fullPath);
        }
        continue;
      }
      if (!entry.isFile()) continue;

      if (OS_JUNK_FILENAMES.has(entry.name) || entry.name.startsWith("._")) {
        osJunkCount++;
        continue;
      }

      const ext = extname(entry.name).toLowerCase();
      if (isSupportedMediaExt(ext)) {
        mediaFileCount++;
      } else {
        nonMediaFiles.push(relative(rootDir, fullPath).split(sep).join("/"));
      }
    }
  }

  return {
    subdirectoriesCount,
    mediaFileCount,
    nonMediaFiles,
    osJunkCount,
  };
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

export function resolveUniqueDirectoryPath(
  parentDirPath: string,
  desiredName: string
): { destPath: string; finalName: string; renamed: boolean } {
  const cleanName = basename(desiredName);
  let candidate = cleanName;
  let counter = 1;
  while (existsSync(join(parentDirPath, candidate))) {
    candidate = `${cleanName} (${counter})`;
    counter++;
  }
  return {
    destPath: join(parentDirPath, candidate),
    finalName: candidate,
    renamed: candidate !== cleanName,
  };
}

export function deduplicateAncestorDirectories(dirPaths: string[]): string[] {
  const sorted = Array.from(new Set(dirPaths)).sort(
    (a, b) => a.length - b.length
  );
  const result: string[] = [];
  for (const candidate of sorted) {
    if (!result.some((ancestor) => isSameOrDescendantPath(ancestor, candidate))) {
      result.push(candidate);
    }
  }
  return result;
}
