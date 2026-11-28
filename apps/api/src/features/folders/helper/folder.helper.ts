import { existsSync } from "node:fs";
import { copyFile, rename, unlink } from "node:fs/promises";
import { basename, extname, join } from "node:path";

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

export function resolveUniqueFilePath(
  dirPath: string,
  desiredFilename: string
): { destPath: string; finalFilename: string; renamed: boolean } {
  const cleanName = basename(desiredFilename).normalize("NFC");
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
