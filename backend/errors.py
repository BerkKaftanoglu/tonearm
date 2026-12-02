"""API hataları ve PostgreSQL hata kodlarının HTTP yanıtlarına çevrilmesi.

Frontend her hatada {"message": "..."} gövdesini kullanıcıya gösterir (API.md).
Kısıt ihlalleri veritabanından gelir; burada kısıt adına göre okunur bir mesaja çevrilir.
"""
from __future__ import annotations

import re

import pyodbc


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


# Kısıt adı → (HTTP durum, mesaj). İsimler database/sql/01_schema.sql ile aynı.
CONSTRAINT_MESSAGES = {
    'users_username_key': (409, 'That username is taken (UNIQUE).'),
    'users_email_key': (409, 'That email is already registered (UNIQUE).'),
    'users_username_format': (400, 'Username must be 3–30 characters, using only a-z, 0-9, _ and .'),
    'users_role_check': (400, "Role must be 'user', 'moderator' or 'admin' (CHECK)."),
    'artists_formed_year_check': (400, 'Year formed must be between 1900 and 2100 (CHECK).'),
    'genres_name_key': (409, 'This genre already exists (UNIQUE).'),
    'uq_genres_name_lower': (409, 'This genre already exists (UNIQUE).'),
    'genres_no_cycle': (400, 'That would create a cycle: a genre cannot be moved under its own subgenre.'),
    'genres_not_own_parent': (400, 'That would create a cycle: a genre cannot be moved under its own subgenre.'),
    'releases_type_check': (400, 'Release type must be ALBUM, EP or SINGLE (CHECK).'),
    'release_artists_pkey': (400, 'The same artist cannot be added twice (PK).'),
    'tracks_duration_check': (400, 'Track length must be positive (CHECK duration_sec > 0).'),
    'tracks_release_track_no_key': (400, 'Track numbers must be unique within a release (UNIQUE).'),
    'ratings_score_check': (400, 'Score must be a whole number from 1 to 10 (CHECK).'),
    'ratings_user_release_key': (409, 'You have already rated this release (UNIQUE).'),
    'reviews_body_check': (400, 'Review must be 1–5000 characters.'),
    'review_likes_pkey': (409, 'You already liked this review.'),
    'user_lists_title_check': (400, 'List title cannot be empty (NOT NULL).'),
    'list_items_pkey': (409, 'This release is already in the list (PK: list_id, release_id).'),
    'follows_no_self': (400, 'You cannot follow yourself (CHECK follower_id <> followed_id).'),
    'follows_pkey': (409, 'You already follow this user.'),
}


def _pg_message(raw: str) -> str:
    """'[23505] ERROR: duplicate key …;\nError while executing…' → 'duplicate key …'"""
    m = re.search(r'ERROR:\s*(.*?)(?:;\s*\n|\n|$)', raw, re.S)
    return (m.group(1) if m else raw).strip()


def from_db_error(e: pyodbc.Error) -> ApiError:
    state = e.args[0] if e.args else ''
    raw = e.args[1] if len(e.args) > 1 else str(e)
    msg = _pg_message(raw)
    m = re.search(r'constraint "([^"]+)"', raw)
    constraint = m.group(1) if m else None
    if constraint in CONSTRAINT_MESSAGES:
        return ApiError(*CONSTRAINT_MESSAGES[constraint])
    if state == '23503':                                  # yabancı anahtar
        if 'update or delete on table' in raw:            # ON DELETE RESTRICT
            return ApiError(409, 'ON DELETE RESTRICT — the row is still referenced by another table.')
        return ApiError(400, 'Referenced row not found (FOREIGN KEY).')
    if state.startswith('23'):                            # diğer bütünlük ihlalleri
        return ApiError(409 if state == '23505' else 400, msg)
    if state == '42501':                                  # GRANT / RLS reddi
        return ApiError(403, 'The database refused this operation for your role (GRANT/RLS): ' + msg)
    if state.startswith('22'):                            # geçersiz veri (tarih, sayı…)
        return ApiError(400, 'Invalid value: ' + msg)
    if state == 'P0001':                                  # RAISE EXCEPTION
        return ApiError(400, msg)
    return ApiError(500, 'Database error: ' + msg)
