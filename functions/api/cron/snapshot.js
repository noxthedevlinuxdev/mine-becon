import { addressKey, json, jsonError, normalizeAddress } from '../../../lib/cf-api.js';

const CATALOG = 'https://api.minecraftserver.id/api/v1/public';

const fetchJson = async url => {
  const response = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`Source returned HTTP ${response.status}`);
  return response.json();
};

const flatten = value => {
  if (Array.isArray(value)) return value.map(flatten).filter(Boolean).join(' ').trim();
  if (value && typeof value === 'object') return '';
  return value == null ? '' : String(value).replace(/§[0-9a-fk-or]/gi, '').trim();
};

const numeric = value => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const editionOf = value => {
  const edition = String(value || '').toUpperCase();
  if (edition.includes('BEDROCK')) return edition.includes('JAVA') ? 'CROSS_PLAY' : 'BEDROCK';
  return 'JAVA';
};

const fullAddress = server => {
  const edition = editionOf(server.edition);
  const defaultPort = edition === 'BEDROCK' ? 19132 : 25565;
  const hasPort = String(server.address || '').includes(':');
  return server.port && Number(server.port) !== defaultPort && !hasPort ? `${server.address}:${server.port}` : server.address;
};

const syncDirectory = async (db, servers, capturedAt) => {
  const statements = [];
  const seen = new Set();
  for (const server of servers) {
    const address = normalizeAddress(fullAddress(server));
    if (!address || seen.has(address)) continue;
    seen.add(address);
    const key = await addressKey(address);
    const edition = editionOf(server.edition);
    const tags = Array.isArray(server.tags) ? server.tags.filter(tag => typeof tag === 'string').slice(0, 12) : [];
    statements.push(db.prepare(`
      INSERT INTO directory_servers (
        id, address, address_key, name, edition, description, version, version_family, tags,
        icon_url, slug, status, current_players, max_players, uptime_percent_30d, monthly_votes,
        source, synced_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(address_key) DO UPDATE SET
        address = excluded.address,
        name = excluded.name,
        edition = excluded.edition,
        description = excluded.description,
        version = excluded.version,
        version_family = excluded.version_family,
        tags = excluded.tags,
        icon_url = excluded.icon_url,
        slug = excluded.slug,
        status = excluded.status,
        current_players = excluded.current_players,
        max_players = excluded.max_players,
        uptime_percent_30d = excluded.uptime_percent_30d,
        monthly_votes = excluded.monthly_votes,
        source = excluded.source,
        synced_at = excluded.synced_at,
        updated_at = excluded.updated_at
    `).bind(
      key,
      address,
      key,
      flatten(server.name || address).slice(0, 120) || address,
      edition,
      flatten(server.description).slice(0, 500),
      flatten(server.version).slice(0, 80),
      flatten(server.versionFamily).slice(0, 80),
      JSON.stringify(tags),
      /^https:\/\//.test(String(server.iconUrl || '')) ? String(server.iconUrl).slice(0, 500) : null,
      flatten(server.slug).slice(0, 120) || null,
      String(server.status || '').toUpperCase() === 'ONLINE' ? 'ONLINE' : 'OFFLINE',
      numeric(server.currentPlayers),
      numeric(server.maxPlayers),
      numeric(server.uptimePercent30d),
      numeric(server.monthlyVotes),
      'MinecraftServer.ID',
      capturedAt,
      capturedAt,
      capturedAt
    ));
  }
  for (let index = 0; index < statements.length; index += 100) {
    await db.batch(statements.slice(index, index + 100));
  }
  await db.prepare('DELETE FROM directory_servers WHERE synced_at < ?').bind(capturedAt).run();
  return seen.size;
};

const snapshotStatement = (db, row) => db.prepare(`
  INSERT INTO player_snapshots (server_key, day, address, captured_at, online, players, max_players, source)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(server_key, day) DO UPDATE SET
    address = excluded.address,
    captured_at = excluded.captured_at,
    online = excluded.online,
    players = excluded.players,
    max_players = excluded.max_players,
    source = excluded.source
`).bind(row.key, row.day, row.address, row.capturedAt, row.online ? 1 : 0, row.players, row.maxPlayers, row.source);

const writeSnapshots = async (db, rows, capturedAt, day) => {
  for (let index = 0; index < rows.length; index += 100) {
    const batch = rows.slice(index, index + 100).map(row => snapshotStatement(db, { ...row, capturedAt, day }));
    if (batch.length) await db.batch(batch);
  }
};

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'POST') return jsonError(405, 'Use POST.');
  if (!env.CRON_SECRET || request.headers.get('Authorization') !== `Bearer ${env.CRON_SECRET}`) return jsonError(401, 'Unauthorized.');

  try {
    if (!env.DB) throw new Error('The D1 database binding is missing.');
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const capturedAt = now.toISOString();

    const first = await fetchJson(`${CATALOG}/servers?limit=50&page=1&sort=players`);
    if (!first.success || !first.data) throw new Error('Directory response was invalid.');
    const pages = Math.max(1, Math.min(10, Number(first.data.totalPages) || 1));
    const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, index) => fetchJson(`${CATALOG}/servers?limit=50&page=${index + 2}&sort=players`)));
    const allServers = [...(first.data.servers || []), ...rest.flatMap(item => item.data?.servers || [])];
    const synced = await syncDirectory(env.DB, allServers, capturedAt);

    const rows = [];
    for (const server of allServers) {
      const address = normalizeAddress(fullAddress(server));
      if (!address) continue;
      const players = server.currentPlayers === null || server.currentPlayers === undefined ? null : Number(server.currentPlayers);
      const maxPlayers = Number(server.maxPlayers);
      rows.push({
        address,
        key: await addressKey(address),
        online: String(server.status).toUpperCase() === 'ONLINE',
        players: Number.isFinite(players) ? players : null,
        maxPlayers: Number.isFinite(maxPlayers) ? maxPlayers : null,
        source: 'MinecraftServer.ID'
      });
    }
    await writeSnapshots(env.DB, rows, capturedAt, day);
    let stored = rows.length;

    const seen = new Set(rows.map(row => row.address));
    const custom = await env.DB.prepare("SELECT address FROM community_servers WHERE status = 'active' LIMIT 12").all();
    for (const item of custom.results || []) {
      const address = normalizeAddress(item.address);
      if (!address || seen.has(address)) continue;
      try {
        const status = await fetchJson(`https://api.mcsrvstat.us/3/${encodeURIComponent(address)}`);
        const players = status.online ? Number(status.players?.online) : null;
        const maxPlayers = Number(status.players?.max);
        await env.DB.batch([snapshotStatement(env.DB, {
          address,
          key: await addressKey(address),
          online: Boolean(status.online),
          players: Number.isFinite(players) ? players : null,
          maxPlayers: Number.isFinite(maxPlayers) ? maxPlayers : null,
          source: 'MCSRVStat',
          capturedAt,
          day
        })]);
        stored += 1;
      } catch { /* One failing host should not discard the catalog snapshots. */ }
    }

    await env.DB.prepare('DELETE FROM submission_limits WHERE expires_at < ?').bind(Date.now()).run();
    return json({ ok: true, day, stored, synced });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return jsonError(500, `Snapshot collection failed. ${message}`);
  }
}
