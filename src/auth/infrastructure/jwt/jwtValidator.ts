import { jwtVerify, createRemoteJWKSet, type JWTPayload } from 'jose';

let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;
let cachedBaseUrl: string | undefined;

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