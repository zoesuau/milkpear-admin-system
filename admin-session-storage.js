(function (root) {
  'use strict';
  // Only completed administrator sessions are shared. OAuth state/nonce/PKCE,
  // order caches and unfinished operations remain in tab-scoped storage.
  root.createAdminSessionStorage = function ({ namespace, temporary, persistent, now = Date.now, onExternalChange = () => {} }) {
    const tokenKey = namespace + ':admin-session-token';
    const nameKey = namespace + ':admin-display-name';
    const recordKey = namespace + ':admin-persistent-session-v1';
    const maxAge = 30 * 24 * 60 * 60 * 1000;
    const empty = (signedOut = false) => ({ version: 1, token: '', displayName: '', expiresAt: 0, signedOut });
    let active = empty(), invalidated = false, durable = !!persistent;
    const read = () => {
      if (!durable) return active;
      try {
        const raw = persistent.getItem(recordKey);
        if (raw === null) return null;
        let value;
        try { value = JSON.parse(raw); } catch { return empty(); }
        if (value?.version !== 1 || typeof value.token !== 'string' || value.token.length > 4096 ||
            typeof value.displayName !== 'string' || !Number.isFinite(value.expiresAt)) return empty();
        return value;
      } catch { durable = false; return active; }
    };
    const write = value => {
      if (durable) {
        try { persistent.setItem(recordKey, JSON.stringify(value)); }
        catch { durable = false; }
      }
    };
    const mirror = value => {
      try {
        if (value.token) temporary.setItem(tokenKey, value.token); else temporary.removeItem(tokenKey);
        if (value.token && value.displayName) temporary.setItem(nameKey, value.displayName); else temporary.removeItem(nameKey);
      } catch { /* In-memory session remains usable when tab storage is unavailable. */ }
    };
    const alive = value => value?.token && value.expiresAt > now() && value.expiresAt <= now() + maxAge;
    const legacy = { token: temporary.getItem(tokenKey) || '', displayName: temporary.getItem(nameKey) || '' };
    const stored = read();
    if (alive(stored)) active = stored;
    else if (stored === null && legacy.token) {
      // Migration does not change the server's original createdAt or expiry.
      active = { version: 1, ...legacy, expiresAt: now() + maxAge };
      write(active);
    } else if (!durable && legacy.token) active = { version: 1, ...legacy, expiresAt: now() + maxAge };
    // Existing empty records include logouts made before the marker was added.
    // Preserve that intent through upgrades and repeated browser restarts.
    else { active = empty(stored !== null && stored?.signedOut !== false); write(active); }
    mirror(active);

    function sync() {
      if (invalidated) return;
      const latest = read();
      if ((latest?.token || '') !== active.token) {
        // A live tab must not silently change identity or republish its old
        // credential after another tab signs out/switches accounts.
        invalidated = true; active = empty(true); mirror(active);
        onExternalChange();
        return;
      }
      if (active.token && !alive(latest)) {
        active = empty(); write(active); mirror(active);
        return;
      }
      if (latest) { active = latest; mirror(active); }
    }
    return Object.freeze({
      recordKey,
      get persistent() { return durable; },
      get isSignedOut() { sync(); return !active.token && active.signedOut === true; },
      sync,
      getItem(key) {
        if (key !== tokenKey && key !== nameKey) throw Error('ADMIN_SESSION_STORAGE_KEY_INVALID');
        sync();
        return (key === tokenKey ? active.token : active.displayName) || null;
      },
      setItem(key, value) {
        if (key !== tokenKey && key !== nameKey) throw Error('ADMIN_SESSION_STORAGE_KEY_INVALID');
        value = String(value || '').trim();
        if (key === tokenKey) {
          if (!value) { this.removeItem(key); return; }
          if (value.length > 4096) throw Error('ADMIN_SESSION_TOKEN_INVALID');
          const latest = read();
          active = alive(latest) && latest.token === value ? latest :
            { version: 1, token: value, displayName: '', expiresAt: now() + maxAge };
          invalidated = false;
        } else {
          sync(); if (!active.token) return;
          active = { ...active, displayName: value.slice(0, 160) };
        }
        write(active); mirror(active);
      },
      removeItem(key) {
        if (key !== tokenKey && key !== nameKey) throw Error('ADMIN_SESSION_STORAGE_KEY_INVALID');
        const latest = read();
        if (key === nameKey) {
          sync(); if (!active.token) return;
          active = { ...active, displayName: '' }; write(active); mirror(active); return;
        }
        // Compare against this tab's identity: a late rejection for an old
        // session must never erase a newer login stored by another tab.
        if (!invalidated && (latest?.token || '') === active.token) write(empty(true));
        active = empty(true); invalidated = false; mirror(active);
      },
    });
  };
})(window);
