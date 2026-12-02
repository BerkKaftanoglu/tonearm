"""Ayarlar: backend/.env (database/setup.py üretir) + ortam değişkenleri (önceliklidir)."""
from __future__ import annotations

import os
from pathlib import Path

BASE = Path(__file__).resolve().parent
ROOT = BASE.parent            # frontend dosyaları (index.html, css/, js/) burada


def _load_env_file(path: Path) -> dict:
    out = {}
    if path.exists():
        for line in path.read_text(encoding='utf-8').splitlines():
            line = line.strip()
            if line and not line.startswith('#') and '=' in line:
                k, v = line.split('=', 1)
                out[k.strip()] = v.strip()
    return out


_file = _load_env_file(BASE / '.env')


def get(key: str, default: str | None = None) -> str | None:
    return os.environ.get(key, _file.get(key, default))


DB_DRIVER = get('DB_DRIVER', 'PostgreSQL Unicode(x64)')
DB_HOST = get('DB_HOST', 'localhost')
DB_PORT = get('DB_PORT', '5432')
DB_NAME = get('DB_NAME', 'tonearm')
DB_USER = get('DB_USER', 'tonearm_app')
DB_PASSWORD = get('DB_PASSWORD', '')
DB_POOL_SIZE = int(get('DB_POOL_SIZE', '8'))

SECRET_KEY = get('SECRET_KEY') or 'dev-only-secret-change-me'
TOKEN_MAX_AGE = int(get('TOKEN_MAX_AGE', str(14 * 24 * 3600)))   # 14 gün

HOST = get('HOST', '127.0.0.1')
PORT = int(get('PORT', '8080'))
# Frontend başka bir adresten açılırsa izin verilen origin(ler); '*' = hepsi (geliştirme)
CORS_ORIGINS = [o.strip() for o in (get('CORS_ORIGINS', '*') or '').split(',') if o.strip()]
# 1 → her SQL ifadesi, süresi ve BEGIN/COMMIT/ROLLBACK konsola yazılır (demo için)
SQL_LOG = get('SQL_LOG', '0') == '1'

# Yeni kayıtlarda şifre özeti (PBKDF2-SHA256) iterasyonu
PASSWORD_ITERATIONS = int(get('PASSWORD_ITERATIONS', '200000'))

# Demo hesapları: database/data/users.csv'den. Bu veri setinde her kullanıcının şifresi kullanıcı adıdır.
# Testler (backend/tests), security_demo.py, benchmark.py ve rapor varsayılanları bunları kullanır;
# aynı adlar js/config.js → DEMO_ACCOUNTS içinde de var.
DEMO_ADMIN = get('DEMO_ADMIN', 'laragunes1')
DEMO_MODERATOR = get('DEMO_MODERATOR', 'selinpolat2')
DEMO_USER = get('DEMO_USER', 'ardaozturk1416')


def odbc_connection_string() -> str:
    # UseServerSidePrepare=0: psqlODBC parametreleri (?) sunucuya göndermeden önce güvenli biçimde
    # yerleştirir; tipi belirsiz NULL parametreler sorun çıkarmaz. BoolsAsChar=0: BOOLEAN → Python bool.
    return (f'DRIVER={{{DB_DRIVER}}};SERVER={DB_HOST};PORT={DB_PORT};DATABASE={DB_NAME};'
            f'UID={DB_USER};PWD={{{DB_PASSWORD}}};UseServerSidePrepare=0;BoolsAsChar=0;')
