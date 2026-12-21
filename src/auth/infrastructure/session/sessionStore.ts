import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { decodeJwtTimestamps } from '../jwt/jwtValidator';

const ALGORITHM = 'aes-256-gcm';

function getSessionCookieName(): string {
  return import.meta.env.SESSION_COOKIE_NAME || process.env.SESSION_COOKIE_NAME || 'cadena_tools_session';
}

function getEncryptionKey(): Buffer {
  const secret = import.meta.env.SESSION_SECRET || process.env.SESSION_SECRET;
  if (!secret) throw new Error('Falta SESSION_SECRET en .env');
  if (/^[0-9a-fA-F]{64,}$/.test(secret)) {
    return Buffer.from(secret, 'hex').subarray(0, 32);
  }
  return createHash('sha256').update(secret, 'utf8').digest();
}

export interface SessionData {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
  user: {
    id: string;
    username: string;
    email: string;
    fullName: string;
    roles: string[];
    permissions: string[];
  };
}

function isValidSessionData(value: unknown): value is SessionData {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.accessToken !== 'string' || !candidate.accessToken) return false;
  if (typeof candidate.expiresAt !== 'number' || !Number.isFinite(candidate.expiresAt)) return false;
  if (!candidate.user || typeof candidate.user !== 'object') return false;
  const user = candidate.user as Record<string, unknown>;
  return typeof user.id === 'string' && user.id.length > 0 && typeof user.username === 'string' && user.username.length > 0;
}

function encrypt(text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, getEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
}

function decrypt(payload: string): string {
  const data = Buffer.from(payload, 'base64');
  if (data.length < 28) throw new Error('Invalid session payload');
  const iv = data.subarray(0, 12);
  const tag = data.subarray(12, 28);
  const enc = data.subarray(28);
  const decipher = createDecipheriv(ALGORITHM, getEncryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}

export function setSessionCookie(
  cookies: any,
  session: SessionData,
  options?: { secure?: boolean },
): void {
  cookies.set(getSessionCookieName(), encrypt(JSON.stringify(session)), {
    httpOnly: true,
    secure: options?.secure ?? import.meta.env.PROD,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 12,
  });
}

export function hasSessionCookie(cookies: any): boolean {
  return Boolean(cookies.get(getSessionCookieName())?.value);
}

export function getSessionCookie(cookies: any): SessionData | null {
  const raw = cookies.get(getSessionCookieName())?.value;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(decrypt(raw));
    return isValidSessionData(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function clearSessionCookie(cookies: any): void {
  cookies.delete(getSessionCookieName(), { path: '/' });
}

export function resolveTokenExpiresAt(
  accessToken: string,
  expiresInSeconds?: number,
  now = Date.now(),
): number {
  const timestamps = decodeJwtTimestamps(accessToken);
  const jwtExpMs = timestamps?.exp !== undefined ? timestamps.exp * 1000 : undefined;
  if (typeof expiresInSeconds === 'number' && Number.isFinite(expiresInSeconds)) {
    const expiresInMs = now + expiresInSeconds * 1000;
    return jwtExpMs !== undefined ? Math.min(expiresInMs, jwtExpMs) : expiresInMs;
  }
  return jwtExpMs ?? now + 900 * 1000;
}

export function getSessionExpirationState(
  session: SessionData,
  now = Date.now(),
): {
  expiresAt: number;
  remainingMs: number;
  isExpired: boolean;
} {
  const timestamps = decodeJwtTimestamps(session.accessToken);
  const jwtExpMs = timestamps?.exp !== undefined ? timestamps.exp * 1000 : undefined;
  const expiresAt = jwtExpMs !== undefined ? Math.min(session.expiresAt, jwtExpMs) : session.expiresAt;
  const remainingMs = Math.max(0, expiresAt - now);
  return {
    expiresAt,
    remainingMs,
    isExpired: expiresAt <= now,
  };
}

/**
 * Lock por usuario para serializar refresh (contrato §4.3).
 * Evita token_reuse_detected en llamadas paralelas.
 */
const refreshLocks = new Map<string, Promise<any>>();

export async function withRefreshLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const existing = refreshLocks.get(userId);
  if (existing) return existing;
  const promise = fn().finally(() => refreshLocks.delete(userId));
  refreshLocks.set(userId, promise);
  return promise;
}