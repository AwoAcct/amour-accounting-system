import fs from "fs";
import path from "path";
import crypto from "crypto";
import { createInitialSeedState, type DatabaseState } from "./seed";

const DATA_DIR = path.join(process.cwd(), ".data");
const DB_FILE = path.join(DATA_DIR, "amour-db.json");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
}

export function readLocalDb(): DatabaseState {
  ensureDirs();
  if (!fs.existsSync(DB_FILE)) {
    const initial = createInitialSeedState();
    writeLocalDb(initial);
    return initial;
  }
  const raw = fs.readFileSync(DB_FILE, "utf8");
  return JSON.parse(raw) as DatabaseState;
}

export function writeLocalDb(state: DatabaseState): void {
  ensureDirs();
  const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), "utf8");
  fs.renameSync(tmpFile, DB_FILE);
}

export function mutateLocalDb<T>(fn: (db: DatabaseState) => T): T {
  const db = readLocalDb();
  const result = fn(db);
  writeLocalDb(db);
  return result;
}

export function saveLocalUpload(fileName: string, buffer: Buffer): string {
  ensureDirs();
  const safeExt = path.extname(fileName).replace(/[^a-zA-Z0-9.]/g, "") || ".bin";
  const key = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${safeExt}`;
  const fullPath = path.join(UPLOAD_DIR, key);
  fs.writeFileSync(fullPath, buffer);
  return key;
}

export function readLocalUpload(storagePath: string): Buffer | null {
  const base = path.basename(storagePath);
  const fullPath = path.join(UPLOAD_DIR, base);
  if (!fs.existsSync(fullPath)) return null;
  return fs.readFileSync(fullPath);
}

export function createSignedAttachmentUrl(attachmentId: string, ttlSeconds = 300): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const secret = process.env.APP_SESSION_SECRET || "amour-local-dev-secret-key-change-me";
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${attachmentId}:${exp}`)
    .digest("hex");
  return `/api/attachments/${attachmentId}?exp=${exp}&sig=${sig}`;
}

export function verifySignedAttachmentToken(attachmentId: string, expStr: string, sig: string): boolean {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const secret = process.env.APP_SESSION_SECRET || "amour-local-dev-secret-key-change-me";
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${attachmentId}:${exp}`)
    .digest("hex");
  if (sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
