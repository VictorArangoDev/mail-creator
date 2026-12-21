import { decodeJwt, jwtVerify, createRemoteJWKSet, type JWTPayload } from 'jose';

let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;
let cachedBaseUrl: string | undefined;

export interface JwtVerificationResult {
  valid: boolean;
  expired: boolean;
  unverified?: boolean;
  payload?: JWTPayload;
}

export function decodeJwtTimestamps(token: string): { exp?: number; nbf?: number } | null {
  if (!token || token.split('.').length !== 3) return null;
  try {
    const payload = decodeJwt(token);
    return {
      exp: typeof payload.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp : undefined,
      nbf: typeof payload.nbf === 'number' && Number.isFinite(payload.nbf) ? payload.nbf : undefined,
    };
  } catch {
    return null;
  }
}

function getJwks(): ReturnType<typeof createRemoteJWKSet> | null {
  const baseUrl = import.meta.env.SSO_BASE_URL || process.env.SSO_BASE_URL;
  if (!baseUrl) return null;
  if (!cachedJwks || cachedBaseUrl !== baseUrl) {
    const jwksUrl = new URL('/.well-known/jwks.json', baseUrl);
    const timeoutDuration = Number(import.meta.env.SSO_TIMEOUT_MS || process.env.SSO_TIMEOUT_MS || 10_000);
    cachedJwks = createRemoteJWKSet(jwksUrl, { timeoutDuration });
    cachedBaseUrl = baseUrl;
  }
  return cachedJwks;
}

/**
 * Verifica el access token JWT:
 * - Si tiene formato JWT, valida exp y nbf localmente de inmediato.
 * - Si JWKS está disponible, valida firma RS256, iss, aud y token_use.
 * - Si el endpoint JWKS no está alcanzable temporalmente, permite respaldo por exp/expiresAt.
 */
export async function verifyAccessJwt(
  token: string,
  now = Date.now(),
): Promise<JwtVerificationResult> {
  if (!token) return { valid: false, expired: false };

  if (token.split('.').length !== 3) {
    return { valid: true, expired: false, unverified: true };
  }

  const timestamps = decodeJwtTimestamps(token);
  if (!timestamps) {
    return { valid: false, expired: false };
  }

  if (timestamps.exp !== undefined && timestamps.exp * 1000 <= now) {
    return { valid: false, expired: true };
  }

  if (timestamps.nbf !== undefined && (timestamps.nbf - 5) * 1000 > now) {
    return { valid: false, expired: false };
  }

  const jwks = getJwks();
  if (!jwks) {
    return { valid: true, expired: false, unverified: true };
  }

  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: import.meta.env.SSO_JWT_ISSUER || process.env.SSO_JWT_ISSUER,
      audience: import.meta.env.SSO_APPLICATION || process.env.SSO_APPLICATION,
      algorithms: ['RS256'],
      clockTolerance: 5,
    });
    if (payload.token_use !== undefined && payload.token_use !== 'access') {
      return { valid: false, expired: false };
    }
    return { valid: true, expired: false, payload };
  } catch (err: any) {
    const code = typeof err?.code === 'string' ? err.code : '';
    if (code === 'ERR_JWT_EXPIRED') {
      return { valid: false, expired: true };
    }
    if (
      code.startsWith('ERR_JWT_') ||
      code.startsWith('ERR_JWS_') ||
      code === 'ERR_JWKS_NO_MATCHING_KEY'
    ) {
      console.warn('[jwtValidator] Invalid JWT:', err?.message);
      return { valid: false, expired: false };
    }
    console.warn('[jwtValidator] JWKS verification unavailable, using local exp check:', err?.message);
    return { valid: true, expired: false, unverified: true };
  }
}

/**
 * Valida un JWT del SSO localmente.
 * - Firma con JWKS (buscando por kid)
 * - Algoritmo fijado (RS256)
 * - iss, aud, exp, nbf, token_use
 */
export async function validateJwt(token: string): Promise<JWTPayload | null> {
  const jwks = getJwks();
  if (!jwks) return null;

  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: import.meta.env.SSO_JWT_ISSUER || process.env.SSO_JWT_ISSUER,
      audience: import.meta.env.SSO_APPLICATION || process.env.SSO_APPLICATION,
      algorithms: ['RS256'],
      clockTolerance: 5,
    });
    if (payload.token_use !== 'access') return null;
    return payload;
  } catch (err) {
    console.warn('[jwtValidator] Invalid JWT:', (err as Error).message);
    return null;
  }
}