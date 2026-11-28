(() => {
  const base = String(window.MINEBEACON_API_BASE || '').replace(/\/$/, '');
  const api = (path, options = {}) => fetch(`${base}${path}`, { credentials: 'include', ...options });
  let user = null;
  let clientId = '';
  let resolveReady;
  const ready = new Promise(resolve => { resolveReady = resolve; });

  const status = () => document.querySelector('#auth-status');
  const signin = () => document.querySelector('#google-signin');
  const userBox = () => document.querySelector('#auth-user');

  const emit = () => window.dispatchEvent(new CustomEvent('minebeacon:auth', { detail: { user } }));

  const render = () => {
    const dashboardLink = document.querySelector('#creator-dashboard-link');
    if (dashboardLink) dashboardLink.hidden = !user;
    if (!status()) return;
    if (user) {
      status().textContent = `Signed in as ${user.name || user.email}`;
      if (signin()) signin().hidden = true;
      if (userBox()) {
        userBox().hidden = false;
        const avatar = userBox().querySelector('#auth-avatar');
        const label = userBox().querySelector('#auth-label');
        if (avatar) {
          avatar.hidden = !user.picture;
          if (user.picture) avatar.src = user.picture;
        }
        if (label) label.textContent = user.email || user.name || 'Google account';
      }
    } else {
      status().textContent = clientId
        ? 'Sign in with Google to add servers to the shared directory.'
        : 'Google sign-in is not configured for this deployment yet.';
      if (signin()) signin().hidden = false;
      if (userBox()) userBox().hidden = true;
    }
  };

  const renderGoogleButton = () => {
    const container = signin();
    if (!clientId || !container || !window.google?.accounts?.id) return;
    container.replaceChildren();
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: async response => {
        try {
          const result = await api('/api/auth/google', {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ credential: response.credential })
          });
          const data = await result.json().catch(() => ({}));
          if (!result.ok) throw new Error(data.error || 'Google sign-in failed.');
          user = data.user || null;
          render();
          emit();
          const redirectTarget = document.querySelector('[data-signin-redirect]')?.getAttribute('data-signin-redirect');
          if (redirectTarget) window.location.assign(redirectTarget);
        } catch (error) {
          if (status()) status().textContent = error.message || 'Google sign-in failed.';
        }
      },
      ux_mode: 'popup',
      auto_select: false
    });
    window.google.accounts.id.renderButton(container, {
      theme: 'outline',
      size: 'large',
      text: 'signin_with',
      shape: 'rectangular',
      width: 250
    });
  };

  const loadGoogleScript = () => new Promise(resolve => {
    if (window.google?.accounts?.id) return resolve();
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => resolve();
    document.head.append(script);
  });

  const loadSession = async () => {
    try {
      const response = await api('/api/auth/session', { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
      const data = await response.json().catch(() => ({}));
      user = response.ok && data.user ? data.user : null;
    } catch {
      user = null;
    }
    render();
    emit();
  };

  const signOut = async () => {
    try {
      await api('/api/auth/session', { method: 'DELETE', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
    } catch { /* Clear the local view even if the network is unavailable. */ }
    window.google?.accounts?.id?.disableAutoSelect?.();
    user = null;
    render();
    renderGoogleButton();
    emit();
  };

  document.querySelector('#auth-signout')?.addEventListener('click', signOut);

  const init = async () => {
    try {
      const response = await api('/api/config', { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
      if (response.ok) {
        const data = await response.json().catch(() => ({}));
        clientId = String(window.MINEBEACON_GOOGLE_CLIENT_ID || data.googleClientId || '').trim();
      }
    } catch { /* Sign-in stays disabled when the API is unreachable. */ }
    if (clientId) await loadGoogleScript();
    renderGoogleButton();
    await loadSession();
  };

  window.MineBeaconAuth = { get user() { return user; }, ready, signOut };
  init().catch(() => { render(); }).finally(() => resolveReady());
})();
