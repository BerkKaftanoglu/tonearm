/* =========================================================
   Tonearm — ortak arayüz bileşenleri
   (ikonlar, puan göstergesi, kartlar, modal, toast, otomatik tamamlama)
   ========================================================= */
(function (TA) {
  'use strict';
  const { esc, num, score, date, ago, year, typeLabel, artistLine, roleLabel } = TA.u;
  const ui = (TA.ui = TA.ui || {});

  /* ---------------- ikonlar ---------------- */
  const ICONS = {
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/>',
    heart: '<path d="M12 19.5s-7-4.3-7-9.6A3.9 3.9 0 0 1 12 7.6a3.9 3.9 0 0 1 7 2.3c0 5.3-7 9.6-7 9.6z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    trash: '<path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l.8 12.5h9.4L17.5 7M9.5 7V4.5h5V7"/>',
    edit: '<path d="M4.5 19.5h4l10-10-4-4-10 10v4zM13 7l4 4"/>',
    lock: '<rect x="5.5" y="10.5" width="13" height="9" rx="1"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    globe: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.4 2.4 2.4 13.6 0 16M12 4c-2.4 2.4-2.4 13.6 0 16"/>',
    arrowR: '<path d="M5 12h13M13 6.5l5.5 5.5-5.5 5.5"/>',
    arrowUp: '<path d="M12 18.5v-13M6.5 11L12 5.5l5.5 5.5"/>',
    arrowDown: '<path d="M12 5.5v13M6.5 13l5.5 5.5 5.5-5.5"/>',
    grip: '<path d="M9 6.5h.01M15 6.5h.01M9 12h.01M15 12h.01M9 17.5h.01M15 17.5h.01" stroke-width="2.6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h10"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
    eyeOff: '<path d="M3.5 3.5l17 17M10.4 5.7A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3 3.8M6.6 6.7A16 16 0 0 0 2.5 12S6 18.5 12 18.5a8.7 8.7 0 0 0 4.1-1"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    logout: '<path d="M14.5 4.5h4v15h-4M10 8l-4 4 4 4M6 12h10.5"/>',
    chevron: '<path d="M6.5 9.5l5.5 5.5 5.5-5.5"/>',
    disc: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.4"/>',
    list: '<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
    user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c.6-3.6 3.7-5.5 7.5-5.5s6.9 1.9 7.5 5.5"/>',
    users: '<circle cx="9" cy="9" r="3.3"/><path d="M3 19.5c.5-3 2.9-4.7 6-4.7s5.5 1.7 6 4.7M15.5 5.9a3.3 3.3 0 0 1 0 6.3M17.5 14.9c2 .5 3.2 2 3.5 4.6"/>',
    chart: '<path d="M4.5 19.5h15M7.5 16v-5M12 16V6.5M16.5 16v-8"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4L18 18M6 18l1.6-1.6M16.4 7.6L18 6"/>',
    headphones: '<path d="M4.5 15v-3a7.5 7.5 0 0 1 15 0v3"/><rect x="3.5" y="14" width="4" height="6" rx="1"/><rect x="16.5" y="14" width="4" height="6" rx="1"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
    shield: '<path d="M12 3.5l7.5 3v5.5c0 4.6-3.2 7.6-7.5 8.5-4.3-.9-7.5-3.9-7.5-8.5V6.5z"/>',
    db: '<ellipse cx="12" cy="6" rx="7" ry="2.8"/><path d="M5 6v12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6M5 12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8"/>',
    code: '<path d="M9 7.5L4.5 12 9 16.5M15 7.5l4.5 4.5-4.5 4.5"/>',
    refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4"/>',
  };
  ui.icon = (name, size) =>
    `<svg class="ic" width="${size || 16}" height="${size || 16}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;
  const icon = ui.icon;

  ui.LOGO =
    '<svg class="logo" width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><circle cx="11" cy="14" r="9.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="11" cy="14" r="2.6" fill="currentColor"/><path d="M23 2.5v7.5l-7.5 5.5" fill="none" style="stroke:var(--rose)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /* ---------------- puan göstergesi (VU metre) ---------------- */
  ui.meter = (value, size) => {
    const v = value == null ? 0 : Number(value);
    let bars = '';
    for (let i = 1; i <= 10; i++) {
      const fill = Math.max(0, Math.min(1, v - (i - 1)));
      const cls = fill >= 1 ? 'on' : fill > 0 ? 'part' : '';
      bars += `<i class="${cls}" style="height:${28 + i * 7.2}%${cls === 'part' ? ';--f:' + Math.round(fill * 100) + '%' : ''}"></i>`;
    }
    const label = value == null ? 'No rating' : score(value) + ' out of 10';
    return `<span class="meter${size ? ' meter--' + size : ''}" role="img" aria-label="${label}">${bars}</span>`;
  };

  ui.meterInput = (value) => {
    let s = '';
    for (let i = 1; i <= 10; i++)
      s += `<button type="button" role="radio" aria-checked="${value === i}" aria-label="${i} out of 10" data-v="${i}" class="${value && i <= value ? 'on' : ''}" style="--i:${i}"><span>${i}</span></button>`;
    return `<div class="meter-in" role="radiogroup" aria-label="Rating, 1–10">${s}</div>`;
  };
  ui.bindMeterInput = (el, onPick) => {
    if (!el) return;
    const btns = Array.from(el.querySelectorAll('button'));
    const paint = (v, cls) => btns.forEach((b, i) => b.classList.toggle(cls, i < v));
    el.addEventListener('mouseover', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      el.classList.add('is-hover');
      paint(+b.dataset.v, 'pre');
    });
    el.addEventListener('mouseleave', () => {
      el.classList.remove('is-hover');
      paint(0, 'pre');
    });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const v = +b.dataset.v;
      paint(v, 'on');
      btns.forEach((x) => x.setAttribute('aria-checked', String(+x.dataset.v === v)));
      onPick(v);
    });
  };

  /* ---------------- kapak, avatar, kartlar ---------------- */
  // Tip rozetleri: köşede küçük kare içinde simge — albüm = plak, EP = kaset, single = rozet yok
  const mark = (label, svg) =>
    `<span class="cover__type" role="img" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${svg}</svg></span>`;
  const TYPE_MARK = {
    ALBUM: mark('Album',
      '<circle cx="12" cy="12" r="9.5" fill="currentColor"/>' +
      '<circle cx="12" cy="12" r="6" fill="none" style="stroke:var(--text)" stroke-opacity=".4" stroke-width="1.1"/>' +
      '<circle cx="12" cy="12" r="2.3" style="fill:var(--text)"/>'),
    EP: mark('EP',
      '<rect x="2" y="5" width="20" height="14" rx="1.8" fill="currentColor"/>' +
      '<circle cx="8.3" cy="10.6" r="2.4" style="fill:var(--text)"/>' +
      '<circle cx="15.7" cy="10.6" r="2.4" style="fill:var(--text)"/>' +
      '<path d="M7 19l1.6-3.2h6.8L17 19z" style="fill:var(--text)" fill-opacity=".45"/>'),
  };

  // o.track = true → kapak bir şarkıyı temsil ediyor; tip rozeti gösterilmez
  // Üretilen kapak her zaman çizilir; cover_url varsa görsel üstüne biner ve yüklenemezse kaldırılır
  // (ör. veri setindeki covers.tonearm.test adresleri hiçbir zaman çözülmez).
  ui.cover = (r, cls, o) =>
    `<div class="cover${cls ? ' ' + cls : ''}">${TA.coverArt(r ? r.release_id : 0, r ? r.title : '')}${
      r && r.cover_url ? `<img src="${esc(r.cover_url)}" alt="" loading="lazy" onerror="this.remove()">` : ''
    }${r && TYPE_MARK[r.release_type] && !(o && o.track) ? TYPE_MARK[r.release_type] : ''}</div>`;

  // Avatar renk çiftleri: js/palette.js → avatars
  ui.avatar = (u, size, cls) => {
    if (!u) return '';
    const name = (u.display_name || u.username || '?').trim();
    const parts = name.split(/\s+/);
    const ini = (parts[0][0] + (parts[1] ? parts[1][0] : parts[0][1] || '')).toLocaleUpperCase('en');
    const AV = TA.palette.avatars;
    const [bg, fg] = AV[(u.user_id || 0) % AV.length];
    return `<span class="avatar${cls ? ' ' + cls : ''}" style="--s:${size || 32}px;--av-bg:${bg};--av-fg:${fg}" aria-hidden="true">${esc(ini)}</span>`;
  };
  ui.uname = (u) =>
    u ? `<a class="uname" href="#/u/${esc(u.username)}">${esc(u.display_name || u.username)}</a>` : '<span class="faint">deleted user</span>';
  ui.userLink = (u) =>
    u ? `<a class="ulink" href="#/u/${esc(u.username)}">${ui.avatar(u, 22)}<span>@${esc(u.username)}</span></a>` : '';
  ui.roleBadge = (role) => (role && role !== 'user' ? `<span class="pill pill--${role}">${roleLabel(role)}</span>` : '');

  ui.releaseCard = (r, o) => {
    o = o || {};
    return `<a class="rcard" href="#/release/${r.release_id}">
      <div class="rcard__art">${ui.cover(r)}${o.badge != null && o.badge !== '' ? `<span class="rcard__badge">${o.badge}</span>` : ''}</div>
      <div class="rcard__title">${esc(r.title)}</div>
      <div class="rcard__artist">${esc(artistLine(r.artists))}</div>
      <div class="rcard__foot"><span>${typeLabel(r.release_type)} · ${year(r.release_date)}</span>${
        r.avg_score != null ? `<span class="rcard__score">${score(r.avg_score)}</span>` : ''
      }</div>
    </a>`;
  };

  ui.rankRow = (r, i, right, sub, o) =>
    `<a class="rrow" href="#/release/${r.release_id}">
      <span class="rrow__n">${TA.u.two(i + 1)}</span>
      ${ui.cover(r, 'cover--xs', o)}
      <span class="rrow__main"><b>${esc(r.title)}</b><span>${esc(sub || artistLine(r.artists))}</span></span>
      <span class="rrow__right">${right || ''}</span>
    </a>`;

  ui.listCard = (l) =>
    `<a class="lcard" href="#/list/${l.list_id}">
      <div class="lcard__stack">${
        (l.covers || []).slice(0, 5).map((c, i) => `<div class="lcard__c" style="--i:${i}">${ui.cover(c)}</div>`).join('') ||
        '<div class="lcard__none mono">Empty list</div>'
      }</div>
      <div class="lcard__body">
        <div class="lcard__title">${esc(l.title)}</div>
        <div class="lcard__meta mono">${TA.u.pl(l.item_count, 'release')} · ${l.is_public ? 'Public' : icon('lock', 12) + ' Private'}${l.owner ? ' · @' + esc(l.owner.username) : ''}</div>
      </div>
    </a>`;

  ui.userRow = (u) =>
    `<div class="urow">
      <a href="#/u/${esc(u.username)}">${ui.avatar(u, 44)}</a>
      <div class="urow__main">
        <a class="urow__name" href="#/u/${esc(u.username)}">${esc(u.display_name || u.username)}</a>
        <span class="urow__sub mono">@${esc(u.username)}${u.country ? ' · ' + esc(u.country) : ''}${u.follows_me ? ' · <span class="pill">follows you</span>' : ''}</span>
        ${u.bio ? `<p class="urow__bio">${esc(u.bio)}</p>` : ''}
      </div>
      <div class="urow__stats mono"><span><b>${num(u.followers_count)}</b> ${u.followers_count === 1 ? 'follower' : 'followers'}</span><span><b>${num(u.ratings_count)}</b> ${u.ratings_count === 1 ? 'rating' : 'ratings'}</span></div>
      ${ui.followBtn(u)}
    </div>`;

  ui.followBtn = (u) => {
    const me = TA.state.user;
    if (me && me.user_id === u.user_id) return '<span class="urow__self mono">you</span>';
    const on = !!u.is_following;
    return `<button class="btn btn--sm ${on ? 'btn--ghost' : 'btn--teal'}" data-follow="${esc(u.username)}" data-on="${on ? 1 : 0}">${on ? 'Following' : 'Follow'}</button>`;
  };
  ui.bindFollow = (root, after) =>
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-follow]');
      if (!b) return;
      if (!TA.state.user) return TA.needAuth();
      const on = b.dataset.on === '1';
      b.disabled = true;
      try {
        if (on) await TA.api.users.unfollow(b.dataset.follow);
        else await TA.api.users.follow(b.dataset.follow);
        b.dataset.on = on ? '0' : '1';
        b.textContent = on ? 'Follow' : 'Following';
        b.classList.toggle('btn--ghost', !on);
        b.classList.toggle('btn--teal', on);
        ui.toast(on ? 'Unfollowed' : 'Following');
        if (after) after();
      } catch (err) {
        ui.error(err);
      } finally {
        b.disabled = false;
      }
    });

  /* ---------------- yorum kartı ---------------- */
  ui.review = (rv, o) => {
    o = o || {};
    const me = TA.state.user;
    const own = me && rv.user && me.user_id === rv.user.user_id;
    const isMod = me && TA.RANK[me.role] >= 2;
    const rel = rv.release;
    return `<article class="review${rv.is_removed ? ' is-removed' : ''}${o.compact ? ' review--compact' : ''}" data-review="${rv.review_id}">
      ${o.showRelease && rel ? `<a class="review__rel" href="#/release/${rel.release_id}">${ui.cover(rel, 'cover--xs')}<span><b>${esc(rel.title)}</b><span>${esc(artistLine(rel.artists))} · ${year(rel.release_date)}</span></span></a>` : ''}
      <header class="review__head">
        ${ui.avatar(rv.user, 34)}
        <div class="review__who">${ui.uname(rv.user)}<span class="mono faint">@${esc(rv.user ? rv.user.username : '—')} · ${ago(rv.created_at)}</span></div>
        ${rv.score != null ? `<div class="review__score">${ui.meter(rv.score, 'sm')}<b>${rv.score}</b></div>` : ''}
      </header>
      ${rv.is_removed ? `<div class="review__flag mono">${icon('eyeOff', 13)} Hidden${rv.removed_by ? ' · @' + esc(rv.removed_by.username) : ''}</div>` : ''}
      <p class="review__body">${esc(rv.body)}</p>
      <footer class="review__foot">
        <button class="like${rv.liked_by_me ? ' is-on' : ''}" data-rv-act="like" ${own || rv.is_removed ? 'disabled' : ''} aria-label="Like">${icon('heart', 15)}<span>${num(rv.like_count)}</span></button>
        ${own ? `<button class="link-btn" data-rv-act="edit">${icon('edit', 14)} Edit</button><button class="link-btn" data-rv-act="delete">${icon('trash', 14)} Delete</button>` : ''}
        ${isMod ? (rv.is_removed
          ? `<button class="link-btn link-btn--mod" data-rv-act="restore">${icon('eye', 14)} Restore</button>`
          : `<button class="link-btn link-btn--mod" data-rv-act="hide">${icon('eyeOff', 14)} Hide</button>`) : ''}
      </footer>
    </article>`;
  };

  ui.bindReviews = (root, o) => {
    o = o || {};
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-rv-act]');
      if (!b) return;
      const card = b.closest('[data-review]');
      const id = +card.dataset.review;
      const act = b.dataset.rvAct;
      const api = TA.api;
      try {
        if (act === 'like') {
          if (!TA.state.user) return TA.needAuth();
          const res = b.classList.contains('is-on') ? await api.reviews.unlike(id) : await api.reviews.like(id);
          b.classList.toggle('is-on', res.liked_by_me);
          b.querySelector('span').textContent = num(res.like_count);
        } else if (act === 'edit') {
          const bodyEl = card.querySelector('.review__body');
          if (card.querySelector('.review__edit')) return;
          const old = bodyEl.textContent;
          bodyEl.hidden = true;
          bodyEl.insertAdjacentHTML('afterend', `<div class="review__edit"><textarea class="textarea">${esc(old)}</textarea><div class="btn-row"><button class="btn btn--primary btn--sm" data-save>Save</button><button class="btn btn--ghost btn--sm" data-cancel>Cancel</button></div></div>`);
          const box = card.querySelector('.review__edit');
          box.querySelector('textarea').focus();
          box.querySelector('[data-cancel]').onclick = () => { box.remove(); bodyEl.hidden = false; };
          box.querySelector('[data-save]').onclick = async () => {
            try {
              const res = await api.reviews.update(id, box.querySelector('textarea').value);
              bodyEl.textContent = res.body;
              box.remove();
              bodyEl.hidden = false;
              ui.toast('Review updated');
            } catch (err) { ui.error(err); }
          };
        } else if (act === 'delete') {
          if (!(await ui.confirm('Delete review', 'This review and its likes will be permanently deleted (ON DELETE CASCADE).', { danger: true, ok: 'Delete' }))) return;
          await api.reviews.remove(id);
          ui.toast('Review deleted');
          if (o.onChange) o.onChange(); else card.remove();
        } else if (act === 'hide') {
          await api.admin.removeReview(id);
          ui.toast('Review hidden');
          if (o.onChange) o.onChange(); else TA.refresh();
        } else if (act === 'restore') {
          await api.admin.restoreReview(id);
          ui.toast('Review restored');
          if (o.onChange) o.onChange(); else TA.refresh();
        }
      } catch (err) {
        ui.error(err);
      }
    });
  };

  /* ---------------- yerleşim parçaları ---------------- */
  ui.pageHead = (o) =>
    `<header class="wrap phead">
      ${o.eyebrow ? `<p class="eyebrow mono"><span class="sq"></span>${o.eyebrow}</p>` : ''}
      <div class="phead__row"><h1 class="display phead__title${o.small ? ' phead__title--sm' : ''}">${o.title}</h1>${o.right ? `<div class="phead__right">${o.right}</div>` : ''}</div>
      ${o.sub ? `<p class="phead__sub">${o.sub}</p>` : ''}
    </header>`;

  ui.shead = (n, title, href, linkLabel, extra) =>
    `<div class="shead">${n ? `<span class="shead__n mono">${n}</span>` : ''}<h2 class="shead__t">${esc(title)}</h2>${extra || ''}${
      href ? `<a class="shead__link mono" href="${href}">${esc(linkLabel || 'All')} ${icon('arrowR', 14)}</a>` : ''
    }</div>`;

  ui.empty = (title, text, action) =>
    `<div class="empty"><div class="empty__t">${esc(title)}</div>${text ? `<p class="empty__p">${esc(text)}</p>` : ''}${action ? `<div class="empty__a">${action}</div>` : ''}</div>`;

  ui.loading = () =>
    `<div class="loading" role="status" aria-label="Loading"><div class="eq"><i></i><i></i><i></i><i></i><i></i></div><span class="mono faint">Loading</span></div>`;

  ui.tabs = (items, active) =>
    `<nav class="tabs">${items
      .map((t) => `<a class="tab${t.key === active ? ' is-on' : ''}" href="${t.href}">${esc(t.label)}${t.count != null ? `<span class="count">${num(t.count)}</span>` : ''}</a>`)
      .join('')}</nav>`;

  ui.chips = (items, active) =>
    `<div class="chips">${items.map((t) => `<a class="chip${String(t.key) === String(active) ? ' is-on' : ''}" href="${t.href}">${esc(t.label)}</a>`).join('')}</div>`;

  ui.sql = (text) => {
    const KW = /\b(SELECT|FROM|JOIN|LEFT|ON|WHERE|GROUP BY|HAVING|ORDER BY|LIMIT|AS|AND|OR|IN|NOT|NULL|IS|COUNT|AVG|SUM|ROUND|RANK|OVER|PARTITION BY|WITH|DESC|ASC|DISTINCT|INTERVAL|CAST|INTEGER|VARCHAR|BEGIN|COMMIT|ROLLBACK|INSERT INTO|VALUES|UPDATE|SET|DELETE|date_trunc|to_char|string_agg|now)\b/g;
    let qi = 0; // ODBC parametre işaretleri (?) sırayla numaralanır; numara yalnızca görsel (::after), kopyalanan metin değişmez
    return `<pre class="sql"><code>${esc(text)
      .split('\n')
      .map((line) => {
        const ci = line.indexOf('--');
        const code = ci >= 0 ? line.slice(0, ci) : line;
        const cm = ci >= 0 ? `<span class="c">${line.slice(ci)}</span>` : '';
        return code.replace(KW, '<span class="k">$1</span>').replace(/\?/g, () => `<span class="p" data-i="${++qi}">?</span>`) + cm;
      })
      .join('\n')}</code></pre>`;
  };

  ui.table = (columns, rows) => {
    if (!rows.length) return ui.empty('No results', 'Change the parameters and run it again.');
    const cell = (c, v) => {
      if (v == null) return '<span class="faint">NULL</span>';
      if (c.type === 'score') return `<span class="cell-score">${score(v)}</span>`;
      if (c.type === 'num') return num(v);
      return esc(v);
    };
    return `<div class="table-wrap"><table class="table"><thead><tr>${columns
      .map((c) => `<th class="${c.type !== 'text' ? 'num' : ''}">${esc(c.label)}</th>`)
      .join('')}</tr></thead><tbody>${rows
      .map((r) => `<tr>${columns.map((c) => `<td class="${c.type !== 'text' ? 'num' : ''}">${cell(c, r[c.key])}</td>`).join('')}</tr>`)
      .join('')}</tbody></table></div><p class="table-foot mono">${TA.u.pl(rows.length, 'row')}</p>`;
  };

  /* ---------------- modal / onay / toast ---------------- */
  ui.modal = (o) => {
    const root = document.getElementById('modal-root');
    const el = document.createElement('div');
    el.className = 'modal';
    el.innerHTML = `<div class="modal__scrim" data-close></div>
      <div class="modal__panel${o.size ? ' modal__panel--' + o.size : ''}" role="dialog" aria-modal="true" aria-label="${esc(o.title)}">
        <header class="modal__head"><h2 class="modal__title">${esc(o.title)}</h2><button class="icon-btn" data-close aria-label="Close">${icon('x', 18)}</button></header>
        <div class="modal__body">${o.body}</div>
      </div>`;
    root.appendChild(el);
    const prev = document.activeElement;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    function close() {
      document.removeEventListener('keydown', onKey);
      el.classList.remove('is-open');
      setTimeout(() => el.remove(), 180);
      if (prev && prev.focus) prev.focus();
      if (o.onClose) o.onClose();
    }
    document.addEventListener('keydown', onKey);
    el.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
    requestAnimationFrame(() => el.classList.add('is-open'));
    const panel = el.querySelector('.modal__panel');
    if (o.onMount) o.onMount(panel, close);
    const first = panel.querySelector('.modal__body input:not([type=hidden]), .modal__body textarea, .modal__body select');
    if (first) setTimeout(() => first.focus(), 30);
    return close;
  };

  ui.confirm = (title, text, o) =>
    new Promise((resolve) => {
      o = o || {};
      let done = false;
      ui.modal({
        title,
        size: 'sm',
        body: `<p class="modal__text">${esc(text)}</p><div class="modal__foot"><button class="btn btn--ghost" data-close>Cancel</button><button class="btn ${o.danger ? 'btn--danger' : 'btn--primary'}" data-ok>${esc(o.ok || 'Confirm')}</button></div>`,
        onMount(panel, close) {
          panel.querySelector('[data-ok]').onclick = () => { done = true; resolve(true); close(); };
        },
        onClose() { if (!done) resolve(false); },
      });
    });

  ui.toast = (msg, type) => {
    const root = document.getElementById('toast-root');
    const el = document.createElement('div');
    el.className = 'toast' + (type === 'err' ? ' toast--err' : '');
    el.setAttribute('role', type === 'err' ? 'alert' : 'status');
    el.innerHTML = `<span class="toast__mark"></span><span>${esc(msg)}</span>`;
    root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('is-in'));
    setTimeout(() => { el.classList.remove('is-in'); setTimeout(() => el.remove(), 250); }, type === 'err' ? 5200 : 2800);
  };
  ui.error = (err) => {
    if (err && err.status === 401) return TA.needAuth();
    ui.toast((err && err.message) || 'Something went wrong.', 'err');
    if (err && !err.status) console.error(err);
  };

  /* ---------------- otomatik tamamlama ---------------- */
  ui.autocomplete = (input, o) => {
    const wrap = input.closest('.ac');
    const list = wrap.querySelector('.ac__list');
    let items = [], active = -1;
    const close = () => { list.hidden = true; active = -1; };
    const draw = () => {
      list.innerHTML = items.length
        ? items.map((it, i) => `<button type="button" class="ac__item${i === active ? ' is-active' : ''}" data-i="${i}">${o.render(it)}</button>`).join('')
        : '<div class="ac__empty mono">No results</div>';
      list.hidden = false;
    };
    const run = TA.u.debounce(async () => {
      const q = input.value.trim();
      if (q.length < (o.min || 1)) return close();
      try { items = await o.search(q); active = -1; draw(); } catch (e) { close(); }
    }, 180);
    input.addEventListener('input', run);
    input.addEventListener('keydown', (e) => {
      if (list.hidden) return;
      if (e.key === 'ArrowDown') { active = Math.min(items.length - 1, active + 1); draw(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { active = Math.max(0, active - 1); draw(); e.preventDefault(); }
      else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(active); }
      else if (e.key === 'Escape') close();
    });
    list.addEventListener('mousedown', (e) => {
      const b = e.target.closest('[data-i]');
      if (b) { e.preventDefault(); pick(+b.dataset.i); }
    });
    input.addEventListener('blur', () => setTimeout(close, 120));
    function pick(i) {
      const it = items[i];
      close();
      o.onPick(it);
    }
  };
})(window.TA);
