"""Yönetici ve moderatör: genel bakış, katalog (Transaction #2), moderasyon, kullanıcılar, raporlar, EXPLAIN."""
from __future__ import annotations

import datetime as dt
import re

import pyodbc
from flask import Blueprint, g, request

from db import ANY, ids_param
from errors import ApiError, from_db_error
from reports import REPORTS
from routes import arg, body, like
from routes.auth import ME_COLS
from routes.lists import renumber
from security import need_role
from shapes import fetch_reviews, page_args

bp = Blueprint('admin', __name__, url_prefix='/api/admin')

TABLES = ['users', 'artists', 'genres', 'releases', 'release_artists', 'release_genres', 'tracks', 'track_artists',
          'ratings', 'reviews', 'review_likes', 'user_lists', 'list_items', 'follows', 'listening_log']
TX2 = ['releases', 'release_artists', 'release_genres', 'tracks', 'track_artists']


# ---------------------------------------------------------------- genel bakış
@bp.get('/overview')
def overview():
    need_role('admin')
    db = g.db
    counts = db.one('SELECT ' + ', '.join(f'(SELECT count(*) FROM {t})::int AS {t}' for t in TABLES))
    return {
        'tables': [{'name': t, 'rows': counts[t]} for t in TABLES],
        'roles': [{'role': r, 'count': db.val('SELECT count(*)::int FROM users WHERE role = ?', r)}
                  for r in ('user', 'moderator', 'admin')],
        **db.one('''SELECT (SELECT count(*) FROM users WHERE NOT is_active)::int                    AS inactive_users,
                           (SELECT count(*) FROM reviews WHERE is_removed)::int                     AS removed_reviews,
                           (SELECT count(*) FROM listening_log
                             WHERE played_at >= date_trunc('day', now()))::int                      AS listens_today,
                           (SELECT count(*) FROM ratings
                             WHERE rated_at >= date_trunc('day', now()))::int                       AS ratings_today'''),
    }


# ---------------------------------------------------------------- Transaction #2: yayın ekleme / güncelleme
def validate_release(b: dict) -> dict:
    def fail(m):
        raise ApiError(400, 'ROLLBACK — ' + m)

    title = str(b.get('title') or '').strip()
    if not title:
        fail('title cannot be empty (releases.title NOT NULL).')
    if len(title) > 200:
        fail('title can be at most 200 characters.')
    rtype = b.get('release_type')
    if rtype not in ('ALBUM', 'EP', 'SINGLE'):
        fail('release type must be ALBUM, EP or SINGLE (CHECK).')
    rdate = None
    if b.get('release_date'):
        try:
            rdate = dt.date.fromisoformat(str(b['release_date'])[:10])
        except ValueError:
            fail('invalid release date.')
    artists = b.get('artists') if isinstance(b.get('artists'), list) else []
    if not artists:
        fail('at least one artist is required (release_artists).')
    ids = [int(a.get('artist_id') or 0) for a in artists]
    if len(set(ids)) != len(ids):
        fail('the same artist cannot be added twice (PK).')
    if not any(a.get('is_primary') for a in artists):
        fail('at least one main artist (is_primary) must be selected.')
    tracks = b.get('tracks') if isinstance(b.get('tracks'), list) else []
    if not tracks:
        fail('at least one track is required (tracks).')
    clean_tracks = []
    for i, t in enumerate(tracks, start=1):
        t_title = str(t.get('title') or '').strip()
        if not t_title:
            fail(f'track {i} has no title (tracks.title NOT NULL).')
        dur = t.get('duration_sec')
        if dur not in (None, ''):
            try:
                dur = round(float(dur))
            except (TypeError, ValueError):
                dur = 0
            if dur <= 0:
                fail(f'track {i} must have a positive length (CHECK duration_sec > 0).')
        else:
            dur = None
        clean_tracks.append({'track_id': int(t['track_id']) if t.get('track_id') else None, 'title': t_title[:200],
                             'duration_sec': dur, 'featured': list(dict.fromkeys(int(f) for f in (t.get('featured') or [])))})
    return {
        'title': title, 'release_type': rtype, 'release_date': rdate,
        'label': str(b.get('label') or '').strip()[:100] or None,
        'cover_url': str(b.get('cover_url') or '').strip()[:500] or None,
        'artists': [(int(a['artist_id']), bool(a.get('is_primary'))) for a in artists],
        'genre_ids': list(dict.fromkeys(int(x) for x in (b.get('genre_ids') or []))),
        'tracks': clean_tracks,
    }


