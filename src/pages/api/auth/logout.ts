import type { APIRoute } from 'astro';
import { SsoAuthRepository } from '../../../auth/infrastructure/repositories/SsoAuthRepository';
import { getSessionCookie, clearSessionCookie } from '../../../auth/infrastructure/session/sessionStore';

export const POST: APIRoute = async ({ cookies }) => {
  const session = getSessionCookie(cookies);
  if (session?.accessToken) {
    const repo = new SsoAuthRepository();
    await repo.logout(session.accessToken).catch(() => {});
  }
  clearSessionCookie(cookies);
  return new Response(JSON.stringify({ ok: true }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
};