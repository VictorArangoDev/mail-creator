import type { APIRoute } from 'astro';
import { getSessionCookie } from '../../../auth/infrastructure/session/sessionStore';

export const GET: APIRoute = async ({ cookies }) => {
  const session = getSessionCookie(cookies);
  if (!session || session.expiresAt <= Date.now()) {
    return new Response(JSON.stringify({ user: null }), {
      status: 401, headers: { 'Content-Type': 'application/json' },
    });
  }
  return new Response(JSON.stringify({ user: session.user }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
};