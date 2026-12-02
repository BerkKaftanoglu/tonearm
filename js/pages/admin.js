/* =========================================================
   Tonearm — yönetici & moderatör paneli
   Genel bakış · Katalog · Yayın editörü (transaction) ·
   Moderasyon · Kullanıcılar · Raporlar
   ========================================================= */
(function (TA) {
  'use strict';
  const { esc, num, score, dur, date, year, typeLabel, qs, artistLine, two, roleLabel } = TA.u;
  const ui = TA.ui, api = TA.api, icon = ui.icon, charts = TA.charts;
  const P = (TA.pages = TA.pages || {});

  function adminNav(active) {
    const isAdmin = TA.state.user.role === 'admin';
    const items = isAdmin
      ? [['/admin', 'Overview'], ['/admin/catalog', 'Catalog'], ['/admin/moderation', 'Moderation'], ['/admin/users', 'Users'], ['/admin/reports', 'Reports']]
      : [['/admin/moderation', 'Moderation']];
    return `<div class="wrap">${ui.tabs(items.map(([h, l]) => ({ key: h, label: l, href: '#' + h })), active)}</div>`;
  }
  const head = (o, active) => ui.pageHead(Object.assign({ small: true }, o)) + adminNav(active);

  /* ======================= GENEL BAKIŞ ======================= */
  const GROUPS = [
    ['User', ['users', 'follows']],
    ['Catalog', ['artists', 'genres', 'releases', 'release_artists', 'release_genres', 'tracks', 'track_artists']],
    ['Activity', ['ratings', 'reviews', 'review_likes', 'user_lists', 'list_items', 'listening_log']],
  ];
  P.adminOverview = async (root) => {
    const o = await api.admin.overview();
    const rows = Object.fromEntries(o.tables.map((t) => [t.name, t.rows]));
    const total = o.tables.reduce((s, t) => s + t.rows, 0);
    root.innerHTML = `
      ${head({ eyebrow: 'Admin · PostgreSQL schema', title: 'Overview', right: `<span class="mono faint">${num(total)} rows · 15 tables</span>` }, '/admin')}
      <div class="wrap">
        <div class="kpis kpis--sm">
          <div class="kpi"><span class="kpi__label mono">Listens today</span><b class="kpi__value">${num(o.listens_today)}</b></div>
          <div class="kpi"><span class="kpi__label mono">Ratings today</span><b class="kpi__value">${num(o.ratings_today)}</b></div>
          <div class="kpi"><span class="kpi__label mono">Hidden reviews</span><b class="kpi__value">${num(o.removed_reviews)}</b><a class="kpi__sub" href="#/admin/moderation?status=removed">Go to moderation →</a></div>
          <div class="kpi"><span class="kpi__label mono">Suspended accounts</span><b class="kpi__value">${num(o.inactive_users)}</b><a class="kpi__sub" href="#/admin/users?status=inactive">Go to users →</a></div>
        </div>
        ${GROUPS.map(([g, names], i) => `
          <section class="section section--tight">
            ${ui.shead(two(i + 1), g + ' tables')}
            <div class="dbtiles">${names.map((n) => `
              <div class="dbtile${n === 'listening_log' ? ' dbtile--big' : ''}">
                <span class="dbtile__name mono">${icon('db', 13)} ${n}</span>
                <b class="dbtile__rows">${num(rows[n])}</b>
                <span class="dbtile__bar"><i style="width:${Math.max(2, (rows[n] / Math.max(...o.tables.map((t) => t.rows))) * 100).toFixed(1)}%"></i></span>
              </div>`).join('')}</div>
          </section>`).join('')}
        <section class="section section--tight">
          ${ui.shead('04', 'Roles')}
          <div class="chips">${o.roles.map((r) => `<a class="chip" href="#/admin/users?role=${r.role}">${roleLabel(r.role)} · ${num(r.count)}</a>`).join('')}</div>
        </section>
      </div>`;
  };

  /* ======================= KATALOG ======================= */
  P.adminCatalog = async (root, { query }) => {
    const tab = ['artists', 'genres'].includes(query.tab) ? query.tab : 'releases';
    const q = query.q || '';
    const tabs = ui.tabs([
      { key: 'releases', label: 'Releases', href: '#/admin/catalog' },
      { key: 'artists', label: 'Artists', href: '#/admin/catalog?tab=artists' },
      { key: 'genres', label: 'Genres', href: '#/admin/catalog?tab=genres' },
    ], tab);
    let body = '', action = '';

    if (tab === 'releases') {
      const res = await api.releases.list({ q, sort: query.sort || 'new', limit: 500 });
      action = `<a class="btn btn--primary" href="#/admin/release/new">${icon('plus')} New release</a>`;
      body = `<div class="table-wrap"><table class="table">
        <thead><tr><th></th><th>Title</th><th>Artist</th><th>Type</th><th>Date</th><th class="num">Ratings</th><th class="num">Avg.</th><th></th></tr></thead>
        <tbody>${res.items.map((r) => `<tr>
          <td class="td-cover">${ui.cover(r, 'cover--xs')}</td>
          <td><a href="#/release/${r.release_id}"><b>${esc(r.title)}</b></a><div class="mono faint">#${r.release_id}${r.label ? ' · ' + esc(r.label) : ''}</div></td>
          <td>${esc(artistLine(r.artists))}</td>
          <td class="mono">${r.release_type}</td>
          <td class="mono">${r.release_date || '—'}</td>
          <td class="num">${num(r.rating_count)}</td>
          <td class="num">${score(r.avg_score)}</td>
          <td class="td-act"><a class="icon-btn icon-btn--sm" href="#/admin/release/${r.release_id}" aria-label="Edit" data-tip="Edit">${icon('edit', 15)}</a><button class="icon-btn icon-btn--sm" data-del-release="${r.release_id}" data-title="${esc(r.title)}" aria-label="Delete" data-tip="Delete">${icon('trash', 15)}</button></td>
        </tr>`).join('')}</tbody></table></div><p class="table-foot mono">${TA.u.pl(res.total, 'release')}</p>`;
    } else if (tab === 'artists') {
      const rows = await api.artists.list({ q });
      action = `<button class="btn btn--primary" data-act="new-artist">${icon('plus')} New artist</button>`;
      body = `<div class="table-wrap"><table class="table">
        <thead><tr><th class="num">#</th><th>Name</th><th>Country</th><th class="num">Formed</th><th class="num">Releases</th><th class="num">Tracks</th><th></th></tr></thead>
        <tbody>${rows.map((a) => `<tr>
          <td class="num">${a.artist_id}</td>
          <td><a href="#/artist/${a.artist_id}"><b>${esc(a.name)}</b></a>${a.bio ? `<div class="faint td-clip">${esc(a.bio)}</div>` : ''}</td>
          <td class="mono">${esc(a.country || '—')}</td>
          <td class="num">${a.formed_year || '—'}</td>
          <td class="num">${a.release_count}</td>
          <td class="num">${a.track_count}</td>
          <td class="td-act"><button class="icon-btn icon-btn--sm" data-edit-artist="${a.artist_id}" aria-label="Edit" data-tip="Edit">${icon('edit', 15)}</button><button class="icon-btn icon-btn--sm" data-del-artist="${a.artist_id}" aria-label="Delete" data-tip="${a.release_count || a.track_count ? 'RESTRICT: has linked rows' : 'Delete'}">${icon('trash', 15)}</button></td>
        </tr>`).join('')}</tbody></table></div><p class="table-foot mono">${TA.u.pl(rows.length, 'artist')} · deleting an artist: ON DELETE RESTRICT</p>`;
      root._artists = rows;
    } else {
      const rows = await api.catalog.genres();
      action = `<button class="btn btn--primary" data-act="new-genre">${icon('plus')} New genre</button>`;
      const roots = rows.filter((g) => g.parent_genre_id == null);
      const orphanKids = (id) => rows.filter((g) => g.parent_genre_id === id);
      const row = (g, depth) => `<tr>
        <td class="num">${g.genre_id}</td>
        <td><span class="gname" style="--d:${depth}">${depth ? '<span class="faint">└</span> ' : ''}<b>${esc(g.name)}</b></span></td>
        <td class="mono">${g.parent_genre_id ? esc((rows.find((x) => x.genre_id === g.parent_genre_id) || {}).name || '') : '<span class="faint">NULL</span>'}</td>
        <td class="num">${g.release_count}</td>
        <td class="td-act"><button class="icon-btn icon-btn--sm" data-edit-genre="${g.genre_id}" aria-label="Edit">${icon('edit', 15)}</button><button class="icon-btn icon-btn--sm" data-del-genre="${g.genre_id}" aria-label="Delete">${icon('trash', 15)}</button></td>
      </tr>`;
      body = `<div class="table-wrap"><table class="table">
        <thead><tr><th class="num">#</th><th>Genre</th><th>parent_genre_id</th><th class="num">Releases</th><th></th></tr></thead>
        <tbody>${roots.map((g) => row(g, 0) + orphanKids(g.genre_id).map((k) => row(k, 1)).join('')).join('')}</tbody></table></div>
        <p class="table-foot mono">Deleting a genre sets parent_genre_id of its subgenres to NULL (SET NULL); its release_genres rows are deleted (CASCADE).</p>`;
      root._genres = rows;
    }

    root.innerHTML = `
      ${head({ eyebrow: 'releases · artists · genres', title: 'Catalog', right: action }, '/admin/catalog')}
      <div class="wrap">
        <div class="subtabs">${tabs}</div>
        ${tab !== 'genres' ? `<form class="tsearch" id="tsearch"><span>${icon('search', 15)}</span><input class="input input--sm" name="q" value="${esc(q)}" placeholder="${tab === 'releases' ? 'Search title or artist' : 'Search artists'}"></form>` : ''}
        ${body}
      </div>`;

    const ts = root.querySelector('#tsearch');
    if (ts) ts.addEventListener('submit', (e) => { e.preventDefault(); TA.go('/admin/catalog', { tab: tab === 'releases' ? '' : tab, q: ts.q.value.trim() }); });

    root.addEventListener('click', async (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      try {
        if (t.dataset.delRelease) {
          if (!(await ui.confirm('Delete release', `“${t.dataset.title}” will be deleted. Its tracks, ratings, reviews, list entries and listening records are removed by CASCADE.`, { danger: true, ok: 'Delete' }))) return;
          const res = await api.admin.deleteRelease(+t.dataset.delRelease);
          const n = Object.values(res.deleted || {}).reduce((a, x) => a + x, 0);
          ui.toast(`Release deleted · ${TA.u.pl(n, 'row')}`);
          TA.refresh();
        } else if (t.dataset.act === 'new-artist') openArtistForm(null, () => TA.refresh());
        else if (t.dataset.editArtist) openArtistForm(root._artists.find((a) => a.artist_id === +t.dataset.editArtist), () => TA.refresh());
        else if (t.dataset.delArtist) {
          if (!(await ui.confirm('Delete artist', 'The artist will be permanently deleted.', { danger: true, ok: 'Delete' }))) return;
          await api.admin.deleteArtist(+t.dataset.delArtist);
          ui.toast('Artist deleted');
          TA.refresh();
        } else if (t.dataset.act === 'new-genre') openGenreForm(null, root._genres);
        else if (t.dataset.editGenre) openGenreForm(root._genres.find((g) => g.genre_id === +t.dataset.editGenre), root._genres);
        else if (t.dataset.delGenre) {
          if (!(await ui.confirm('Delete genre', 'The genre will be deleted; its subgenres lose their parent (SET NULL) and its release links are deleted (CASCADE).', { danger: true, ok: 'Delete' }))) return;
          await api.admin.deleteGenre(+t.dataset.delGenre);
          ui.toast('Genre deleted');
          TA.refresh();
        }
      } catch (err) { ui.error(err); }
    });
  };

  function openArtistForm(a, after) {
    ui.modal({
      title: a ? 'Edit artist' : 'New artist',
      body: `<form class="form" id="af">
        <div class="field"><label class="label" for="af-n">Name</label><input id="af-n" class="input" name="name" maxlength="150" required value="${esc(a ? a.name : '')}"></div>
        <div class="fgrid">
          <div class="field"><label class="label" for="af-c">Country <span class="faint">— CHAR(2)</span></label><input id="af-c" class="input mono" name="country" maxlength="2" value="${esc(a ? a.country || '' : '')}" placeholder="TR"></div>
          <div class="field"><label class="label" for="af-y">Year formed</label><input id="af-y" class="input" name="formed_year" type="number" min="1900" max="2100" value="${a && a.formed_year ? a.formed_year : ''}"></div>
        </div>
        <div class="field"><label class="label" for="af-b">Bio</label><textarea id="af-b" class="textarea" name="bio" rows="3">${esc(a ? a.bio || '' : '')}</textarea></div>
        <div class="modal__foot"><button type="button" class="btn btn--ghost" data-close>Cancel</button><button class="btn btn--primary">${a ? 'Save' : 'Add'}</button></div>
      </form>`,
      onMount(panel, close) {
        panel.querySelector('#af').addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = e.target;
          const body = { name: f.name.value, country: f.country.value, formed_year: f.formed_year.value, bio: f.bio.value };
          try {
            const res = a ? await api.admin.updateArtist(a.artist_id, body) : await api.admin.createArtist(body);
            close();
            ui.toast(a ? 'Artist updated' : 'Artist added');
            after(res);
          } catch (err) { ui.error(err); }
        });
      },
    });
  }

  function openGenreForm(g, all) {
    ui.modal({
      title: g ? 'Edit genre' : 'New genre',
      size: 'sm',
      body: `<form class="form" id="gf">
        <div class="field"><label class="label" for="gf-n">Name</label><input id="gf-n" class="input" name="name" maxlength="60" required value="${esc(g ? g.name : '')}"></div>
        <div class="field"><label class="label" for="gf-p">Parent genre <span class="faint">— parent_genre_id</span></label><select id="gf-p" class="select" name="parent"><option value="">— None (top-level genre) —</option>${all.filter((x) => !g || x.genre_id !== g.genre_id).map((x) => `<option value="${x.genre_id}" ${g && g.parent_genre_id === x.genre_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
        <div class="modal__foot"><button type="button" class="btn btn--ghost" data-close>Cancel</button><button class="btn btn--primary">${g ? 'Save' : 'Add'}</button></div>
      </form>`,
      onMount(panel, close) {
        panel.querySelector('#gf').addEventListener('submit', async (e) => {
          e.preventDefault();
          const body = { name: e.target.name.value, parent_genre_id: e.target.parent.value || null };
          try {
            if (g) await api.admin.updateGenre(g.genre_id, body); else await api.admin.createGenre(body);
            close();
            ui.toast(g ? 'Genre updated' : 'Genre added');
            TA.refresh();
          } catch (err) { ui.error(err); }
        });
      },
    });
  }

  /* ======================= YAYIN EDİTÖRÜ (Transaction #2) ======================= */
  const parseDur = (s) => {
    s = String(s || '').trim();
    if (!s) return null;
    const m = /^(\d+):([0-5]?\d)$/.exec(s);
    if (m) return +m[1] * 60 + +m[2];
    return /^\d+$/.test(s) ? +s : 0; // geçersizse 0 → sunucu CHECK hatası verir (ROLLBACK)
  };

  P.adminRelease = async (root, { params }) => {
    const editing = params.id ? +params.id : null;
    const [artists, genres, rel] = await Promise.all([api.artists.list(), api.catalog.genres(), editing ? api.releases.get(editing) : null]);
    TA.setTitle(editing ? 'Edit: ' + rel.title : 'New release');
    const st = {
      title: rel ? rel.title : '',
      release_type: rel ? rel.release_type : 'ALBUM',
      release_date: rel ? rel.release_date || '' : '',
      label: rel ? rel.label || '' : '',
      cover_url: rel ? rel.cover_url || '' : '',
      artists: rel ? rel.artists.map((a) => ({ artist_id: a.artist_id, name: a.name, is_primary: a.is_primary })) : [],
      genre_ids: rel ? rel.genres.map((g) => g.genre_id) : [],
      tracks: rel
        ? rel.tracks.map((t) => ({ track_id: t.track_id, title: t.title, duration: t.duration_sec ? dur(t.duration_sec) : '', featured: t.artists.filter((a) => a.role === 'featured').map((a) => a.artist_id) }))
        : [{ title: '', duration: '', featured: [] }],
    };
    const roots = genres.filter((g) => g.parent_genre_id == null);
    const kidsOf = (id) => genres.filter((g) => g.parent_genre_id === id);

    function render() {
      const featCount = st.tracks.reduce((n, t) => n + (t.featured[0] ? 1 : 0), 0);
      const mainCount = st.artists.filter((a) => a.is_primary).length;
      root.innerHTML = `
        ${head({ eyebrow: 'Transaction · ' + ['releases', 'release_artists', 'release_genres', 'tracks', 'track_artists'].join(' → '), title: editing ? 'Edit release' : 'New release' }, '/admin/catalog')}
        <div class="wrap">
          <form class="editor" id="rel-form" novalidate>
            <div class="editor__main">
              <section class="esec">
                <div class="esec__h"><span class="mono">01</span><h3>Release details</h3><code>releases</code></div>
                <div class="fgrid">
                  <div class="field span-2"><label class="label" for="e-title">Title *</label><input id="e-title" class="input input--lg" data-k="title" maxlength="200" value="${esc(st.title)}"></div>
                  <div class="field"><label class="label" for="e-type">Type *</label><select id="e-type" class="select" data-k="release_type">${['ALBUM', 'EP', 'SINGLE'].map((t) => `<option value="${t}" ${st.release_type === t ? 'selected' : ''}>${typeLabel(t)}</option>`).join('')}</select></div>
                  <div class="field"><label class="label" for="e-date">Release date</label><input id="e-date" type="date" class="input" data-k="release_date" value="${esc(st.release_date)}"></div>
                  <div class="field"><label class="label" for="e-label">Label</label><input id="e-label" class="input" data-k="label" maxlength="100" value="${esc(st.label)}"></div>
                  <div class="field"><label class="label" for="e-cover">Cover URL</label><input id="e-cover" class="input" data-k="cover_url" maxlength="500" value="${esc(st.cover_url)}" placeholder="Leave empty to generate a cover"></div>
                </div>
              </section>

              <section class="esec">
                <div class="esec__h"><span class="mono">02</span><h3>Artists</h3><code>release_artists</code></div>
                <div class="picked">${st.artists.length ? st.artists.map((a, i) => `
                  <div class="pick">
                    <b>${esc(a.name)}</b>
                    <label class="mini-check"><input type="checkbox" data-primary="${i}" ${a.is_primary ? 'checked' : ''}> main artist</label>
                    <button type="button" class="icon-btn icon-btn--sm" data-rm-artist="${i}" aria-label="Remove">${icon('x', 14)}</button>
                  </div>`).join('') : '<span class="hint">No artists selected yet. At least one main artist is required.</span>'}</div>
                <div class="esec__row">
                  <select class="select" id="add-artist"><option value="">+ Add artist…</option>${artists.filter((a) => !st.artists.some((x) => x.artist_id === a.artist_id)).map((a) => `<option value="${a.artist_id}">${esc(a.name)}</option>`).join('')}</select>
                  <button type="button" class="btn btn--ghost btn--sm" data-act="new-artist">${icon('plus', 14)} New artist in catalog</button>
                </div>
              </section>

              <section class="esec">
                <div class="esec__h"><span class="mono">03</span><h3>Genres</h3><code>release_genres</code></div>
                <div class="gpick">${roots.map((g) => `
                  <div class="gpick__grp">
                    <button type="button" class="chip${st.genre_ids.includes(g.genre_id) ? ' is-on' : ''}" data-genre="${g.genre_id}">${esc(g.name)}</button>
                    ${kidsOf(g.genre_id).map((k) => `<button type="button" class="chip chip--sub${st.genre_ids.includes(k.genre_id) ? ' is-on' : ''}" data-genre="${k.genre_id}">${esc(k.name)}</button>`).join('')}
                  </div>`).join('')}</div>
              </section>

              <section class="esec">
                <div class="esec__h"><span class="mono">04</span><h3>Tracks</h3><code>tracks · track_artists</code></div>
                <div class="tedit">
                  <div class="tedit__head mono"><span>#</span><span>Title *</span><span>Length</span><span>Featured artist</span><span></span></div>
                  ${st.tracks.map((t, i) => `
                    <div class="tedit__row">
                      <span class="tedit__no mono">${two(i + 1)}</span>
                      <input class="input input--sm" data-t="${i}" data-f="title" maxlength="200" value="${esc(t.title)}" placeholder="Track title" aria-label="Track ${i + 1} title">
                      <input class="input input--sm mono" data-t="${i}" data-f="duration" value="${esc(t.duration)}" placeholder="3:45" aria-label="Track ${i + 1} length">
                      <select class="select select--sm" data-t="${i}" data-f="featured" aria-label="Track ${i + 1} featured artist"><option value="">—</option>${artists.map((a) => `<option value="${a.artist_id}" ${t.featured[0] === a.artist_id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
                      <div class="tedit__ctl">
                        <button type="button" class="icon-btn icon-btn--sm" data-mv="${i}" data-dir="-1" aria-label="Move up">${icon('arrowUp', 14)}</button>
                        <button type="button" class="icon-btn icon-btn--sm" data-mv="${i}" data-dir="1" aria-label="Move down">${icon('arrowDown', 14)}</button>
                        <button type="button" class="icon-btn icon-btn--sm" data-rm-track="${i}" aria-label="Delete">${icon('x', 14)}</button>
                      </div>
                    </div>`).join('')}
                  <button type="button" class="btn btn--ghost btn--sm" data-act="add-track">${icon('plus', 14)} Add track</button>
                </div>
              </section>
            </div>

            <aside class="editor__side">
              <div class="panel editor__panel">
                <div class="editor__cover">${ui.cover({ release_id: editing || 9999, title: st.title || 'new', cover_url: st.cover_url, release_type: st.release_type })}</div>
                <div class="txlist mono">
                  <div class="txlist__k">BEGIN;</div>
                  <div>${editing ? 'UPDATE' : 'INSERT INTO'} releases <span class="faint">× 1</span></div>
                  <div>INSERT INTO release_artists <span class="faint">× ${st.artists.length}</span></div>
                  <div>INSERT INTO release_genres <span class="faint">× ${st.genre_ids.length}</span></div>
                  <div>INSERT INTO tracks <span class="faint">× ${st.tracks.length}</span></div>
                  <div>INSERT INTO track_artists <span class="faint">× ${st.tracks.length * mainCount + featCount}</span></div>
                  <div class="txlist__k">COMMIT;</div>
                </div>
                <p class="hint">If any step fails (empty track title, invalid length, no main artist…) the whole transaction is rolled back.</p>
                <button class="btn btn--primary btn--block" type="submit">${editing ? 'Save changes' : 'Create release'}</button>
                ${editing ? `<a class="btn btn--ghost btn--block" href="#/release/${editing}">Release page</a>` : ''}
              </div>
            </aside>
          </form>
        </div>`;
    }

    // Girdi alanları state'e yazar; yapısal değişiklikler yeniden çizer
    root.addEventListener('input', (e) => {
      const el = e.target;
      if (el.dataset.k) st[el.dataset.k] = el.value;
      else if (el.dataset.t != null && el.dataset.f !== 'featured') st.tracks[+el.dataset.t][el.dataset.f] = el.value;
    });
    root.addEventListener('change', (e) => {
      const el = e.target;
      if (el.id === 'add-artist' && el.value) {
        const a = artists.find((x) => x.artist_id === +el.value);
        st.artists.push({ artist_id: a.artist_id, name: a.name, is_primary: !st.artists.some((x) => x.is_primary) });
        render();
      } else if (el.dataset.primary != null) {
        st.artists[+el.dataset.primary].is_primary = el.checked;
        render();
      } else if (el.dataset.f === 'featured') {
        st.tracks[+el.dataset.t].featured = el.value ? [+el.value] : [];
        render();
      } else if (el.dataset.k === 'release_type') {
        render();
      }
    });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || b.type === 'submit') return;
      if (b.dataset.rmArtist != null) { st.artists.splice(+b.dataset.rmArtist, 1); render(); }
      else if (b.dataset.genre) {
        const g = +b.dataset.genre;
        st.genre_ids = st.genre_ids.includes(g) ? st.genre_ids.filter((x) => x !== g) : st.genre_ids.concat(g);
        render();
      } else if (b.dataset.act === 'add-track') {
        st.tracks.push({ title: '', duration: '', featured: [] });
        render();
        const inputs = root.querySelectorAll('[data-f="title"]');
        inputs[inputs.length - 1].focus();
      } else if (b.dataset.rmTrack != null) { st.tracks.splice(+b.dataset.rmTrack, 1); render(); }
      else if (b.dataset.mv != null) {
        const i = +b.dataset.mv, j = i + +b.dataset.dir;
        if (j < 0 || j >= st.tracks.length) return;
        [st.tracks[i], st.tracks[j]] = [st.tracks[j], st.tracks[i]];
        render();
      } else if (b.dataset.act === 'new-artist') {
        openArtistForm(null, (a) => {
          artists.push(Object.assign({ release_count: 0, track_count: 0 }, a));
          artists.sort((x, y) => x.name.localeCompare(y.name, 'en'));
          st.artists.push({ artist_id: a.artist_id, name: a.name, is_primary: !st.artists.some((x) => x.is_primary) });
          render();
        });
      }
    });
    root.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        title: st.title, release_type: st.release_type, release_date: st.release_date || null, label: st.label, cover_url: st.cover_url,
        artists: st.artists.map((a) => ({ artist_id: a.artist_id, is_primary: a.is_primary })),
        genre_ids: st.genre_ids,
        tracks: st.tracks.map((t) => ({ track_id: t.track_id || null, title: t.title, duration_sec: parseDur(t.duration), featured: t.featured })),
      };
      try {
        const res = editing ? await api.admin.updateRelease(editing, payload) : await api.admin.createRelease(payload);
        ui.toast('COMMIT · ' + res.committed.join(' + '));
        TA.go('/release/' + res.release_id);
      } catch (err) { ui.error(err); }
    });
    render();
  };

  /* ======================= MODERASYON ======================= */
  P.adminModeration = async (root, { query }) => {
    const status = ['removed', 'active'].includes(query.status) ? query.status : 'all';
    const q = query.q || '';
    const res = await api.admin.reviews({ status, q, limit: 60 });
    const href = (p) => '#/admin/moderation' + qs(Object.assign({ status: status === 'all' ? '' : status, q }, p));
    root.innerHTML = `
      ${head({ eyebrow: 'reviews · is_removed, removed_by', title: 'Moderation', right: `<span class="mono faint">${TA.u.pl(res.total, 'review')}</span>` }, '/admin/moderation')}
      <div class="wrap">
        <div class="toolbar">
          ${ui.chips([{ key: 'all', label: 'All', href: href({ status: '' }) }, { key: 'active', label: 'Visible', href: href({ status: 'active' }) }, { key: 'removed', label: 'Hidden', href: href({ status: 'removed' }) }], status)}
          <form class="tsearch" id="msearch"><span>${icon('search', 15)}</span><input class="input input--sm" name="q" value="${esc(q)}" placeholder="Search text, user or release"></form>
        </div>
        <div class="reviews reviews--mod">${res.items.length ? res.items.map((rv) => ui.review(rv, { showRelease: true })).join('') : ui.empty('No reviews found')}</div>
      </div>`;
    root.querySelector('#msearch').addEventListener('submit', (e) => { e.preventDefault(); TA.go('/admin/moderation', { status: status === 'all' ? '' : status, q: e.target.q.value.trim() }); });
    ui.bindReviews(root, { onChange: TA.refresh });
  };

  /* ======================= KULLANICILAR ======================= */
  P.adminUsers = async (root, { query }) => {
    const q = query.q || '', role = query.role || '', status = query.status || '';
    const n = Math.max(1, +query.n || 1);
    const res = await api.admin.users({ q, role, status, limit: 50 * n });
    const me = TA.state.user;
    root.innerHTML = `
      ${head({ eyebrow: 'users · role, is_active', title: 'Users', right: `<span class="mono faint">${TA.u.pl(res.total, 'user')}</span>` }, '/admin/users')}
      <div class="wrap">
        <form class="toolbar" id="ufilter">
          <div class="tsearch"><span>${icon('search', 15)}</span><input class="input input--sm" name="q" value="${esc(q)}" placeholder="Username, email or name"></div>
          <div class="toolbar__right">
            <label class="sel"><span class="mono">Role</span><select class="select select--sm" name="role"><option value="">All</option>${['user', 'moderator', 'admin'].map((r) => `<option value="${r}" ${role === r ? 'selected' : ''}>${roleLabel(r)}</option>`).join('')}</select></label>
            <label class="sel"><span class="mono">Status</span><select class="select select--sm" name="status"><option value="">All</option><option value="active" ${status === 'active' ? 'selected' : ''}>Active</option><option value="inactive" ${status === 'inactive' ? 'selected' : ''}>Suspended</option></select></label>
          </div>
        </form>
        <div class="table-wrap"><table class="table">
          <thead><tr><th class="num">#</th><th>User</th><th>Role</th><th>Status</th><th class="num">Ratings</th><th class="num">Reviews</th><th class="num">Listens</th><th>Joined</th></tr></thead>
          <tbody>${res.items.map((u) => {
            const self = u.user_id === me.user_id;
            return `<tr class="${u.is_active ? '' : 'is-off'}">
              <td class="num">${u.user_id}</td>
              <td><div class="ucell">${ui.avatar(u, 30)}<div><a href="#/u/${esc(u.username)}"><b>@${esc(u.username)}</b></a><div class="mono faint">${esc(u.email)}</div></div></div></td>
              <td><select class="select select--sm" data-role="${u.user_id}" ${self ? 'disabled' : ''} aria-label="Role">${['user', 'moderator', 'admin'].map((r) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${roleLabel(r)}</option>`).join('')}</select></td>
              <td><button class="status${u.is_active ? ' is-on' : ''}" data-active="${u.user_id}" data-on="${u.is_active ? 1 : 0}" ${self ? 'disabled' : ''}>${u.is_active ? 'Active' : 'Suspended'}</button></td>
              <td class="num">${num(u.ratings_count)}</td>
              <td class="num">${num(u.reviews_count)}</td>
              <td class="num">${num(u.listens_count)}</td>
              <td class="mono">${date(u.created_at)}</td>
            </tr>`;
          }).join('')}</tbody></table></div>
        ${res.total > res.items.length ? `<div class="more"><a class="btn btn--ghost" href="#/admin/users${qs(Object.assign({}, query, { n: n + 1 }))}">Load more</a></div>` : ''}
      </div>`;
    const f = root.querySelector('#ufilter');
    const apply = () => TA.go('/admin/users', { q: f.q.value.trim(), role: f.role.value, status: f.status.value });
    f.addEventListener('submit', (e) => { e.preventDefault(); apply(); });
    f.role.addEventListener('change', apply);
    f.status.addEventListener('change', apply);
    root.addEventListener('change', async (e) => {
      const s = e.target.closest('[data-role]');
      if (!s) return;
      try {
        await api.admin.updateUser(+s.dataset.role, { role: s.value });
        ui.toast('Role updated: ' + roleLabel(s.value));
      } catch (err) { ui.error(err); TA.refresh(); }
    });
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-active]');
      if (!b) return;
      const on = b.dataset.on === '1';
      try {
        await api.admin.updateUser(+b.dataset.active, { is_active: !on });
        b.dataset.on = on ? '0' : '1';
        b.classList.toggle('is-on', !on);
        b.textContent = on ? 'Suspended' : 'Active';
        b.closest('tr').classList.toggle('is-off', on);
        ui.toast(on ? 'Account suspended' : 'Account reactivated');
      } catch (err) { ui.error(err); }
    });
  };

  /* ======================= RAPORLAR =======================
   * `sql` alanı backend'in ODBC ile çalıştıracağı metnin BİREBİR aynısıdır.
   * `?` = ODBC parametre işareti; değerler `bind` dizisindeki sırayla bağlanır
   * (aynı parametre iki kez geçiyorsa iki kez bağlanır).
   * nullable: true → form boşsa NULL bağlanır.
   */
  // Rapor 2'nin varsayılan kullanıcısı: js/config.js → DEMO_ACCOUNTS içindeki 'user' hesabı
  const DEMO_USER = ((TA.config.DEMO_ACCOUNTS || []).find((a) => a.role === 'user') || {}).login || '';
  const REPORTS = [
    {
      n: 1, tech: 'JOIN + GROUP BY / HAVING', title: 'Average score by genre',
      desc: 'Average score of each genre, counting only releases with at least N ratings.',
      params: [{ k: 'min_ratings', label: 'Min. ratings (N)', type: 'number', def: 50 }],
      bind: ['min_ratings'],
      sql: `SELECT g.name                       AS genre,
       COUNT(DISTINCT r.release_id) AS release_count,
       COUNT(rt.rating_id)          AS rating_count,
       ROUND(AVG(rt.score), 2)      AS avg_score
