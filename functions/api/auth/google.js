import { issueSession, json, jsonError, preflight, readJson, rejectForeignOrigin, sessionCookieHeaders, verifyGoogleIdToken, withCors } from '../../../lib/cf-api.js';

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return preflight(request, env);
  if (request.method !== 'POST') return withCors(jsonError(405, 'Use POST.'), request, env);

  const originError = rejectForeignOrigin(request, env);
  if (originError) return withCors(originError, request, env);

  try {
    if (!env.DB) throw new Error('The D1 database binding is missing.');
    const body = await readJson(request);
    const profile = await verifyGoogleIdToken(body.credential, env);
    const now = new Date().toISOString();

    await env.DB.prepare(`
      INSERT INTO users (id, google_sub, email, name, picture, created_at, last_login_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(google_sub) DO UPDATE SET
        email = excluded.email,
        name = excluded.name,
        picture = excluded.picture,
        last_login_at = excluded.last_login_at
    `).bind(crypto.randomUUID(), profile.sub, profile.email, profile.name, profile.picture, now, now).run();

    const user = await env.DB.prepare('SELECT id, email, name, picture FROM users WHERE google_sub = ?').bind(profile.sub).first();
    if (!user) throw new Error('The sign-in record could not be saved.');

    const session = await issueSession(env, user.id);
    const response = withCors(json({
      ok: true,
      user: { id: user.id, email: user.email, name: user.name, picture: user.picture || '' }
    }), request, env);
    for (const cookie of sessionCookieHeaders(request, env, session.token, session.csrf)) response.headers.append('Set-Cookie', cookie);
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Google sign-in failed.';
    return withCors(jsonError(400, message), request, env);
  }
}
