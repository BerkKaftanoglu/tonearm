"""Listeler (user_lists, list_items)."""
from __future__ import annotations

from flask import Blueprint, g

from errors import ApiError
from routes import body
from routes.catalog import release_or_404
from security import need
from shapes import LIST_SELECT, lists_out, summaries

bp = Blueprint('lists', __name__, url_prefix='/api')


def list_row(list_id: int):
    return g.db.one(f'{LIST_SELECT} WHERE l.list_id = ?', list_id)


def own_list(list_id: int) -> dict:
    u = need()
    row = list_row(list_id)                 # RLS: başkasının özel listesi görünmez
    if not row:
        if g.db.val('SELECT list_exists(?)', list_id):
            raise ApiError(403, 'This list is not yours.')
        raise ApiError(404, 'List not found.')
    if row['user_id'] != u['user_id']:
        raise ApiError(403, 'This list is not yours.')
    return row


def list_fields(b: dict, creating: bool) -> dict:
    out = {}
    if 'title' in b or creating:
        t = str(b.get('title') or '').strip()
        if not t:
            raise ApiError(400, 'List title cannot be empty (NOT NULL).')
        if len(t) > 100:
            raise ApiError(400, 'Title can be at most 100 characters.')
        out['title'] = t
    if 'description' in b:
        out['description'] = str(b.get('description') or '').strip() or None
    if 'is_public' in b:
        out['is_public'] = bool(b.get('is_public'))
    return out


def renumber(list_id: int):
    """Silmeden sonra sıra numaralarını 1..n yap (pencere fonksiyonuyla tek UPDATE)."""
    g.db.run('''UPDATE list_items li SET position = x.rn
                  FROM (SELECT release_id, row_number() OVER (ORDER BY position, added_at) AS rn
                          FROM list_items WHERE list_id = ?) x
                 WHERE li.list_id = ? AND li.release_id = x.release_id AND li.position <> x.rn''', list_id, list_id)


@bp.get('/me/lists')
def my_lists():
    u = need()
    return lists_out(g.db, g.db.all(f'{LIST_SELECT} WHERE l.user_id = ? ORDER BY l.created_at DESC', u['user_id']))


@bp.get('/lists/<int:list_id>')
def get_list(list_id):
    row = list_row(list_id)
    if not row:
        if g.db.val('SELECT list_exists(?)', list_id):
            raise ApiError(403, 'This list is private.')
        raise ApiError(404, 'List not found.')
    out = lists_out(g.db, [row])[0]
    items = g.db.all('SELECT release_id, position, added_at FROM list_items WHERE list_id = ? ORDER BY position', list_id)
    rels = {r['release_id']: r for r in summaries(g.db, [i['release_id'] for i in items])}
    out['items'] = [{'position': i['position'], 'added_at': i['added_at'], 'release': rels.get(i['release_id'])}
                    for i in items]
    return out


@bp.post('/lists')
def create_list():
    u = need()
    f = list_fields(body(), creating=True)
    lid = g.db.val('INSERT INTO user_lists (user_id, title, description, is_public) VALUES (?, ?, ?, ?) RETURNING list_id',
                   u['user_id'], f['title'], f.get('description'), f.get('is_public', True))
    return lists_out(g.db, [list_row(lid)])[0]


@bp.put('/lists/<int:list_id>')
def update_list(list_id):
    own_list(list_id)
    f = list_fields(body(), creating=False)
    if f:
        sets = ', '.join(f'{k} = ?' for k in f)           # anahtarlar list_fields'tan, sabit küme
        g.db.run(f'UPDATE user_lists SET {sets} WHERE list_id = ?', *f.values(), list_id)
    return lists_out(g.db, [list_row(list_id)])[0]


@bp.delete('/lists/<int:list_id>')
def delete_list(list_id):
    own_list(list_id)
    g.db.run('DELETE FROM user_lists WHERE list_id = ?', list_id)   # list_items: ON DELETE CASCADE
    return {'ok': True}


@bp.post('/lists/<int:list_id>/items')
def add_item(list_id):
    own_list(list_id)
    rid = int(body().get('release_id') or 0)
    release_or_404(rid)
    pos = g.db.val('''INSERT INTO list_items (list_id, release_id, position)
                      VALUES (?, ?, (SELECT coalesce(max(position), 0) + 1 FROM list_items WHERE list_id = ?))
                      RETURNING position''', list_id, rid, list_id)       # aynı yayın → PK ihlali → 409
    return {'ok': True, 'position': pos}


@bp.delete('/lists/<int:list_id>/items/<int:release_id>')
def remove_item(list_id, release_id):
    own_list(list_id)
    g.db.run('DELETE FROM list_items WHERE list_id = ? AND release_id = ?', list_id, release_id)
    renumber(list_id)
    return {'ok': True}


@bp.put('/lists/<int:list_id>/items/order')
def reorder(list_id):
    own_list(list_id)
    ids = [int(x) for x in (body().get('release_ids') or [])]
    current = {r['release_id'] for r in g.db.all('SELECT release_id FROM list_items WHERE list_id = ?', list_id)}
    if len(ids) != len(current) or set(ids) != current:
        raise ApiError(400, 'The new order does not match the items in the list.')
    # yeni sıra tek UPDATE ile: dizi indeksi = position
    g.db.run('''UPDATE list_items li SET position = x.pos
                  FROM unnest(string_to_array(?, ',')::int[]) WITH ORDINALITY AS x(release_id, pos)
                 WHERE li.list_id = ? AND li.release_id = x.release_id''', ','.join(map(str, ids)), list_id)
    return {'ok': True}
