import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { CONFIG } from "../../../common/config/index.js";

const ENCRYPTION_PREFIX = "v1:";

function deriveSecretKey(): Buffer {
  return createHash("sha256").update(CONFIG.JWT_SECRET).digest();
}

/**
 * Encrypts a provider API key with AES-256-GCM before storing in SQLite.
 */
export function encryptSecret(plainText: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveSecretKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plainText, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${ENCRYPTION_PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypts a stored AES-256-GCM secret, returning null if empty or malformed.
 */
export function decryptSecret(stored: string | null | undefined): string | null {
  if (!stored) return null;
  if (!stored.startsWith(ENCRYPTION_PREFIX)) {
    return stored;
  }

  const parts = stored.slice(ENCRYPTION_PREFIX.length).split(":");
  if (parts.length !== 3) return null;

  try {
    const iv = Buffer.from(parts[0], "base64");
    const tag = Buffer.from(parts[1], "base64");
    const payload = Buffer.from(parts[2], "base64");
    const decipher = createDecipheriv("aes-256-gcm", deriveSecretKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(payload), decipher.final()]).toString(
      "utf8"
    );
  } catch {
    return null;
  }
}
