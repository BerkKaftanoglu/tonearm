"""Kullanıcılar ve takip (users, follows)."""
from __future__ import annotations

from flask import Blueprint, g

from errors import ApiError
from routes import arg, arg_int, like
from security import need, viewer_id
from shapes import LIST_SELECT, LISTEN_SELECT, fetch_reviews, listens_out, lists_out, summaries, user_cards

bp = Blueprint('social', __name__, url_prefix='/api/users')


def user_by_name(username: str) -> dict:
    u = g.db.one('SELECT user_id, username, is_active FROM users WHERE username = ?', str(username).lower())
    if not u:
        raise ApiError(404, 'User not found.')
    return u


@bp.get('')
def users():
    q = (arg('q') or '').strip()
    lim = arg_int('limit', 30, 1, 200)
    if q:
        return user_cards(g.db, viewer_id(), 'u.is_active AND (u.username ILIKE ? OR u.display_name ILIKE ?)',
                          [like(q), like(q)], 'u.username', lim)
    return user_cards(g.db, viewer_id(), 'u.is_active', (), 's.followers_count DESC, u.user_id', lim)


@bp.get('/<username>')
def profile(username):
    u = user_by_name(username)
    me = g.get('user')
    is_self = bool(me and me['user_id'] == u['user_id'])
    if not u['is_active'] and not is_self and not (me and me['role'] == 'admin'):
        raise ApiError(404, 'User not found.')
    out = user_cards(g.db, viewer_id(), 'u.user_id = ?', [u['user_id']])[0]
    s = g.db.one('''SELECT s.ratings_count, s.avg_score, s.visible_reviews_count, s.followers_count, s.following_count,
                           s.listens_count,
                           (SELECT count(*) FROM user_lists l WHERE l.user_id = s.user_id)::int AS lists_count
                      FROM v_user_stats s WHERE s.user_id = ?''', u['user_id'])   # RLS: özel listeler yalnızca sahibine sayılır
    out['is_self'] = is_self
    out['avg_score'] = s['avg_score']
    out['counts'] = {'ratings': s['ratings_count'], 'reviews': s['visible_reviews_count'], 'lists': s['lists_count'],
                     'followers': s['followers_count'], 'following': s['following_count'], 'listens': s['listens_count']}
    return out


@bp.get('/<username>/ratings')
def user_ratings(username):
    u = user_by_name(username)
    rows = g.db.all('''SELECT release_id, score, rated_at FROM ratings WHERE user_id = ?
                       ORDER BY rated_at DESC LIMIT ?''', u['user_id'], arg_int('limit', 60, 1, 500))
    rels = {r['release_id']: r for r in summaries(g.db, [r['release_id'] for r in rows])}
    return [{'score': r['score'], 'rated_at': r['rated_at'], 'release': rels.get(r['release_id'])} for r in rows]


@bp.get('/<username>/reviews')
def user_reviews(username):
    u = user_by_name(username)
    where, params = 'rv.user_id = ?', [u['user_id']]
    if viewer_id() != u['user_id']:
        where += ' AND NOT rv.is_removed'
    return fetch_reviews(g.db, viewer_id(), where, params, with_release=True)


@bp.get('/<username>/lists')
def user_lists(username):
    u = user_by_name(username)   # RLS: başkasının özel listeleri zaten görünmez
    return lists_out(g.db, g.db.all(f'{LIST_SELECT} WHERE l.user_id = ? ORDER BY l.created_at DESC', u['user_id']))


@bp.get('/<username>/listens')
def user_listens(username):
    u = user_by_name(username)
    rows = g.db.all(f'{LISTEN_SELECT} WHERE l.user_id = ? ORDER BY l.played_at DESC, l.log_id DESC LIMIT ?',
                    u['user_id'], arg_int('limit', 30, 1, 200))
    return listens_out(g.db, rows)


@bp.get('/<username>/followers')
def followers(username):
    u = user_by_name(username)
    return user_cards(g.db, viewer_id(), 'u.user_id IN (SELECT follower_id FROM follows WHERE followed_id = ?)',
                      [u['user_id']], 'u.username')


@bp.get('/<username>/following')
def following(username):
    u = user_by_name(username)
    return user_cards(g.db, viewer_id(), 'u.user_id IN (SELECT followed_id FROM follows WHERE follower_id = ?)',
                      [u['user_id']], 'u.username')


def follow_state(user_id: int, on: bool) -> dict:
    return {'following': on,
            'followers_count': g.db.val('SELECT count(*)::int FROM follows WHERE followed_id = ?', user_id)}


@bp.post('/<username>/follow')
def follow(username):
    me = need()
    u = user_by_name(username)
    if u['user_id'] == me['user_id']:
        raise ApiError(400, 'You cannot follow yourself (CHECK follower_id <> followed_id).')
    g.db.run('INSERT INTO follows (follower_id, followed_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
             me['user_id'], u['user_id'])
    return follow_state(u['user_id'], True)


@bp.delete('/<username>/follow')
def unfollow(username):
    me = need()
    u = user_by_name(username)
    g.db.run('DELETE FROM follows WHERE follower_id = ? AND followed_id = ?', me['user_id'], u['user_id'])
    return follow_state(u['user_id'], False)
