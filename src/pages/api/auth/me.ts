import type { APIRoute } from 'astro';
import { resolveActiveSession } from '../../../auth/application/resolveActiveSession';
import { getSessionExpirationState } from '../../../auth/infrastructure/session/sessionStore';

export const GET: APIRoute = async ({ cookies, url }) => {
  const session = await resolveActiveSession(cookies, url.protocol === 'https:');
  if (!session) {
    return new Response(JSON.stringify({ user: null }), {
      status: 401, headers: { 'Content-Type': 'application/json' },
    });
  }
  const { expiresAt, remainingMs } = getSessionExpirationState(session);
  return new Response(JSON.stringify({
    user: session.user,
    expiresAt,
    remainingSeconds: Math.floor(remainingMs / 1000),
  }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
};