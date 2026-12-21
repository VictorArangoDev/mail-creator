import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';

vi.mock('astro:middleware', () => ({
  defineMiddleware: (fn: any) => fn,
}));

const ssoMocks = vi.hoisted(() => ({
  login: vi.fn(),
  verifyMfa: vi.fn(),
  changeRequiredPassword: vi.fn(),
  refresh: vi.fn(),
  getUserInfo: vi.fn(),
  logout: vi.fn(),
}));

vi.mock('./infrastructure/repositories/SsoAuthRepository', () => ({
  SsoAuthRepository: class {
    login = ssoMocks.login;
    verifyMfa = ssoMocks.verifyMfa;
    changeRequiredPassword = ssoMocks.changeRequiredPassword;
    refresh = ssoMocks.refresh;
    getUserInfo = ssoMocks.getUserInfo;
    logout = ssoMocks.logout;
  },
}));

import {
  setSessionCookie,
  getSessionCookie,
  clearSessionCookie,
  hasSessionCookie,
  resolveTokenExpiresAt,
  getSessionExpirationState,
  type SessionData,
} from './infrastructure/session/sessionStore';
import { decodeJwtTimestamps, verifyAccessJwt } from './infrastructure/jwt/jwtValidator';
import { resolveActiveSession } from './application/resolveActiveSession';
import { onRequest } from './middleware';
import { LoginForm, PasswordInput } from './presentation/components/LoginForm';
import { POST as loginPost } from '../pages/api/auth/login';
import { POST as mfaPost } from '../pages/api/auth/mfa';
import { POST as passwordChangePost } from '../pages/api/auth/password-change';
import { POST as logoutPost } from '../pages/api/auth/logout';
import { POST as refreshPost } from '../pages/api/auth/refresh';
import { GET as meGet } from '../pages/api/auth/me';

function createMockCookies(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  const deleted: string[] = [];
  const setCalls: Array<{ name: string; value: string; options: any }> = [];

  return {
    get(name: string) {
      const value = store.get(name);
      return value !== undefined ? { value } : undefined;
    },
    set(name: string, value: string, options: any) {
      store.set(name, value);
      setCalls.push({ name, value, options });
    },
    delete(name: string) {
      store.delete(name);
      deleted.push(name);
    },
    store,
    deleted,
    setCalls,
  };
}

function makeSession(overrides: Partial<SessionData> = {}): SessionData {
  return {
    accessToken: 'access-token-123',
    refreshToken: 'refresh-token-123',
    expiresAt: Date.now() + 60_000,
    user: {
      id: 'user-1',
      username: 'jdoe',
      email: 'jdoe@example.com',
      fullName: 'Jane Doe',
      roles: ['admin'],
      permissions: ['read'],
    },
    ...overrides,
  };
}

function createContext(urlStr: string, cookies: ReturnType<typeof createMockCookies>) {
  const url = new URL(urlStr);
  const locals: Record<string, any> = {};
  return {
    url,
    cookies,
    locals,
    redirect(target: string, status = 302) {
      return new Response(null, { status, headers: { Location: target } });
    },
  };
}

async function createSignedJwt(options: {
  privateKey: CryptoKey;
  kid?: string;
  expSecondsFromNow: number;
  nbfSecondsFromNow?: number;
  issuer?: string;
  audience?: string;
  tokenUse?: string;
}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const builder = new SignJWT({
    preferred_username: 'jdoe',
    token_use: options.tokenUse ?? 'access',
    roles: ['admin'],
    permissions: ['read'],
  })
    .setProtectedHeader({ alg: 'RS256', kid: options.kid ?? 'test-kid' })
    .setSubject('user-1')
    .setIssuer(options.issuer ?? 'https://sso.example.com')
    .setAudience(options.audience ?? 'cadena-tools')
    .setIssuedAt(nowSec)
    .setExpirationTime(nowSec + options.expSecondsFromNow);

  if (options.nbfSecondsFromNow !== undefined) {
    builder.setNotBefore(nowSec + options.nbfSecondsFromNow);
  }

  return builder.sign(options.privateKey);
}