def write_release_children(db, rid: int, v: dict, editing: bool):
    # release_artists, release_genres: yeniden yaz
    db.run('DELETE FROM release_artists WHERE release_id = ?', rid)
    db.run('INSERT INTO release_artists (release_id, artist_id, is_primary) VALUES ' +
           ','.join(['(?, ?, ?)'] * len(v['artists'])),
           *[x for aid, prim in v['artists'] for x in (rid, aid, prim)])
    db.run('DELETE FROM release_genres WHERE release_id = ?', rid)
    if v['genre_ids']:
        db.run('INSERT INTO release_genres (release_id, genre_id) VALUES ' + ','.join(['(?, ?)'] * len(v['genre_ids'])),
               *[x for gid in v['genre_ids'] for x in (rid, gid)])
    # tracks: korunanlar güncellenir (dinleme kayıtları kalır), çıkarılanlar silinir (CASCADE), yeniler eklenir
    db.run('SET CONSTRAINTS tracks_release_track_no_key DEFERRED')   # sıra değişirken ara çakışmalar COMMIT'te denetlenir
    keep = [t['track_id'] for t in v['tracks'] if t['track_id']]
    if editing:
        db.run(f'DELETE FROM tracks WHERE release_id = ? AND NOT (track_id {ANY})', rid, ids_param(keep or [0]))
    track_ids = []
    for no, t in enumerate(v['tracks'], start=1):
        tid = None
        if t['track_id'] and editing:
            tid = db.val('UPDATE tracks SET track_no = ?, title = ?, duration_sec = ? WHERE track_id = ? AND release_id = ? '
                         'RETURNING track_id', no, t['title'], t['duration_sec'], t['track_id'], rid)
        if tid is None:
            tid = db.val('INSERT INTO tracks (release_id, track_no, title, duration_sec) VALUES (?, ?, ?, ?) '
                         'RETURNING track_id', rid, no, t['title'], t['duration_sec'])
        track_ids.append((tid, t['featured']))
    # track_artists: ana sanatçılar her şarkıya 'main', şarkının konukları 'featured'
    db.run(f'DELETE FROM track_artists WHERE track_id {ANY}', ids_param([t for t, _ in track_ids]))
    mains = [aid for aid, prim in v['artists'] if prim]
    rows = [(tid, aid, 'main') for tid, _ in track_ids for aid in mains]
    rows += [(tid, f, 'featured') for tid, feats in track_ids for f in feats if f not in mains]
    db.run('INSERT INTO track_artists (track_id, artist_id, role) VALUES ' + ','.join(['(?, ?, ?)'] * len(rows)),
           *[x for r in rows for x in r])


def run_tx2(fn):
    """BEGIN … COMMIT; hata → ROLLBACK ve 'ROLLBACK — …' mesajı."""
    db = g.db
    db.commit()
    try:
        out = fn(db)
        db.commit()                                   # COMMIT (ertelenmiş UNIQUE burada denetlenir)
        return out
    except pyodbc.Error as e:
        db.rollback()                                 # ROLLBACK
        err = from_db_error(e)
        msg = err.message[0].lower() + err.message[1:] if err.message else 'database error.'
        raise ApiError(400 if err.status < 500 else 500, 'ROLLBACK — ' + msg) from None
    except ApiError:
        db.rollback()
        raise


@bp.post('/releases')
def create_release():
    u = need_role('admin')
    v = validate_release(body())

    def tx(db):
        rid = db.val('''INSERT INTO releases (title, release_type, release_date, label, cover_url, created_by)
                        VALUES (?, ?, ?, ?, ?, ?) RETURNING release_id''',
                     v['title'], v['release_type'], v['release_date'], v['label'], v['cover_url'], u['user_id'])
        write_release_children(db, rid, v, editing=False)
        return rid

    rid = run_tx2(tx)
    return {'release_id': rid, 'committed': TX2}


@bp.put('/releases/<int:release_id>')
def update_release(release_id):
    need_role('admin')
    if not g.db.val('SELECT 1 FROM releases WHERE release_id = ?', release_id):
        raise ApiError(404, 'Release not found.')
    v = validate_release(body())

    def tx(db):
        db.run('''UPDATE releases SET title = ?, release_type = ?, release_date = ?, label = ?, cover_url = ?
                   WHERE release_id = ?''',
               v['title'], v['release_type'], v['release_date'], v['label'], v['cover_url'], release_id)
        write_release_children(db, release_id, v, editing=True)

    run_tx2(tx)
    return {'release_id': release_id, 'committed': TX2}


