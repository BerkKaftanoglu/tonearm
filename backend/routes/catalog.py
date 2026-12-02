"""Katalog (misafir erişimi): istatistik, türler, yayınlar, sanatçılar, arama, listeler, popüler yorumlar."""
from __future__ import annotations

from flask import Blueprint, g

from errors import ApiError
from routes import arg, arg_int, like
from security import is_mod, viewer_id
from shapes import (fetch_reviews, page_args, release_summaries, summaries, track_artists, tracks_out, user_cards)

bp = Blueprint('catalog', __name__, url_prefix='/api')

SORTS = {
    'new': 'r.release_date DESC NULLS LAST, r.release_id DESC',
    'old': 'r.release_date ASC NULLS LAST, r.release_id',
    'top': 's.avg_score DESC NULLS LAST, s.rating_count DESC, r.release_id',
    'popular': 's.rating_count DESC, r.release_id',
    'az': 'r.title, r.release_id',
}
# Bir tür seçildiğinde alt türlerindeki yayınlar da gelir (WITH RECURSIVE view)
IN_GENRE = '''r.release_id IN (SELECT rg.release_id
                                 FROM release_genres rg
                                 JOIN v_genre_descendants d ON d.genre_id = rg.genre_id
                                WHERE d.ancestor_id = ?)'''
MATCH_RELEASE = '''(r.title ILIKE ? OR EXISTS (SELECT 1 FROM release_artists ra JOIN artists a ON a.artist_id = ra.artist_id
                                             WHERE ra.release_id = r.release_id AND a.name ILIKE ?))'''


def release_filters(genre_id=None, rtype=None, year=None, q=None):
    where, params = ['TRUE'], []
    if genre_id:
        where.append(IN_GENRE)
        params.append(int(genre_id))
    if rtype:
        where.append('r.release_type = ?')
        params.append(rtype)
    if year:
        where.append('r.release_date >= make_date(?, 1, 1) AND r.release_date < make_date(?, 1, 1)')
        params += [int(year), int(year) + 1]
    if q:
        where.append(MATCH_RELEASE)
        params += [like(q), like(q)]
    return ' AND '.join(where), params


def release_or_404(release_id: int):
    if not g.db.val('SELECT 1 FROM releases WHERE release_id = ?', release_id):
        raise ApiError(404, 'Release not found.')


# ---------------------------------------------------------------- istatistik ve türler
@bp.get('/stats/public')
def public_stats():
    return g.db.one('''SELECT (SELECT count(*) FROM releases)::int                                  AS releases,
                              (SELECT count(*) FROM artists)::int                                   AS artists,
                              (SELECT count(*) FROM tracks)::int                                    AS tracks,
                              (SELECT count(*) FROM users WHERE is_active)::int                     AS users,
                              (SELECT count(*) FROM ratings)::int                                   AS ratings,
                              (SELECT count(*) FROM reviews WHERE NOT is_removed)::int              AS reviews,
                              (SELECT count(*) FROM listening_log)::int                             AS listens,
                              (SELECT count(*) FROM listening_log
                                WHERE played_at >= now() - INTERVAL '7 days')::int                  AS listens_7d''')


def genres_with_counts():
    return g.db.all('SELECT genre_id, name, parent_genre_id, release_count FROM v_genre_counts ORDER BY name')


@bp.get('/genres')
def genres():
    return genres_with_counts()


@bp.get('/catalog/facets')
def facets():
    years = [r['y'] for r in g.db.all('''SELECT DISTINCT EXTRACT(YEAR FROM release_date)::int AS y
                                           FROM releases WHERE release_date IS NOT NULL ORDER BY y DESC''')]
    return {'genres': genres_with_counts(), 'years': years, 'types': ['ALBUM', 'EP', 'SINGLE']}