describe('sessionStore & token expiration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SESSION_COOKIE_NAME = 'test_session';
    process.env.SESSION_SECRET = 'non-hex-passphrase-secret-with-37-chars!';
    delete process.env.SSO_BASE_URL;
  });

  it('encrypts and decrypts a session even when SESSION_SECRET is not hex', () => {
    const cookies = createMockCookies();
    const session = makeSession();

    setSessionCookie(cookies, session, { secure: false });
    expect(hasSessionCookie(cookies)).toBe(true);

    const decoded = getSessionCookie(cookies);
    expect(decoded).toEqual(session);
  });

  it('encrypts and decrypts when SESSION_SECRET is 64-char hex', () => {
    process.env.SESSION_SECRET = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';
    const cookies = createMockCookies();
    const session = makeSession();

    setSessionCookie(cookies, session, { secure: true });
    expect(getSessionCookie(cookies)).toEqual(session);
    expect(cookies.setCalls[0].options.secure).toBe(true);
  });

  it('returns null on corrupted or tampered cookie', () => {
    const cookies = createMockCookies({ test_session: 'not-valid-base64-ciphertext' });
    expect(hasSessionCookie(cookies)).toBe(true);
    expect(getSessionCookie(cookies)).toBeNull();
  });

  it('clears the session cookie', () => {
    const cookies = createMockCookies();
    setSessionCookie(cookies, makeSession());
    clearSessionCookie(cookies);
    expect(hasSessionCookie(cookies)).toBe(false);
    expect(cookies.deleted).toContain('test_session');
  });

  it('resolves token expiration using JWT exp claim when shorter than expiresIn', async () => {
    const { privateKey } = await generateKeyPair('RS256');
    const now = 1_700_000_000_000;
    const jwtExpSec = Math.floor(now / 1000) + 120;
    const token = await new SignJWT({ token_use: 'access' })
      .setProtectedHeader({ alg: 'RS256' })
      .setExpirationTime(jwtExpSec)
      .sign(privateKey);

    const resolved = resolveTokenExpiresAt(token, 900, now);
    expect(resolved).toBe(jwtExpSec * 1000);
    expect(decodeJwtTimestamps(token)?.exp).toBe(jwtExpSec);
  });

  it('detects expiration when JWT exp has passed even if session.expiresAt is in the future', async () => {
    const { privateKey } = await generateKeyPair('RS256');
    const now = Date.now();
    const expiredJwt = await new SignJWT({ token_use: 'access' })
      .setProtectedHeader({ alg: 'RS256' })
      .setExpirationTime(Math.floor(now / 1000) - 30)
      .sign(privateKey);

    const state = getSessionExpirationState(
      makeSession({ accessToken: expiredJwt, expiresAt: now + 300_000 }),
      now,
    );
    expect(state.isExpired).toBe(true);
    expect(state.remainingMs).toBe(0);
  });

  it('reports remaining time accurately for an active JWT', async () => {
    const { privateKey } = await generateKeyPair('RS256');
    const now = Math.floor(Date.now() / 1000) * 1000;
    const jwt = await new SignJWT({ token_use: 'access' })
      .setProtectedHeader({ alg: 'RS256' })
      .setExpirationTime(Math.floor(now / 1000) + 600)
      .sign(privateKey);

    const state = getSessionExpirationState(
      makeSession({ accessToken: jwt, expiresAt: now + 600_000 }),
      now,
    );
    expect(state.isExpired).toBe(false);
    expect(state.remainingMs).toBe(600_000);
  });
});

