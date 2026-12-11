import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('astro:middleware', () => ({
  defineMiddleware: (fn: any) => fn,
}));

import {
  setSessionCookie,
  getSessionCookie,
  clearSessionCookie,
  hasSessionCookie,
  type SessionData,
} from './infrastructure/session/sessionStore';
import { onRequest } from './middleware';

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

describe('sessionStore', () => {
  beforeEach(() => {
    process.env.SESSION_COOKIE_NAME = 'test_session';
    process.env.SESSION_SECRET = 'non-hex-passphrase-secret-with-37-chars!';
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
});

describe('auth middleware', () => {
  beforeEach(() => {
    process.env.SESSION_COOKIE_NAME = 'test_session';
    process.env.SESSION_SECRET = 'non-hex-passphrase-secret-with-37-chars!';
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
    setSessionCookie(cookies, makeSession({ expiresAt: Date.now() - 10_000, refreshToken: '' }));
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

  it('allows valid authenticated session and sets context.locals.user', async () => {
    const cookies = createMockCookies();
    const session = makeSession();
    setSessionCookie(cookies, session);
    const ctx = createContext('http://localhost/', cookies);
    const next = vi.fn(async () => new Response('ok', { status: 200 }));

    const res = (await onRequest(ctx as any, next)) as Response;
    expect(res.status).toBe(200);
    expect(ctx.locals.user).toEqual(session.user);
    expect(next).toHaveBeenCalledOnce();
  });
});
