/* =========================================================
   Tonearm — kullanıcı sayfaları
   Akış · Günlük · Listeler · Sosyal · Profil · İstatistik ·
   Benzer kullanıcılar · Ayarlar
   ========================================================= */
(function (TA) {
  'use strict';
  const { esc, num, score, dur, longDur, date, time, ago, year, dayKey, toLocalInput, typeLabel, qs, artistLine, two, monthLabel, monthLong, MON, DAYS } = TA.u;
  const ui = TA.ui, api = TA.api, icon = ui.icon, charts = TA.charts;
  const P = (TA.pages = TA.pages || {});

  function dayLabel(iso) {
    const k = dayKey(iso);
    const today = dayKey(new Date());
    const y = new Date();
    y.setDate(y.getDate() - 1);
    if (k === today) return 'Today';
    if (k === dayKey(y)) return 'Yesterday';
    const d = new Date(iso);
    return `${DAYS[d.getDay()]}, ${TA.u.MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  }

  /* ======================= AKIŞ ======================= */
  function groupFeed(items) {
    // Aynı kullanıcının aynı yayından art arda dinlemeleri tek satırda toplanır
    const merged = [];
    items.forEach((it) => {
      const prev = merged[merged.length - 1];
      if (it.type === 'listen' && prev && prev.type === 'listen' && prev.user.user_id === it.user.user_id && prev.release.release_id === it.release.release_id && dayKey(prev.at) === dayKey(it.at)) {
        prev.tracks.push(it.track);
        return;
      }
      merged.push(it.type === 'listen' ? Object.assign({}, it, { tracks: [it.track] }) : it);
    });
    const days = [];
    merged.forEach((it) => {
      const k = dayKey(it.at);
      let d = days[days.length - 1];
      if (!d || d.key !== k) days.push((d = { key: k, label: dayLabel(it.at), items: [] }));
      d.items.push(it);
    });
    return days;
  }
  function feedItem(it) {
    const rel = it.release;
    const relLink = `<a class="fitem__rel" href="#/release/${rel.release_id}">${esc(rel.title)}</a>`;
    const cover = `<a class="fitem__cover" href="#/release/${rel.release_id}">${ui.cover(rel, 'cover--sm', { track: it.type === 'listen' })}</a>`;
    if (it.type === 'rating')
      return `<article class="fitem fitem--rating">${ui.avatar(it.user, 36)}
        <div class="fitem__body">
          <p class="fitem__line">${ui.uname(it.user)} <span class="muted">rated</span> ${relLink}</p>
          <div class="fitem__meta">${ui.meter(it.score, 'sm')}<b class="mono">${it.score}/10</b><span class="mono faint">${esc(artistLine(rel.artists))} · ${ago(it.at)}</span></div>
        </div>${cover}</article>`;
    if (it.type === 'review')
      return `<article class="fitem fitem--review" data-review="${it.review.review_id}">${ui.avatar(it.user, 36)}
        <div class="fitem__body">
          <p class="fitem__line">${ui.uname(it.user)} <span class="muted">reviewed</span> ${relLink}</p>
          <blockquote class="fitem__quote">${esc(it.review.body)}</blockquote>
          <div class="fitem__meta">${it.review.score != null ? ui.meter(it.review.score, 'sm') + `<b class="mono">${it.review.score}/10</b>` : ''}<span class="mono faint">${ago(it.at)}</span>
            <button class="like like--sm${it.review.liked_by_me ? ' is-on' : ''}" data-rv-act="like">${icon('heart', 13)}<span>${num(it.review.like_count)}</span></button></div>
        </div>${cover}</article>`;
    const n = it.tracks.length;
    return `<article class="fitem fitem--listen">${ui.avatar(it.user, 28)}
      <div class="fitem__body">
        <p class="fitem__line">${ui.uname(it.user)} <span class="muted">${n > 1 ? 'listened to ' + n + ' tracks from' : 'listened to'}</span> ${n === 1 ? `<b>${esc(it.tracks[0].title)}</b> <span class="faint">—</span> ` : ''}${relLink}</p>
        <div class="fitem__meta"><span class="mono faint">${icon('headphones', 13)} ${time(it.at)} · ${esc(artistLine(it.artists))}</span></div>
      </div>${cover}</article>`;
  }

  P.feed = async (root, { query }) => {
    const type = ['rating', 'review', 'listen'].includes(query.type) ? query.type : 'all';
    const [feed, topTracks, similar] = await Promise.all([
      api.me.feed({ type, limit: 120 }),
      api.me.feedTopTracks({ days: 7, limit: 8 }),
      api.me.similar({ min_score: 8, limit: 4 }),
    ]);
    const groups = groupFeed(feed.items);
    root.innerHTML = `
      ${ui.pageHead({
        eyebrow: 'follows ⋈ ratings ∪ reviews ∪ listening_log',
        title: 'Feed',
        right: ui.chips([['all', 'All'], ['rating', 'Ratings'], ['review', 'Reviews'], ['listen', 'Listens']].map(([k, l]) => ({ key: k, label: l, href: '#/feed' + (k === 'all' ? '' : '?type=' + k) })), type),
      })}
      <div class="wrap feed-layout">
        <div class="feed">${
          feed.following_count === 0
            ? ui.empty('You are not following anyone yet', 'Ratings, reviews and listens from people you follow show up here.', '<a class="btn btn--primary" href="#/similar">Find people with similar taste</a>')
            : groups.length
              ? groups.map((g) => `<div class="fday mono">${g.label}</div>${g.items.map(feedItem).join('')}`).join('')
              : ui.empty('No activity to show')
        }</div>
        <aside class="feed-side">
          <div class="side-block">
            ${ui.shead('', 'Your network this week')}
            <p class="side-note mono faint">Most played tracks · last 7 days</p>
            <div class="rrows">${topTracks.map((t, i) => ui.rankRow(Object.assign({}, t.release, { title: t.title }), i, `${t.plays}×`, artistLine(t.artists) + ' · ' + t.release.title, { track: true })).join('') || '<p class="faint">No listens this week.</p>'}</div>
          </div>
          <div class="side-block">
            ${ui.shead('', 'Similar taste', '#/similar', 'All')}
            <div class="mini-users">${similar.items.map((s) => `
              <div class="mini-user">${ui.avatar(s.user, 34)}<div><a href="#/u/${esc(s.user.username)}" class="uname">${esc(s.user.display_name || s.user.username)}</a><span class="mono faint">${s.common_count} shared high ${s.common_count === 1 ? 'rating' : 'ratings'}</span></div>${ui.followBtn(s.user)}</div>`).join('') || '<p class="faint">Rate a few releases 8+ first.</p>'}</div>
          </div>
        </aside>
      </div>`;
    ui.bindReviews(root);
    ui.bindFollow(root);
  };

  /* ======================= DİNLEME GÜNLÜĞÜ ======================= */
  P.diary = async (root, { query }) => {
    const from = query.from || '', to = query.to || '';
    const range = from || to ? 'custom' : ['7', '30', '90', '365', 'all'].includes(query.range) ? query.range : '30';
    let fromIso = '', toIso = '';
    if (range === 'custom') {
      if (from) fromIso = new Date(from + 'T00:00:00').toISOString();
      if (to) toIso = new Date(to + 'T23:59:59.999').toISOString();
    } else if (range !== 'all') {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - (+range - 1));
      fromIso = d.toISOString();
    }
    const n = Math.max(1, +query.n || 1);
    const res = await api.me.listens({ from: fromIso, to: toIso, limit: 150 * n });

    const days = [];
    res.items.forEach((l) => {
      const k = dayKey(l.played_at);
      let d = days[days.length - 1];
      if (!d || d.key !== k) days.push((d = { key: k, items: [] }));
      d.items.push(l);
    });
    const dayBlock = (d) => {
      const dt = new Date(d.items[0].played_at);
      return `<section class="dday">
        <div class="dday__date"><b>${dt.getDate()}</b><span class="mono">${MON[dt.getMonth()]} ${dt.getFullYear()}</span><span class="mono faint">${DAYS[dt.getDay()]}</span><span class="mono faint">${TA.u.pl(d.items.length, 'track')}</span></div>
        <ol class="dday__logs">${d.items.map((l) => `
          <li class="dlog">
            <span class="dlog__t mono">${time(l.played_at)}</span>
            <a href="#/release/${l.release.release_id}" class="dlog__cover">${ui.cover(l.release, 'cover--xs', { track: true })}</a>
            <div class="dlog__main"><b>${esc(l.track.title)}</b><span>${esc(artistLine(l.artists))} · <a href="#/release/${l.release.release_id}">${esc(l.release.title)}</a></span></div>
            <span class="dlog__dur mono">${dur(l.track.duration_sec)}</span>
            <button class="icon-btn icon-btn--sm" data-del="${l.log_id}" aria-label="Delete entry" data-tip="Delete entry">${icon('x', 14)}</button>
          </li>`).join('')}</ol>
      </section>`;
    };

    const presets = [['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '1 year'], ['all', 'All']];
    root.innerHTML = `
      ${ui.pageHead({ eyebrow: 'listening_log · user_id, played_at DESC', title: 'Listening diary', sub: 'Every track you have listened to, with a timestamp. Filter by date range or log a listen by hand.' })}
      <div class="wrap">
        <form class="addlisten" id="add-listen" autocomplete="off">
          <div class="addlisten__label mono">${icon('plus', 14)} Log a listen</div>
          <div class="ac addlisten__track">
            <span class="ac__icon">${icon('search', 15)}</span>
            <input id="al-q" class="input" placeholder="Search tracks…" aria-label="Track">
            <div class="ac__list" hidden></div>
          </div>
          <input id="al-at" class="input" type="datetime-local" value="${toLocalInput(new Date())}" max="${toLocalInput(new Date())}" aria-label="Listened at">
          <button class="btn btn--primary" type="submit">Save</button>
          <div class="addlisten__picked" id="al-picked" hidden></div>
        </form>

        <div class="dfilter">
          <div class="chips">${presets.map(([k, l]) => `<a class="chip${range === k ? ' is-on' : ''}" href="#/diary?range=${k}">${l}</a>`).join('')}</div>
          <form class="dfilter__range" id="range-form">
            <input type="date" class="input input--sm" name="from" value="${esc(from)}" aria-label="From">
            <span class="faint">→</span>
            <input type="date" class="input input--sm" name="to" value="${esc(to)}" aria-label="To">
            <button class="btn btn--ghost btn--sm">Apply</button>
          </form>
        </div>

        <div class="dsum">
          <div><b>${num(res.total)}</b><span class="mono">${res.total === 1 ? 'listen' : 'listens'}</span></div>
          <div><b>${longDur(res.total_seconds)}</b><span class="mono">total time</span></div>
          <div><b>${res.total ? Math.round(res.total_seconds / 60 / Math.max(1, days.length)) : 0} min</b><span class="mono">avg. per active day</span></div>
        </div>

        <div class="diary">${days.length ? days.map(dayBlock).join('') : ui.empty('No listens in this range', 'Log a track above or widen the date range.')}</div>
        ${res.total > res.items.length ? `<div class="more"><a class="btn btn--ghost" href="#/diary${qs(Object.assign({}, query, { n: n + 1 }))}">Load more <span class="faint">(${num(res.total - res.items.length)})</span></a></div>` : ''}
      </div>`;

    let picked = null;
    const pickedEl = root.querySelector('#al-picked');
    const q = root.querySelector('#al-q');
    ui.autocomplete(q, {
      search: async (s) => (await api.search({ q: s, type: 'tracks', limit: 8 })).tracks,
      render: (t) => `${ui.cover(t.release, 'cover--xs', { track: true })}<span><b>${esc(t.title)}</b><span class="faint">${esc(artistLine(t.artists))} · ${esc(t.release.title)}</span></span>`,
      onPick: (t) => {
        picked = t;
        q.value = t.title;
        pickedEl.hidden = false;
        pickedEl.innerHTML = `${icon('check', 14)} <b>${esc(t.title)}</b> <span class="faint">— ${esc(artistLine(t.artists))} · ${esc(t.release.title)} · ${dur(t.duration_sec)}</span>`;
      },
    });
    q.addEventListener('input', () => { picked = null; pickedEl.hidden = true; });
    root.querySelector('#add-listen').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!picked) return ui.toast('Pick a track from the list first.', 'err');
      const at = root.querySelector('#al-at').value;
      try {
        await api.me.addListens([{ track_id: picked.track_id, played_at: at ? new Date(at).toISOString() : new Date().toISOString() }]);
        ui.toast('Listen logged');
        TA.refresh();
      } catch (err) { ui.error(err); }
    });
    root.querySelector('#range-form').addEventListener('submit', (e) => {
      e.preventDefault();
      TA.go('/diary', { from: e.target.from.value, to: e.target.to.value });
    });
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-del]');
      if (!b) return;
      try {
        await api.me.removeListen(+b.dataset.del);
        b.closest('.dlog').remove();
        ui.toast('Entry deleted');
      } catch (err) { ui.error(err); }
    });
  };

  /* ======================= LİSTELER ======================= */
  TA.openListForm = function (list, after) {
    const editing = !!list;
    ui.modal({
      title: editing ? 'Edit list' : 'New list',
      body: `<form id="lf" class="form">
        <div class="field"><label class="label" for="lf-title">Title</label><input id="lf-title" class="input" name="title" maxlength="100" required value="${esc(list ? list.title : '')}"></div>
        <div class="field"><label class="label" for="lf-desc">Description <span class="faint">— optional</span></label><textarea id="lf-desc" class="textarea" name="description" rows="3">${esc(list ? list.description || '' : '')}</textarea></div>
        <label class="switch"><input type="checkbox" name="is_public" ${!list || list.is_public ? 'checked' : ''}><span class="switch__ui"></span><span>Public <span class="faint">— when off, only you can see it</span></span></label>
        <div class="modal__foot"><button type="button" class="btn btn--ghost" data-close>Cancel</button><button class="btn btn--primary">${editing ? 'Save' : 'Create'}</button></div>
      </form>`,
      onMount(panel, close) {
        panel.querySelector('#lf').addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = e.target;
          const body = { title: f.title.value, description: f.description.value, is_public: f.is_public.checked };
          try {
            const l = editing ? await api.lists.update(list.list_id, body) : await api.lists.create(body);
            close();
            ui.toast(editing ? 'List updated' : 'List created');
            if (after) after(l); else TA.go('/list/' + l.list_id);
          } catch (err) { ui.error(err); }
        });
      },
    });
  };

  P.lists = async (root) => {
    const lists = await api.me.lists();
    root.innerHTML = `
      ${ui.pageHead({ eyebrow: 'user_lists · list_items', title: 'My lists', right: `<button class="btn btn--primary" data-act="new">${icon('plus')} New list</button>` })}
      <div class="wrap">${lists.length
        ? `<div class="lgrid">${lists.map(ui.listCard).join('')}</div>`
        : ui.empty('You have no lists yet', 'Collect releases in ranked lists, and keep them public or private.', `<button class="btn btn--primary" data-act="new">Create your first list</button>`)}</div>`;
    root.addEventListener('click', (e) => { if (e.target.closest('[data-act="new"]')) TA.openListForm(); });
  };

  P.list = async (root, { params }) => {
    const id = +params.id;
    const l = await api.lists.get(id);
    const me = TA.state.user;
    const own = !!(me && me.user_id === l.owner.user_id);
    TA.setTitle(l.title);
    const item = (it) => `
      <li class="litem" data-rid="${it.release.release_id}"${own ? ' draggable="true"' : ''}>
        ${own ? `<span class="litem__grip" aria-hidden="true">${icon('grip', 18)}</span>` : ''}
        <span class="litem__pos">${two(it.position)}</span>
        <a href="#/release/${it.release.release_id}" class="litem__cover">${ui.cover(it.release, 'cover--sm')}</a>
        <div class="litem__main"><a href="#/release/${it.release.release_id}"><b>${esc(it.release.title)}</b></a><span>${esc(artistLine(it.release.artists))} · ${typeLabel(it.release.release_type)} · ${year(it.release.release_date)}</span></div>
        <div class="litem__score">${it.release.avg_score != null ? `<b>${score(it.release.avg_score)}</b>${ui.meter(it.release.avg_score, 'sm')}` : '<span class="faint">—</span>'}</div>
        ${own ? `<div class="litem__ctl">
          <button class="icon-btn icon-btn--sm" data-act="up" aria-label="Move up">${icon('arrowUp', 15)}</button>
          <button class="icon-btn icon-btn--sm" data-act="down" aria-label="Move down">${icon('arrowDown', 15)}</button>
          <button class="icon-btn icon-btn--sm" data-act="remove" aria-label="Remove from list">${icon('x', 15)}</button>
        </div>` : ''}
      </li>`;

    root.innerHTML = `
      <header class="wrap phead">
        <p class="eyebrow mono"><span class="sq"></span>List · ${ui.userLink(l.owner)} · ${date(l.created_at)} · ${l.is_public ? 'Public' : icon('lock', 12) + ' Private'}</p>
        <div class="phead__row">
          <h1 class="display phead__title phead__title--sm">${esc(l.title)}</h1>
          ${own ? `<div class="btn-row">
            <button class="btn btn--ghost btn--sm" data-act="edit">${icon('edit', 14)} Edit</button>
            <button class="btn btn--ghost btn--sm" data-act="privacy">${l.is_public ? icon('lock', 14) + ' Make private' : icon('globe', 14) + ' Make public'}</button>
            <button class="btn btn--danger btn--sm" data-act="delete">${icon('trash', 14)} Delete</button>
          </div>` : ''}
        </div>
        ${l.description ? `<p class="phead__sub">${esc(l.description)}</p>` : ''}
      </header>
      <div class="wrap">
        ${own ? `<div class="ac ladd"><span class="ac__icon">${icon('plus', 16)}</span><input class="input input--lg" id="la-q" placeholder="Add a release — type a title or artist" autocomplete="off"><div class="ac__list" hidden></div></div>` : ''}
        ${l.items.length ? `<div class="litems-head mono"><span>${TA.u.pl(l.item_count, 'release')}</span>${own ? '<span class="faint">Drag or use the arrows to reorder · position</span>' : ''}</div><ol class="litems" id="litems">${l.items.map(item).join('')}</ol>` : ui.empty('This list is empty', own ? 'Add a release using the box above.' : 'There are no releases in this list yet.')}
      </div>`;
    if (!own) return;

    const ol = root.querySelector('#litems');
    const original = l.items.map((it) => it.release.release_id).join(',');
    const saveOrder = async () => {
      const ids = Array.from(ol.children).map((li) => +li.dataset.rid);
      if (ids.join(',') === original) return;
      try {
        await api.lists.reorder(id, ids);
        ui.toast('Order saved');
        TA.refresh();
      } catch (err) { ui.error(err); }
    };
    if (ol) {
      let dragEl = null;
      ol.addEventListener('dragstart', (e) => {
        dragEl = e.target.closest('.litem');
        dragEl.classList.add('is-drag');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', dragEl.dataset.rid);
      });
      ol.addEventListener('dragover', (e) => {
        e.preventDefault();
        const over = e.target.closest('.litem');
        if (!over || !dragEl || over === dragEl) return;
        const r = over.getBoundingClientRect();
        ol.insertBefore(dragEl, e.clientY > r.top + r.height / 2 ? over.nextSibling : over);
      });
      ol.addEventListener('dragend', () => {
        if (dragEl) dragEl.classList.remove('is-drag');
        dragEl = null;
        saveOrder();
      });
    }
    const q = root.querySelector('#la-q');
    ui.autocomplete(q, {
      search: async (s) => (await api.search({ q: s, type: 'releases', limit: 8 })).releases,
      render: (r) => `${ui.cover(r, 'cover--xs')}<span><b>${esc(r.title)}</b><span class="faint">${esc(artistLine(r.artists))} · ${typeLabel(r.release_type)} · ${year(r.release_date)}</span></span>`,
      onPick: async (r) => {
        try {
          await api.lists.addItem(id, r.release_id);
          ui.toast(`Added “${r.title}”`);
          TA.refresh();
        } catch (err) { ui.error(err); }
      },
    });
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      const li = b.closest('.litem');
      try {
        if (act === 'edit') TA.openListForm(l, () => TA.refresh());
        else if (act === 'privacy') {
          await api.lists.update(id, { is_public: !l.is_public });
          ui.toast(l.is_public ? 'List is now private' : 'List is now public');
          TA.refresh();
        } else if (act === 'delete') {
          if (!(await ui.confirm('Delete list', `“${l.title}” and all of its entries will be deleted (list_items → CASCADE).`, { danger: true, ok: 'Delete' }))) return;
          await api.lists.remove(id);
          ui.toast('List deleted');
          TA.go('/lists');
        } else if (act === 'remove') {
          await api.lists.removeItem(id, +li.dataset.rid);
          ui.toast('Removed from list');
          TA.refresh();
        } else if (act === 'up' && li.previousElementSibling) {
          ol.insertBefore(li, li.previousElementSibling);
          saveOrder();
        } else if (act === 'down' && li.nextElementSibling) {
          ol.insertBefore(li.nextElementSibling, li);
          saveOrder();
        }
      } catch (err) { ui.error(err); }
    });
  };

  /* ======================= SOSYAL ======================= */
  P.social = async (root, { query }) => {
    const me = TA.state.user;
    const tab = ['followers', 'following'].includes(query.tab) ? query.tab : 'find';
    const q = query.q || '';
    const [profile, rows] = await Promise.all([
      api.users.get(me.username),
      tab === 'followers' ? api.users.followers(me.username) : tab === 'following' ? api.users.following(me.username) : api.users.search({ q, limit: 40 }),
    ]);
    root.innerHTML = `
      ${ui.pageHead({ eyebrow: 'follows · CHECK (follower_id <> followed_id)', title: 'Social' })}
      <div class="wrap">
        ${ui.tabs([
          { key: 'find', label: 'Find people', href: '#/social' },
          { key: 'followers', label: 'Followers', count: profile.counts.followers, href: '#/social?tab=followers' },
          { key: 'following', label: 'Following', count: profile.counts.following, href: '#/social?tab=following' },
        ], tab)}
        ${tab === 'find' ? `<form class="usearch" id="usearch"><span class="usearch__ic">${icon('search', 18)}</span><input class="input input--lg" name="q" value="${esc(q)}" placeholder="Search by username or name"><button class="btn btn--primary">Search</button></form>
          <p class="side-note mono faint">${q ? `${TA.u.pl(rows.length, 'result')} for “${esc(q)}”` : 'Most followed'}</p>` : ''}
        <div class="ulist">${rows.length ? rows.map(ui.userRow).join('') : ui.empty(tab === 'followers' ? 'No followers yet' : tab === 'following' ? 'You are not following anyone yet' : 'No users found')}</div>
      </div>`;
    const f = root.querySelector('#usearch');
    if (f) f.addEventListener('submit', (e) => { e.preventDefault(); TA.go('/social', { q: f.q.value.trim() }); });
    ui.bindFollow(root);
  };

  /* ======================= PROFİL ======================= */
  P.profile = async (root, { params, query }) => {
    const uname = params.username;
    const tab = ['reviews', 'lists', 'listens', 'followers', 'following'].includes(query.tab) ? query.tab : 'ratings';
    const p = await api.users.get(uname);
    TA.setTitle((p.display_name || p.username) + ' (@' + p.username + ')');
    let content = '';
    if (tab === 'reviews') {
      const rows = await api.users.reviews(uname);
      content = rows.length ? `<div class="reviews">${rows.map((rv) => ui.review(rv, { showRelease: true })).join('')}</div>` : ui.empty('No reviews yet');
    } else if (tab === 'lists') {
      const rows = await api.users.lists(uname);
      content = rows.length ? `<div class="lgrid">${rows.map(ui.listCard).join('')}</div>` : ui.empty('No public lists');
    } else if (tab === 'listens') {
      const rows = await api.users.listens(uname, { limit: 40 });
      content = rows.length ? `<div class="srows">${rows.map((l) => `
        <a class="srow" href="#/release/${l.release.release_id}">${ui.cover(l.release, 'cover--xs', { track: true })}<span class="srow__main"><b>${esc(l.track.title)}</b><span>${esc(artistLine(l.artists))} · ${esc(l.release.title)}</span></span><span class="mono faint">${ago(l.played_at)}</span></a>`).join('')}</div>` : ui.empty('No listens yet');
    } else if (tab === 'followers' || tab === 'following') {
      const rows = tab === 'followers' ? await api.users.followers(uname) : await api.users.following(uname);
      content = rows.length ? `<div class="ulist">${rows.map(ui.userRow).join('')}</div>` : ui.empty('Nobody here yet');
    } else {
      const rows = await api.users.ratings(uname, { limit: 120 });
      content = rows.length ? `<div class="grid-rel">${rows.map((x) => ui.releaseCard(x.release, { badge: x.score })).join('')}</div>` : ui.empty('No ratings yet');
    }
    const base = '#/u/' + encodeURIComponent(uname);
    root.innerHTML = `
      <section class="prof">
        <div class="wrap prof__grid">
          ${ui.avatar(p, 136, 'avatar--xl')}
          <div class="prof__info">
            <p class="eyebrow mono"><span class="sq"></span>@${esc(p.username)}${p.country ? ' · ' + esc(p.country) : ''} · since ${date(p.created_at)} ${ui.roleBadge(p.role)}</p>
            <h1 class="display prof__name">${esc(p.display_name || p.username)}</h1>
            ${p.bio ? `<p class="prof__bio">${esc(p.bio)}</p>` : ''}
          </div>
          <div class="prof__act">${p.is_self ? `<a class="btn btn--ghost" href="#/settings">${icon('edit', 14)} Edit profile</a>` : ui.followBtn(p)}${p.follows_me ? '<span class="pill">follows you</span>' : ''}</div>
        </div>
        <div class="wrap pstats">${[
          ['Ratings', num(p.counts.ratings)], ['Avg. score', score(p.avg_score)], ['Reviews', num(p.counts.reviews)], ['Listens', num(p.counts.listens)], ['Followers', num(p.counts.followers)], ['Following', num(p.counts.following)],
        ].map(([l, v]) => `<div class="pstat"><b>${v}</b><span class="mono">${l}</span></div>`).join('')}</div>
      </section>
      <div class="wrap">
        ${ui.tabs([
          { key: 'ratings', label: 'Ratings', count: p.counts.ratings, href: base },
          { key: 'reviews', label: 'Reviews', count: p.counts.reviews, href: base + '?tab=reviews' },
          { key: 'lists', label: 'Lists', count: p.counts.lists, href: base + '?tab=lists' },
          { key: 'listens', label: 'Recent listens', href: base + '?tab=listens' },
          { key: 'followers', label: 'Followers', count: p.counts.followers, href: base + '?tab=followers' },
          { key: 'following', label: 'Following', count: p.counts.following, href: base + '?tab=following' },
        ], tab)}
        <div class="ptab">${content}</div>
      </div>`;
    ui.bindFollow(root);
    ui.bindReviews(root, { onChange: TA.refresh });
  };

  /* ======================= İSTATİSTİKLERİM ======================= */
  P.stats = async (root, { query }) => {
    const range = ['12m', '30d', 'all'].includes(query.range) ? query.range : '12m';
    const s = await api.me.stats({ range });
    const kpi = (label, value, sub) => `<div class="kpi"><span class="kpi__label mono">${label}</span><b class="kpi__value">${value}</b>${sub ? `<span class="kpi__sub">${sub}</span>` : ''}</div>`;
    const months = s.monthly.map((m) => ({ label: monthLabel(m.month), plays: m.plays, cum: m.cumulative, long: monthLong(m.month) }));
    const best = months.reduce((a, b) => (b.plays > (a ? a.plays : -1) ? b : a), null);
    root.innerHTML = `
      ${ui.pageHead({
        eyebrow: 'listening_log · ratings',
        title: 'My stats',
        right: ui.chips([['12m', 'Last 12 months'], ['30d', 'Last 30 days'], ['all', 'All time']].map(([k, l]) => ({ key: k, label: l, href: '#/stats?range=' + k })), range),
      })}
      <div class="wrap">
        <div class="kpis">
          ${kpi('Listens', num(s.totals.plays), `${TA.u.pl(s.totals.releases, 'release')}`)}
          ${kpi('Total time', num(Math.floor(s.totals.seconds / 3600)) + ' h', longDur(s.totals.seconds))}
          ${kpi('Artists', num(s.totals.artists))}
          ${kpi('Your avg. score', score(s.totals.avg_score), `${TA.u.pl(s.totals.ratings, 'rating')} · ${TA.u.pl(s.totals.reviews, 'review')}`)}
        </div>

        <section class="section">
          ${ui.shead('01', 'Listens per month', '', '', best && best.plays ? `<span class="shead__meta mono">peak: ${best.long} · ${num(best.plays)}</span>` : '')}
          <div class="panel">${charts.bars(months.map((m) => ({ label: m.label, value: m.plays, tip: `${m.long} · ${TA.u.pl(m.plays, 'listen')}` })), { label: 'Listens per month', height: 240 })}</div>
        </section>
        <section class="section">
          ${ui.shead('02', 'Running total', '', '', '<span class="shead__meta mono">SUM(COUNT(*)) OVER (ORDER BY month)</span>')}
          <div class="panel">${charts.line(months.map((m) => ({ label: m.label, value: m.cum, tip: `End of ${m.long} · ${TA.u.pl(m.cum, 'listen')}` })), { label: 'Cumulative listens', height: 200 })}</div>
        </section>
        <section class="section split">
          <div>${ui.shead('03', 'Top artists')}${charts.hbars(s.top_artists.map((a) => ({ label: a.name, value: a.plays, href: '#/artist/' + a.artist_id })), { unit: 'listens' })}</div>
          <div>${ui.shead('04', 'Top genres')}${charts.hbars(s.top_genres.map((g) => ({ label: g.name, value: g.plays, href: '#/explore?genre_id=' + g.genre_id })), { unit: 'listens' })}</div>
        </section>
        <section class="section split">
          <div>${ui.shead('05', 'Your rating distribution')}<div class="panel">${charts.bars(s.rating_distribution.map((d) => ({ label: String(d.score), value: d.count, tip: `Score ${d.score} · ${TA.u.pl(d.count, 'release')}` })), { height: 180, labelEvery: 1, label: 'Rating distribution' })}</div></div>
          <div>${ui.shead('06', 'Top tracks')}<div class="rrows">${s.top_tracks.map((t, i) => ui.rankRow(Object.assign({}, t.release, { title: t.title }), i, `${num(t.plays)}×`, artistLine(t.artists) + ' · ' + t.release.title, { track: true })).join('') || '<p class="faint">No data</p>'}</div></div>
        </section>
      </div>`;
  };

  /* ======================= BENZER KULLANICILAR ======================= */
  P.similar = async (root, { query }) => {
    const min = [7, 8, 9].includes(+query.min) ? +query.min : 8;
    const res = await api.me.similar({ min_score: min, limit: 20 });
    root.innerHTML = `
      ${ui.pageHead({
        eyebrow: 'ratings a ⋈ ratings b · self-join',
        title: 'Similar taste',
        sub: `Ranked by how many of the ${TA.u.pl(res.my_high_count, 'release')} you rated <b>${min}+</b> they also rated ${min}+.`,
        right: ui.chips([7, 8, 9].map((k) => ({ key: k, label: '≥ ' + k, href: '#/similar?min=' + k })), min),
      })}
      <div class="wrap">
        ${res.items.length ? `<ol class="sims">${res.items.map((s, i) => `
          <li class="sim">
            <span class="sim__n">${two(i + 1)}</span>
            <a href="#/u/${esc(s.user.username)}">${ui.avatar(s.user, 52)}</a>
            <div class="sim__who"><a class="urow__name" href="#/u/${esc(s.user.username)}">${esc(s.user.display_name || s.user.username)}</a><span class="mono faint">@${esc(s.user.username)} · ${TA.u.pl(s.user.ratings_count, 'rating')}</span></div>
            <div class="sim__score"><b>${s.common_count}</b><span class="mono">shared</span><span class="sim__bar" data-tip="Jaccard similarity · ${Math.round(s.similarity * 100)}%"><i style="width:${Math.round(s.similarity * 100)}%"></i></span></div>
            <div class="sim__covers">${s.common.map((r) => `<a href="#/release/${r.release_id}" data-tip="${esc(r.title)}">${ui.cover(r, 'cover--xs')}</a>`).join('')}</div>
            ${ui.followBtn(s.user)}
          </li>`).join('')}</ol>`
          : ui.empty('No matches yet', `As you rate a few releases ${min}+, listeners with similar taste will show up here.`, '<a class="btn btn--primary" href="#/top">Browse top rated</a>')}
      </div>`;
    ui.bindFollow(root);
  };

  /* ======================= AYARLAR / PROFİLİM ======================= */
  P.settings = async (root) => {
    const me = await api.auth.me();
    TA.state.user = me;
    root.innerHTML = `
      ${ui.pageHead({ eyebrow: 'users · UPDATE', title: 'Settings' })}
      <div class="wrap settings">
        <form class="panel form" id="pf">
          <div class="fgrid">
            <div class="field"><span class="label">Username</span><div class="input input--ro mono">@${esc(me.username)}</div></div>
            <div class="field"><span class="label">Role</span><div class="input input--ro mono">${esc(TA.u.roleLabel(me.role))} · since ${date(me.created_at)}</div></div>
            <div class="field"><label class="label" for="pf-dn">Display name</label><input id="pf-dn" class="input" name="display_name" maxlength="60" value="${esc(me.display_name || '')}"></div>
            <div class="field"><label class="label" for="pf-em">Email</label><input id="pf-em" class="input" name="email" type="email" maxlength="255" required value="${esc(me.email)}"></div>
            <div class="field"><label class="label" for="pf-c">Country <span class="faint">— CHAR(2)</span></label><input id="pf-c" class="input mono" name="country" maxlength="2" placeholder="TR" value="${esc(me.country || '')}"></div>
            <div class="field span-2"><label class="label" for="pf-bio">Bio</label><textarea id="pf-bio" class="textarea" name="bio" rows="4">${esc(me.bio || '')}</textarea></div>
          </div>
          <div class="form__foot"><a class="btn btn--ghost" href="#/u/${esc(me.username)}">View profile</a><button class="btn btn--primary">Save</button></div>
        </form>

        <section class="danger">
          <div class="danger__row">
            <div><b>Deactivate account</b><p>Your profile and content are hidden; nothing is deleted. <span class="mono faint">is_active = FALSE</span></p></div>
            <button class="btn btn--ghost" data-act="deactivate">Deactivate</button>
          </div>
          <div class="danger__row">
            <div><b>Delete account permanently</b><p>Your ratings, reviews, lists, likes, follows and listening history are deleted in a single transaction (CASCADE).</p></div>
            <button class="btn btn--danger" data-act="delete">Delete account</button>
          </div>
        </section>
      </div>`;
    root.querySelector('#pf').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        TA.state.user = await api.me.update({ display_name: f.display_name.value, email: f.email.value, country: f.country.value, bio: f.bio.value });
        TA.renderHeader();
        ui.toast('Profile updated');
      } catch (err) { ui.error(err); }
    });
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      try {
        if (b.dataset.act === 'deactivate') {
          if (!(await ui.confirm('Deactivate account', 'You will be signed out and will not be able to sign in again until an admin reactivates your account.', { danger: true, ok: 'Deactivate' }))) return;
          await api.me.deactivate();
          await TA.logout(true);
          ui.toast('Your account has been deactivated');
          TA.go('/');
        } else if (b.dataset.act === 'delete') {
          ui.modal({
            title: 'Delete account',
            size: 'sm',
            body: `<p class="modal__text">This cannot be undone. Type your username to confirm: <b class="mono">${esc(me.username)}</b></p>
              <div class="txnote"><div class="txnote__flow mono"><b>BEGIN</b><span>DELETE FROM users …</span><b>COMMIT</b></div><p>Your review_likes, reviews, ratings, list_items, user_lists, follows and listening_log rows are removed by CASCADE; created_by on releases you added becomes NULL (SET NULL).</p></div>
              <input class="input mono" id="del-confirm" autocomplete="off" placeholder="${esc(me.username)}">
              <div class="modal__foot"><button class="btn btn--ghost" data-close>Cancel</button><button class="btn btn--danger" id="del-go">Delete permanently</button></div>`,
            onMount(panel, close) {
              panel.querySelector('#del-go').onclick = async () => {
                try {
                  const res = await api.me.remove(panel.querySelector('#del-confirm').value.trim());
                  close();
                  await TA.logout(true);
                  const total = Object.values(res.deleted || {}).reduce((a, x) => a + x, 0);
                  ui.toast(`Account deleted · ${TA.u.pl(total, 'row')} removed`);
                  TA.go('/');
                } catch (err) { ui.error(err); }
              };
            },
          });
        }
      } catch (err) { ui.error(err); }
    });
  };
})(window.TA);
