import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import QRCode from "qrcode";
import { eq } from "drizzle-orm";
import type {
  TwoFactorRecoveryCodesResponse,
  TwoFactorSetupResponse,
  TwoFactorStatusResponse,
} from "@repo/contracts";
import { CONFIG } from "../../../common/config/index.js";
import { db } from "../../../common/db/index.js";
import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { decryptSecret, encryptSecret, sha256 } from "../helper/auth-crypto.helper.js";
import { users, userTwoFactor, type UserRecord } from "../schema/auth.schema.js";

const log = createScopedLogger("TwoFactorService");

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const RECOVERY_CHARSET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
const RECOVERY_CODES_COUNT = 8;

interface ChallengePayload {
  purpose: string;
  userId: string;
}

function encodeBase32(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(raw: string): Buffer {
  const cleaned = raw.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function computeTotpAtCounter(secretBase32: string, counter: number): string {
  const key = decodeBase32(secretBase32);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

function verifyTotpCode(secretBase32: string, rawCode: string, window = 1): boolean {
  const normalized = rawCode.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(normalized)) return false;

  const currentStep = Math.floor(Date.now() / 1000 / TOTP_STEP_SECONDS);
  const candidateBuf = Buffer.from(normalized, "utf8");
  for (let delta = -window; delta <= window; delta++) {
    const expected = computeTotpAtCounter(secretBase32, currentStep + delta);
    const expectedBuf = Buffer.from(expected, "utf8");
    if (crypto.timingSafeEqual(candidateBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

function generateRecoveryCodes(): string[] {
  const codes: string[] = [];
  for (let i = 0; i < RECOVERY_CODES_COUNT; i++) {
    const bytes = crypto.randomBytes(8);
    let raw = "";
    for (let j = 0; j < 8; j++) {
      raw += RECOVERY_CHARSET[bytes[j] % RECOVERY_CHARSET.length];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

function normalizeRecoveryCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function parseHashes(rawJson: string): string[] {
  try {
    const parsed = JSON.parse(rawJson);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export class TwoFactorService {
  static isEnabledForUser(userId: string): boolean {
    const row = db
      .select({ enabled: userTwoFactor.enabled })
      .from(userTwoFactor)
      .where(eq(userTwoFactor.userId, userId))
      .get();
    return Boolean(row?.enabled);
  }

  static getStatus(userId: string): TwoFactorStatusResponse {
    const row = db
      .select()
      .from(userTwoFactor)
      .where(eq(userTwoFactor.userId, userId))
      .get();

    if (!row || !row.enabled) {
      return {
        enabled: false,
        recoveryCodesRemaining: 0,
        enabledAt: null,
      };
    }

    return {
      enabled: true,
      recoveryCodesRemaining: parseHashes(row.recoveryCodesHashJson).length,
      enabledAt: row.enabledAt ? new Date(row.enabledAt).toISOString() : null,
    };
  }

  static issueChallengeToken(userId: string): string {
    return jwt.sign({ purpose: "2fa_challenge", userId }, CONFIG.JWT_SECRET, {
      expiresIn: "5m",
    });
  }

  static verifyChallengeToken(challengeToken: string): string {
    try {
      const payload = jwt.verify(challengeToken, CONFIG.JWT_SECRET) as ChallengePayload;
      if (payload.purpose !== "2fa_challenge" || !payload.userId) {
        throw new UnauthorizedError("Invalid two-factor challenge");
      }
      return payload.userId;
    } catch {
      throw new UnauthorizedError("Two-factor verification expired. Please sign in again.");
    }
  }

  static async startSetup(
    userId: string,
    currentPassword: string
  ): Promise<TwoFactorSetupResponse> {
    const user = db.select().from(users).where(eq(users.id, userId)).get();
    if (!user) throw new NotFoundError("User not found");

    const passwordOk = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!passwordOk) {
      throw new UnauthorizedError("Incorrect current password");
    }

    const existing = db
      .select({ enabled: userTwoFactor.enabled })
      .from(userTwoFactor)
      .where(eq(userTwoFactor.userId, userId))
      .get();
    if (existing?.enabled) {
      throw new BadRequestError("Two-factor authentication is already enabled");
    }

    const secret = encodeBase32(crypto.randomBytes(20));
    const secretEncrypted = encryptSecret(secret);
    const now = new Date();

    db.insert(userTwoFactor)
      .values({
        userId,
        enabled: false,
        secretEncrypted,
        recoveryCodesHashJson: "[]",
        enabledAt: null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userTwoFactor.userId,
        set: {
          enabled: false,
          secretEncrypted,
          recoveryCodesHashJson: "[]",
          enabledAt: null,
          updatedAt: now,
        },
      })
      .run();

    const accountLabel = encodeURIComponent(user.username);
    const otpauthUri = `otpauth://totp/PrivateGL:${accountLabel}?secret=${secret}&issuer=PrivateGL&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_STEP_SECONDS}`;
    const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
      width: 220,
      margin: 1,
    });

    return { secret, otpauthUri, qrDataUrl };
  }

  static confirmEnable(userId: string, code: string): TwoFactorRecoveryCodesResponse {
    const row = db
      .select()
      .from(userTwoFactor)
      .where(eq(userTwoFactor.userId, userId))
      .get();

    if (!row) {
      throw new BadRequestError("Start 2FA setup before verifying code");
    }
    if (row.enabled) {
      throw new BadRequestError("Two-factor authentication is already enabled");
    }

    const secret = decryptSecret(row.secretEncrypted);
    if (!verifyTotpCode(secret, code)) {
      throw new UnauthorizedError("Invalid 6-digit authenticator code");
    }

    const recoveryCodes = generateRecoveryCodes();
    const hashes = recoveryCodes.map((c) => sha256(normalizeRecoveryCode(c)));
    const now = new Date();

    db.update(userTwoFactor)
      .set({
        enabled: true,
        recoveryCodesHashJson: JSON.stringify(hashes),
        enabledAt: now,
        updatedAt: now,
      })
      .where(eq(userTwoFactor.userId, userId))
      .run();

    log.info({ userId }, "2FA TOTP enabled for user");
    return { recoveryCodes };
  }

  static async disable(userId: string, password: string, code: string): Promise<void> {
    const user = db.select().from(users).where(eq(users.id, userId)).get();
    if (!user) throw new NotFoundError("User not found");

    const passwordOk = await bcrypt.compare(password, user.passwordHash);
    if (!passwordOk) {
      throw new UnauthorizedError("Incorrect password");
    }

    const row = db
      .select()
      .from(userTwoFactor)
      .where(eq(userTwoFactor.userId, userId))
      .get();
    if (!row || !row.enabled) {
      throw new BadRequestError("Two-factor authentication is not enabled");
    }

    if (!this.consumeCodeOrTotp(row.userId, row.secretEncrypted, row.recoveryCodesHashJson, code)) {
      throw new UnauthorizedError("Invalid authenticator or recovery code");
    }

    db.delete(userTwoFactor).where(eq(userTwoFactor.userId, userId)).run();
    log.info({ userId }, "2FA TOTP disabled for user");
  }

  static async regenerateRecoveryCodes(
    userId: string,
    password: string,
    code: string
  ): Promise<TwoFactorRecoveryCodesResponse> {
    const user = db.select().from(users).where(eq(users.id, userId)).get();
    if (!user) throw new NotFoundError("User not found");

    const passwordOk = await bcrypt.compare(password, user.passwordHash);
    if (!passwordOk) {
      throw new UnauthorizedError("Incorrect password");
    }

    const row = db
      .select()
      .from(userTwoFactor)
      .where(eq(userTwoFactor.userId, userId))
      .get();
    if (!row || !row.enabled) {
      throw new BadRequestError("Two-factor authentication is not enabled");
    }

    const secret = decryptSecret(row.secretEncrypted);
    if (!verifyTotpCode(secret, code)) {
      throw new UnauthorizedError("Invalid 6-digit authenticator code");
    }

    const recoveryCodes = generateRecoveryCodes();
    const hashes = recoveryCodes.map((c) => sha256(normalizeRecoveryCode(c)));
    db.update(userTwoFactor)
      .set({
        recoveryCodesHashJson: JSON.stringify(hashes),
        updatedAt: new Date(),
      })
      .where(eq(userTwoFactor.userId, userId))
      .run();

    log.info({ userId }, "Regenerated 2FA recovery codes");
    return { recoveryCodes };
  }

  static verifyLoginChallenge(challengeToken: string, code: string): UserRecord {
    const userId = this.verifyChallengeToken(challengeToken);
    const user = db.select().from(users).where(eq(users.id, userId)).get();
    if (!user) throw new UnauthorizedError("User account not found");

    const row = db
      .select()
      .from(userTwoFactor)
      .where(eq(userTwoFactor.userId, userId))
      .get();
    if (!row || !row.enabled) {
      throw new UnauthorizedError("Two-factor authentication is not active");
    }

    const valid = this.consumeCodeOrTotp(
      row.userId,
      row.secretEncrypted,
      row.recoveryCodesHashJson,
      code
    );
    if (!valid) {
      throw new UnauthorizedError("Invalid verification or recovery code");
    }

    return user;
  }

  private static consumeCodeOrTotp(
    userId: string,
    secretEncrypted: string,
    recoveryCodesHashJson: string,
    rawCode: string
  ): boolean {
    const secret = decryptSecret(secretEncrypted);
    if (verifyTotpCode(secret, rawCode)) {
      return true;
    }

    const normalized = normalizeRecoveryCode(rawCode);
    if (!normalized) return false;

    const targetHash = sha256(normalized);
    const hashes = parseHashes(recoveryCodesHashJson);
    const matchIndex = hashes.indexOf(targetHash);
    if (matchIndex === -1) return false;

    hashes.splice(matchIndex, 1);
    db.update(userTwoFactor)
      .set({
        recoveryCodesHashJson: JSON.stringify(hashes),
        updatedAt: new Date(),
      })
      .where(eq(userTwoFactor.userId, userId))
      .run();

    return true;
  }
}
