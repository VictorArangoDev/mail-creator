import { verifyAccessJwt } from '../infrastructure/jwt/jwtValidator';
import { SsoAuthRepository } from '../infrastructure/repositories/SsoAuthRepository';
import {
  clearSessionCookie,
  getSessionCookie,
  getSessionExpirationState,
  hasSessionCookie,
  resolveTokenExpiresAt,
  setSessionCookie,
  withRefreshLock,
  type SessionData,
} from '../infrastructure/session/sessionStore';

export async function resolveActiveSession(
  cookies: any,
  isHttps: boolean,
  now = Date.now(),
): Promise<SessionData | null> {
  const session = getSessionCookie(cookies);
  if (!session) {
    if (hasSessionCookie(cookies)) {
      clearSessionCookie(cookies);
    }
    return null;
  }

  const { isExpired } = getSessionExpirationState(session, now);
  if (!isExpired) {
    const jwtCheck = await verifyAccessJwt(session.accessToken, now);
    if (jwtCheck.valid) {
      return session;
    }
    if (!jwtCheck.expired) {
      clearSessionCookie(cookies);
      return null;
    }
  }

  if (!session.refreshToken) {
    clearSessionCookie(cookies);
    return null;
  }

  try {
    return await withRefreshLock(session.user.id, async () => {
      const repo = new SsoAuthRepository();
      const tokens = await repo.refresh(session.refreshToken);
      const freshUser = await repo.getUserInfo(tokens.accessToken);
      const updated: SessionData = {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: resolveTokenExpiresAt(tokens.accessToken, tokens.expiresIn),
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
    clearSessionCookie(cookies);
    return null;
  }
}
