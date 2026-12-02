/* =========================================================
   Tonearm — uygulama kabuğu
   Hash router · rol bazlı erişim · üst menü · alt bilgi · başlatma
   ========================================================= */
(function (TA) {
  'use strict';
  const { esc, qs, $, roleLabel } = TA.u;
  const ui = TA.ui, api = TA.api, icon = ui.icon;

  TA.state = { user: null };
  TA.RANK = { user: 1, moderator: 2, admin: 3 };

  /* ---------------- rotalar ---------------- */
  const ROUTES = [
    ['/', 'home', 'Tonearm'],
    ['/explore', 'explore', 'Explore'],
    ['/top', 'top', 'Top rated'],
    ['/search', 'search', 'Search'],
    ['/release/:id', 'release'],
    ['/artist/:id', 'artist'],
    ['/u/:username', 'profile'],
    ['/list/:id', 'list', 'List'],
    ['/login', 'login', 'Sign in', { guest: true }],
    ['/register', 'register', 'Create account', { guest: true }],
    ['/feed', 'feed', 'Feed', { role: 'user' }],
    ['/diary', 'diary', 'Listening diary', { role: 'user' }],
    ['/lists', 'lists', 'My lists', { role: 'user' }],
    ['/social', 'social', 'Social', { role: 'user' }],
    ['/stats', 'stats', 'My stats', { role: 'user' }],
    ['/similar', 'similar', 'Similar users', { role: 'user' }],
    ['/settings', 'settings', 'Settings', { role: 'user' }],
    ['/admin', 'adminOverview', 'Admin', { role: 'admin' }],
    ['/admin/catalog', 'adminCatalog', 'Catalog', { role: 'admin' }],
    ['/admin/release/new', 'adminRelease', 'New release', { role: 'admin' }],
    ['/admin/release/:id', 'adminRelease', 'Edit release', { role: 'admin' }],
    ['/admin/moderation', 'adminModeration', 'Moderation', { role: 'moderator' }],
    ['/admin/users', 'adminUsers', 'Users', { role: 'admin' }],
    ['/admin/reports', 'adminReports', 'Reports', { role: 'admin' }],
  ].map(([pattern, page, title, opts]) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '/?$');
    return { pattern, page, title, opts: opts || {}, re, keys };
  });

  function parseHash() {
    const h = location.hash.replace(/^#/, '') || '/';
    const i = h.indexOf('?');
    const path = (i >= 0 ? h.slice(0, i) : h) || '/';
    return { path, query: Object.fromEntries(new URLSearchParams(i >= 0 ? h.slice(i + 1) : '')), full: h };
  }

  TA.setTitle = (t) => { document.title = t && t !== 'Tonearm' ? t + ' — Tonearm' : 'Tonearm · music diary'; };
  TA.go = (path, query) => {
    const h = '#' + path + qs(query);
    if (location.hash === h) render();
    else location.hash = h;
  };
  TA.refresh = () => render({ silent: true });
  TA.needAuth = () => {
    ui.toast('You need to sign in to do that.', 'err');
    TA.go('/login', { next: parseHash().full });
  };
  TA.login = (res) => {
    api.setToken(res.token);
    TA.state.user = res.user;
    renderFooter();
  };
  TA.logout = async (silent) => {
    if (!silent) { try { await api.auth.logout(); } catch (e) { /* önemsiz */ } }
    api.setToken(null);
    TA.state.user = null;
    renderFooter();
  };

  /* ---------------- render ---------------- */
  let seq = 0;
  async function render(opts) {
    opts = opts || {};
    const { path, query, full } = parseHash();
    const view = $('#view');
    let route = null;
    const params = {};
    for (const r of ROUTES) {
      const m = path.match(r.re);
      if (m) {
        route = r;
        r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
        break;
      }
    }
    renderHeader(path);
    closeMobileNav();
    closeUserMenu();
    const my = ++seq;
    const u = TA.state.user;

    if (!route) { view.innerHTML = statusPage('404', 'Page not found', 'The page you are looking for may have moved, or never existed.'); TA.setTitle('Not found'); return; }
    if (route.opts.role && !u) { TA.go('/login', { next: full }); return; }
    if (route.opts.role && TA.RANK[u.role] < TA.RANK[route.opts.role]) { view.innerHTML = statusPage('403', 'No access', 'This page is only available to the ' + roleLabel(route.opts.role).toLowerCase() + ' role.'); return; }
    if (route.opts.guest && u) { TA.go('/feed'); return; }

    document.body.dataset.page = route.page;
    if (!opts.silent) {
      view.innerHTML = ui.loading();
      window.scrollTo(0, 0);
    }
    TA.setTitle(route.title || 'Tonearm');
    const holder = document.createElement('div');
    holder.className = 'page page--' + route.page;
    try {
      await TA.pages[route.page](holder, { params, query, path });
      if (my !== seq) return;
      const y = window.scrollY;
      view.replaceChildren(holder);
      if (opts.silent) window.scrollTo(0, y);
      const af = holder.querySelector('[autofocus]');
      if (af) af.focus();
    } catch (err) {
      if (my !== seq) return;
      if (err.status === 401) { await TA.logout(true); TA.go('/login', { next: full }); return; }
      if (!err.status) console.error(err);
      view.innerHTML = err.status === 404
        ? statusPage('404', 'Not found', err.message)
        : err.status === 403
          ? statusPage('403', 'No access', err.message)
          : statusPage('!', 'Something went wrong', err.message || 'Unexpected error.');
    }
  }

  function statusPage(code, title, text) {
    return `<section class="errpage wrap"><div class="errpage__code display">${esc(code)}</div><h1 class="errpage__t">${esc(title)}</h1><p class="errpage__p">${esc(text)}</p><a class="btn btn--primary" href="#/">${icon('arrowR')} Home</a></section>`;
  }

  /* ---------------- üst menü ---------------- */
  function navLinks() {
    const u = TA.state.user;
    const r = u ? TA.RANK[u.role] : 0;
    const L = [];
    if (u) L.push(['/feed', 'Feed']);
    L.push(['/explore', 'Explore'], ['/top', 'Top rated']);
    if (u) L.push(['/diary', 'Diary'], ['/lists', 'Lists'], ['/social', 'Social']);
    if (r >= 3) L.push(['/admin', 'Admin']);
    else if (r === 2) L.push(['/admin/moderation', 'Moderation']);
    return L;
  }
  function isActive(href, path) {
    if (href === '/admin' || href === '/admin/moderation') return path.startsWith('/admin');
    if (href === '/lists') return path === '/lists' || path.startsWith('/list/');
    return path === href || path.startsWith(href + '/');
  }
  function renderHeader(path) {
    path = path || parseHash().path;
    const u = TA.state.user;
    const q = path === '/search' ? parseHash().query.q || '' : '';
    $('#topbar').innerHTML = `
      <div class="wrap topbar__in">
        <a class="brand" href="#/" aria-label="Tonearm home">${ui.LOGO}<span>Tonearm</span></a>
        <nav class="nav" aria-label="Main menu">${navLinks().map(([h, l]) => `<a href="#${h}"${isActive(h, path) ? ' class="is-active" aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
        <form class="hsearch" id="hsearch" role="search">${icon('search', 15)}<input name="q" value="${esc(q)}" placeholder="Releases, artists, tracks…" aria-label="Search"><kbd class="kbd">/</kbd></form>
        ${u ? `<div class="umenu">
            <button class="umenu__btn" id="umenu-btn" aria-haspopup="menu" aria-expanded="false">${ui.avatar(u, 30)}<span class="umenu__name">${esc(u.username)}</span>${icon('chevron', 14)}</button>
            <div class="umenu__pop" id="umenu-pop" role="menu" hidden>
              <div class="umenu__head"><b>${esc(u.display_name || u.username)}</b><span class="mono faint">${roleLabel(u.role)}</span></div>
              <a role="menuitem" href="#/u/${esc(u.username)}">${icon('user')} My profile</a>
              <a role="menuitem" href="#/stats">${icon('chart')} My stats</a>
              <a role="menuitem" href="#/similar">${icon('users')} Similar users</a>
              <a role="menuitem" href="#/settings">${icon('settings')} Settings</a>
              <button role="menuitem" data-act="logout">${icon('logout')} Sign out</button>
            </div>
          </div>`
          : `<div class="hauth"><a class="btn btn--ghost btn--sm" href="#/login">Sign in</a><a class="btn btn--primary btn--sm" href="#/register">Sign up</a></div>`}
        <button class="burger icon-btn" id="burger" aria-label="Open menu" aria-expanded="false">${icon('menu', 22)}</button>
      </div>`;
  }
  TA.renderHeader = () => renderHeader();

  function closeUserMenu() {
    const pop = $('#umenu-pop');
    if (pop) { pop.hidden = true; $('#umenu-btn').setAttribute('aria-expanded', 'false'); }
  }

  /* ---------------- mobil menü ---------------- */
  function openMobileNav() {
    const u = TA.state.user;
    const links = navLinks().concat(u ? [['/u/' + u.username, 'My profile'], ['/stats', 'Stats'], ['/similar', 'Similar users'], ['/settings', 'Settings']] : [['/login', 'Sign in'], ['/register', 'Create account']]);
    const el = $('#mnav');
    el.innerHTML = `
      <div class="mnav__top"><span class="brand">${ui.LOGO}<span>Tonearm</span></span><button class="icon-btn" data-close-nav aria-label="Close menu">${icon('x', 22)}</button></div>
      <form class="mnav__search" id="msearch">${icon('search', 18)}<input name="q" placeholder="Search…" aria-label="Search"></form>
      <nav class="mnav__links">${links.map(([h, l], i) => `<a href="#${h}"><span class="mono">${TA.u.two(i + 1)}</span>${esc(l)}</a>`).join('')}</nav>
      ${u ? `<button class="btn btn--ghost" data-act="logout">${icon('logout')} Sign out</button>` : ''}`;
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('is-open'));
    document.body.classList.add('no-scroll');
    $('#burger').setAttribute('aria-expanded', 'true');
  }
  function closeMobileNav() {
    const el = $('#mnav');
    if (!el || el.hidden) return;
    el.classList.remove('is-open');
    document.body.classList.remove('no-scroll');
    setTimeout(() => { if (!el.classList.contains('is-open')) el.hidden = true; }, 350);
    const b = $('#burger');
    if (b) b.setAttribute('aria-expanded', 'false');
  }

  /* ---------------- alt bilgi ---------------- */
  function renderFooter() {
    $('#footer').innerHTML = `
      <div class="wrap footer__cols">
        <div class="footer__about">
          <span class="brand">${ui.LOGO}<span>Tonearm</span></span>
          <p>Social rating and listening diary for albums, EPs and singles. BIL372 Database Systems term project — TOBB ETÜ.</p>
        </div>
        <div><div class="footer__h mono">Explore</div><a href="#/explore">Catalog</a><a href="#/top">Top rated</a><a href="#/search">Search</a></div>
        <div><div class="footer__h mono">Account</div>${TA.state.user ? '<a href="#/diary">My diary</a><a href="#/lists">My lists</a><a href="#/stats">Stats</a>' : '<a href="#/login">Sign in</a><a href="#/register">Create account</a>'}</div>
        <div><div class="footer__h mono">System</div>
          <span class="footer__api mono"><i class="is-live"></i>API: ${esc(TA.config.API_BASE || location.host)} · PostgreSQL</span>
        </div>
      </div>
      <div class="footer__big display" aria-hidden="true">Tonearm</div>`;
  }

  /* ---------------- genel olaylar ---------------- */
  function bindGlobal() {
    document.addEventListener('submit', (e) => {
      if (e.target.id === 'hsearch' || e.target.id === 'msearch') {
        e.preventDefault();
        const q = e.target.q.value.trim();
        if (q) TA.go('/search', { q });
      }
    });
    document.addEventListener('click', async (e) => {
      const ub = e.target.closest('#umenu-btn');
      if (ub) {
        const pop = $('#umenu-pop');
        pop.hidden = !pop.hidden;
        ub.setAttribute('aria-expanded', String(!pop.hidden));
        return;
      }
      if (!e.target.closest('#umenu-pop')) closeUserMenu();
      if (e.target.closest('#burger')) return openMobileNav();
      if (e.target.closest('#mnav a')) closeMobileNav();
      if (e.target.closest('[data-close-nav]')) return closeMobileNav();
      const act = e.target.closest('[data-act]');
      if (act && act.dataset.act === 'logout') {
        await TA.logout();
        ui.toast('Signed out');
        TA.go('/');
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
        const i = $('#hsearch input');
        if (i && i.offsetParent) { e.preventDefault(); i.focus(); }
      }
      if (e.key === 'Escape') { closeUserMenu(); closeMobileNav(); }
    });

    // hover etiketi (grafikler, ikon düğmeleri)
    const tip = $('#tooltip');
    document.addEventListener('mouseover', (e) => {
      const el = e.target.closest('[data-tip]');
      if (!el) { tip.hidden = true; return; }
      tip.textContent = el.getAttribute('data-tip');
      tip.hidden = false;
    });
    document.addEventListener('mousemove', (e) => {
      if (tip.hidden) return;
      const x = Math.min(Math.max(e.clientX, tip.offsetWidth / 2 + 8), window.innerWidth - tip.offsetWidth / 2 - 8);
      tip.style.left = x + 'px';
      tip.style.top = e.clientY + 'px';
    });
    document.addEventListener('scroll', () => (tip.hidden = true), { passive: true });
    window.addEventListener('hashchange', () => { tip.hidden = true; render(); });
  }

  /* ---------------- başlat ---------------- */
  async function boot() {
    if (api.hasToken()) {
      try { TA.state.user = await api.auth.me(); } catch (e) { api.setToken(null); }
    }
    renderFooter();
    bindGlobal();
    render();
  }
  boot();
})(window.TA);
