"""Kayıt, giriş, oturum."""
from __future__ import annotations

import re

from flask import Blueprint, g

from errors import ApiError
from routes import body
from security import hash_password, make_token, need, verify_password

bp = Blueprint('auth', __name__, url_prefix='/api/auth')

EMAIL_RE = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')
ME_COLS = ('user_id', 'username', 'email', 'display_name', 'bio', 'country', 'role', 'is_active', 'created_at')


def me_user(row: dict) -> dict:
    """Me şekli: users satırı, password_hash hariç (sütun bazlı GRANT ile de korunur)."""
    return {k: row[k] for k in ME_COLS}


def me_row(db, user_id: int) -> dict:
    return db.one(f'SELECT {", ".join(ME_COLS)} FROM users WHERE user_id = ?', user_id)


@bp.post('/register')
def register():
    b = body()
    username = str(b.get('username') or '').strip().lower()
    email = str(b.get('email') or '').strip().lower()
    password = str(b.get('password') or '')
    if not re.fullmatch(r'[a-z0-9_.]{3,30}', username):
        raise ApiError(400, 'Username must be 3–30 characters, using only a-z, 0-9, _ and .')
    if not EMAIL_RE.match(email) or len(email) > 255:
        raise ApiError(400, 'Enter a valid email address.')
    if len(password) < 6:
        raise ApiError(400, 'Password must be at least 6 characters.')
    display = str(b.get('display_name') or '').strip()[:60]
    # misafir rolü users'a doğrudan INSERT yapamaz → SECURITY DEFINER fonksiyonu (role='user' sabit)
    uid = g.db.val('SELECT register_user(?, ?, ?, ?)', username, email, hash_password(password), display)
    row = g.db.one('SELECT * FROM auth_lookup(?)', username)
    return {'token': make_token(uid), 'user': me_user(row)}


@bp.post('/login')
def login():
    b = body()
    row = g.db.one('SELECT * FROM auth_lookup(?)', str(b.get('login') or ''))
    if not row or not verify_password(str(b.get('password') or ''), row['password_hash']):
        raise ApiError(401, 'Wrong username/email or password.')
    if not row['is_active']:
        raise ApiError(403, 'This account is suspended or deactivated.')
    return {'token': make_token(row['user_id']), 'user': me_user(row)}


@bp.post('/logout')
def logout():
    # Token sunucuda saklanmaz (imzalı, süreli); çıkışta istemci token'ı siler.
    return {'ok': True}


@bp.get('/me')
def me():
    u = need()
    return me_user(me_row(g.db, u['user_id']))