FROM genres g
JOIN release_genres rg ON rg.genre_id   = g.genre_id
JOIN releases r        ON r.release_id  = rg.release_id
JOIN ratings rt        ON rt.release_id = r.release_id
WHERE r.release_id IN (SELECT release_id
                       FROM ratings
                       GROUP BY release_id
                       HAVING COUNT(*) >= CAST(? AS INTEGER))
GROUP BY g.genre_id, g.name
ORDER BY avg_score DESC`,
    },
    {
      n: 2, tech: 'JOIN + SUBQUERY', title: 'Most played tracks among followed users',
      desc: 'Tracks most played in the last N days by the people a user follows.',
      params: [{ k: 'username', label: 'User', type: 'text', def: DEMO_USER }, { k: 'days', label: 'Days', type: 'number', def: 7 }],
      bind: ['username', 'days'],
      sql: `SELECT t.title AS track_title,
       (SELECT string_agg(a.name, ', ' ORDER BY a.name)
        FROM track_artists ta
        JOIN artists a ON a.artist_id = ta.artist_id
        WHERE ta.track_id = t.track_id
          AND ta.role = 'main')   AS artist,
       r.title AS release_title,
       COUNT(DISTINCT l.user_id)  AS listeners,
       COUNT(*)                   AS plays
FROM listening_log l
JOIN tracks t   ON t.track_id   = l.track_id
JOIN releases r ON r.release_id = t.release_id
WHERE l.user_id IN (SELECT f.followed_id
                    FROM follows f
                    JOIN users u ON u.user_id = f.follower_id
                    WHERE u.username = ?)
  AND l.played_at >= now() - CAST(? AS INTEGER) * INTERVAL '1 day'