@bp.delete('/releases/<int:release_id>')
def delete_release(release_id):
    need_role('admin')
    db = g.db
    if not db.val('SELECT 1 FROM releases WHERE release_id = ?', release_id):
        raise ApiError(404, 'Release not found.')
    counts = db.one('''SELECT
          (SELECT count(*) FROM listening_log l JOIN tracks t ON t.track_id = l.track_id WHERE t.release_id = ?)::int AS listening_log,
          (SELECT count(*) FROM track_artists ta JOIN tracks t ON t.track_id = ta.track_id WHERE t.release_id = ?)::int AS track_artists,
          (SELECT count(*) FROM tracks WHERE release_id = ?)::int AS tracks,
          (SELECT count(*) FROM review_likes rl JOIN reviews rv ON rv.review_id = rl.review_id WHERE rv.release_id = ?)::int AS review_likes,
          (SELECT count(*) FROM reviews WHERE release_id = ?)::int AS reviews,
          (SELECT count(*) FROM ratings WHERE release_id = ?)::int AS ratings,
          (SELECT count(*) FROM list_items WHERE release_id = ?)::int AS list_items,
          (SELECT count(*) FROM release_artists WHERE release_id = ?)::int AS release_artists,
          (SELECT count(*) FROM release_genres WHERE release_id = ?)::int AS release_genres''', *([release_id] * 9))
    lists = [r['list_id'] for r in db.all('SELECT list_id FROM list_items WHERE release_id = ?', release_id)]
    counts['releases'] = db.run('DELETE FROM releases WHERE release_id = ?', release_id)   # ON DELETE CASCADE
    for lid in lists:
        renumber(lid)
    return {'ok': True, 'deleted': counts}


# ---------------------------------------------------------------- sanatçılar
ARTIST_COLS = 'artist_id, name, country, formed_year, bio'


def artist_fields(b: dict) -> tuple:
    name = str(b.get('name') or '').strip()
    if not name:
        raise ApiError(400, 'Artist name cannot be empty (NOT NULL).')
    if len(name) > 150:
        raise ApiError(400, 'Name can be at most 150 characters.')
    country = str(b.get('country') or '').strip().upper()
    if country and not re.fullmatch(r'[A-Z]{2}', country):
        raise ApiError(400, 'Country code must be 2 letters (CHAR(2)).')
    fy = b.get('formed_year')
    if fy in (None, ''):
        fy = None
    else:
        try:
            fy = int(fy)
        except (TypeError, ValueError):
            raise ApiError(400, 'Year formed must be between 1900 and 2100 (CHECK).') from None
    return name, country or None, fy, str(b.get('bio') or '').strip() or None


@bp.post('/artists')
def create_artist():
    need_role('admin')
    return g.db.one(f'INSERT INTO artists (name, country, formed_year, bio) VALUES (?, ?, ?, ?) RETURNING {ARTIST_COLS}',
                    *artist_fields(body()))


@bp.put('/artists/<int:artist_id>')
def update_artist(artist_id):
    need_role('admin')
    row = g.db.one(f'UPDATE artists SET name = ?, country = ?, formed_year = ?, bio = ? WHERE artist_id = ? '
                   f'RETURNING {ARTIST_COLS}', *artist_fields(body()), artist_id)
    if not row:
        raise ApiError(404, 'Artist not found.')
    return row


@bp.delete('/artists/<int:artist_id>')
def delete_artist(artist_id):
    need_role('admin')
    db = g.db
    if not db.val('SELECT 1 FROM artists WHERE artist_id = ?', artist_id):
        raise ApiError(404, 'Artist not found.')
    try:
        db.run('DELETE FROM artists WHERE artist_id = ?', artist_id)    # ON DELETE RESTRICT veritabanında denetlenir
    except pyodbc.Error as e:
        if e.args and e.args[0] != '23503':
            raise
        db.rollback()
        rel = db.val('SELECT count(*)::int FROM release_artists WHERE artist_id = ?', artist_id)
        trk = db.val('SELECT count(*)::int FROM track_artists WHERE artist_id = ?', artist_id)
        raise ApiError(409, f'ON DELETE RESTRICT — the artist is linked to {rel} release(s) and {trk} track(s), '
                            'so it cannot be deleted.') from None
    return {'ok': True}