# ---------------------------------------------------------------- yayınlar
@bp.get('/releases')
def releases():
    where, params = release_filters(arg('genre_id'), arg('type'), arg('year'), arg('q'))
    order = SORTS.get(arg('sort', 'new'), SORTS['new'])
    limit, page, offset = page_args({'limit': arg('limit'), 'page': arg('page')}, 24)
    total = g.db.val(f'SELECT count(*) FROM releases r WHERE {where}', *params)
    ids = [r['release_id'] for r in g.db.all(
        f'''SELECT r.release_id FROM releases r JOIN v_release_stats s ON s.release_id = r.release_id
             WHERE {where} ORDER BY {order} LIMIT ? OFFSET ?''', *params, limit, offset)]
    return {'items': summaries(g.db, ids), 'total': total, 'page': page, 'limit': limit}


@bp.get('/releases/<int:release_id>')
def release_detail(release_id):
    db = g.db
    s = release_summaries(db, [release_id]).get(release_id)
    if not s:
        raise ApiError(404, 'Release not found.')
    s['created_by'] = db.val('SELECT created_by FROM releases WHERE release_id = ?', release_id)
    tracks = db.all('''SELECT p.track_id, p.release_id, t.track_no, t.title, t.duration_sec, p.play_count
                         FROM v_track_plays p JOIN tracks t ON t.track_id = p.track_id
                        WHERE p.release_id = ? ORDER BY t.track_no''', release_id)
    arts = track_artists(db, [t['track_id'] for t in tracks])
    s['tracks'] = [dict(t, artists=arts[t['track_id']]) for t in tracks]
    s['total_duration_sec'] = sum(t['duration_sec'] or 0 for t in tracks)
    s['listen_count'] = sum(t['play_count'] for t in tracks)
    dist = [0] * 10
    for r in db.all('SELECT score, count(*)::int AS n FROM ratings WHERE release_id = ? GROUP BY score', release_id):
        dist[r['score'] - 1] = r['n']
    s['rating_distribution'] = dist
    s['review_count'] = db.val('SELECT count(*)::int FROM reviews WHERE release_id = ? AND NOT is_removed', release_id)
    if g.user:
        uid = g.user['user_id']
        s['my_rating'] = db.val('SELECT score FROM ratings WHERE user_id = ? AND release_id = ?', uid, release_id)
        s['my_list_ids'] = [r['list_id'] for r in db.all(
            '''SELECT li.list_id FROM list_items li JOIN user_lists l ON l.list_id = li.list_id
                WHERE li.release_id = ? AND l.user_id = ? ORDER BY li.list_id''', release_id, uid)]
    return s


@bp.get('/releases/<int:release_id>/reviews')
def release_reviews(release_id):
    release_or_404(release_id)
    where, params = 'rv.release_id = ?', [release_id]
    if not is_mod():   # gizlenmiş yorumları yalnızca moderatör ve yazarı görür
        where += ' AND (NOT rv.is_removed OR rv.user_id = ?)'
        params.append(viewer_id())
    order = 'rv.created_at DESC' if arg('sort') == 'new' else 'lc.like_count DESC, rv.created_at DESC'
    return fetch_reviews(g.db, viewer_id(), where, params, order)


@bp.get('/reviews/popular')
def popular_reviews():
    return fetch_reviews(g.db, viewer_id(),
                         "NOT rv.is_removed AND rv.created_at >= now() - INTERVAL '180 days' AND length(rv.body) > 70",
                         order='lc.like_count DESC, rv.review_id', limit=arg_int('limit', 6, 1, 50), with_release=True)


# ---------------------------------------------------------------- sanatçılar
ARTIST_SELECT = '''SELECT a.artist_id, a.name, a.country, a.formed_year, a.bio, s.release_count, s.track_count
                     FROM artists a JOIN v_artist_stats s ON s.artist_id = a.artist_id'''


@bp.get('/artists')
def artists():
    q = arg('q')
    if q:
        return g.db.all(f'{ARTIST_SELECT} WHERE a.name ILIKE ? ORDER BY a.name', like(q))
    return g.db.all(f'{ARTIST_SELECT} ORDER BY a.name')


