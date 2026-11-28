import { clearedCookieHeaders, json, jsonError, preflight, rejectForeignOrigin, sessionUserId, withCors } from '../../../lib/cf-api.js';

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return preflight(request, env);

  if (request.method === 'DELETE') {
    const originError = rejectForeignOrigin(request, env);
    if (originError) return withCors(originError, request, env);
    const response = withCors(json({ ok: true }), request, env);
    for (const cookie of clearedCookieHeaders(request, env)) response.headers.append('Set-Cookie', cookie);
    return response;
  }

  if (request.method !== 'GET') return withCors(jsonError(405, 'Use GET or DELETE.'), request, env);

  try {
    const userId = await sessionUserId(request, env);
    const user = userId && env.DB
      ? await env.DB.prepare('SELECT id, email, name, picture FROM users WHERE id = ?').bind(userId).first()
      : null;
    return withCors(json({
      ok: true,
      user: user ? { id: user.id, email: user.email, name: user.name, picture: user.picture || '' } : null
    }), request, env);
  } catch (error) {
    return withCors(jsonError(503, 'Session lookup is temporarily unavailable.'), request, env);
  }
}