# ---------------------------------------------------------------- türler
def genre_fields(b: dict) -> tuple:
    name = str(b.get('name') or '').strip()
    if not name:
        raise ApiError(400, 'Genre name cannot be empty (NOT NULL).')
    if len(name) > 60:
        raise ApiError(400, 'Genre name can be at most 60 characters.')
    parent = int(b['parent_genre_id']) if b.get('parent_genre_id') else None
    if parent is not None and not g.db.val('SELECT 1 FROM genres WHERE genre_id = ?', parent):
        raise ApiError(400, 'Parent genre not found (FK).')
    return name, parent


@bp.post('/genres')
def create_genre():
    need_role('admin')
    return g.db.one('INSERT INTO genres (name, parent_genre_id) VALUES (?, ?) RETURNING genre_id, name, parent_genre_id',
                    *genre_fields(body()))


@bp.put('/genres/<int:genre_id>')
def update_genre(genre_id):
    need_role('admin')
    row = g.db.one('UPDATE genres SET name = ?, parent_genre_id = ? WHERE genre_id = ? '
                   'RETURNING genre_id, name, parent_genre_id', *genre_fields(body()), genre_id)   # döngü: tetikleyici
    if not row:
        raise ApiError(404, 'Genre not found.')
    return row


@bp.delete('/genres/<int:genre_id>')
def delete_genre(genre_id):
    need_role('admin')
    # alt türler: ON DELETE SET NULL, release_genres: ON DELETE CASCADE
    if not g.db.run('DELETE FROM genres WHERE genre_id = ?', genre_id):
        raise ApiError(404, 'Genre not found.')
    return {'ok': True}


# ---------------------------------------------------------------- moderasyon
@bp.get('/reviews')
def mod_reviews():
    need_role('moderator')
    where, params = ['TRUE'], []
    st = arg('status', 'all')
    if st == 'removed':
        where.append('rv.is_removed')
    elif st == 'active':
        where.append('NOT rv.is_removed')
    q = arg('q')
    if q:
        where.append('''(rv.body ILIKE ? OR u.username ILIKE ?
                         OR EXISTS (SELECT 1 FROM releases r WHERE r.release_id = rv.release_id AND r.title ILIKE ?))''')
        params += [like(q)] * 3
    cond = ' AND '.join(where)
    limit, page, offset = page_args({'limit': arg('limit'), 'page': arg('page')}, 50)
    total = g.db.val(f'SELECT count(*) FROM reviews rv JOIN users u ON u.user_id = rv.user_id WHERE {cond}', *params)
    items = fetch_reviews(g.db, g.user['user_id'], cond, params, 'rv.created_at DESC, rv.review_id DESC',
                          limit, offset, with_release=True)
    return {'items': items, 'total': total, 'page': page, 'limit': limit}


def set_removed(review_id: int, removed: bool):
    m = need_role('moderator')
    n = g.db.run('UPDATE reviews SET is_removed = ?, removed_by = ? WHERE review_id = ?',
                 removed, m['user_id'] if removed else None, review_id)
    if not n:
        raise ApiError(404, 'Review not found.')
    return fetch_reviews(g.db, m['user_id'], 'rv.review_id = ?', [review_id], with_release=True)[0]


@bp.post('/reviews/<int:review_id>/remove')
def remove_review(review_id):
    return set_removed(review_id, True)


@bp.post('/reviews/<int:review_id>/restore')
def restore_review(review_id):
    return set_removed(review_id, False)


# ---------------------------------------------------------------- kullanıcılar
ADMIN_USER_SELECT = f'''SELECT {", ".join("u." + c for c in ME_COLS)},
                               s.ratings_count, s.reviews_count, s.listens_count
                          FROM users u JOIN v_user_stats s ON s.user_id = u.user_id'''


