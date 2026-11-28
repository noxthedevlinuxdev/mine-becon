import { json, jsonError, withCors } from '../../../lib/cf-api.js';

const numberOrNull = value => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const parseTags = value => {
  try {
    const tags = JSON.parse(String(value || '[]'));
    return Array.isArray(tags) ? tags.filter(tag => typeof tag === 'string').slice(0, 12) : [];
  } catch { return []; }
};

const publicServer = row => ({
  slug: row.slug || '',
  name: row.name,
  address: row.address,
  port: null,
  edition: row.edition,
  description: row.description || '',
  status: row.status,
  currentPlayers: numberOrNull(row.current_players),
  maxPlayers: numberOrNull(row.max_players),
  version: row.version || '',
  versionFamily: row.version_family || '',
  tags: parseTags(row.tags),
  iconUrl: row.icon_url || '',
  uptimePercent30d: numberOrNull(row.uptime_percent_30d),
  monthlyVotes: numberOrNull(row.monthly_votes)
});

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') {
    const { preflight } = await import('../../../lib/cf-api.js');
    return preflight(request, env);
  }
  if (request.method !== 'GET') return withCors(jsonError(405, 'Use GET.'), request, env);

  try {
    if (!env.DB) throw new Error('The D1 database binding is missing.');
    const result = await env.DB.prepare(`
      SELECT slug, name, address, edition, description, status, current_players, max_players,
             version, version_family, tags, icon_url, uptime_percent_30d, monthly_votes
      FROM directory_servers
      ORDER BY (status = 'ONLINE') DESC, COALESCE(current_players, -1) DESC, name COLLATE NOCASE
      LIMIT 500
    `).all();
    const overview = await env.DB.prepare(`
      SELECT COUNT(*) AS totalServers,
             COALESCE(SUM(CASE WHEN status = 'ONLINE' THEN 1 ELSE 0 END), 0) AS onlineServers,
             COALESCE(SUM(current_players), 0) AS onlinePlayers
      FROM directory_servers
    `).first();
    const latest = await env.DB.prepare('SELECT MAX(synced_at) AS syncedAt FROM directory_servers').first();

    const servers = (result.results || []).map(publicServer);
    const fetchedAt = latest?.syncedAt ? Date.parse(latest.syncedAt) || Date.now() : 0;
    return withCors(json({
      ok: true,
      servers,
      total: Number(overview?.totalServers) || servers.length,
      overview: {
        totalServers: Number(overview?.totalServers) || 0,
        onlineServers: Number(overview?.onlineServers) || 0,
        onlinePlayers: Number(overview?.onlinePlayers) || 0
      },
      fetchedAt,
      stale: fetchedAt ? Date.now() - fetchedAt > 10 * 60_000 : true,
      source: 'database'
    }), request, env);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return withCors(jsonError(500, `Directory database unavailable. ${message}`), request, env);
  }
}
