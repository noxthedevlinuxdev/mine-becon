(() => {
  const content = document.querySelector('#creator-content');
  const userLine = document.querySelector('#dashboard-user');
  const form = document.querySelector('#dashboard-server-form');
  const message = document.querySelector('#dashboard-message');
  const list = document.querySelector('#dashboard-my-servers');
  const serverCount = document.querySelector('#server-count');
  const stats = {
    total: document.querySelector('#stat-total'),
    active: document.querySelector('#stat-active'),
    pending: document.querySelector('#stat-pending')
  };

  const setMessage = (text, tone = '') => {
    if (!message) return;
    message.textContent = text;
    message.dataset.tone = tone;
  };

  const sync = user => {
    if (!content) return;
    content.hidden = !user;
    if (userLine) userLine.textContent = user ? `Signed in as ${user.name || user.email} · ${user.email}` : '';
    if (!user) setMessage('Sign in with Google to add a server.');
  };
  window.addEventListener('minebeacon:auth', event => sync(event.detail?.user));
  sync(window.MineBeaconAuth?.user || null);

  const renderServers = (servers = []) => {
    if (stats.total) stats.total.textContent = String(servers.length);
    if (stats.active) stats.active.textContent = String(servers.filter(server => server.status === 'active').length);
    if (stats.pending) stats.pending.textContent = String(servers.filter(server => server.status === 'pending').length);
    if (serverCount) serverCount.textContent = String(servers.length);
    if (!list) return;

    list.replaceChildren();
    if (!servers.length) {
      const empty = document.createElement('div');
      empty.className = 'my-servers-empty';
      empty.innerHTML = '<span aria-hidden="true">◇</span><strong>No servers yet</strong><small>Add your first listing to see it here.</small>';
      list.append(empty);
      return;
    }

    for (const server of servers) {
      const name = server.name || server.address;
      const row = document.createElement('div');
      row.className = 'my-server-row';

      const avatar = document.createElement('span');
      avatar.className = 'server-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = name.slice(0, 1).toUpperCase();

      const details = document.createElement('div');
      details.className = 'my-server-details';
      const title = document.createElement('strong');
      title.textContent = name;
      const address = document.createElement('small');
      address.textContent = server.address;
      const badges = document.createElement('div');
      badges.className = 'server-badges';
      const edition = document.createElement('span');
      edition.textContent = server.edition === 'BEDROCK' ? 'BEDROCK' : server.edition === 'CROSS_PLAY' ? 'JAVA + BEDROCK' : 'JAVA';
      const status = document.createElement('span');
      status.dataset.status = server.status || 'active';
      status.textContent = server.status === 'pending' ? 'IN REVIEW' : 'LIVE';
      badges.append(edition, status);
      details.append(title, address, badges);

      const actions = document.createElement('div');
      actions.className = 'my-server-actions';
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'my-server-copy';
      copy.textContent = 'COPY';
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(server.address);
          copy.textContent = 'COPIED';
          window.setTimeout(() => { copy.textContent = 'COPY'; }, 1400);
        } catch {
          copy.textContent = 'SELECT ADDRESS';
        }
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'my-server-remove';
      remove.textContent = 'REMOVE';
      remove.addEventListener('click', async () => {
        if (!window.confirm(`Remove ${name} from the shared directory?`)) return;
        remove.disabled = true;
        try {
          const result = await window.MineBeaconCommunity.remove(server.id);
          setMessage(result.message || 'Server removed.', 'success');
        } catch (error) {
          remove.disabled = false;
          setMessage(error.message || 'Could not remove the server.', 'error');
        }
      });
      actions.append(copy, remove);

      row.append(avatar, details, actions);
      list.append(row);
    }
  };
  window.addEventListener('minebeacon:my-servers', event => renderServers(event.detail));
  if (window.MineBeaconCommunity?.mine) renderServers(window.MineBeaconCommunity.mine);

  form?.addEventListener('submit', async event => {
    event.preventDefault();
    const data = new FormData(form);
    const server = {
      name: String(data.get('name') || '').trim(),
      address: String(data.get('address') || '').trim().toLowerCase(),
      edition: String(data.get('edition') || 'JAVA'),
      description: String(data.get('description') || '').trim(),
      website: String(data.get('website') || '')
    };
    const button = form.querySelector('button[type="submit"]');
    if (!server.name || !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?$/i.test(server.address)) {
      setMessage('Enter a valid name and server hostname, optionally followed by a port.', 'error');
      return;
    }
    button.disabled = true;
    setMessage('Saving to the shared directory…');
    try {
      const result = await window.MineBeaconCommunity.submit(server);
      setMessage(result.message || 'Saved to the shared directory.', 'success');
      form.reset();
      form.querySelector('input[name="name"]')?.focus();
    } catch (error) {
      setMessage(error.message || 'Could not save the server.', 'error');
    } finally {
      button.disabled = false;
    }
  });
})();
