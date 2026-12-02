"""JSON çıktı şekilleri (API.md): ReleaseSummary, Track, Listen, Review, UserCard, List…

Hepsi kimlik listesiyle toplu çalışır (N+1 sorgu yok): önce sayfadaki id'ler bulunur,
sonra bu yardımcılar her şekil için 1–3 sorguyla ayrıntıları getirir.
"""
from __future__ import annotations

from db import ANY, ids_param


def pub_user(row: dict, p: str = '') -> dict | None:
    if row.get(p + 'user_id') is None:
        return None
    return {'user_id': row[p + 'user_id'], 'username': row[p + 'username'], 'display_name': row[p + 'display_name'],
            'country': row[p + 'country'], 'role': row[p + 'role']}


# ---------------------------------------------------------------- yayınlar
def release_summaries(db, ids) -> dict:
    ids = [int(i) for i in ids if i is not None]
    if not ids:
        return {}
    p = ids_param(set(ids))
    base = db.all(
        f'''SELECT r.release_id, r.title, r.release_type, r.release_date, r.label, r.cover_url,
                   s.avg_score, s.rating_count
              FROM v_release_stats s
              JOIN releases r ON r.release_id = s.release_id
             WHERE s.release_id {ANY}''', p)
    out = {b['release_id']: dict(b, artists=[], genres=[]) for b in base}
    for a in db.all(
            f'''SELECT ra.release_id, a.artist_id, a.name, ra.is_primary
                  FROM release_artists ra JOIN artists a ON a.artist_id = ra.artist_id
                 WHERE ra.release_id {ANY}
                 ORDER BY ra.release_id, ra.is_primary DESC, a.artist_id''', p):
        out[a['release_id']]['artists'].append({'artist_id': a['artist_id'], 'name': a['name'], 'is_primary': a['is_primary']})
    for gr in db.all(
            f'''SELECT rg.release_id, g.genre_id, g.name
                  FROM release_genres rg JOIN genres g ON g.genre_id = rg.genre_id
                 WHERE rg.release_id {ANY}
                 ORDER BY rg.release_id, g.genre_id''', p):
        out[gr['release_id']]['genres'].append({'genre_id': gr['genre_id'], 'name': gr['name']})
    return out


def summaries(db, ids) -> list:
    m = release_summaries(db, ids)
    return [m[int(i)] for i in ids if int(i) in m]


# ---------------------------------------------------------------- şarkılar
def track_artists(db, track_ids) -> dict:
    out = {int(t): [] for t in track_ids}
    if not out:
        return out
    for r in db.all(
            f'''SELECT ta.track_id, a.artist_id, a.name, ta.role
                  FROM track_artists ta JOIN artists a ON a.artist_id = ta.artist_id
                 WHERE ta.track_id {ANY}
                 ORDER BY ta.track_id, (ta.role = 'main') DESC, a.artist_id''', ids_param(out)):
        out[r['track_id']].append({'artist_id': r['artist_id'], 'name': r['name'], 'role': r['role']})
    return out


def _mini_release(r: dict) -> dict:
    return {'release_id': r['release_id'], 'title': r['r_title'], 'release_type': r['release_type'],
            'release_date': r['release_date'], 'cover_url': r['cover_url']}


def tracks_out(db, track_ids) -> list:
    """Track şekli: {track_id, title, track_no, duration_sec, release:{…}, artists:[…]} — girdi sırasıyla."""
    ids = [int(t) for t in track_ids]
    if not ids:
        return []
    rows = {r['track_id']: r for r in db.all(
        f'''SELECT t.track_id, t.title, t.track_no, t.duration_sec,
                   r.release_id, r.title AS r_title, r.release_type, r.release_date, r.cover_url
              FROM tracks t JOIN releases r ON r.release_id = t.release_id
             WHERE t.track_id {ANY}''', ids_param(set(ids)))}
    arts = track_artists(db, rows)
    return [{'track_id': t, 'title': rows[t]['title'], 'track_no': rows[t]['track_no'],
             'duration_sec': rows[t]['duration_sec'], 'release': _mini_release(rows[t]), 'artists': arts[t]}
            for t in ids if t in rows]


# Dinleme kaydı sorgusu: FROM listening_log l … WHERE {cond}
LISTEN_SELECT = '''SELECT l.log_id, l.played_at, l.user_id, t.track_id, t.title, t.track_no, t.duration_sec,
                          r.release_id, r.title AS r_title, r.release_type, r.release_date, r.cover_url
                     FROM listening_log l
                     JOIN tracks t   ON t.track_id = l.track_id
                     JOIN releases r ON r.release_id = t.release_id'''


def listens_out(db, rows) -> list:
    arts = track_artists(db, {r['track_id'] for r in rows})
    return [{'log_id': r['log_id'], 'played_at': r['played_at'],
             'track': {'track_id': r['track_id'], 'title': r['title'], 'track_no': r['track_no'],
                       'duration_sec': r['duration_sec']},
             'release': _mini_release(r), 'artists': arts[r['track_id']]} for r in rows]