@bp.get('/users')
def users():
    need_role('admin')
    where, params = ['TRUE'], []
    if arg('role'):
        where.append('u.role = ?')
        params.append(arg('role'))
    if arg('status') == 'inactive':
        where.append('NOT u.is_active')
    elif arg('status') == 'active':
        where.append('u.is_active')
    if arg('q'):
        where.append('(u.username ILIKE ? OR u.email ILIKE ? OR u.display_name ILIKE ?)')
        params += [like(arg('q'))] * 3
    cond = ' AND '.join(where)
    limit, page, offset = page_args({'limit': arg('limit'), 'page': arg('page')}, 50)
    total = g.db.val(f'SELECT count(*) FROM users u WHERE {cond}', *params)
    items = g.db.all(f'{ADMIN_USER_SELECT} WHERE {cond} ORDER BY u.user_id LIMIT ? OFFSET ?', *params, limit, offset)
    return {'items': items, 'total': total, 'page': page, 'limit': limit}


@bp.put('/users/<int:user_id>')
def update_user(user_id):
    me = need_role('admin')
    if user_id == me['user_id']:
        raise ApiError(400, 'You cannot change your own role or account status here.')
    b = body()
    sets, params = [], []
    if 'role' in b:
        if b['role'] not in ('user', 'moderator', 'admin'):
            raise ApiError(400, "Role must be 'user', 'moderator' or 'admin' (CHECK).")
        sets.append('role = ?')
        params.append(b['role'])
    if 'is_active' in b:
        sets.append('is_active = ?')
        params.append(bool(b['is_active']))
    if sets and not g.db.run(f'UPDATE users SET {", ".join(sets)} WHERE user_id = ?', *params, user_id):
        raise ApiError(404, 'User not found.')
    row = g.db.one(f'{ADMIN_USER_SELECT} WHERE u.user_id = ?', user_id)
    if not row:
        raise ApiError(404, 'User not found.')
    return row


# ---------------------------------------------------------------- analitik raporlar
def report_def(n: int) -> dict:
    d = REPORTS.get(n)
    if not d:
        raise ApiError(404, 'Report not found.')
    return d


def report_binds(d: dict) -> list:
    """Sorgu dizesindeki parametreler → `bind` sırasına göre değerler (boş metin → NULL)."""
    vals = {}
    for name, typ, default, nullable in d['params']:
        raw = request.args.get(name)
        if typ == 'number':
            try:
                vals[name] = max(0, int(raw)) if raw not in (None, '') else default
            except ValueError:
                vals[name] = default
        else:
            raw = (raw if raw is not None else default)
            raw = str(raw).strip()
            vals[name] = (None if nullable and not raw else raw.lower())
    return [vals[k] for k in d['bind']]


@bp.get('/reports/<int:n>')
def report(n):
    need_role('admin')
    d = report_def(n)
    rows = g.db.all(d['sql'], *report_binds(d))
    return {'columns': [{'key': k, 'label': lbl, 'type': t} for k, lbl, t in d['columns']], 'rows': rows}


PLAN_COST = re.compile(r'cost=[\d.]+\.\.([\d.]+)')
EXEC_TIME = re.compile(r'Execution Time: ([\d.]+) ms')
PLAN_TIME = re.compile(r'Planning Time: ([\d.]+) ms')


def explain_once(db, sql: str, binds: list) -> dict:
    lines = [r[0] for r in db.cur.execute('EXPLAIN (ANALYZE, BUFFERS) ' + sql, binds).fetchall()]
    text = '\n'.join(lines)
    cost = PLAN_COST.search(lines[0]) if lines else None
    ex, pl = EXEC_TIME.search(text), PLAN_TIME.search(text)
    return {'total_cost': float(cost.group(1)) if cost else None,
            'execution_ms': float(ex.group(1)) if ex else None,
            'planning_ms': float(pl.group(1)) if pl else None,
            'plan': text}


@bp.get('/reports/<int:n>/explain')
def report_explain(n):
    """Rapor sorgusunun yürütme planı: indeksler açıkken ve planlayıcının indeks kullanımı kapalıyken.
    İndeksler silinmez; yalnızca bu transaction için enable_indexscan/bitmapscan/indexonlyscan = off."""
    need_role('admin')
    d = report_def(n)
    binds = report_binds(d)
    db = g.db
    with_idx = explain_once(db, d['sql'], binds)
    db.cur.execute('SET LOCAL enable_indexscan = off')
    db.cur.execute('SET LOCAL enable_bitmapscan = off')
    db.cur.execute('SET LOCAL enable_indexonlyscan = off')
    without = explain_once(db, d['sql'], binds)
    db.rollback()                                      # ayarlar geri alınır
    return {'with_index': with_idx, 'without_index': without}
