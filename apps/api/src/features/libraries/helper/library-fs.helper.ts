import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, parse, resolve, sep } from "node:path";
import type {
  BrowseFilesystemResponse,
  FilesystemDirectoryEntry,
  FilesystemShortcut,
} from "@repo/contracts";
import { BadRequestError } from "../../../common/errors/index.js";

const LINUX_SYSTEM_ROOT_DIRS = new Set([
  "proc",
  "sys",
  "dev",
  "run",
  "boot",
  "lost+found",
]);

function buildPathBreadcrumbs(targetPath: string): { name: string; path: string }[] {
  if (!targetPath) return [];
  const parsed = parse(targetPath);
  const root = parsed.root;
  const rel = targetPath.slice(root.length);
  const parts = rel ? rel.split(sep).filter(Boolean) : [];
  const crumbs: { name: string; path: string }[] = [
    { name: root || "/", path: root || "/" },
  ];

  let accum = root;
  for (const part of parts) {
    accum = accum.endsWith(sep) ? `${accum}${part}` : `${accum}${sep}${part}`;
    crumbs.push({ name: part, path: accum });
  }
  return crumbs;
}

function collectExistingShortcuts(): FilesystemShortcut[] {
  const candidates: { label: string; rawPath: string }[] =
    process.platform === "win32"
      ? [{ label: "Home", rawPath: homedir() }]
      : [
          { label: "Root (/)", rawPath: "/" },
          { label: "Home", rawPath: homedir() },
          { label: "/photos", rawPath: "/photos" },
          { label: "/media", rawPath: "/media" },
          { label: "/mnt", rawPath: "/mnt" },
          { label: "/data", rawPath: "/data" },
          { label: "/srv", rawPath: "/srv" },
          { label: "/Volumes", rawPath: "/Volumes" },
        ];

  const seen = new Set<string>();
  const shortcuts: FilesystemShortcut[] = [];
  for (const item of candidates) {
    if (!item.rawPath) continue;
    const resolved = resolve(item.rawPath);
    if (seen.has(resolved) || !existsSync(resolved)) continue;
    seen.add(resolved);
    shortcuts.push({ label: item.label, path: resolved });
  }
  return shortcuts;
}

async function listWindowsDrives(): Promise<FilesystemDirectoryEntry[]> {
  const drives: FilesystemDirectoryEntry[] = [];
  for (let code = 67; code <= 90; code++) {
    const driveRoot = `${String.fromCharCode(code)}:\\`;
    if (existsSync(driveRoot)) {
      drives.push({ name: driveRoot, path: driveRoot });
    }
  }
  return drives;
}

/**
 * Lists subdirectories on the host/container filesystem for Admin library selection.
 * Preserves raw OS directory names without Unicode NFC mutation.
 */
export async function browseServerFilesystem(
  rawTargetPath?: string
): Promise<BrowseFilesystemResponse> {
  const trimmed = rawTargetPath?.trim() ?? "";
  const shortcuts = collectExistingShortcuts();

  if (process.platform === "win32" && !trimmed) {
    const drives = await listWindowsDrives();
    return {
      currentPath: "",
      parentPath: null,
      breadcrumbs: [],
      shortcuts,
      directories: drives,
    };
  }

  const defaultRoot = process.platform === "win32" ? resolve(homedir()) : "/";
  const currentPath = trimmed ? resolve(trimmed) : defaultRoot;

  if (!existsSync(currentPath)) {
    throw new BadRequestError(`Directory path does not exist on disk: ${currentPath}`);
  }

  const targetStat = await stat(currentPath).catch(() => null);
  if (!targetStat || !targetStat.isDirectory()) {
    throw new BadRequestError(`Target path is not a directory: ${currentPath}`);
  }

  const parsed = parse(currentPath);
  const isFsRoot = currentPath === parsed.root;
  const parentPath = isFsRoot
    ? process.platform === "win32"
      ? ""
      : null
    : parsed.dir;

  const entries = await readdir(currentPath, { withFileTypes: true }).catch(() => {
    throw new BadRequestError(`Unable to read directory: ${currentPath}`);
  });

  const directories: FilesystemDirectoryEntry[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "$RECYCLE.BIN") continue;
    if (isFsRoot && process.platform === "linux" && LINUX_SYSTEM_ROOT_DIRS.has(entry.name)) {
      continue;
    }

    let isDir = entry.isDirectory();
    if (!isDir && entry.isSymbolicLink()) {
      const linkStat = await stat(join(currentPath, entry.name)).catch(() => null);
      isDir = Boolean(linkStat?.isDirectory());
    }
    if (!isDir) continue;

    directories.push({
      name: entry.name,
      path: join(currentPath, entry.name),
    });
  }

  directories.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
  );

  return {
    currentPath,
    parentPath,
    breadcrumbs: buildPathBreadcrumbs(currentPath),
    shortcuts,
    directories,
  };
}
