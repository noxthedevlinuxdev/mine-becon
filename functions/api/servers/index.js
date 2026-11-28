import { addressKey, json, jsonError, normalizeAddress, preflight, readJson, rejectForeignOrigin, sessionUserId, withCors } from '../../../lib/cf-api.js';

const pickServer = body => {
  const name = String(body.name || '').trim().replace(/\s+/g, ' ').slice(0, 70);
  const address = normalizeAddress(body.address);
  const edition = ['JAVA', 'BEDROCK', 'CROSS_PLAY'].includes(body.edition) ? body.edition : 'JAVA';
  const description = String(body.description || '').trim().replace(/\s+/g, ' ').slice(0, 240);
  return { name, address, edition, description };
};

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return preflight(request, env);

  try {
    if (!env.DB) throw new Error('The D1 database binding is missing.');
    const url = new URL(request.url);

    if (request.method === 'GET') {
      if (url.searchParams.get('mine') === '1') {
        const userId = await sessionUserId(request, env);
        if (!userId) return withCors(jsonError(401, 'Sign in with Google to see your servers.'), request, env);
        const mine = await env.DB.prepare(`
          SELECT id, name, address, edition, description, status, created_at, updated_at
          FROM community_servers WHERE submitted_by = ? ORDER BY created_at DESC LIMIT 100
        `).bind(userId).all();
        return withCors(json({ ok: true, servers: mine.results || [] }), request, env);
      }
      const servers = await env.DB.prepare(`
        SELECT id, name, address, edition, description, created_at
        FROM community_servers WHERE status = 'active' ORDER BY name COLLATE NOCASE LIMIT 500
      `).all();
      return withCors(json({ ok: true, servers: servers.results || [] }), request, env);
    }

    if (request.method !== 'POST') return withCors(jsonError(405, 'Use GET or POST.'), request, env);

    const originError = rejectForeignOrigin(request, env);
    if (originError) return withCors(originError, request, env);

    const userId = await sessionUserId(request, env);
    if (!userId) return withCors(jsonError(401, 'Sign in with Google to add a server to the shared directory.'), request, env);

    const body = await readJson(request);
    if (String(body.website || '').trim()) return withCors(json({ ok: true, status: 'ignored' }), request, env);

    const server = pickServer(body);
    if (server.name.length < 2 || !server.address) {
      return withCors(jsonError(400, 'Enter a valid name and hostname, optionally followed by a port.'), request, env);
    }
    const key = await addressKey(server.address);
    const duplicate = await env.DB.prepare(`
      SELECT id FROM community_servers WHERE address_key = ? AND status IN ('pending', 'active') LIMIT 1
    `).bind(key).first();
    if (duplicate) return withCors(jsonError(409, 'This server is already listed or awaiting review.'), request, env);

    const day = new Date().toISOString().slice(0, 10);
    const rate = await env.DB.prepare(`
      INSERT INTO submission_limits (key, day, count, expires_at)
      VALUES (?, ?, 1, ?)
      ON CONFLICT(key, day) DO UPDATE SET count = count + 1
      RETURNING count
    `).bind(`user:${userId}`, day, Date.now() + 3 * 86400_000).first();
    if (Number(rate?.count) > 3) return withCors(jsonError(429, 'Submission limit reached. Try again tomorrow.'), request, env);

    const user = await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(userId).first();
    const status = String(env.REQUIRE_MODERATION || '').toLowerCase() === 'true' ? 'pending' : 'active';
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    await env.DB.prepare(`
      INSERT INTO community_servers (id, name, address, address_key, edition, description, status, submitted_by, submitter_email, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, server.name, server.address, key, server.edition, server.description, status, userId, user?.email || '', now, now).run();

    const message = status === 'active'
      ? 'Saved to the shared directory. Thanks for adding your server!'
      : 'Saved for review. It will appear in the shared directory once approved.';
    return withCors(json({ ok: true, status, id, message }), request, env);
  } catch (error) {
    console.error('community server API failed', error instanceof Error ? error.message : error);
    return withCors(jsonError(500, 'The server directory is temporarily unavailable.'), request, env);
  }
}
