import { defineMiddleware } from 'astro:middleware';
import { resolveActiveSession } from './application/resolveActiveSession';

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

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;
  context.locals.user = null;

  if (isPublicPath(pathname)) return next();

  const session = await resolveActiveSession(
    context.cookies,
    context.url.protocol === 'https:',
  );
  if (!session) {
    return rejectUnauthenticated(context);
  }

  context.locals.user = session.user;
  const response = await next();
  if (!response.headers.has('Cache-Control')) {
    response.headers.set('Cache-Control', 'no-store');
  }
  return response;
});