describe('jwtValidator RS256 verification', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env.SSO_BASE_URL = 'https://sso.test.local';
    process.env.SSO_JWT_ISSUER = 'https://sso.example.com';
    process.env.SSO_APPLICATION = 'cadena-tools';
    process.env.SSO_TIMEOUT_MS = '5000';
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete process.env.SSO_BASE_URL;
    delete process.env.SSO_JWT_ISSUER;
    delete process.env.SSO_APPLICATION;
  });

  it('validates a valid RS256 access JWT against JWKS', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'test-kid';
    jwk.alg = 'RS256';
    jwk.use = 'sig';

    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ keys: [jwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as any;

    const token = await createSignedJwt({ privateKey, expSecondsFromNow: 300 });
    const result = await verifyAccessJwt(token);

    expect(result.valid).toBe(true);
    expect(result.expired).toBe(false);
    expect(result.payload?.sub).toBe('user-1');
  });

  it('rejects an expired JWT immediately without calling JWKS', async () => {
    const { privateKey } = await generateKeyPair('RS256');
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as any;

    const expiredToken = await createSignedJwt({ privateKey, expSecondsFromNow: -10 });
    const result = await verifyAccessJwt(expiredToken);

    expect(result.valid).toBe(false);
    expect(result.expired).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects a JWT with invalid signature', async () => {
    const { publicKey } = await generateKeyPair('RS256');
    const { privateKey: otherKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'test-kid';
    jwk.alg = 'RS256';
    jwk.use = 'sig';

    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ keys: [jwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as any;

    const badSigToken = await createSignedJwt({ privateKey: otherKey, expSecondsFromNow: 300 });
    const sigResult = await verifyAccessJwt(badSigToken);
    expect(sigResult.valid).toBe(false);
    expect(sigResult.expired).toBe(false);
  });
});

