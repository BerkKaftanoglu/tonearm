"""Veritabanı katmanı: ODBC bağlantı havuzu + istek başına transaction ve veritabanı rolü.

Her HTTP isteği tek bir transaction içinde çalışır:
    BEGIN (sürücü otomatik açar)
      SET LOCAL ROLE app_guest|app_user|app_moderator|app_admin
      SELECT set_config('app.user_id', '<id>', true)      -- RLS politikaları okur
      … istek sorguları …
    COMMIT  (başarılı yanıt)  /  ROLLBACK  (hata)
SET LOCAL transaction bitince kendiliğinden sıfırlanır; havuzdaki bağlantılara rol taşınmaz.
Birden çok tabloyu değiştiren işlemler (transaction #1–#3) commit()/rollback() ile
açıkça yönetilir; ardından aynı rolle yeni bir transaction başlar.
"""
from __future__ import annotations

import queue
import re
import threading
import time

import pyodbc

import config

ROLES = {'guest': 'app_guest', 'user': 'app_user', 'moderator': 'app_moderator', 'admin': 'app_admin'}
# Dizi parametresi: id listesi tek bir '1,2,3' metni olarak bağlanır
ANY = "= ANY (string_to_array(?, ',')::int[])"


def ids_param(ids) -> str:
    return ','.join(str(int(i)) for i in ids)


def _log(text: str):
    if config.SQL_LOG:
        print('  [sql] ' + text, flush=True)


class Pool:
    def __init__(self, size: int):
        self.size = size
        self.free: queue.LifoQueue = queue.LifoQueue()
        self.created = 0
        self.lock = threading.Lock()

    def _new(self) -> pyodbc.Connection:
        # Unicode sürücüsü: metinler SQL_WCHAR (UTF-16) olarak taşınır; pyodbc varsayılanları yeterli
        return pyodbc.connect(config.odbc_connection_string(), autocommit=False)

    def get(self) -> pyodbc.Connection:
        try:
            return self.free.get_nowait()
        except queue.Empty:
            pass
        with self.lock:
            if self.created < self.size:
                self.created += 1
                try:
                    return self._new()
                except Exception:
                    self.created -= 1
                    raise
        return self.free.get(timeout=15)

    def put(self, conn: pyodbc.Connection, broken: bool = False):
        if broken:
            try:
                conn.close()
            except Exception:
                pass
            with self.lock:
                self.created -= 1
            return
        self.free.put(conn)

    def replace(self) -> pyodbc.Connection:
        """Kopmuş bir bağlantının yerine yenisini aç (sayaç değişmez)."""
        return self._new()


pool = Pool(config.DB_POOL_SIZE)


class Db:
    """Tek bir isteğin veritabanı oturumu."""

    def __init__(self):
        self.conn = pool.get()
        self.cur = self.conn.cursor()
        self.role = ROLES['guest']
        self.uid: int | None = None
        self.done = False
        try:
            self._begin()
        except pyodbc.Error:                       # havuzdaki bağlantı kopmuşsa (sunucu yeniden başladıysa) yenile
            try:
                self.conn.close()
            except Exception:
                pass
            self.conn = pool.replace()
            self.cur = self.conn.cursor()
            self._begin()

    # ---------- rol / oturum ----------
    def _apply_role(self):
        self.cur.execute('SET LOCAL ROLE ' + self.role)            # self.role yalnızca ROLES değerlerinden gelir
        self.cur.execute("SELECT set_config('app.user_id', ?, true)", str(self.uid) if self.uid else '')

    def _begin(self):
        _log(f'BEGIN  (SET LOCAL ROLE {self.role}, app.user_id={self.uid or "-"})')
        self._apply_role()

    def act_as(self, app_role: str, uid: int | None):
        """Oturumu uygulama rolüne geçir: 'guest' | 'user' | 'moderator' | 'admin'."""
        self.role = ROLES[app_role]
        self.uid = uid
        self._apply_role()

    # ---------- sorgular ----------
    def _exec(self, sql: str, params):
        t0 = time.perf_counter()
        self.cur.execute(sql, params) if params else self.cur.execute(sql)
        if config.SQL_LOG:
            _log(f'{(time.perf_counter() - t0) * 1000:7.1f} ms  ' + re.sub(r'\s+', ' ', sql).strip()[:150])

    def all(self, sql: str, *params) -> list[dict]:
        self._exec(sql, list(params))
        cols = [d[0] for d in self.cur.description]
        return [dict(zip(cols, row)) for row in self.cur.fetchall()]

    def one(self, sql: str, *params) -> dict | None:
        rows = self.all(sql, *params)
        return rows[0] if rows else None

    def val(self, sql: str, *params):
        self._exec(sql, list(params))
        row = self.cur.fetchone()
        return row[0] if row else None

    def run(self, sql: str, *params) -> int:
        self._exec(sql, list(params))
        return self.cur.rowcount

    # ---------- transaction ----------
    def commit(self):
        """COMMIT; aynı rolle yeni transaction başlat."""
        _log('COMMIT')
        self.conn.commit()
        self._begin()

    def rollback(self):
        """ROLLBACK; aynı rolle yeni transaction başlat."""
        _log('ROLLBACK')
        self.conn.rollback()
        self._begin()

    def finish(self, ok: bool):
        """İstek sonu: COMMIT ya da ROLLBACK; bağlantıyı havuza geri ver."""
        if self.done:
            return
        self.done = True
        broken = False
        try:
            if ok:
                _log('COMMIT')
                self.conn.commit()
            else:
                _log('ROLLBACK')
                self.conn.rollback()
        except pyodbc.Error:
            broken = True
            raise
        finally:
            if broken:
                try:
                    self.conn.rollback()
                    broken = False
                except pyodbc.Error:
                    pass
            pool.put(self.conn, broken=broken)
