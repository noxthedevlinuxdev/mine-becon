(() => {
  const content = document.querySelector('#creator-content');
  const userLine = document.querySelector('#dashboard-user');
  const form = document.querySelector('#dashboard-server-form');
  const message = document.querySelector('#dashboard-message');
  const list = document.querySelector('#dashboard-my-servers');

  const sync = user => {
    if (!content) return;
    content.hidden = !user;
    if (userLine) userLine.textContent = user ? `Signed in as ${user.name || user.email} · ${user.email}` : '';
    if (!user && message) message.textContent = 'Sign in with Google to add a server.';
  };
  window.addEventListener('minebeacon:auth', event => sync(event.detail?.user));
  sync(window.MineBeaconAuth?.user || null);

  const renderServers = (servers = []) => {
    if (!list) return;
    list.replaceChildren();
    if (!servers.length) {
      const empty = document.createElement('p');
      empty.className = 'my-servers-empty';
      empty.textContent = 'You have not added a shared server yet.';
      list.append(empty);
      return;
    }
    for (const server of servers) {
      const row = document.createElement('div');
      row.className = 'my-server-row';
      const details = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = server.name || server.address;
      const address = document.createElement('small');
      address.textContent = `${server.address}${server.status ? ` · ${server.status}` : ''}`;
      details.append(name, address);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'my-server-remove';
      remove.textContent = 'REMOVE';
      remove.addEventListener('click', async () => {
        remove.disabled = true;
        try {
          const result = await window.MineBeaconCommunity.remove(server.id);
          if (message) message.textContent = result.message || 'Server removed.';
        } catch (error) {
          remove.disabled = false;
          if (message) message.textContent = error.message || 'Could not remove the server.';
        }
      });
      row.append(details, remove);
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
      if (message) message.textContent = 'Enter a valid name and server hostname, optionally followed by a port.';
      return;
    }
    button.disabled = true;
    if (message) message.textContent = 'Saving to the shared directory…';
    try {
      const result = await window.MineBeaconCommunity.submit(server);
      if (message) message.textContent = result.message || 'Saved to the shared directory.';
      form.reset();
    } catch (error) {
      if (message) message.textContent = error.message || 'Could not save the server.';
    } finally {
      button.disabled = false;
    }
  });
})();
