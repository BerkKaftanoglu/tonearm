/* =========================================================
   Tonearm — katalog sayfaları (misafir erişimi)
   Ana sayfa · Keşfet · En iyiler · Arama · Yayın · Sanatçı
   ========================================================= */
(function (TA) {
  'use strict';
  const { esc, num, score, dur, longDur, date, year, typeLabel, qs, artistLine, two } = TA.u;
  const ui = TA.ui, api = TA.api, icon = ui.icon;
  const P = (TA.pages = TA.pages || {});

  /* ======================= ANA SAYFA ======================= */
  P.home = async (root) => {
    const me = TA.state.user;
    const [stats, fresh, trending, top, popular] = await Promise.all([
      api.stats.public(),
      api.releases.list({ sort: 'new', limit: 12 }),
      api.charts.trending({ days: 7, limit: 8 }),
      api.charts.top({ min_ratings: 50, limit: 8 }),
      api.reviews.popular({ limit: 4 }),
    ]);
    root.innerHTML = `
      <section class="hero">
        <div class="hero__art">${TA.musicScene(11, 1600, 900, { align: 'xMaxYMid', rec: { x: 0.8, y: 0.42, r: 0.3 }, bars: { x0: 0.5, x1: 0.985, base: 0.77, maxH: 0.15, n: 18, seg: 4 }, arm: true })}</div>
        <div class="wrap hero__inner">
          <p class="eyebrow mono"><span class="sq"></span>Social music rating &amp; listening diary</p>
          <h1 class="display hero__title">Listen.<br>Rate.<br><em>Archive.</em></h1>
          <p class="hero__sub">Rate albums, EPs and singles from 1 to 10, keep a log of what you listen to, build lists and find listeners whose taste matches yours.</p>
          <div class="hero__cta">${
            me
              ? `<a class="btn btn--primary btn--lg" href="#/feed">Go to your feed ${icon('arrowR')}</a><a class="btn btn--ghost btn--lg" href="#/diary">Listening diary</a>`
              : `<a class="btn btn--primary btn--lg" href="#/register">Create an account ${icon('arrowR')}</a><a class="btn btn--ghost btn--lg" href="#/explore">Explore the catalog</a>`
          }</div>
        </div>
        <div class="wrap hero__stats">${[
          ['Releases', stats.releases], ['Artists', stats.artists], ['Ratings', stats.ratings], ['Listens, last 7 days', stats.listens_7d],
        ].map(([l, v]) => `<div class="hstat"><b>${num(v)}</b><span class="mono">${l}</span></div>`).join('')}</div>
      </section>

      <section class="wrap section">
        ${ui.shead('01', 'New releases', '#/explore?sort=new', 'All')}
        <div class="grid-rel">${fresh.items.map((r) => ui.releaseCard(r)).join('')}</div>
      </section>

      <section class="wrap section split">
        <div>
          ${ui.shead('02', 'Most played this week')}
          <div class="rrows">${trending.map((r, i) => ui.rankRow(r, i, `${num(r.plays)} <span class="faint">${r.plays === 1 ? 'play' : 'plays'}</span>`)).join('') || ui.empty('No listens this week yet')}</div>
        </div>
        <div>
          ${ui.shead('03', 'Top rated', '#/top', 'Full chart')}
          <div class="rrows">${top.map((r, i) => ui.rankRow(r, i, `<span class="rrow__score">${score(r.avg_score)}</span>`)).join('') || ui.empty('Not enough ratings yet')}</div>
        </div>
      </section>

      <section class="wrap section">
        ${ui.shead('04', 'Popular reviews')}
        <div class="rv-grid">${popular.map((rv) => ui.review(rv, { showRelease: true, compact: true })).join('')}</div>
      </section>`;
    ui.bindReviews(root);
  };

  /* ======================= KEŞFET ======================= */
  const SORTS = [['new', 'Newest'], ['old', 'Oldest'], ['top', 'Highest rated'], ['popular', 'Most rated'], ['az', 'A–Z']];

  P.explore = async (root, { query }) => {
    const f = { genre_id: query.genre_id || '', type: query.type || '', year: query.year || '', sort: query.sort || 'new' };
    const n = Math.max(1, +query.n || 1);
    const [facets, res] = await Promise.all([api.catalog.facets(), api.releases.list(Object.assign({}, f, { limit: 24 * n }))]);
    const href = (patch) => '#/explore' + qs(Object.assign({}, f, patch));
    const roots = facets.genres.filter((g) => g.parent_genre_id == null);
    const kids = (id) => facets.genres.filter((g) => g.parent_genre_id === id);
    const cur = facets.genres.find((g) => String(g.genre_id) === String(f.genre_id));
    TA.setTitle(cur ? cur.name + ' · Explore' : 'Explore');

    root.innerHTML = `
      ${ui.pageHead({
        eyebrow: 'Catalog · releases ⋈ release_genres ⋈ genres',
        title: cur ? esc(cur.name) : 'Explore',
        right: `<span class="mono faint">${TA.u.pl(res.total, 'release')}</span>`,
      })}
      <div class="wrap layout-side">
        <aside class="filters">
          <div class="fgroup">
            <div class="label">Genre</div>
            <nav class="gtree">
              <a class="${!f.genre_id ? 'is-on' : ''}" href="${href({ genre_id: '' })}"><span>All genres</span></a>
              ${roots.map((g) => `
                <a class="gtree__root${String(g.genre_id) === f.genre_id ? ' is-on' : ''}" href="${href({ genre_id: g.genre_id })}"><span>${esc(g.name)}</span></a>
                ${kids(g.genre_id).map((c) => `<a class="gtree__kid${String(c.genre_id) === f.genre_id ? ' is-on' : ''}" href="${href({ genre_id: c.genre_id })}"><span>${esc(c.name)}</span><em>${c.release_count}</em></a>`).join('')}
              `).join('')}
            </nav>
          </div>
        </aside>
        <div class="results">
          <div class="toolbar">
            ${ui.chips([{ key: '', label: 'All' }, { key: 'ALBUM', label: 'Album' }, { key: 'EP', label: 'EP' }, { key: 'SINGLE', label: 'Single' }].map((t) => Object.assign(t, { href: href({ type: t.key }) })), f.type)}
            <div class="toolbar__right">
              <label class="sel"><span class="mono">Year</span><select class="select select--sm" data-f="year"><option value="">All</option>${facets.years.map((y) => `<option ${String(y) === f.year ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
              <label class="sel"><span class="mono">Sort</span><select class="select select--sm" data-f="sort">${SORTS.map(([k, l]) => `<option value="${k}" ${k === f.sort ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            </div>
          </div>
          ${res.items.length ? `<div class="grid-rel">${res.items.map((r) => ui.releaseCard(r)).join('')}</div>` : ui.empty('No releases match these filters', 'Try a different genre or year.')}
          ${res.total > res.items.length ? `<div class="more"><a class="btn btn--ghost" href="${href({ n: n + 1 })}">Show more <span class="faint">(${num(res.total - res.items.length)})</span></a></div>` : ''}
        </div>
      </div>`;
    root.querySelectorAll('select[data-f]').forEach((s) =>
      s.addEventListener('change', () => TA.go('/explore', Object.assign({}, f, { [s.dataset.f]: s.value })))
    );
  };

  /* ======================= EN YÜKSEK PUANLILAR ======================= */
  P.top = async (root, { query }) => {
    const gid = query.genre_id || '';
    const min = query.min !== undefined && query.min !== '' ? Math.max(0, +query.min || 0) : 50;
    const [facets, rows] = await Promise.all([api.catalog.facets(), api.charts.top({ genre_id: gid, min_ratings: min, limit: 50 })]);
    const g = facets.genres.find((x) => String(x.genre_id) === String(gid));
    const rootId = g ? g.parent_genre_id || g.genre_id : null;
    const roots = facets.genres.filter((x) => x.parent_genre_id == null);
    const kids = rootId ? facets.genres.filter((x) => x.parent_genre_id === rootId) : [];
    const href = (patch) => '#/top' + qs(Object.assign({ genre_id: gid, min }, patch));

    root.innerHTML = `
      ${ui.pageHead({
        eyebrow: 'ratings · GROUP BY release_id HAVING COUNT(*) ≥ N',
        title: 'Top rated',
        sub: `Releases with at least <b>${num(min)}</b> ratings, ranked by average score.`,
      })}
      <div class="wrap">
        <div class="toolbar toolbar--stack">
          ${ui.chips([{ key: '', label: 'All genres', href: href({ genre_id: '' }) }].concat(roots.map((r) => ({ key: r.genre_id, label: r.name, href: href({ genre_id: r.genre_id }) }))), rootId || '')}
          ${kids.length ? `<div class="chips chips--sub">${kids.map((k) => `<a class="chip chip--sub${String(k.genre_id) === String(gid) ? ' is-on' : ''}" href="${href({ genre_id: k.genre_id })}">${esc(k.name)}</a>`).join('')}</div>` : ''}
          <form class="minform" id="minform">
            <label for="min-n" class="mono">Minimum ratings (N)</label>
            <input id="min-n" class="input input--sm" type="number" min="0" step="1" value="${min}">
            <button class="btn btn--ghost btn--sm">Apply</button>
          </form>
        </div>
        <ol class="toplist">${
          rows.map((r, i) => `
            <li class="toprow">
              <span class="toprow__rank">${two(i + 1)}</span>
              <a href="#/release/${r.release_id}" class="toprow__cover">${ui.cover(r)}</a>
              <div class="toprow__main">
                <a href="#/release/${r.release_id}" class="toprow__title">${esc(r.title)}</a>
                <div class="toprow__artist">${r.artists.filter((a) => a.is_primary).map((a) => `<a href="#/artist/${a.artist_id}">${esc(a.name)}</a>`).join(', ')}</div>
                <div class="toprow__meta mono">${typeLabel(r.release_type)} · ${year(r.release_date)}${r.genres.map((x) => ` · <a href="${href({ genre_id: x.genre_id })}">${esc(x.name)}</a>`).join('')}</div>
              </div>
              <div class="toprow__score"><b>${score(r.avg_score)}</b>${ui.meter(r.avg_score)}<span class="mono faint">${TA.u.pl(r.rating_count, 'rating')}</span></div>
            </li>`).join('') || `<li>${ui.empty('No releases meet this threshold', 'Try a lower N or a different genre.')}</li>`
        }</ol>
      </div>`;
    root.querySelector('#minform').addEventListener('submit', (e) => {
      e.preventDefault();
      TA.go('/top', { genre_id: gid, min: root.querySelector('#min-n').value });
    });
  };

  /* ======================= ARAMA ======================= */
  P.search = async (root, { query }) => {
    const q = (query.q || '').trim();
    const tab = ['releases', 'artists', 'tracks', 'users'].includes(query.tab) ? query.tab : 'all';
    const res = q ? await api.search({ q, limit: 30 }) : { releases: [], artists: [], tracks: [], users: [] };
    TA.setTitle(q ? `Search: “${q}”` : 'Search');
    const total = res.releases.length + res.artists.length + res.tracks.length + res.users.length;
    const tabHref = (k) => '#/search' + qs({ q, tab: k === 'all' ? '' : k });
    const show = (k) => tab === 'all' || tab === k;

    const trackRows = res.tracks.map((t) => `
      <a class="srow" href="#/release/${t.release.release_id}">
        ${ui.cover(t.release, 'cover--xs', { track: true })}
        <span class="srow__main"><b>${esc(t.title)}</b><span>${esc(artistLine(t.artists))} · ${esc(t.release.title)}</span></span>
        <span class="mono faint">${dur(t.duration_sec)}</span>
      </a>`).join('');
    const artistRows = res.artists.map((a) => `
      <a class="acard" href="#/artist/${a.artist_id}">
        <div class="acard__art">${TA.musicScene(a.artist_id * 97, 200, 200, { rec: { x: 0.5, y: 0.5, r: 0.5 }, spin: false, labelSeed: true })}</div>
        <b>${esc(a.name)}</b><span class="mono faint">${a.country || ''}${a.formed_year ? ' · ' + a.formed_year : ''} · ${TA.u.pl(a.release_count, 'release')}</span>
      </a>`).join('');

    root.innerHTML = `
      <header class="wrap phead">
        <p class="eyebrow mono"><span class="sq"></span>releases · artists · tracks · users</p>
        <form class="bigsearch" id="bigsearch" role="search">
          ${icon('search', 28)}
          <input name="q" value="${esc(q)}" placeholder="Release, artist, track or user…" aria-label="Search" autofocus>
          <button class="btn btn--primary">Search</button>
        </form>
      </header>
      <div class="wrap">
        ${q ? ui.tabs([
          { key: 'all', label: 'All', count: total, href: tabHref('all') },
          { key: 'releases', label: 'Releases', count: res.releases.length, href: tabHref('releases') },
          { key: 'artists', label: 'Artists', count: res.artists.length, href: tabHref('artists') },
          { key: 'tracks', label: 'Tracks', count: res.tracks.length, href: tabHref('tracks') },
          { key: 'users', label: 'Users', count: res.users.length, href: tabHref('users') },
        ], tab) : ''}
        ${!q ? ui.empty('What are you looking for?', 'Type a release, artist, track or username.') : !total ? ui.empty(`No results for “${q}”`, 'Check the spelling or try a shorter query.') : ''}
        ${show('releases') && res.releases.length ? `<section class="section section--tight">${ui.shead('', 'Releases')}<div class="grid-rel">${res.releases.map((r) => ui.releaseCard(r)).join('')}</div></section>` : ''}
        ${show('artists') && res.artists.length ? `<section class="section section--tight">${ui.shead('', 'Artists')}<div class="agrid">${artistRows}</div></section>` : ''}
        ${show('tracks') && res.tracks.length ? `<section class="section section--tight">${ui.shead('', 'Tracks')}<div class="srows">${trackRows}</div></section>` : ''}
        ${show('users') && res.users.length ? `<section class="section section--tight">${ui.shead('', 'Users')}<div class="ulist">${res.users.map(ui.userRow).join('')}</div></section>` : ''}
      </div>`;
    root.querySelector('#bigsearch').addEventListener('submit', (e) => {
      e.preventDefault();
      TA.go('/search', { q: e.target.q.value.trim() });
    });
    ui.bindFollow(root);
  };

  /* ======================= YAYIN SAYFASI ======================= */
  P.release = async (root, { params, query }) => {
    const id = +params.id;
    const me = TA.state.user;
    const sort = query.sort === 'new' ? 'new' : 'top';
    const [r, reviews, lists] = await Promise.all([
      api.releases.get(id),
      api.releases.reviews(id, { sort }),
      me ? api.me.lists() : Promise.resolve([]),
    ]);
    TA.setTitle(r.title + ' · ' + artistLine(r.artists));
    const primary = r.artists.filter((a) => a.is_primary);
    const others = r.artists.filter((a) => !a.is_primary);
    const maxDist = Math.max(1, ...r.rating_distribution);
    const aLinks = (arr) => arr.map((a) => `<a href="#/artist/${a.artist_id}">${esc(a.name)}</a>`).join(', ');
    // plak kılıftan yalnızca yayın ilk açıldığında kayarak çıkar (puan verince yeniden çizimde tekrar oynamaz)
    const slideIn = TA._discShown !== id;
    TA._discShown = id;

    root.innerHTML = `
      <section class="rhero">
        <div class="wrap rhero__grid">
          <div class="rhero__cover">
            <div class="sleeve${slideIn ? ' sleeve--in' : ''}${r.release_type === 'SINGLE' ? ' sleeve--single' : ''}">
              <div class="sleeve__disc"><div class="sleeve__spin">${TA.discArt(r)}</div></div>
              <div class="sleeve__cover">${ui.cover(r, 'cover--hero')}</div>
            </div>
          </div>
          <div class="rhero__info">
            <p class="eyebrow mono"><span class="sq"></span>${typeLabel(r.release_type)} · ${date(r.release_date)}${r.label ? ' · ' + esc(r.label) : ''}</p>
            <h1 class="display rhero__title">${esc(r.title)}</h1>
            <div class="rhero__artists">${aLinks(primary)}${others.length ? ` <span class="faint">with</span> ${aLinks(others)}` : ''}</div>
            <div class="tags">${r.genres.map((g) => `<a class="tag" href="#/explore?genre_id=${g.genre_id}">${esc(g.name)}</a>`).join('')}</div>

            <div class="scorebox">
              <div class="scorebox__avg">
                <div class="score-big">${score(r.avg_score)}<small>/10</small></div>
                <div class="mono faint">${TA.u.pl(r.rating_count, 'rating')}</div>
              </div>
              <div class="dist" aria-label="Rating distribution">${r.rating_distribution
                .map((c, i) => `<div class="dist__col" data-tip="Score ${i + 1} · ${TA.u.pl(c, 'person', 'people')}"><i style="height:${Math.max(2, (c / maxDist) * 100).toFixed(1)}%"></i><span>${i + 1}</span></div>`)
                .join('')}</div>
              <dl class="scorebox__facts">
                <div><dt class="mono">Listens</dt><dd>${num(r.listen_count)}</dd></div>
                <div><dt class="mono">Reviews</dt><dd>${num(r.review_count)}</dd></div>
                <div><dt class="mono">Length</dt><dd>${longDur(r.total_duration_sec)}</dd></div>
              </dl>
            </div>

            <div class="rhero__act">
              <div class="myrate">
                <div class="label">Your rating</div>
                <div class="myrate__row">${ui.meterInput(r.my_rating || null)}<span class="myrate__val">${r.my_rating || '–'}</span>${r.my_rating ? `<button class="link-btn" data-act="unrate">${icon('x', 13)} Remove</button>` : ''}</div>
              </div>
              <div class="btn-row">
                <button class="btn btn--primary" data-act="log">${icon('plus')} Rate + review + list</button>
                <button class="btn btn--ghost" data-act="add-list">${icon('list')} Add to list</button>
                <button class="btn btn--ghost" data-act="listen-all" data-tip="Adds every track to listening_log">${icon('headphones')} Listened to all</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div class="wrap rbody">
        <section class="rbody__tracks">
          ${ui.shead('A', 'Tracks', '', '', `<span class="shead__meta mono">${TA.u.pl(r.tracks.length, 'track')} · ${longDur(r.total_duration_sec)}</span>`)}
          <ol class="tracks">${r.tracks.map((t) => {
            const feat = t.artists.filter((a) => a.role === 'featured');
            return `<li class="trk">
              <span class="trk__no mono">${two(t.track_no)}</span>
              <div class="trk__main"><span class="trk__t">${esc(t.title)}</span>${feat.length ? `<span class="trk__feat">feat. ${aLinks(feat)}</span>` : ''}</div>
              <span class="trk__plays mono" data-tip="Plays on the platform">${num(t.play_count)}</span>
              <span class="trk__dur mono">${dur(t.duration_sec)}</span>
              <button class="trk__play" data-act="listen" data-track="${t.track_id}" aria-label="${esc(t.title)} — log as listened" data-tip="Listened · add to diary">${icon('play', 14)}</button>
            </li>`;
          }).join('')}</ol>
        </section>

        <section class="rbody__reviews">
          ${ui.shead('B', 'Reviews', '', '', `<div class="seg"><a class="${sort === 'top' ? 'is-on' : ''}" href="#/release/${id}">Popular</a><a class="${sort === 'new' ? 'is-on' : ''}" href="#/release/${id}?sort=new">Newest</a></div>`)}
          ${me
            ? `<form class="rform" id="rform">${ui.avatar(me, 34)}<div class="rform__main"><textarea class="textarea" name="body" rows="3" placeholder="What did you think of this release?" maxlength="5000"></textarea><div class="rform__foot"><span class="mono faint">reviews · INSERT</span><button class="btn btn--primary btn--sm">Post review</button></div></div></form>`
            : `<div class="login-hint"><span>To rate and review,</span> <a class="btn btn--ghost btn--sm" href="#/login?next=${encodeURIComponent('/release/' + id)}">sign in</a></div>`}
          <div class="reviews">${reviews.length ? reviews.map((rv) => ui.review(rv)).join('') : ui.empty('No reviews yet', 'Be the first to write one.')}</div>
        </section>
      </div>`;

    const guard = () => {
      if (!TA.state.user) { TA.needAuth(); return false; }
      return true;
    };
    ui.bindMeterInput(root.querySelector('.myrate .meter-in'), async (v) => {
      if (!guard()) return;
      try {
        await api.releases.rate(id, v);
        ui.toast(`Rating saved: ${v}/10`);
        TA.refresh();
      } catch (err) { ui.error(err); }
    });
    ui.bindReviews(root, { onChange: TA.refresh });

    const form = root.querySelector('#rform');
    if (form) form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api.releases.review(id, form.body.value);
        ui.toast('Review posted');
        TA.refresh();
      } catch (err) { ui.error(err); }
    });

    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (!guard()) return;
      try {
        if (act === 'unrate') {
          await api.releases.unrate(id);
          ui.toast('Rating removed');
          TA.refresh();
        } else if (act === 'log') {
          openLogModal(r, lists);
        } else if (act === 'add-list') {
          openAddToList(r, lists);
        } else if (act === 'listen') {
          await api.me.addListens([{ track_id: +b.dataset.track, played_at: new Date().toISOString() }]);
          b.classList.add('is-done');
          ui.toast('Added to your listening diary');
        } else if (act === 'listen-all') {
          let t = Date.now() - r.total_duration_sec * 1000;
          const entries = r.tracks.map((tr) => {
            const e2 = { track_id: tr.track_id, played_at: new Date(t).toISOString() };
            t += (tr.duration_sec || 180) * 1000;
            return e2;
          });
          const res = await api.me.addListens(entries);
          ui.toast(`${TA.u.pl(res.inserted, 'track')} added to your diary`);
          TA.refresh();
        }
      } catch (err) { ui.error(err); }
    });
  };

  /* Transaction #1 — puan + yorum + listeye ekleme */
  function openLogModal(r, lists) {
    let val = r.my_rating || null;
    const inList = new Set(r.my_list_ids || []);
    ui.modal({
      title: 'Log this release',
      body: `
        <div class="logm__rel">${ui.cover(r, 'cover--sm')}<div><b>${esc(r.title)}</b><span class="faint">${esc(artistLine(r.artists))} · ${year(r.release_date)}</span></div></div>
        <div class="field"><span class="label">Rating</span><div class="logm__meter">${ui.meterInput(val)}<span class="logm__val">${val || '–'}</span></div></div>
        <div class="field"><label class="label" for="lg-review">Review <span class="faint">— optional</span></label><textarea id="lg-review" class="textarea" rows="4" maxlength="5000" placeholder="What did you think of this record?"></textarea></div>
        <div class="field"><label class="label" for="lg-list">Add to list <span class="faint">— optional</span></label>
          <select id="lg-list" class="select"><option value="">— Don't add —</option>${lists.map((l) => `<option value="${l.list_id}">${esc(l.title)}${inList.has(l.list_id) ? ' (already added → ROLLBACK test)' : ''}</option>`).join('')}</select>
        </div>
        <div class="txnote">
          <div class="txnote__flow mono"><b>BEGIN</b><span>ratings</span><i></i><span>reviews</span><i></i><span>list_items</span><b>COMMIT</b></div>
          <p>All three steps run as a single transaction. If any of them fails (e.g. the release is already in the list), nothing is saved.</p>
        </div>
        <div class="modal__foot"><button class="btn btn--ghost" data-close>Cancel</button><button class="btn btn--primary" id="lg-save">Save</button></div>`,
      onMount(panel, close) {
        ui.bindMeterInput(panel.querySelector('.meter-in'), (v) => {
          val = v;
          panel.querySelector('.logm__val').textContent = v;
        });
        panel.querySelector('#lg-save').onclick = async () => {
          try {
            const res = await api.releases.log(r.release_id, {
              score: val,
              review: panel.querySelector('#lg-review').value,
              list_id: panel.querySelector('#lg-list').value || null,
            });
            close();
            ui.toast('COMMIT · ' + res.committed.join(' + '));
            TA.refresh();
          } catch (err) { ui.error(err); }
        };
      },
    });
  }

  function openAddToList(r, lists) {
    const inList = new Set(r.my_list_ids || []);
    ui.modal({
      title: 'Add to list',
      body: `
        <div class="pick-list">${lists.length ? lists.map((l) => `
          <button class="pick-list__item" data-list="${l.list_id}" ${inList.has(l.list_id) ? 'disabled' : ''}>
            <span><b>${esc(l.title)}</b><span class="mono faint">${TA.u.pl(l.item_count, 'release')} · ${l.is_public ? 'public' : 'private'}</span></span>
            ${inList.has(l.list_id) ? `<span class="mono">${icon('check', 14)} added</span>` : icon('plus')}
          </button>`).join('') : '<p class="faint">You have no lists yet.</p>'}</div>
        <form class="pick-list__new" id="nl-form"><input class="input" name="title" maxlength="100" placeholder="New list name"><button class="btn btn--ghost">Create and add</button></form>`,
      onMount(panel, close) {
        panel.addEventListener('click', async (e) => {
          const b = e.target.closest('[data-list]');
          if (!b) return;
          try {
            await api.lists.addItem(+b.dataset.list, r.release_id);
            close();
            ui.toast('Added to list');
            TA.refresh();
          } catch (err) { ui.error(err); }
        });
        panel.querySelector('#nl-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const l = await api.lists.create({ title: e.target.title.value, is_public: true });
            await api.lists.addItem(l.list_id, r.release_id);
            close();
            ui.toast(`Created “${l.title}”`);
            TA.refresh();
          } catch (err) { ui.error(err); }
        });
      },
    });
  }

  /* ======================= SANATÇI ======================= */
  P.artist = async (root, { params }) => {
    const a = await api.artists.get(+params.id);
    TA.setTitle(a.name);
    const groups = [['ALBUM', 'Albums'], ['EP', 'EPs'], ['SINGLE', 'Singles']];
    let gi = 0;
    root.innerHTML = `
      <section class="ahero">
        <div class="ahero__art">${TA.musicScene(a.artist_id * 131 + 7, 1400, 640, { align: 'xMaxYMid', rec: { x: 0.85, y: 0.4, r: 0.3 }, bars: { x0: 0.67, x1: 0.985, base: 0.76, maxH: 0.22, n: 11, seg: 5 }, arm: true })}</div>
        <div class="wrap ahero__inner">
          <p class="eyebrow mono"><span class="sq"></span>Artist${a.country ? ' · ' + esc(a.country) : ''}${a.formed_year ? ' · since ' + a.formed_year : ''}</p>
          <h1 class="display ahero__name">${esc(a.name)}</h1>
          ${a.bio ? `<p class="ahero__bio">${esc(a.bio)}</p>` : ''}
          <div class="tags">${a.genres.map((g) => `<a class="tag" href="#/explore?genre_id=${g.genre_id}">${esc(g.name)}</a>`).join('')}</div>
        </div>
        <div class="wrap hero__stats">${[
          ['Releases', num(a.stats.release_count)], ['Average score', score(a.stats.avg_score)], ['Ratings', num(a.stats.rating_count)], ['Listens', num(a.stats.listen_count)],
        ].map(([l, v]) => `<div class="hstat"><b>${v}</b><span class="mono">${l}</span></div>`).join('')}</div>
      </section>
      <div class="wrap">
        ${groups.map(([t, label]) => {
          const rs = a.releases.filter((r) => r.release_type === t);
          if (!rs.length) return '';
          gi++;
          return `<section class="section">${ui.shead(two(gi), label, '', '', `<span class="shead__meta mono">${rs.length}</span>`)}<div class="grid-rel">${rs.map((r) => ui.releaseCard(r, { badge: r.is_primary ? '' : 'guest' })).join('')}</div></section>`;
        }).join('')}
        ${a.featured.length ? `<section class="section">${ui.shead(two(gi + 1), 'Featured on')}<div class="srows">${a.featured.map((t) => `
          <a class="srow" href="#/release/${t.release.release_id}">${ui.cover(t.release, 'cover--xs', { track: true })}<span class="srow__main"><b>${esc(t.title)}</b><span>${esc(artistLine(t.release.artists))} · ${esc(t.release.title)}</span></span><span class="mono faint">${dur(t.duration_sec)}</span></a>`).join('')}</div></section>` : ''}
      </div>`;
  };
})(window.TA);