GROUP BY t.track_id, t.title, r.title
ORDER BY plays DESC, listeners DESC
LIMIT 20`,
    },
    {
      n: 3, tech: 'RANK() OVER (PARTITION BY)', title: 'Release ranking within each genre',
      desc: 'Releases are ranked by average score within each genre; ties share the same rank.',
      params: [{ k: 'min_ratings', label: 'Min. ratings', type: 'number', def: 20 }, { k: 'top_n', label: 'Top N per genre', type: 'number', def: 3 }],
      bind: ['min_ratings', 'top_n'],
      sql: `SELECT genre, genre_rank, release_title, avg_score, rating_count
FROM (SELECT g.name AS genre,
             RANK() OVER (PARTITION BY g.genre_id
                          ORDER BY AVG(rt.score) DESC) AS genre_rank,
             r.title                 AS release_title,
             ROUND(AVG(rt.score), 2) AS avg_score,
             COUNT(*)                AS rating_count
      FROM genres g
      JOIN release_genres rg ON rg.genre_id   = g.genre_id
      JOIN releases r        ON r.release_id  = rg.release_id
      JOIN ratings rt        ON rt.release_id = r.release_id
      GROUP BY g.genre_id, g.name, r.release_id, r.title
      HAVING COUNT(*) >= CAST(? AS INTEGER)) AS ranked
