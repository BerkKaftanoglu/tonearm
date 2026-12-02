"""Oturumdaki kullanıcı: akış, istatistik, benzer kullanıcılar, profil, Transaction #3 (hesap silme)."""
from __future__ import annotations

import datetime as dt
import re

import pyodbc
from flask import Blueprint, g

from db import ANY, ids_param
from errors import ApiError, from_db_error
from routes import arg, arg_int, body
from routes.auth import EMAIL_RE, me_row, me_user
from security import need
from shapes import (LISTEN_SELECT, fetch_reviews, listens_out, pub_user, release_summaries, tracks_out,
                    user_cards)

bp = Blueprint('me', __name__, url_prefix='/api/me')

FOLLOWED = '(SELECT followed_id FROM follows WHERE follower_id = ?)'


# ---------------------------------------------------------------- akış
@bp.get('/feed')
def feed():
    u = need()
    db, uid = g.db, u['user_id']
    typ = arg('type', 'all')
    lim = arg_int('limit', 100, 1, 300)
    cap = (lambda n: n) if typ == 'all' else (lambda n: lim)
    items = []
    if typ in ('all', 'rating'):
        for r in db.all(f'''SELECT user_id, release_id, score, rated_at AS at FROM ratings
                             WHERE user_id IN {FOLLOWED} ORDER BY rated_at DESC LIMIT ?''', uid, cap(40)):
            items.append(('rating', r))
    if typ in ('all', 'review'):
        for r in db.all(f'''SELECT review_id, user_id, release_id, created_at AS at FROM reviews
                             WHERE NOT is_removed AND user_id IN {FOLLOWED}
                             ORDER BY created_at DESC LIMIT ?''', uid, cap(25)):
            items.append(('review', r))
    if typ in ('all', 'listen'):
        for r in db.all(f'''{LISTEN_SELECT} WHERE l.user_id IN {FOLLOWED}
                             ORDER BY l.played_at DESC LIMIT ?''', uid, cap(80)):
            r['at'] = r['played_at']
            items.append(('listen', r))
    items.sort(key=lambda it: it[1]['at'], reverse=True)
    items = items[:lim]

    users = {r['user_id']: pub_user(r) for r in db.all(
        f'SELECT user_id, username, display_name, country, role FROM users WHERE user_id {ANY}',
        ids_param({it[1]['user_id'] for it in items} or {0}))}
    rels = release_summaries(db, {it[1]['release_id'] for it in items if it[0] != 'listen'})
    rv_ids = [it[1]['review_id'] for it in items if it[0] == 'review']
    reviews = {r['review_id']: r for r in fetch_reviews(db, uid, f'rv.review_id {ANY}', [ids_param(rv_ids or [0])])}
    listens = {lo['log_id']: lo for lo in listens_out(db, [it[1] for it in items if it[0] == 'listen'])}
    out = []
    for typ_, r in items:
        base = {'type': typ_, 'at': r['at'], 'user': users.get(r['user_id'])}
        if typ_ == 'rating':
            out.append(dict(base, release=rels.get(r['release_id']), score=r['score']))
        elif typ_ == 'review':
            out.append(dict(base, release=rels.get(r['release_id']), review=reviews.get(r['review_id'])))
        else:
            lo = listens[r['log_id']]
            out.append(dict(base, track=lo['track'], release=lo['release'], artists=lo['artists']))
    following = db.val('SELECT count(*)::int FROM follows WHERE follower_id = ?', uid)
    return {'following_count': following, 'items': out}


@bp.get('/feed/top-tracks')
def feed_top_tracks():
    u = need()
    rows = top_tracks_of_followed(u['user_id'], arg_int('days', 7, 1, 365), arg_int('limit', 10, 1, 50))
    meta = {r['track_id']: r for r in rows}
    return [dict(t, plays=meta[t['track_id']]['plays'], listeners=meta[t['track_id']]['listeners'])
            for t in tracks_out(g.db, [r['track_id'] for r in rows])]


def top_tracks_of_followed(uid: int, days: int, lim: int):
    return g.db.all(f'''SELECT l.track_id, count(*)::int AS plays, count(DISTINCT l.user_id)::int AS listeners
                          FROM listening_log l
                         WHERE l.user_id IN {FOLLOWED}
                           AND l.played_at >= now() - CAST(? AS INTEGER) * INTERVAL '1 day'
                         GROUP BY l.track_id
                         ORDER BY plays DESC, listeners DESC, l.track_id LIMIT ?''', uid, days, lim)


# ---------------------------------------------------------------- istatistik
def _month_keys(start: str, end: str) -> list[str]:
    y, m = map(int, start.split('-'))
    ey, em = map(int, end.split('-'))
    out = []
    while (y, m) <= (ey, em):
        out.append(f'{y}-{m:02d}')
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


