import type { APIRoute } from 'astro';
import { SsoAuthRepository } from '../../../auth/infrastructure/repositories/SsoAuthRepository';
import {
  getSessionCookie,
  setSessionCookie,
  clearSessionCookie,
  resolveTokenExpiresAt,
  withRefreshLock,
} from '../../../auth/infrastructure/session/sessionStore';

export const POST: APIRoute = async ({ cookies, url }) => {
  const session = getSessionCookie(cookies);
  if (!session) {
    return new Response(JSON.stringify({ error: 'No hay sesión' }), {
      status: 401, headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const user = await withRefreshLock(session.user.id, async () => {
      const repo = new SsoAuthRepository();
      const tokens = await repo.refresh(session.refreshToken);
      const freshUser = await repo.getUserInfo(tokens.accessToken);
      setSessionCookie(cookies, {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: resolveTokenExpiresAt(tokens.accessToken, tokens.expiresIn),
        user: {
          id: freshUser.id, username: freshUser.username, email: freshUser.email,
          fullName: freshUser.fullName, roles: freshUser.roles, permissions: freshUser.permissions,
        },
      }, { secure: url.protocol === 'https:' });
      return freshUser;
    });
    return new Response(JSON.stringify({ user }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    clearSessionCookie(cookies);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 401, headers: { 'Content-Type': 'application/json' },
    });
  }
};