WHERE genre_rank <= CAST(? AS INTEGER)
ORDER BY genre, genre_rank, release_title`,
    },
    {
      n: 4, tech: 'SELF-JOIN', title: 'User pairs with similar taste',
      desc: 'Pairs of users who gave high scores to the same releases (the ratings table joined with itself), optionally only one release type.',
      params: [
        { k: 'min_score', label: 'High score threshold', type: 'number', def: 8 },
        { k: 'release_type', label: 'Type (ALBUM / EP / SINGLE, empty = all)', type: 'text', def: '', nullable: true },
        { k: 'min_common', label: 'Min. shared', type: 'number', def: 4 },
      ],
      bind: ['min_score', 'min_score', 'release_type', 'release_type', 'min_common'],
      sql: `SELECT u1.username AS user_1,
       u2.username AS user_2,
       p.shared_high_ratings
FROM (SELECT a.user_id AS user_a,
             b.user_id AS user_b,
             COUNT(*)  AS shared_high_ratings
      FROM ratings a
      JOIN ratings b  ON b.release_id = a.release_id
                     AND b.user_id    > a.user_id
      JOIN releases r ON r.release_id = a.release_id
      WHERE a.score >= CAST(? AS INTEGER)
        AND b.score >= CAST(? AS INTEGER)
        AND (CAST(? AS VARCHAR) IS NULL OR r.release_type = UPPER(?))
      GROUP BY a.user_id, b.user_id
      HAVING COUNT(*) >= CAST(? AS INTEGER)) p
