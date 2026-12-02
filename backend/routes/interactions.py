"""Puan, yorum, beğeni ve Transaction #1 (puan + yorum + listeye ekleme)."""
from __future__ import annotations

import pyodbc
from flask import Blueprint, g

from errors import ApiError, from_db_error
from routes import body
from routes.catalog import release_or_404
from security import need, viewer_id
from shapes import fetch_reviews

bp = Blueprint('interactions', __name__, url_prefix='/api')


def valid_score(v) -> int:
    try:
        s = int(v)
        if float(v) != s:
            raise ValueError
    except (TypeError, ValueError):
        raise ApiError(400, 'Score must be a whole number from 1 to 10 (CHECK).') from None
    if not 1 <= s <= 10:
        raise ApiError(400, 'Score must be a whole number from 1 to 10 (CHECK).')
    return s


def clean_body(v) -> str:
    text = str(v or '').strip()
    if not text:
        raise ApiError(400, 'Review cannot be empty (NOT NULL).')
    if len(text) > 5000:
        raise ApiError(400, 'Review can be at most 5000 characters.')
    return text


UPSERT_RATING = '''INSERT INTO ratings (user_id, release_id, score) VALUES (?, ?, ?)
                   ON CONFLICT (user_id, release_id) DO UPDATE SET score = EXCLUDED.score, rated_at = now()
                   RETURNING rating_id, user_id, release_id, score, rated_at'''


def one_review(review_id: int) -> dict:
    rows = fetch_reviews(g.db, viewer_id(), 'rv.review_id = ?', [review_id])
    return rows[0]


# ---------------------------------------------------------------- puan
@bp.put('/releases/<int:release_id>/rating')
def rate(release_id):
    u = need()
    release_or_404(release_id)
    return g.db.one(UPSERT_RATING, u['user_id'], release_id, valid_score(body().get('score')))


@bp.delete('/releases/<int:release_id>/rating')
def unrate(release_id):
    u = need()
    if not g.db.run('DELETE FROM ratings WHERE user_id = ? AND release_id = ?', u['user_id'], release_id):
        raise ApiError(404, 'Rating not found.')
    return {'ok': True}


# ---------------------------------------------------------------- yorum
@bp.post('/releases/<int:release_id>/reviews')
def add_review(release_id):
    u = need()
    release_or_404(release_id)
    rid = g.db.val('INSERT INTO reviews (user_id, release_id, body) VALUES (?, ?, ?) RETURNING review_id',
                   u['user_id'], release_id, clean_body(body().get('body')))
    return one_review(rid)


def own_review(review_id: int):
    u = need()
    rv = g.db.one('SELECT review_id, user_id, is_removed FROM reviews WHERE review_id = ?', review_id)
    if not rv:
        raise ApiError(404, 'Review not found.')
    if rv['user_id'] != u['user_id'] and u['role'] != 'admin':
        raise ApiError(403, 'You can only change your own review.')
    return rv


@bp.put('/reviews/<int:review_id>')
def edit_review(review_id):
    own_review(review_id)
    g.db.run('UPDATE reviews SET body = ? WHERE review_id = ?', clean_body(body().get('body')), review_id)
    return one_review(review_id)


@bp.delete('/reviews/<int:review_id>')
def delete_review(review_id):
    own_review(review_id)
    g.db.run('DELETE FROM reviews WHERE review_id = ?', review_id)   # review_likes: ON DELETE CASCADE
    return {'ok': True}


# ---------------------------------------------------------------- beğeni
def like_state(review_id: int, uid: int) -> dict:
    r = g.db.one('''SELECT lc.like_count,
                           EXISTS (SELECT 1 FROM review_likes WHERE review_id = ? AND user_id = ?) AS liked_by_me
                      FROM v_review_like_counts lc WHERE lc.review_id = ?''', review_id, uid, review_id)
    return {'review_id': review_id, 'like_count': r['like_count'] if r else 0,
            'liked_by_me': bool(r and r['liked_by_me'])}


@bp.post('/reviews/<int:review_id>/like')
def like(review_id):
    u = need()
    rv = g.db.one('SELECT user_id, is_removed FROM reviews WHERE review_id = ?', review_id)
    if not rv or rv['is_removed']:
        raise ApiError(404, 'Review not found.')
    if rv['user_id'] == u['user_id']:
        raise ApiError(400, 'You cannot like your own review.')
    g.db.run('INSERT INTO review_likes (user_id, review_id) VALUES (?, ?) ON CONFLICT DO NOTHING', u['user_id'], review_id)
    return like_state(review_id, u['user_id'])


@bp.delete('/reviews/<int:review_id>/like')
def unlike(review_id):
    u = need()
    g.db.run('DELETE FROM review_likes WHERE user_id = ? AND review_id = ?', u['user_id'], review_id)
    return like_state(review_id, u['user_id'])


# ---------------------------------------------------------------- Transaction #1
@bp.post('/releases/<int:release_id>/log')
def log_release(release_id):
    """Puan + yorum + listeye ekleme tek transaction'da:
         BEGIN; upsert ratings; INSERT reviews; INSERT list_items; COMMIT
       Herhangi bir adım hata verirse (ör. yayın zaten listede → PK ihlali) ROLLBACK:
       önceki adımlarda yazılan puan ve yorum da geri alınır."""
    u = need()
    db = g.db
    release_or_404(release_id)
    b = body()
    score = None
    if b.get('score') not in (None, ''):
        try:
            score = valid_score(b.get('score'))
        except ApiError as e:
            raise ApiError(400, 'ROLLBACK — ' + e.message) from None
    text = str(b.get('review') or '').strip()
    if len(text) > 5000:
        raise ApiError(400, 'ROLLBACK — review is too long.')
    list_id = int(b['list_id']) if b.get('list_id') else None
    if score is None and not text and list_id is None:
        raise ApiError(400, 'Nothing to save: choose a rating, review or list.')

    db.commit()                    # önceki okumaları kapat → TX1 temiz bir BEGIN ile başlar
    steps = []
    try:
        if score is not None:
            db.one(UPSERT_RATING, u['user_id'], release_id, score)
            steps.append('ratings')
        if text:
            db.run('INSERT INTO reviews (user_id, release_id, body) VALUES (?, ?, ?)', u['user_id'], release_id, text)
            steps.append('reviews')
        if list_id is not None:
            owner = db.val('SELECT user_id FROM user_lists WHERE list_id = ?', list_id)
            if owner != u['user_id']:
                raise ApiError(403, 'ROLLBACK — list not found or not yours.')
            db.run('''INSERT INTO list_items (list_id, release_id, position)
                      VALUES (?, ?, (SELECT coalesce(max(position), 0) + 1 FROM list_items WHERE list_id = ?))''',
                   list_id, release_id, list_id)
            steps.append('list_items')
        db.commit()                # COMMIT
    except pyodbc.Error as e:
        db.rollback()              # ROLLBACK — puan ve yorum da geri alınır
        err = from_db_error(e)
        if err.status == 409 and 'list_items' in str(e):
            raise ApiError(409, 'ROLLBACK — the release is already in this list (PK violation). '
                                'The rating and review were not saved either.') from None
        raise ApiError(err.status, 'ROLLBACK — ' + err.message) from None
    except ApiError:
        db.rollback()
        raise
    return {'ok': True, 'committed': steps}
