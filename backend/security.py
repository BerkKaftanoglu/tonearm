"""Kimlik doğrulama: şifre özeti, oturum belirteci (token) ve rol kontrolü."""
from __future__ import annotations

import hashlib
import hmac
import os
import re

from flask import g, request
from itsdangerous import BadSignature, URLSafeTimedSerializer

import config
from errors import ApiError

RANK = {'user': 1, 'moderator': 2, 'admin': 3}
_serializer = URLSafeTimedSerializer(config.SECRET_KEY, salt='tonearm-auth')


# ---------- şifre ----------
# Yeni hesaplar: PBKDF2-SHA256, biçim pbkdf2_sha256$iterasyon$tuz$özet.
# İçe aktarılan veri (database/data/users.csv): tuzsuz SHA-256, 64 hex karakter. Yalnızca doğrulanır;
# yeni şifreler hiçbir zaman bu biçimde yazılmaz.
LEGACY_SHA256 = re.compile(r'[0-9a-f]{64}')


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac('sha256', password.encode(), salt, config.PASSWORD_ITERATIONS)
    return f'pbkdf2_sha256${config.PASSWORD_ITERATIONS}${salt.hex()}${dk.hex()}'


def verify_password(password: str, stored: str) -> bool:
    if stored and LEGACY_SHA256.fullmatch(stored):
        return hmac.compare_digest(hashlib.sha256(password.encode()).hexdigest(), stored)
    try:
        algo, iterations, salt, digest = stored.split('$')
    except (ValueError, AttributeError):
        return False
    if algo != 'pbkdf2_sha256':
        return False
    dk = hashlib.pbkdf2_hmac('sha256', password.encode(), bytes.fromhex(salt), int(iterations))
    return hmac.compare_digest(dk.hex(), digest)


# ---------- token: imzalı, süreli; sunucuda oturum tablosu gerekmez ----------
def make_token(user_id: int) -> str:
    return _serializer.dumps({'uid': user_id})


def read_token(token: str) -> int | None:
    try:
        data = _serializer.loads(token, max_age=config.TOKEN_MAX_AGE)
        return int(data['uid'])
    except (BadSignature, KeyError, TypeError, ValueError):
        return None


def resolve_user(db):
    """Authorization: Bearer <token> → g.user; veritabanı oturumunu kullanıcının rolüne geçirir.
    Askıya alınmış/devre dışı hesap misafir sayılır."""
    g.user = None
    header = request.headers.get('Authorization', '')
    if not header.startswith('Bearer '):
        return
    uid = read_token(header[7:].strip())
    if not uid:
        return
    u = db.one('SELECT user_id, username, display_name, country, role, is_active, bio, created_at '
               'FROM users WHERE user_id = ?', uid)                # app_guest olarak (email/password_hash yok)
    if not u or not u['is_active']:
        return
    db.act_as(u['role'], u['user_id'])
    g.user = u


def need():
    if not g.get('user'):
        raise ApiError(401, 'You need to sign in to do that.')
    return g.user


def need_role(role: str):
    u = need()
    if RANK[u['role']] < RANK[role]:
        raise ApiError(403, 'You do not have permission to do that.')
    return u


def is_mod() -> bool:
    u = g.get('user')
    return bool(u and RANK[u['role']] >= 2)


def viewer_id() -> int:
    """Sorgularda 'izleyen kullanıcı' parametresi; misafir için 0 (hiçbir satırla eşleşmez)."""
    u = g.get('user')
    return u['user_id'] if u else 0
