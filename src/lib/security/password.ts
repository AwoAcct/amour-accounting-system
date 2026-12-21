import crypto from "crypto";

const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER = "abcdefghijkmnopqrstuvwxyz";
const DIGITS = "23456789";
const ALL = UPPER + LOWER + DIGITS;

/**
 * 推測されにくい初期パスワード（12文字・紛らわしい文字除外）を生成
 */
export function generateInitialPassword(length = 12): string {
  const chars: string[] = [
    UPPER[crypto.randomInt(0, UPPER.length)],
    LOWER[crypto.randomInt(0, LOWER.length)],
    DIGITS[crypto.randomInt(0, DIGITS.length)],
  ];
  while (chars.length < length) {
    chars.push(ALL[crypto.randomInt(0, ALL.length)]);
  }
  // Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function isValidLoginId(loginId: string): boolean {
  return /^[A-Za-z0-9_-]{3,32}$/.test(loginId);
}

export function isValidPassword(password: string): boolean {
  return typeof password === "string" && password.length >= 8 && password.length <= 128;
}

export function loginIdToInternalEmail(loginId: string): string {
  const domain = process.env.AUTH_INTERNAL_DOMAIN || "amour.local";
  return `${loginId.toLowerCase()}@${domain}`;
}