@bp.get('/stats')
def stats():
    u = need()
    db, uid = g.db, u['user_id']
    rng = arg('range', '12m')
    now = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
    if rng == '12m':
        y, m = now.year, now.month - 11
        while m <= 0:
            y, m = y - 1, m + 12
        since = dt.datetime(y, m, 1)
    elif rng == '30d':
        since = now - dt.timedelta(days=30)
    else:
        since = dt.datetime(1970, 1, 1)
    cond = 'l.user_id = ? AND l.played_at >= ?'
    by_month = {r['month']: r['plays'] for r in db.all(
        f'''SELECT to_char(date_trunc('month', l.played_at), 'YYYY-MM') AS month, count(*)::int AS plays
              FROM listening_log l WHERE {cond} GROUP BY 1 ORDER BY 1''', uid, since)}
    start = since.strftime('%Y-%m') if rng == '12m' else (min(by_month) if by_month else now.strftime('%Y-%m'))
    monthly, cum = [], 0
    for k in _month_keys(start, now.strftime('%Y-%m')):
        cum += by_month.get(k, 0)
        monthly.append({'month': k, 'plays': by_month.get(k, 0), 'cumulative': cum})
    tot = db.one(f'''SELECT count(*)::int AS plays, coalesce(sum(t.duration_sec), 0)::bigint AS seconds,
                            count(DISTINCT t.release_id)::int AS releases
                       FROM listening_log l JOIN tracks t ON t.track_id = l.track_id WHERE {cond}''', uid, since)
    artists = db.all(f'''SELECT a.artist_id, a.name, count(*)::int AS plays
                           FROM listening_log l
                           JOIN track_artists ta ON ta.track_id = l.track_id AND ta.role = 'main'
                           JOIN artists a        ON a.artist_id = ta.artist_id
                          WHERE {cond} GROUP BY a.artist_id, a.name ORDER BY plays DESC, a.artist_id''', uid, since)
    genres = db.all(f'''SELECT gr.genre_id, gr.name, count(*)::int AS plays
                          FROM listening_log l
                          JOIN tracks t          ON t.track_id = l.track_id
                          JOIN release_genres rg ON rg.release_id = t.release_id
                          JOIN genres gr         ON gr.genre_id = rg.genre_id
                         WHERE {cond} GROUP BY gr.genre_id, gr.name ORDER BY plays DESC, gr.genre_id LIMIT 8''',
                    uid, since)
    top = db.all(f'''SELECT l.track_id, count(*)::int AS plays FROM listening_log l WHERE {cond}
                      GROUP BY l.track_id ORDER BY plays DESC, l.track_id LIMIT 10''', uid, since)
    plays = {r['track_id']: r['plays'] for r in top}
    dist = {r['score']: r['n'] for r in db.all(
        'SELECT score, count(*)::int AS n FROM ratings WHERE user_id = ? GROUP BY score', uid)}
    s = db.one('SELECT ratings_count, avg_score, reviews_count FROM v_user_stats WHERE user_id = ?', uid)
    return {
        'range': rng,
        'totals': {'plays': tot['plays'], 'seconds': tot['seconds'], 'artists': len(artists),
                   'releases': tot['releases'], 'ratings': s['ratings_count'], 'avg_score': s['avg_score'],
                   'reviews': s['reviews_count']},
        'monthly': monthly,
        'top_artists': artists[:10],
        'top_genres': genres,
        'top_tracks': [dict(t, plays=plays[t['track_id']]) for t in tracks_out(db, [r['track_id'] for r in top])],
        'rating_distribution': [{'score': i, 'count': dist.get(i, 0)} for i in range(1, 11)],
    }


# ---------------------------------------------------------------- benzer kullanıcılar (ratings self-join)
@bp.get('/similar')
def similar():
    u = need()
    db, uid = g.db, u['user_id']
    mn = arg_int('min_score', 8, 1, 10)
    mine = db.val('SELECT count(*)::int FROM ratings WHERE user_id = ? AND score >= ?', uid, mn)
    rows = db.all('''
        WITH common AS (
            SELECT b.user_id, count(*)::int AS common_count,
                   string_agg(b.release_id::text, ',' ORDER BY b.release_id) AS rels
              FROM ratings a
              JOIN ratings b ON b.release_id = a.release_id AND b.user_id <> a.user_id
             WHERE a.user_id = ? AND a.score >= ? AND b.score >= ?
             GROUP BY b.user_id),
        theirs AS (
            SELECT r.user_id, count(*)::int AS high FROM ratings r
             WHERE r.score >= ? AND r.user_id IN (SELECT user_id FROM common)
             GROUP BY r.user_id)
        SELECT c.user_id, c.common_count, c.rels,
               round(c.common_count::numeric / nullif(? + t.high - c.common_count, 0), 2) AS similarity
          FROM common c
          JOIN theirs t ON t.user_id = c.user_id
          JOIN users u  ON u.user_id = c.user_id AND u.is_active
         ORDER BY c.common_count DESC, similarity DESC, c.user_id
         LIMIT ?''', uid, mn, mn, mn, mine, arg_int('limit', 20, 1, 100))
    cards = {c['user_id']: c for c in user_cards(db, uid, f'u.user_id {ANY}', [ids_param([r['user_id'] for r in rows] or [0])])}
    common = {r['user_id']: [int(x) for x in r['rels'].split(',')][:6] for r in rows}
    rels = release_summaries(db, {rid for v in common.values() for rid in v})
    items = [{'user': cards[r['user_id']], 'common_count': r['common_count'], 'similarity': r['similarity'] or 0,
              'common': [rels[i] for i in common[r['user_id']] if i in rels]} for r in rows]
    return {'min_score': mn, 'my_high_count': mine, 'items': items}


