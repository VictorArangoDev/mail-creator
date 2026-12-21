import type { APIRoute } from 'astro';
import { SsoAuthRepository } from '../../../auth/infrastructure/repositories/SsoAuthRepository';
import { resolveTokenExpiresAt, setSessionCookie } from '../../../auth/infrastructure/session/sessionStore';

export const POST: APIRoute = async ({ request, cookies, url }) => {
  try {
    const body = await request.json().catch(() => null);
    const challengeToken = body?.challengeToken;
    const code = body?.code;
    if (!challengeToken || !code) {
      return new Response(JSON.stringify({ error: 'Challenge token y código MFA requeridos' }), {
        status: 400, headers: { 'Content-Type': 'application/json' },
      });
    }
    const repo = new SsoAuthRepository();
    const result = await repo.verifyMfa(challengeToken, code);

    if (result.status === 'authenticated' && result.tokens) {
      const user = await repo.getUserInfo(result.tokens.accessToken);
      setSessionCookie(cookies, {
        accessToken: result.tokens.accessToken,
        refreshToken: result.tokens.refreshToken,
        expiresAt: resolveTokenExpiresAt(result.tokens.accessToken, result.tokens.expiresIn),
        user: {
          id: user.id, username: user.username, email: user.email,
          fullName: user.fullName, roles: user.roles, permissions: user.permissions,
        },
      }, { secure: url.protocol === 'https:' });
      return new Response(JSON.stringify({ status: 'authenticated', user }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify(result), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  } catch (error: any) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 401, headers: { 'Content-Type': 'application/json' },
    });
  }
};