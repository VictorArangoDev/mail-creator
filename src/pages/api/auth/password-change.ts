import type { APIRoute } from 'astro';
import { SsoAuthRepository } from '../../../auth/infrastructure/repositories/SsoAuthRepository';

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json().catch(() => null);
    const challengeToken = body?.challengeToken;
    const newPassword = body?.newPassword;
    if (!challengeToken || !newPassword) {
      return new Response(JSON.stringify({ error: 'Challenge token y nueva contraseña requeridos' }), {
        status: 400, headers: { 'Content-Type': 'application/json' },
      });
    }
    const repo = new SsoAuthRepository();
    await repo.changeRequiredPassword(challengeToken, newPassword);
    return new Response(JSON.stringify({ ok: true }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  } catch (error: any) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 400, headers: { 'Content-Type': 'application/json' },
    });
  }
};