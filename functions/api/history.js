import { addressKey, json, jsonError, normalizeAddress, preflight, withCors } from '../../lib/cf-api.js';

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return preflight(request, env);
  if (request.method !== 'GET') return withCors(jsonError(405, 'Use GET.'), request, env);

  const url = new URL(request.url);
  const address = normalizeAddress(url.searchParams.get('address'));
  const year = Number(url.searchParams.get('year'));
  const currentYear = new Date().getUTCFullYear();
  if (!address || !Number.isInteger(year) || year < currentYear - 5 || year > currentYear) {
    return withCors(jsonError(400, 'Provide a valid server address and year within the past five years.'), request, env);
  }

  try {
    if (!env.DB) throw new Error('The D1 database binding is missing.');
    const key = await addressKey(address);
    const result = await env.DB.prepare(`
      SELECT day, captured_at, players, max_players, online, source
      FROM player_snapshots
      WHERE server_key = ? AND day >= ? AND day <= ?
      ORDER BY day LIMIT 370
    `).bind(key, `${year}-01-01`, `${year}-12-31`).all();
    const samples = (result.results || []).map(row => ({
      day: row.day,
      capturedAt: row.captured_at,
      players: row.players === null || row.players === undefined ? null : Number(row.players),
      maxPlayers: row.max_players === null || row.max_players === undefined ? null : Number(row.max_players),
      online: Boolean(row.online),
      source: row.source || ''
    }));
    return withCors(json({ ok: true, address, year, samples }), request, env);
  } catch (error) {
    return withCors(jsonError(503, 'Yearly history is temporarily unavailable.'), request, env);
  }
}
