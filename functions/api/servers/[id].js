import { json, jsonError, preflight, rejectForeignOrigin, sessionUserId, withCors } from '../../../lib/cf-api.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return preflight(request, env);
  if (request.method !== 'DELETE') return withCors(jsonError(405, 'Use DELETE.'), request, env);

  const originError = rejectForeignOrigin(request, env);
  if (originError) return withCors(originError, request, env);

  try {
    if (!env.DB) throw new Error('The D1 database binding is missing.');
    const userId = await sessionUserId(request, env);
    if (!userId) return withCors(jsonError(401, 'Sign in with Google to manage your servers.'), request, env);
    const id = String(params.id || '');
    const owner = await env.DB.prepare('SELECT submitted_by FROM community_servers WHERE id = ?').bind(id).first();
    if (!owner || owner.submitted_by !== userId) return withCors(jsonError(404, 'Server not found in your submissions.'), request, env);
    await env.DB.prepare('DELETE FROM community_servers WHERE id = ? AND submitted_by = ?').bind(id, userId).run();
    return withCors(json({ ok: true, message: 'Server removed from the shared directory.' }), request, env);
  } catch (error) {
    return withCors(jsonError(500, 'Could not remove the server right now.'), request, env);
  }
}