@bp.get('/artists/<int:artist_id>')
def artist_detail(artist_id):
    db = g.db
    a = db.one('''SELECT a.artist_id, a.name, a.country, a.formed_year, a.bio,
                         s.release_count, s.rating_count, s.avg_score, s.listen_count
                    FROM artists a JOIN v_artist_stats s ON s.artist_id = a.artist_id
                   WHERE a.artist_id = ?''', artist_id)
    if not a:
        raise ApiError(404, 'Artist not found.')
    links = db.all('''SELECT ra.release_id, ra.is_primary FROM release_artists ra JOIN releases r ON r.release_id = ra.release_id
                       WHERE ra.artist_id = ? ORDER BY r.release_date DESC NULLS LAST, r.release_id DESC''', artist_id)
    feats = db.all('''SELECT t.track_id, t.title, t.duration_sec, t.release_id
                        FROM track_artists ta JOIN tracks t ON t.track_id = ta.track_id
                       WHERE ta.artist_id = ? AND ta.role = 'featured' ORDER BY t.track_id''', artist_id)
    rels = release_summaries(db, {l['release_id'] for l in links} | {f['release_id'] for f in feats})
    releases_ = [dict(rels[l['release_id']], is_primary=l['is_primary']) for l in links]
    genres_ = {}
    for r in releases_:
        for gr in r['genres']:
            genres_.setdefault(gr['genre_id'], gr)
    stats = {'release_count': a.pop('release_count'), 'rating_count': a.pop('rating_count'),
             'avg_score': a.pop('avg_score'), 'listen_count': a.pop('listen_count')}
    return dict(a, releases=releases_, genres=list(genres_.values()), stats=stats,
                featured=[{'track_id': f['track_id'], 'title': f['title'], 'duration_sec': f['duration_sec'],
                           'release': rels[f['release_id']]} for f in feats])


# ---------------------------------------------------------------- arama ve listeler
@bp.get('/search')
def search():
    db = g.db
    q = (arg('q') or '').strip()
    typ = arg('type', 'all')
    lim = arg_int('limit', 20, 1, 100)
    out = {'releases': [], 'artists': [], 'tracks': [], 'users': []}
    if not q:
        return out
    pat = like(q)
    want = lambda t: typ in ('all', t)  # noqa: E731
    if want('releases'):
        where, params = release_filters(q=q)
        ids = [r['release_id'] for r in db.all(
            f'SELECT r.release_id FROM releases r WHERE {where} ORDER BY r.release_date DESC NULLS LAST LIMIT ?',
            *params, lim)]
        out['releases'] = summaries(db, ids)
    if want('artists'):
        out['artists'] = db.all(f'{ARTIST_SELECT} WHERE a.name ILIKE ? ORDER BY a.name LIMIT ?', pat, lim)
    if want('tracks'):
        ids = [r['track_id'] for r in db.all('SELECT track_id FROM tracks WHERE title ILIKE ? ORDER BY track_id LIMIT ?',
                                              pat, lim)]
        out['tracks'] = tracks_out(db, ids)
    if want('users'):
        out['users'] = user_cards(db, viewer_id(), 'u.is_active AND (u.username ILIKE ? OR u.display_name ILIKE ?)',
                                  [pat, pat], 'u.username', lim)
    return out


@bp.get('/charts/top')
def charts_top():
    where, params = release_filters(arg('genre_id'), arg('type'))
    ids = [r['release_id'] for r in g.db.all(
        f'''SELECT r.release_id FROM releases r JOIN v_release_stats s ON s.release_id = r.release_id
             WHERE {where} AND s.rating_count > 0 AND s.rating_count >= ?
             ORDER BY s.avg_score DESC, s.rating_count DESC, r.release_id LIMIT ?''',
        *params, arg_int('min_ratings', 0, 0), arg_int('limit', 50, 1, 200))]
    return summaries(g.db, ids)


@bp.get('/charts/trending')
def charts_trending():
    rows = g.db.all('''SELECT t.release_id, count(*)::int AS plays
                         FROM listening_log l JOIN tracks t ON t.track_id = l.track_id
                        WHERE l.played_at >= now() - CAST(? AS INTEGER) * INTERVAL '1 day'
                        GROUP BY t.release_id ORDER BY plays DESC, t.release_id LIMIT ?''',
                    arg_int('days', 7, 1, 365), arg_int('limit', 10, 1, 100))
    rels = release_summaries(g.db, [r['release_id'] for r in rows])
    return [dict(rels[r['release_id']], plays=r['plays']) for r in rows]