describe('auth middleware & resolveActiveSession', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SESSION_COOKIE_NAME = 'test_session';
    process.env.SESSION_SECRET = 'non-hex-passphrase-secret-with-37-chars!';
    delete process.env.SSO_BASE_URL;
  });

  it('redirects unauthenticated requests on / to /login', async () => {
    const cookies = createMockCookies();
    const ctx = createContext('http://localhost/', cookies);
    const next = vi.fn(async () => new Response('ok', { status: 200 }));

    const res = (await onRequest(ctx as any, next)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/login');
    expect(next).not.toHaveBeenCalled();
  });

  it('redirects unauthenticated requests on protected pages to /login?redirect=...', async () => {
    const cookies = createMockCookies();
    const ctx = createContext('http://localhost/db-compare?tab=1', cookies);
    const next = vi.fn(async () => new Response('ok', { status: 200 }));

    const res = (await onRequest(ctx as any, next)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/login?redirect=%2Fdb-compare%3Ftab%3D1');
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 JSON for unauthenticated /api/* requests', async () => {
    const cookies = createMockCookies();
    const ctx = createContext('http://localhost/api/compare', cookies);
    const next = vi.fn(async () => new Response('ok', { status: 200 }));

    const res = (await onRequest(ctx as any, next)) as Response;
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'No autenticado' });
    expect(next).not.toHaveBeenCalled();
  });

  it('allows direct access to home (/) without re-login when token is valid and not expired', async () => {
    const { privateKey } = await generateKeyPair('RS256');
    const activeJwt = await createSignedJwt({ privateKey, expSecondsFromNow: 600 });
    const cookies = createMockCookies();
    const session = makeSession({
      accessToken: activeJwt,
      expiresAt: Date.now() + 600_000,
    });
    setSessionCookie(cookies, session);

    const ctx = createContext('http://localhost/', cookies);
    const next = vi.fn(async () => new Response('home', { status: 200 }));

    const res = (await onRequest(ctx as any, next)) as Response;
    expect(res.status).toBe(200);
    expect(ctx.locals.user).toEqual(session.user);
    expect(ssoMocks.refresh).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
  });

  it('resolves active session on /login so non-expired users go straight to home', async () => {
    const { privateKey } = await generateKeyPair('RS256');
    const activeJwt = await createSignedJwt({ privateKey, expSecondsFromNow: 600 });
    const cookies = createMockCookies();
    const session = makeSession({
      accessToken: activeJwt,
      expiresAt: Date.now() + 600_000,
    });
    setSessionCookie(cookies, session);

    const resolved = await resolveActiveSession(cookies, false);
    expect(resolved?.user).toEqual(session.user);
    expect(ssoMocks.refresh).not.toHaveBeenCalled();
  });

  it('silently refreshes expired access token and allows access when refresh succeeds', async () => {
    const { privateKey } = await generateKeyPair('RS256');
    const expiredJwt = await createSignedJwt({ privateKey, expSecondsFromNow: -30 });
    const freshJwt = await createSignedJwt({ privateKey, expSecondsFromNow: 900 });

    const cookies = createMockCookies();
    const oldSession = makeSession({
      accessToken: expiredJwt,
      refreshToken: 'valid-refresh',
      expiresAt: Date.now() - 30_000,
    });
    setSessionCookie(cookies, oldSession);

    ssoMocks.refresh.mockResolvedValueOnce({
      accessToken: freshJwt,
      refreshToken: 'new-refresh',
      expiresIn: 900,
      tokenType: 'Bearer',
    });
    ssoMocks.getUserInfo.mockResolvedValueOnce(oldSession.user);

    const ctx = createContext('http://localhost/', cookies);
    const next = vi.fn(async () => new Response('home', { status: 200 }));

    const res = (await onRequest(ctx as any, next)) as Response;
    expect(res.status).toBe(200);
    expect(ssoMocks.refresh).toHaveBeenCalledWith('valid-refresh');
    expect(ctx.locals.user).toEqual(oldSession.user);

    const updatedCookie = getSessionCookie(cookies);
    expect(updatedCookie?.accessToken).toBe(freshJwt);
    expect(updatedCookie?.refreshToken).toBe('new-refresh');
    expect(updatedCookie!.expiresAt).toBeGreaterThan(Date.now());
  });

  it('clears corrupted cookies and redirects to /login', async () => {
    const cookies = createMockCookies({ test_session: 'corrupted-cookie-value' });
    const ctx = createContext('http://localhost/', cookies);
    const next = vi.fn(async () => new Response('ok', { status: 200 }));

    const res = (await onRequest(ctx as any, next)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/login');
    expect(cookies.deleted).toContain('test_session');
  });

  it('clears expired session when refresh fails and redirects to /login', async () => {
    const cookies = createMockCookies();
    setSessionCookie(cookies, makeSession({ expiresAt: Date.now() - 10_000, refreshToken: 'bad-refresh' }));
    ssoMocks.refresh.mockRejectedValueOnce(new Error('invalid_grant'));

    const ctx = createContext('http://localhost/', cookies);
    const next = vi.fn(async () => new Response('ok', { status: 200 }));

    const res = (await onRequest(ctx as any, next)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/login');
    expect(cookies.deleted).toContain('test_session');
    expect(next).not.toHaveBeenCalled();
  });

  it('allows public paths without session', async () => {
    for (const path of ['/login', '/api/auth/login', '/api/auth/logout', '/logo.png', '/favicon.svg']) {
      const cookies = createMockCookies();
      const ctx = createContext(`http://localhost${path}`, cookies);
      const next = vi.fn(async () => new Response('ok', { status: 200 }));

      const res = (await onRequest(ctx as any, next)) as Response;
      expect(res.status).toBe(200);
      expect(next).toHaveBeenCalledOnce();
    }
  });
});

describe('auth API endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SESSION_COOKIE_NAME = 'test_session';
    process.env.SESSION_SECRET = 'non-hex-passphrase-secret-with-37-chars!';
    delete process.env.SSO_BASE_URL;
  });

  it('POST /api/auth/login rejects missing credentials with 400', async () => {
    const cookies = createMockCookies();
    const res = await loginPost({
      request: new Request('http://localhost/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: '' }),
      }),
      cookies,
      url: new URL('http://localhost/api/auth/login'),
    } as any);

    expect(res.status).toBe(400);
    expect(hasSessionCookie(cookies)).toBe(false);
  });

  it('POST /api/auth/login sets encrypted session cookie with JWT expiration on success', async () => {
    const { privateKey } = await generateKeyPair('RS256');
    const accessToken = await createSignedJwt({ privateKey, expSecondsFromNow: 600 });
    const cookies = createMockCookies();

    ssoMocks.login.mockResolvedValueOnce({
      status: 'authenticated',
      tokens: {
        accessToken,
        refreshToken: 'ref-123',
        expiresIn: 900,
        tokenType: 'Bearer',
      },
      message: 'OK',
    });
    ssoMocks.getUserInfo.mockResolvedValueOnce({
      id: 'user-1',
      username: 'jdoe',
      email: 'jdoe@example.com',
      fullName: 'Jane Doe',
      roles: ['admin'],
      permissions: ['read'],
    });

    const res = await loginPost({
      request: new Request('http://localhost/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: 'jdoe', password: 'secret' }),
      }),
      cookies,
      url: new URL('http://localhost/api/auth/login'),
    } as any);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('authenticated');
    expect(body.user.username).toBe('jdoe');

    const stored = getSessionCookie(cookies);
    expect(stored?.accessToken).toBe(accessToken);
    expect(stored!.expiresAt).toBeLessThanOrEqual(Date.now() + 605_000);
    expect(cookies.setCalls[0].options.secure).toBe(false);
  });

  it('POST /api/auth/login returns challenge without setting cookie when MFA is required', async () => {
    const cookies = createMockCookies();
    ssoMocks.login.mockResolvedValueOnce({
      status: 'mfa_required',
      challengeToken: 'mfa-challenge-1',
      message: 'MFA requerido',
    });

    const res = await loginPost({
      request: new Request('http://localhost/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: 'jdoe', password: 'secret' }),
      }),
      cookies,
      url: new URL('http://localhost/api/auth/login'),
    } as any);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('mfa_required');
    expect(body.challengeToken).toBe('mfa-challenge-1');
    expect(hasSessionCookie(cookies)).toBe(false);
  });

  it('POST /api/auth/login returns 401 on invalid credentials', async () => {
    const cookies = createMockCookies();
    ssoMocks.login.mockRejectedValueOnce(new Error('invalid_credentials'));

    const res = await loginPost({
      request: new Request('http://localhost/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: 'jdoe', password: 'wrong' }),
      }),
      cookies,
      url: new URL('http://localhost/api/auth/login'),
    } as any);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'invalid_credentials' });
    expect(hasSessionCookie(cookies)).toBe(false);
  });

  it('POST /api/auth/mfa validates input and creates session on valid code', async () => {
    const cookies = createMockCookies();
    const badRes = await mfaPost({
      request: new Request('http://localhost/api/auth/mfa', {
        method: 'POST',
        body: JSON.stringify({ challengeToken: '', code: '' }),
      }),
      cookies,
      url: new URL('http://localhost/api/auth/mfa'),
    } as any);
    expect(badRes.status).toBe(400);

    ssoMocks.verifyMfa.mockResolvedValueOnce({
      status: 'authenticated',
      tokens: {
        accessToken: 'mfa-access-token',
        refreshToken: 'mfa-refresh-token',
        expiresIn: 900,
        tokenType: 'Bearer',
      },
    });
    ssoMocks.getUserInfo.mockResolvedValueOnce(makeSession().user);

    const okRes = await mfaPost({
      request: new Request('http://localhost/api/auth/mfa', {
        method: 'POST',
        body: JSON.stringify({ challengeToken: 'ch-1', code: '123456' }),
      }),
      cookies,
      url: new URL('https://app.example.com/api/auth/mfa'),
    } as any);

    expect(okRes.status).toBe(200);
    expect(getSessionCookie(cookies)?.accessToken).toBe('mfa-access-token');
    expect(cookies.setCalls[0].options.secure).toBe(true);
  });

  it('POST /api/auth/password-change validates required fields and forwards change', async () => {
    const badRes = await passwordChangePost({
      request: new Request('http://localhost/api/auth/password-change', {
        method: 'POST',
        body: JSON.stringify({ challengeToken: 'ch-1' }),
      }),
    } as any);
    expect(badRes.status).toBe(400);

    ssoMocks.changeRequiredPassword.mockResolvedValueOnce(undefined);
    const okRes = await passwordChangePost({
      request: new Request('http://localhost/api/auth/password-change', {
        method: 'POST',
        body: JSON.stringify({ challengeToken: 'ch-1', newPassword: 'NewPassword123!' }),
      }),
    } as any);
    expect(okRes.status).toBe(200);
    expect(ssoMocks.changeRequiredPassword).toHaveBeenCalledWith('ch-1', 'NewPassword123!');
  });

  it('GET /api/auth/me returns remainingSeconds for active session and 401 when expired', async () => {
    const cookies = createMockCookies();
    const session = makeSession({ expiresAt: Date.now() + 120_000 });
    setSessionCookie(cookies, session);

    const okRes = await meGet({
      cookies,
      url: new URL('http://localhost/api/auth/me'),
    } as any);
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body.user.username).toBe('jdoe');
    expect(body.remainingSeconds).toBeGreaterThan(100);
    expect(body.remainingSeconds).toBeLessThanOrEqual(120);

    const expiredCookies = createMockCookies();
    setSessionCookie(expiredCookies, makeSession({ expiresAt: Date.now() - 1000, refreshToken: '' }));
    const expiredRes = await meGet({
      cookies: expiredCookies,
      url: new URL('http://localhost/api/auth/me'),
    } as any);
    expect(expiredRes.status).toBe(401);
  });

  it('POST /api/auth/refresh refreshes session or clears cookie on failure', async () => {
    const cookies = createMockCookies();
    setSessionCookie(cookies, makeSession({ refreshToken: 'r1' }));

    ssoMocks.refresh.mockResolvedValueOnce({
      accessToken: 'new-acc',
      refreshToken: 'r2',
      expiresIn: 900,
      tokenType: 'Bearer',
    });
    ssoMocks.getUserInfo.mockResolvedValueOnce(makeSession().user);

    const okRes = await refreshPost({
      cookies,
      url: new URL('http://localhost/api/auth/refresh'),
    } as any);
    expect(okRes.status).toBe(200);
    expect(getSessionCookie(cookies)?.accessToken).toBe('new-acc');

    ssoMocks.refresh.mockRejectedValueOnce(new Error('expired_refresh'));
    const failRes = await refreshPost({
      cookies,
      url: new URL('http://localhost/api/auth/refresh'),
    } as any);
    expect(failRes.status).toBe(401);
    expect(hasSessionCookie(cookies)).toBe(false);
  });

  it('POST /api/auth/logout calls SSO logout and clears session cookie', async () => {
    const cookies = createMockCookies();
    setSessionCookie(cookies, makeSession({ accessToken: 'tok-logout' }));
    ssoMocks.logout.mockResolvedValueOnce(undefined);

    const res = await logoutPost({ cookies } as any);
    expect(res.status).toBe(200);
    expect(ssoMocks.logout).toHaveBeenCalledWith('tok-logout');
    expect(hasSessionCookie(cookies)).toBe(false);
  });
});

describe('LoginForm password preview', () => {
  it('renders password input masked by default with accessible toggle button', () => {
    const html = renderToStaticMarkup(createElement(LoginForm));
    expect(html).toContain('type="password"');
    expect(html).toContain('aria-label="Mostrar contraseña"');
    expect(html).toContain('aria-pressed="false"');
  });

  it('renders PasswordInput as text when visible is true', () => {
    const html = renderToStaticMarkup(
      createElement(PasswordInput, {
        placeholder: 'Contraseña',
        value: 'mi-clave-123',
        onChange: () => {},
        visible: true,
        onToggle: () => {},
      }),
    );
    expect(html).toContain('type="text"');
    expect(html).toContain('value="mi-clave-123"');
    expect(html).toContain('aria-label="Ocultar contraseña"');
    expect(html).toContain('aria-pressed="true"');
  });
});
