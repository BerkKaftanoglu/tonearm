"""
Tonearm — veritabanı kurulumu
=============================
PostgreSQL'de `tonearm` veritabanını sıfırdan kurar ve database/data/*.csv dosyalarındaki veriyle
doldurur. Tüm bağlantılar ODBC (psqlODBC sürücüsü + pyodbc) üzerindendir.

  1. Roller           sql/00_roles.sql        (süper kullanıcı)
  2. Veritabanı       CREATE DATABASE tonearm OWNER tonearm_owner, saat dilimi UTC
  3. Şema             sql/01_schema.sql, 02_views.sql, 03_functions.sql   (tonearm_owner)
  4. Veri             data/*.csv → csv_loader.py → toplu (batch) INSERT, tablo başına tek transaction
  5. İndeksler        sql/04_indexes.sql  (veri yüklendikten sonra)
  6. Yetkiler         sql/05_security.sql (GRANT/REVOKE + satır düzeyi güvenlik)
  7. VACUUM (ANALYZE) ve backend/.env (uygulama kullanıcısı tonearm_app'in bağlantı bilgileri)

Kullanım (proje kökünden, backend sanal ortamının Python'ıyla):
    backend\\.venv\\Scripts\\python database\\setup.py --reset
    --data <klasör>   CSV klasörü (varsayılan database/data)
    --no-shift        tarihleri CSV'deki gibi bırak (varsayılan: en son kayıt düne gelecek şekilde kaydırılır)
Süper kullanıcı şifresi --password, PGPASSWORD ortam değişkeni ya da istem ile verilir;
hiçbir dosyaya yazılmaz.
"""
from __future__ import annotations

import argparse
import datetime as dt
import getpass
import os
import re
import secrets
import sys
import time
from pathlib import Path

import pyodbc

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SQL = HERE / 'sql'
DATA_DIR = HERE / 'data'
ENV_FILE = ROOT / 'backend' / '.env'
DB_NAME = 'tonearm'
APP_USER = 'tonearm_app'

sys.path.insert(0, str(HERE))
import csv_loader  # noqa: E402


# --------------------------------------------------------------------------------------
# ODBC yardımcıları
# --------------------------------------------------------------------------------------
def odbc_driver() -> str:
    drivers = pyodbc.drivers()
    for want in ('PostgreSQL Unicode(x64)', 'PostgreSQL Unicode'):
        if want in drivers:
            return want
    found = [d for d in drivers if 'postgres' in d.lower()]
    if not found:
        sys.exit('PostgreSQL ODBC sürücüsü bulunamadı (psqlODBC). Kurulum: winget install PostgreSQL.psqlODBC')
    return found[0]


def connect(host, port, db, user, password, autocommit=False) -> pyodbc.Connection:
    cs = (f'DRIVER={{{odbc_driver()}}};SERVER={host};PORT={port};DATABASE={db};UID={user};PWD={{{password}}};'
          'UseServerSidePrepare=0;BoolsAsChar=0;')
    return pyodbc.connect(cs, autocommit=autocommit)


def split_sql(text: str) -> list[str]:
    """SQL dosyasını ifadelere böler: yorumları, 'metinleri', "adları" ve $etiket$ bloklarını korur."""
    out, buf, i, n = [], [], 0, len(text)
    while i < n:
        c = text[i]
        if text.startswith('--', i):
            j = text.find('\n', i)
            i = n if j < 0 else j + 1
            buf.append('\n')
            continue
        if c in ("'", '"'):
            j = i + 1
            while j < n:
                if text[j] == c:
                    if j + 1 < n and text[j + 1] == c:
                        j += 2
                        continue
                    break
                j += 1
            buf.append(text[i:j + 1])
            i = j + 1
            continue
        if c == '$':
            m = re.match(r'\$[A-Za-z_]*\$', text[i:])
            if m:
                tag = m.group(0)
                j = text.find(tag, i + len(tag))
                j = n if j < 0 else j + len(tag)
                buf.append(text[i:j])
                i = j
                continue
        if c == ';':
            stmt = ''.join(buf).strip()
            if stmt:
                out.append(stmt)
            buf = []
            i += 1
            continue
        buf.append(c)
        i += 1
    stmt = ''.join(buf).strip()
    if stmt:
        out.append(stmt)
    return out


def run_file(cur, name: str):
    stmts = split_sql((SQL / name).read_text(encoding='utf-8'))
    t0 = time.perf_counter()
    for s in stmts:
        try:
            cur.execute(s)
        except pyodbc.Error as e:
            raise SystemExit(f'\n{name} içinde hata:\n{s[:400]}\n→ {e}') from None
    print(f'  {name:<20} {len(stmts):>3} ifade  {time.perf_counter() - t0:6.2f} sn')


def read_env() -> dict:
    env = {}
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding='utf-8').splitlines():
            if '=' in line and not line.lstrip().startswith('#'):
                k, v = line.split('=', 1)
                env[k.strip()] = v.strip()
    return env


def write_env(values: dict):
    ENV_FILE.parent.mkdir(parents=True, exist_ok=True)
    lines = ['# Tonearm backend ayarları — database/setup.py üretti. Bu dosyayı paylaşmayın (.gitignore).']
    lines += [f'{k}={v}' for k, v in values.items()]
    ENV_FILE.write_text('\n'.join(lines) + '\n', encoding='utf-8')


