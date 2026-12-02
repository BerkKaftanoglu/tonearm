"""Dinleme günlüğü (listening_log)."""
from __future__ import annotations

import datetime as dt

from flask import Blueprint, g

from errors import ApiError
from routes import arg, body
from security import need
from shapes import LISTEN_SELECT, listens_out, page_args

bp = Blueprint('listens', __name__, url_prefix='/api/me')


def parse_time(v) -> dt.datetime:
    """ISO metni (…Z) → saat dilimsiz UTC datetime (veritabanı UTC tutar)."""
    if not v:
        return dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
    try:
        t = dt.datetime.fromisoformat(str(v).replace('Z', '+00:00'))
    except ValueError:
        raise ApiError(400, 'Invalid date.') from None
    if t.tzinfo:
        t = t.astimezone(dt.timezone.utc).replace(tzinfo=None)
    return t


@bp.get('/listens')
def my_listens():
    u = need()
    where, params = ['l.user_id = ?'], [u['user_id']]
    if arg('from'):
        where.append('l.played_at >= ?')
        params.append(parse_time(arg('from')))
    if arg('to'):
        where.append('l.played_at <= ?')
        params.append(parse_time(arg('to')))
    cond = ' AND '.join(where)
    limit, page, offset = page_args({'limit': arg('limit'), 'page': arg('page')}, 100)
    tot = g.db.one(f'''SELECT count(*)::int AS total, coalesce(sum(t.duration_sec), 0)::int AS seconds
                         FROM listening_log l JOIN tracks t ON t.track_id = l.track_id WHERE {cond}''', *params)
    rows = g.db.all(f'{LISTEN_SELECT} WHERE {cond} ORDER BY l.played_at DESC, l.log_id DESC LIMIT ? OFFSET ?',
                    *params, limit, offset)
    return {'items': listens_out(g.db, rows), 'total': tot['total'], 'page': page, 'limit': limit,
            'total_seconds': tot['seconds']}


@bp.post('/listens')
def add_listens():
    u = need()
    b = body()
    entries = b.get('entries') if isinstance(b.get('entries'), list) else [b]
    if not entries:
        raise ApiError(400, 'No entries.')
    now = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
    rows = []
    for e in entries:
        try:
            track_id = int(e.get('track_id'))
        except (TypeError, ValueError):
            raise ApiError(400, 'Track not found (FK → tracks).') from None
        at = parse_time(e.get('played_at'))
        if at > now + dt.timedelta(minutes=1):
            raise ApiError(400, 'You cannot log a listen in the future.')
        rows.append((track_id, at))
    known = {r['track_id'] for r in g.db.all(
        "SELECT track_id FROM tracks WHERE track_id = ANY (string_to_array(?, ',')::int[])",
        ','.join(str(t) for t, _ in rows))}
    if any(t not in known for t, _ in rows):
        raise ApiError(400, 'Track not found (FK → tracks).')
    # tek ifadede çok satırlı INSERT
    values = ','.join(['(?, ?, ?)'] * len(rows))
    params = [v for t, at in rows for v in (u['user_id'], t, at)]
    ids = [r['log_id'] for r in g.db.all(f'INSERT INTO listening_log (user_id, track_id, played_at) VALUES {values} '
                                         'RETURNING log_id', *params)]
    items = g.db.all(f"{LISTEN_SELECT} WHERE l.log_id = ANY (string_to_array(?, ',')::bigint[]) ORDER BY l.played_at",
                     ','.join(map(str, ids)))
    return {'inserted': len(ids), 'items': listens_out(g.db, items)}


@bp.delete('/listens/<int:log_id>')
def delete_listen(log_id):
    u = need()
    if not g.db.run('DELETE FROM listening_log WHERE log_id = ? AND user_id = ?', log_id, u['user_id']):
        raise ApiError(404, 'Entry not found.')
    return {'ok': True}