# ---------------------------------------------------------------- yorumlar
REVIEW_SELECT = '''
    SELECT rv.review_id, rv.release_id, rv.body, rv.created_at, rv.is_removed,
           u.user_id  AS u_user_id,  u.username  AS u_username,  u.display_name  AS u_display_name,
           u.country  AS u_country,  u.role      AS u_role,
           rb.user_id AS rb_user_id, rb.username AS rb_username, rb.display_name AS rb_display_name,
           rb.country AS rb_country, rb.role     AS rb_role,
           rt.score, lc.like_count,
           EXISTS (SELECT 1 FROM review_likes l WHERE l.review_id = rv.review_id AND l.user_id = ?) AS liked_by_me
      FROM reviews rv
      JOIN users u                 ON u.user_id = rv.user_id
      LEFT JOIN users rb           ON rb.user_id = rv.removed_by
      LEFT JOIN ratings rt         ON rt.user_id = rv.user_id AND rt.release_id = rv.release_id
      JOIN v_review_like_counts lc ON lc.review_id = rv.review_id'''


def reviews_out(db, rows, with_release=False) -> list:
    rels = release_summaries(db, {r['release_id'] for r in rows}) if with_release else {}
    out = []
    for r in rows:
        o = {'review_id': r['review_id'], 'release_id': r['release_id'], 'body': r['body'],
             'created_at': r['created_at'], 'is_removed': r['is_removed'], 'removed_by': pub_user(r, 'rb_'),
             'user': pub_user(r, 'u_'), 'score': r['score'], 'like_count': r['like_count'],
             'liked_by_me': bool(r['liked_by_me'])}
        if with_release:
            o['release'] = rels.get(r['release_id'])
        out.append(o)
    return out


def fetch_reviews(db, viewer: int, where: str, params=(), order='rv.created_at DESC', limit=None, offset=0,
                  with_release=False) -> list:
    sql = f'{REVIEW_SELECT} WHERE {where} ORDER BY {order}'
    args = [viewer, *params]
    if limit is not None:
        sql += ' LIMIT ? OFFSET ?'
        args += [int(limit), int(offset)]
    return reviews_out(db, db.all(sql, *args), with_release)


# ---------------------------------------------------------------- kullanıcı kartları
USER_CARD_SELECT = '''
    SELECT u.user_id, u.username, u.display_name, u.country, u.role, u.bio, u.created_at, u.is_active,
           s.followers_count, s.following_count, s.ratings_count,
           EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = ? AND f.followed_id = u.user_id) AS is_following,
           EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = u.user_id AND f.followed_id = ?) AS follows_me
      FROM users u JOIN v_user_stats s ON s.user_id = u.user_id'''


def card(r: dict) -> dict:
    return {'user_id': r['user_id'], 'username': r['username'], 'display_name': r['display_name'],
            'country': r['country'], 'role': r['role'], 'bio': r['bio'], 'created_at': r['created_at'],
            'is_active': r['is_active'], 'followers_count': r['followers_count'],
            'following_count': r['following_count'], 'ratings_count': r['ratings_count'],
            'is_following': bool(r['is_following']), 'follows_me': bool(r['follows_me'])}


def user_cards(db, viewer: int, where: str, params=(), order='u.user_id', limit=None) -> list:
    sql = f'{USER_CARD_SELECT} WHERE {where} ORDER BY {order}'
    args = [viewer, viewer, *params]
    if limit is not None:
        sql += ' LIMIT ?'
        args.append(int(limit))
    return [card(r) for r in db.all(sql, *args)]


# ---------------------------------------------------------------- listeler
LIST_SELECT = '''
    SELECT l.list_id, l.user_id, l.title, l.description, l.is_public, l.created_at,
           u.user_id AS o_user_id, u.username AS o_username, u.display_name AS o_display_name,
           u.country AS o_country, u.role AS o_role,
           (SELECT count(*) FROM list_items li WHERE li.list_id = l.list_id)::int AS item_count
      FROM user_lists l JOIN users u ON u.user_id = l.user_id'''


def lists_out(db, rows) -> list:
    if not rows:
        return []
    covers = {}
    for c in db.all(
            f'''SELECT list_id, release_id FROM (
                    SELECT li.list_id, li.release_id,
                           row_number() OVER (PARTITION BY li.list_id ORDER BY li.position) AS rn
                      FROM list_items li WHERE li.list_id {ANY}) x
                 WHERE rn <= 5 ORDER BY list_id, rn''', ids_param({r['list_id'] for r in rows})):
        covers.setdefault(c['list_id'], []).append(c['release_id'])
    rels = release_summaries(db, {rid for v in covers.values() for rid in v})
    return [{'list_id': r['list_id'], 'user_id': r['user_id'], 'title': r['title'], 'description': r['description'],
             'is_public': r['is_public'], 'created_at': r['created_at'], 'owner': pub_user(r, 'o_'),
             'item_count': r['item_count'], 'covers': [rels[i] for i in covers.get(r['list_id'], []) if i in rels]}
            for r in rows]


# ---------------------------------------------------------------- sayfalama
def page_args(query, default=24):
    limit = min(int(query.get('limit') or default), 1000)
    page = max(int(query.get('page') or 1), 1)
    return limit, page, (page - 1) * limit