# --------------------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(description='Tonearm veritabanını kurar ve CSV verisiyle doldurur.')
    ap.add_argument('--host', default='localhost')
    ap.add_argument('--port', default='5432')
    ap.add_argument('--superuser', default='postgres')
    ap.add_argument('--password', help='süper kullanıcı şifresi (yoksa PGPASSWORD ya da istem)')
    ap.add_argument('--data', default=str(DATA_DIR), help='CSV klasörü (varsayılan database/data)')
    ap.add_argument('--no-shift', action='store_true', help="tarihleri CSV'deki gibi bırak")
    ap.add_argument('--reset', action='store_true', help='veritabanı varsa silip yeniden kur')
    args = ap.parse_args()
    data_dir = Path(args.data)
    missing = [t for t in csv_loader.LOAD_ORDER if not (data_dir / f'{t}.csv').exists()]
    if missing:
        sys.exit(f'{data_dir} içinde eksik dosya(lar): {", ".join(t + ".csv" for t in missing)}')
    su_pw = args.password or os.environ.get('PGPASSWORD') or getpass.getpass(f'{args.superuser} şifresi: ')

    t_all = time.perf_counter()
    print(f'ODBC sürücüsü: {odbc_driver()}')

    # ---- 1-2) roller ve veritabanı (süper kullanıcı, autocommit: CREATE DATABASE transaction içinde çalışmaz) ----
    admin = connect(args.host, args.port, 'postgres', args.superuser, su_pw, autocommit=True)
    cur = admin.cursor()
    print('Roller')
    run_file(cur, '00_roles.sql')
    env = read_env()
    app_pw = env.get('DB_PASSWORD') or secrets.token_urlsafe(18)
    cur.execute(f"ALTER ROLE {APP_USER} PASSWORD '{app_pw}'")  # token_urlsafe: tırnak içermez

    exists = cur.execute('SELECT 1 FROM pg_database WHERE datname = ?', DB_NAME).fetchone()
    if exists and not args.reset:
        sys.exit(f'"{DB_NAME}" veritabanı zaten var. Silip yeniden kurmak için --reset kullanın.')
    if exists:
        print(f'"{DB_NAME}" siliniyor (--reset)')
        cur.execute('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = ? AND pid <> pg_backend_pid()',
                    DB_NAME)
        cur.execute(f'DROP DATABASE {DB_NAME}')
    cur.execute(f"CREATE DATABASE {DB_NAME} OWNER tonearm_owner ENCODING 'UTF8' TEMPLATE template0")
    cur.execute(f"ALTER DATABASE {DB_NAME} SET timezone TO 'UTC'")
    admin.close()
    print(f'"{DB_NAME}" oluşturuldu (sahip: tonearm_owner, saat dilimi: UTC)')

    # ---- 3) şema: nesneler tonearm_owner'a ait olsun diye SET ROLE ----
    conn = connect(args.host, args.port, DB_NAME, args.superuser, su_pw, autocommit=True)
    cur = conn.cursor()
    cur.execute('SET ROLE tonearm_owner')
    print('Şema')
    for f in ('01_schema.sql', '02_views.sql', '03_functions.sql'):
        run_file(cur, f)

    # ---- 4) veri: CSV → toplu yükleme ----
    schema = {t: csv_loader.table_columns(cur, t) for t in csv_loader.LOAD_ORDER}
    shift_days = 0
    if not args.no_shift:
        last = csv_loader.latest_day(data_dir, schema)
        shift_days = csv_loader.shift_days_for(last, dt.datetime.now(dt.timezone.utc).date())
        if last:
            print(f'Tarihler {shift_days} gün ileri kaydırılıyor: verinin son günü {last} → '
                  f'{last + dt.timedelta(days=shift_days)} (kapatmak için --no-shift)')
    print(f'Toplu yükleme: {data_dir}')
    print(f'  ODBC, {csv_loader.BATCH_ROWS} satırlık batch INSERT, tablo başına tek transaction')
    conn.autocommit = False
    cur.execute('SET ROLE tonearm_owner')
    try:
        csv_loader.load_all(conn, cur, data_dir, shift_days, 'tonearm_owner')
    except csv_loader.LoadError as e:
        raise SystemExit(f'\nVeri yüklenemedi: {e}\n'
                         f"Veritabanı yarım kaldı; CSV'yi düzeltip --reset ile yeniden kurun.") from None

    # ---- 5-6) indeksler ve yetkiler ----
    conn.autocommit = True
    cur.execute('SET ROLE tonearm_owner')
    print('İndeksler ve yetkiler')
    run_file(cur, '04_indexes.sql')
    run_file(cur, '05_security.sql')
    t0 = time.perf_counter()
    # VACUUM: görünürlük haritası → indeks-yalnız taramalar tabloya dönmez; ANALYZE: planlayıcı istatistikleri
    for table in csv_loader.LOAD_ORDER:
        cur.execute(f'VACUUM (ANALYZE) {table}')
    print(f'  VACUUM (ANALYZE)         {time.perf_counter() - t0:6.2f} sn')
    conn.close()

    # ---- 7) backend bağlantı ayarları ----
    write_env({
        'DB_DRIVER': odbc_driver(),
        'DB_HOST': args.host,
        'DB_PORT': args.port,
        'DB_NAME': DB_NAME,
        'DB_USER': APP_USER,
        'DB_PASSWORD': app_pw,
        'SECRET_KEY': env.get('SECRET_KEY') or secrets.token_urlsafe(32),
    })
    print(f'backend/.env yazıldı (uygulama kullanıcısı: {APP_USER})')
    print(f'Bitti: {time.perf_counter() - t_all:.1f} sn')


if __name__ == '__main__':
    # Çıktı dosyaya/boruya yönlendirilince Windows cp1254'e düşer ve '→' gibi karakterlerde çöker
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding='utf-8')
    main()
