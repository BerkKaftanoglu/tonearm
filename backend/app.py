"""
Tonearm — uygulama sunucusu (Flask + pyodbc/ODBC → PostgreSQL)
==============================================================
Üç katman:  tarayıcı (index.html, js/)  →  bu sunucu (REST/JSON, API.md)  →  PostgreSQL (ODBC)

Çalıştırma (proje kökünden):
    backend\\.venv\\Scripts\\python backend\\app.py
    → http://localhost:8080   (arayüz + /api)
Ortam değişkenleri / backend/.env: DB_*, SECRET_KEY, PORT, CORS_ORIGINS, SQL_LOG=1 (SQL ve transaction günlüğü)
"""
from __future__ import annotations

import datetime as dt
import decimal
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import pyodbc  # noqa: E402
from flask import Flask, g, jsonify, request, send_from_directory  # noqa: E402
from flask.json.provider import DefaultJSONProvider  # noqa: E402
from werkzeug.exceptions import HTTPException  # noqa: E402

import config  # noqa: E402
from db import Db  # noqa: E402
from errors import ApiError, from_db_error  # noqa: E402
from routes import admin, auth, catalog, interactions, listens, lists, me, social  # noqa: E402
from security import resolve_user  # noqa: E402


class JSONProvider(DefaultJSONProvider):
    """Tarihler ISO 8601 (UTC, 'Z'); NUMERIC → sayı. Sözlük anahtar sırası korunur."""
    sort_keys = False
    ensure_ascii = False

    @staticmethod
    def default(o):
        if isinstance(o, dt.datetime):
            return o.strftime('%Y-%m-%dT%H:%M:%S.') + f'{o.microsecond // 1000:03d}Z'
        if isinstance(o, dt.date):
            return o.isoformat()
        if isinstance(o, decimal.Decimal):
            return int(o) if o == o.to_integral_value() else float(o)
        return DefaultJSONProvider.default(o)


app = Flask(__name__, static_folder=None)
app.json = JSONProvider(app)
for module in (auth, catalog, interactions, lists, listens, social, me, admin):
    app.register_blueprint(module.bp)


# ---------------------------------------------------------------- istek yaşam döngüsü
@app.before_request
def open_db():
    if not request.path.startswith('/api/') or request.method == 'OPTIONS':
        return None
    g.t0 = time.perf_counter()
    g.failed = False
    g.db = Db()                 # BEGIN + SET LOCAL ROLE app_guest
    resolve_user(g.db)          # token geçerliyse → SET LOCAL ROLE app_user|app_moderator|app_admin
    return None


@app.after_request
def close_db(response):
    db = g.pop('db', None)
    if db is not None:
        ok = response.status_code < 400 and not g.get('failed')
        try:
            db.finish(ok)        # COMMIT ya da ROLLBACK
        except pyodbc.Error as e:
            err = from_db_error(e)
            response = jsonify(message=err.message)
            response.status_code = err.status
        if config.SQL_LOG:
            print(f'{request.method} {request.full_path.rstrip("?")} → {response.status_code} '
                  f'({(time.perf_counter() - g.t0) * 1000:.0f} ms)', flush=True)
    return add_cors(response)


@app.teardown_request
def release_db(exc):
    db = g.pop('db', None)      # beklenmedik bir hata after_request'i atladıysa
    if db is not None:
        try:
            db.finish(False)
        except pyodbc.Error:
            pass


def add_cors(response):
    origin = request.headers.get('Origin')
    if origin and ('*' in config.CORS_ORIGINS or origin in config.CORS_ORIGINS):
        response.headers['Access-Control-Allow-Origin'] = '*' if '*' in config.CORS_ORIGINS else origin
        response.headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS'
        response.headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type'
        response.headers['Access-Control-Max-Age'] = '600'
        response.headers['Vary'] = 'Origin'
    return response


@app.route('/api/<path:_any>', methods=['OPTIONS'])
def preflight(_any):
    # CORS ön kontrolü token gerektirmez; hata yanıtları da CORS başlığı taşır (add_cors).
    return add_cors(app.response_class(status=204))


# ---------------------------------------------------------------- hatalar → {message}
@app.errorhandler(ApiError)
def api_error(e: ApiError):
    g.failed = True
    return jsonify(message=e.message), e.status


@app.errorhandler(pyodbc.Error)
def db_error(e: pyodbc.Error):
    g.failed = True
    err = from_db_error(e)
    if err.status >= 500:
        app.logger.exception('veritabanı hatası')
    return jsonify(message=err.message), err.status


@app.errorhandler(404)
def not_found(e):
    if request.path.startswith('/api/'):
        g.failed = True
        return jsonify(message=f'Endpoint not found: {request.method} {request.path}'), 404
    return e


@app.errorhandler(405)
def bad_method(e):
    g.failed = True
    return jsonify(message=f'Method not allowed: {request.method} {request.path}'), 405


@app.errorhandler(Exception)
def unexpected(e):
    g.failed = True
    if isinstance(e, HTTPException):          # 400, 413… gibi HTTP hataları olduğu gibi
        return jsonify(message=e.description or e.name), e.code
    app.logger.exception('beklenmeyen hata')
    return jsonify(message='Unexpected server error.'), 500


# ---------------------------------------------------------------- frontend dosyaları
# Yalnızca arayüz dosyaları servis edilir (backend/, database/ ve .env dışarıya açılmaz).
STATIC_DIRS = {'css', 'js'}
STATIC_PAGES = {'index.html'}


@app.get('/')
def index():
    return send_from_directory(config.ROOT, 'index.html')


@app.get('/<path:path>')
def static_files(path):
    top = path.split('/', 1)[0]
    if path in STATIC_PAGES or top in STATIC_DIRS:
        return send_from_directory(config.ROOT, path)
    return jsonify(message='Not found'), 404


if __name__ == '__main__':
    # Çıktı dosyaya/boruya yönlendirilince Windows cp1254'e düşer ve '→' gibi karakterlerde çöker
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding='utf-8')
    print(f'Tonearm → http://localhost:{config.PORT}   (veritabanı: {config.DB_NAME}@{config.DB_HOST}, '
          f'ODBC: {config.DB_DRIVER}, kullanıcı: {config.DB_USER})')
    app.run(host=config.HOST, port=config.PORT, threaded=True, debug=False)