# ---------------------------------------------------------------- profil
@bp.put('')
def update_me():
    u = need()
    b = body()
    sets, params = [], []
    if 'email' in b:
        email = str(b.get('email') or '').strip().lower()
        if not EMAIL_RE.match(email):
            raise ApiError(400, 'Enter a valid email address.')
        sets.append('email = ?')
        params.append(email)
    if 'display_name' in b:
        sets.append('display_name = ?')
        params.append(str(b.get('display_name') or '').strip()[:60] or None)
    if 'bio' in b:
        sets.append('bio = ?')
        params.append(str(b.get('bio') or '').strip() or None)
    if 'country' in b:
        c = str(b.get('country') or '').strip().upper()
        if c and not re.fullmatch(r'[A-Z]{2}', c):
            raise ApiError(400, 'Country code must be 2 letters (CHAR(2), e.g. TR).')
        sets.append('country = ?')
        params.append(c or None)
    if sets:
        try:   # RLS: yalnızca kendi satırı; GRANT: role/is_active dışındaki sütunlar
            g.db.run(f'UPDATE users SET {", ".join(sets)} WHERE user_id = ?', *params, u['user_id'])
        except pyodbc.Error as e:
            err = from_db_error(e)
            if err.status == 409:
                raise ApiError(409, 'That email is used by another account (UNIQUE).') from None
            raise err from None
    return me_user(me_row(g.db, u['user_id']))


@bp.post('/deactivate')
def deactivate():
    u = need()
    g.db.run('UPDATE users SET is_active = FALSE WHERE user_id = ?', u['user_id'])
    return {'ok': True}


@bp.delete('')
def delete_me():
    """Transaction #3 — hesap silme. Kullanıcıya bağlı kayıtlar ON DELETE CASCADE ile,
    eklediği yayınlardaki created_by ve gizlediği yorumlardaki removed_by ON DELETE SET NULL ile
    aynı transaction'da güncellenir. Bir adım hata verirse ROLLBACK."""
    u = need()
    if body().get('confirm') != u['username']:
        raise ApiError(400, 'Type your username exactly to confirm.')
    db, uid = g.db, u['user_id']
    db.commit()                                   # temiz BEGIN
    try:
        counts = db.one('''SELECT
              (SELECT count(*) FROM review_likes WHERE user_id = ?
                  OR review_id IN (SELECT review_id FROM reviews WHERE user_id = ?))::int         AS review_likes,
              (SELECT count(*) FROM reviews WHERE user_id = ?)::int                               AS reviews,
              (SELECT count(*) FROM ratings WHERE user_id = ?)::int                               AS ratings,
              (SELECT count(*) FROM list_items li JOIN user_lists l ON l.list_id = li.list_id
                WHERE l.user_id = ?)::int                                                         AS list_items,
              (SELECT count(*) FROM user_lists WHERE user_id = ?)::int                            AS user_lists,
              (SELECT count(*) FROM follows WHERE follower_id = ? OR followed_id = ?)::int        AS follows,
              (SELECT count(*) FROM listening_log WHERE user_id = ?)::int                         AS listening_log''',
                        uid, uid, uid, uid, uid, uid, uid, uid, uid)
        counts['users'] = db.run('DELETE FROM users WHERE user_id = ?', uid)   # CASCADE + SET NULL
        if counts['users'] != 1:
            raise ApiError(500, 'ROLLBACK — the account could not be deleted.')
        db.commit()                               # COMMIT
    except pyodbc.Error as e:
        db.rollback()                             # ROLLBACK
        err = from_db_error(e)
        raise ApiError(err.status, 'ROLLBACK — ' + err.message) from None
    except ApiError:
        db.rollback()
        raise
    return {'ok': True, 'deleted': counts}
