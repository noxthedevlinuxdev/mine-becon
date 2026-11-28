(() => {
  const base = String(window.MINEBEACON_API_BASE || '').replace(/\/$/, '');
  const localKey = 'minebeacon:custom-servers:v1';
  const clean = item => ({
    name: String(item.name || '').trim().slice(0, 70),
    address: String(item.address || '').trim().toLowerCase(),
    edition: ['JAVA', 'BEDROCK', 'CROSS_PLAY'].includes(item.edition) ? item.edition : 'JAVA',
    description: String(item.description || '').trim().slice(0, 240),
    custom: true,
    ...(item.id ? { id: String(item.id) } : {}),
    ...(item.status ? { status: String(item.status) } : {})
  });
  const getLocal = () => {
    try {
      const value = JSON.parse(localStorage.getItem(localKey) || '[]');
      return Array.isArray(value) ? value.map(clean).filter(item => item.name && item.address) : [];
    } catch { return []; }
  };
  let current = [];
  let mine = [];
  const announce = servers => {
    current = servers;
    window.dispatchEvent(new CustomEvent('minebeacon:custom-servers', { detail: servers }));
  };
  const announceMine = servers => {
    mine = servers;
    window.dispatchEvent(new CustomEvent('minebeacon:my-servers', { detail: servers }));
  };
  const request = async (path, { headers = {}, ...options } = {}) => {
    const response = await fetch(`${base}${path}`, {
      credentials: 'include',
      headers: { accept: 'application/json', ...headers },
      signal: AbortSignal.timeout(12000),
      ...options
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'The shared directory is unavailable.');
    return data;
  };
  const load = async () => {
    announce(getLocal());
    announceMine([]);
    if (!base) return;
    try {
      const data = await request('/api/servers');
      const servers = Array.isArray(data.servers) ? data.servers.map(clean) : [];
      announce([...getLocal(), ...servers]);
    } catch {
      announce(getLocal());
    }
    if (!window.MineBeaconAuth?.user) return;
    try {
      const data = await request('/api/servers?mine=1');
      announceMine(Array.isArray(data.servers) ? data.servers.map(clean) : []);
    } catch {
      announceMine([]);
    }
  };
  const saveLocal = server => {
    const next = getLocal();
    if (!next.some(item => item.address === server.address)) next.unshift(clean(server));
    try { localStorage.setItem(localKey, JSON.stringify(next.slice(0, 50))); } catch { /* Keep the current-session listing if storage is full. */ }
    announce(getLocal());
  };
  const submit = async server => {
    if (!base) throw new Error('Your server was saved on this device. Shared submissions are not connected yet.');
    if (!window.MineBeaconAuth?.user) throw new Error('Sign in with Google to add a server to the shared directory.');
    const data = await request('/api/servers', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...server, website: String(server.website || '') })
    });
    await load();
    return data;
  };
  const remove = async id => {
    if (!base || !window.MineBeaconAuth?.user) throw new Error('Sign in with Google to manage your servers.');
    const data = await request(`/api/servers/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await load();
    return data;
  };
  window.MineBeaconCommunity = {
    base,
    get servers() { return current; },
    get mine() { return mine; },
    getLocal,
    load,
    saveLocal,
    submit,
    remove
  };
  window.addEventListener('minebeacon:auth', () => load());
  window.addEventListener('storage', event => { if (event.key === localKey) load(); });
  load();
})();