JOIN users u1 ON u1.user_id = p.user_a
JOIN users u2 ON u2.user_id = p.user_b
ORDER BY p.shared_high_ratings DESC, user_1, user_2
LIMIT 25`,
    },
    {
      n: 5, tech: 'WINDOW FUNCTION (SUM OVER, LAG)', title: 'Monthly listening trend and running total',
      desc: 'Listens and listening hours per month, album share, running total and change from the previous month. Leave the user empty for the whole platform.',
      params: [{ k: 'username', label: 'User (empty = platform)', type: 'text', def: '', nullable: true }],
      bind: ['username', 'username'],
      chart: true,
      sql: `SELECT to_char(m.month, 'YYYY-MM') AS month,
       m.plays,
       m.hours,
       m.album_share,
       SUM(m.plays) OVER (ORDER BY m.month)              AS cumulative,
       m.plays - LAG(m.plays) OVER (ORDER BY m.month)    AS change
FROM (SELECT date_trunc('month', l.played_at)                AS month,
             COUNT(*)                                        AS plays,
             ROUND(SUM(t.duration_sec) / 3600.0, 1)          AS hours,
             ROUND(100.0 * COUNT(*) FILTER (WHERE r.release_type = 'ALBUM')
                   / COUNT(*), 1)                            AS album_share
      FROM listening_log l
      JOIN tracks t   ON t.track_id   = l.track_id
      JOIN releases r ON r.release_id = t.release_id
      WHERE (CAST(? AS VARCHAR) IS NULL
             OR l.user_id = (SELECT u.user_id FROM users u WHERE u.username = ?))
      GROUP BY date_trunc('month', l.played_at)) m
