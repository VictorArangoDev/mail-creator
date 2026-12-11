import { defineMiddleware } from 'astro:middleware';
import {
  clearSessionCookie,
  getSessionCookie,
  hasSessionCookie,
  setSessionCookie,
  withRefreshLock,
  type SessionData,
} from './infrastructure/session/sessionStore';
import { SsoAuthRepository } from './infrastructure/repositories/SsoAuthRepository';

const PUBLIC_ASSET_PREFIXES = ['/_astro/', '/fonts/', '/icons/', '/rive/'];
const PUBLIC_EXACT_ASSETS = new Set(['/favicon.ico', '/favicon.svg', '/logo.png']);

const PUBLIC_PATHS = [
  '/login',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/mfa',
  '/api/auth/password-change',
  '/api/auth/mfa-enroll',
];

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT_ASSETS.has(pathname)) return true;
  if (PUBLIC_ASSET_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function rejectUnauthenticated(context: Parameters<Parameters<typeof defineMiddleware>[0]>[0]): Response {
  const { pathname, search } = context.url;
  if (pathname.startsWith('/api/')) {
    return new Response(JSON.stringify({ error: 'No autenticado' }), {
      status: 401,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  }

  const target =
    pathname === '/'
      ? '/login'
      : `/login?redirect=${encodeURIComponent(`${pathname}${search}`)}`;

  const res = context.redirect(target);
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

async function tryRefreshSession(
  cookies: Parameters<Parameters<typeof defineMiddleware>[0]>[0]['cookies'],
  session: SessionData,
  isHttps: boolean,
): Promise<SessionData | null> {
  if (!session.refreshToken) return null;
  try {
    return await withRefreshLock(session.user.id, async () => {
      const repo = new SsoAuthRepository();
      const tokens = await repo.refresh(session.refreshToken);
      const freshUser = await repo.getUserInfo(tokens.accessToken);
      const updated: SessionData = {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: Date.now() + tokens.expiresIn * 1000,
        user: {
          id: freshUser.id,
          username: freshUser.username,
          email: freshUser.email,
          fullName: freshUser.fullName,
          roles: freshUser.roles,
          permissions: freshUser.permissions,
        },
      };
      setSessionCookie(cookies, updated, { secure: isHttps });
      return updated;
    });
  } catch {
    return null;
  }
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;
  context.locals.user = null;

  if (isPublicPath(pathname)) return next();

  let session = getSessionCookie(context.cookies);
  if (!session) {
    if (hasSessionCookie(context.cookies)) {
      clearSessionCookie(context.cookies);
    }
    return rejectUnauthenticated(context);
  }

  if (session.expiresAt <= Date.now()) {
    const refreshed = await tryRefreshSession(
      context.cookies,
      session,
      context.url.protocol === 'https:',
    );
    if (!refreshed) {
      clearSessionCookie(context.cookies);
      return rejectUnauthenticated(context);
    }
    session = refreshed;
  }

  context.locals.user = session.user;
  const response = await next();
  if (!response.headers.has('Cache-Control')) {
    response.headers.set('Cache-Control', 'no-store');
  }
  return response;
});