ORDER BY m.month`,
    },
  ];

  // Formdaki değerlerin ODBC'ye hangi sırayla, hangi tiple bağlanacağı
  const SQL_TYPE = { number: 'INTEGER', text: 'VARCHAR' };
  const bindsHtml = (def, vals) => `
    <div class="binds__h"><span class="label">Bound parameters</span><span class="hint">each <code>?</code> takes one value, in order</span></div>
    <ol class="binds">${def.bind.map((k, i) => {
      const p = def.params.find((x) => x.k === k);
      const v = String(vals[k] == null ? '' : vals[k]).trim();
      const isNull = v === '' && (p.nullable || p.type === 'number');
      const shown = isNull ? 'NULL' : p.type === 'number' ? v : `'${v.replace(/'/g, "''")}'`;
      return `<li><span class="binds__i">?${i + 1}</span><span class="binds__k">${esc(k)}</span><span class="binds__t">${SQL_TYPE[p.type]}</span><span class="binds__v${isNull ? ' is-null' : ''}">${esc(shown)}</span></li>`;
    }).join('')}</ol>`;

  P.adminReports = async (root) => {
    root.innerHTML = `
      ${head({ eyebrow: 'Analytical queries · interim report §3.3', title: 'Reports' }, '/admin/reports')}
      <div class="wrap">${REPORTS.map((r) => `
        <article class="report" id="rep-${r.n}">
          <header class="report__head">
            <span class="report__n">${two(r.n)}</span>
            <div><h3 class="report__title">${esc(r.title)}</h3><p class="report__desc">${esc(r.desc)}</p></div>
            <span class="tag tag--strong">${esc(r.tech)}</span>
          </header>
          <form class="report__params" data-rep="${r.n}">
            ${r.params.map((p) => `<label class="field field--inline"><span class="label">${esc(p.label)}</span><input class="input input--sm${p.type === 'number' ? ' mono' : ''}" name="${p.k}" type="${p.type}" value="${esc(p.def)}" ${p.type === 'number' ? 'min="0" required' : ''}></label>`).join('')}
            <button class="btn btn--primary btn--sm">${icon('play', 12)} Run</button>
            <button type="button" class="btn btn--ghost btn--sm" data-sql="${r.n}">${icon('code', 14)} SQL</button>
            <button type="button" class="btn btn--ghost btn--sm" data-explain="${r.n}" data-tip="EXPLAIN ANALYZE with and without index scans">${icon('db', 14)} Explain</button>
          </form>
          <div class="report__sql" hidden>${ui.sql(r.sql)}<div class="report__binds">${bindsHtml(r, Object.fromEntries(r.params.map((p) => [p.k, p.def])))}</div></div>
          <div class="report__plan" hidden></div>
          <div class="report__out">${ui.loading()}</div>
        </article>`).join('')}</div>`;

    const run = async (n) => {
      const def = REPORTS.find((r) => r.n === n);
      const form = root.querySelector(`form[data-rep="${n}"]`);
      const out = root.querySelector(`#rep-${n} .report__out`);
      const params = Object.fromEntries(def.params.map((p) => [p.k, form[p.k].value]));
      out.innerHTML = ui.loading();
      const t0 = performance.now();
      try {
        const res = await api.admin.report(n, params);
        const ms = Math.round(performance.now() - t0);
        let chart = '';
        if (def.chart && res.rows.length) {
          const last = res.rows.slice(-18);
          const lab = (m) => TA.u.monthLabel(m) + " '" + m.slice(2, 4);
          chart = `<div class="split split--charts">
            <div class="panel"><div class="label">Listens per month</div>${charts.bars(last.map((x) => ({ label: lab(x.month), value: x.plays, tip: `${TA.u.monthLong(x.month)} · ${num(x.plays)}` })), { height: 180 })}</div>
            <div class="panel"><div class="label">Running total</div>${charts.line(last.map((x) => ({ label: lab(x.month), value: x.cumulative, tip: `${TA.u.monthLong(x.month)} · ${num(x.cumulative)}` })), { height: 180 })}</div>
          </div>`;
        }
        out.innerHTML = chart + ui.table(res.columns, res.rows).replace(/<\/p>$/, ` · ${ms} ms</p>`);
      } catch (err) {
        out.innerHTML = `<div class="form-err">${esc(err.message)}</div>`;
      }
    };
    root.addEventListener('submit', (e) => {
      const f = e.target.closest('[data-rep]');
      if (!f) return;
      e.preventDefault();
      run(+f.dataset.rep);
    });
    // SQL panelindeki parametre listesi formla birlikte güncellenir
    root.addEventListener('input', (e) => {
      const f = e.target.closest('[data-rep]');
      if (!f) return;
      const def = REPORTS.find((r) => r.n === +f.dataset.rep);
      const vals = Object.fromEntries(def.params.map((p) => [p.k, f[p.k].value]));
      root.querySelector(`#rep-${def.n} .report__binds`).innerHTML = bindsHtml(def, vals);
    });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sql]');
      if (b) {
        const box = root.querySelector(`#rep-${b.dataset.sql} .report__sql`);
        box.hidden = !box.hidden;
        b.classList.toggle('is-on', !box.hidden);
        return;
      }
      const x = e.target.closest('[data-explain]');
      if (x) explain(+x.dataset.explain, x);
    });

    // Yürütme planı karşılaştırması: aynı sorgu, indeks taramaları açık / kapalı (rehber: demo'da Execution Plan)
    const explain = async (n, btn) => {
      const box = root.querySelector(`#rep-${n} .report__plan`);
      if (!box.hidden) {
        box.hidden = true;
        btn.classList.remove('is-on');
        return;
      }
      const def = REPORTS.find((r) => r.n === n);
      const form = root.querySelector(`form[data-rep="${n}"]`);
      box.hidden = false;
      btn.classList.add('is-on');
      box.innerHTML = ui.loading();
      try {
        const res = await api.admin.explain(n, Object.fromEntries(def.params.map((p) => [p.k, form[p.k].value])));
        box.innerHTML = planHtml(res);
      } catch (err) {
        box.innerHTML = `<div class="form-err">${esc(err.message)}</div>`;
      }
    };
    REPORTS.forEach((r) => run(r.n));
  };

  function planHtml(res) {
    const fmt = (x, d) => (x == null ? '—' : Number(x).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }));
    const a = res.with_index, b = res.without_index;
    const col = (title, sub, p, cls) => `
      <section class="plan__col${cls ? ' ' + cls : ''}">
        <header class="plan__h"><b>${title}</b><span class="hint">${sub}</span></header>
        <dl class="plan__kpis">
          <div><dt class="label">Estimated cost</dt><dd>${fmt(p.total_cost, 0)}</dd></div>
          <div><dt class="label">Execution</dt><dd>${fmt(p.execution_ms, 1)} <small>ms</small></dd></div>
          <div><dt class="label">Planning</dt><dd>${fmt(p.planning_ms, 1)} <small>ms</small></dd></div>
        </dl>
        <pre class="plan__text">${esc(p.plan)}</pre>
      </section>`;
    const ratio = (x, y) => (x && y ? y / x : null);
    const rc = ratio(a.total_cost, b.total_cost), rt = ratio(a.execution_ms, b.execution_ms);
    const verdict = rc && rc > 1.05
      ? `Without index scans the plan costs <b>${fmt(rc, 1)}×</b> as much and runs <b>${fmt(rt, 1)}×</b> as long.`
      : 'This query reads most of its tables anyway, so the planner gains little from indexes here.';
    return `
      <p class="plan__verdict">${verdict}</p>
      <div class="plan__cols">
        ${col('With indexes', 'normal plan', a, 'is-best')}
        ${col('Index scans disabled', 'enable_indexscan / bitmapscan / indexonlyscan = off', b)}
      </div>
      <p class="hint plan__note">EXPLAIN (ANALYZE, BUFFERS) runs the query for real. Indexes are not dropped; the planner is told not to use them for this one transaction, which is then rolled back.</p>`;
  }
})(window.TA);
