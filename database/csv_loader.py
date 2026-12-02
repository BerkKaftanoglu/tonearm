"""
Tonearm — CSV veri yükleyici
============================
database/data/<tablo>.csv dosyalarını (generate_data.py üretir) okur, değerleri veritabanındaki
kolon tiplerine çevirir ve ODBC üzerinden toplu (batch) INSERT ile yükler. setup.py çağırır.

CSV biçimi
  - Tablo başına bir dosya: <tablo>.csv, UTF-8. İlk satır kolon adlarıdır (tablodakiyle aynı; sıra serbest).
  - NULL: \\N · boolean: 1/0 (true/false, t/f da olur) · zaman: YYYY-MM-DD HH:MM:SS · tarih: YYYY-MM-DD.
  - id'ler CSV'den olduğu gibi yüklenir; sonra SERIAL dizileri en büyük id'ye ayarlanır.

Kolon tipleri koddan değil, kurulmuş şemadan (information_schema.columns) okunur.

Tarih kaydırma
  Veri sabit bir günde biter. "Son 7 gün" ekranları ve raporları boş kalmasın diye tüm tarih ve zaman
  kolonları aynı sayıda gün ileri kaydırılabilir: en son kayıt dünün tarihine denk gelir. Aralıklar,
  sıralama ve saatler korunur. Kapatmak için: setup.py --no-shift
"""
from __future__ import annotations

import csv
import datetime as dt
import time
from pathlib import Path

import pyodbc

# FK sırası: ebeveyn tablolar önce
LOAD_ORDER = ['genres', 'users', 'artists', 'releases', 'release_artists', 'release_genres', 'tracks',
              'track_artists', 'ratings', 'reviews', 'review_likes', 'user_lists', 'list_items', 'follows',
              'listening_log']
# Kendine referanslı tablolar: üst kayıt alt kayıttan önce yüklenir (tablo, kendi id'si, üst id)
SELF_REF = {'genres': ('genre_id', 'parent_genre_id')}
NULL = '\\N'
BATCH_ROWS = 1000
TRUE, FALSE = {'1', 't', 'true', 'y', 'yes'}, {'0', 'f', 'false', 'n', 'no'}


class LoadError(Exception):
    pass


# --------------------------------------------------------------------------------------
# Şema ve dosya okuma
# --------------------------------------------------------------------------------------
def _kind(data_type: str) -> str:
    if data_type in ('integer', 'smallint', 'bigint'):
        return 'int'
    if data_type == 'boolean':
        return 'bool'
    if data_type.startswith('timestamp'):
        return 'ts'
    if data_type == 'date':
        return 'date'
    return 'text'


def table_columns(cur, table: str) -> dict:
    """{kolon: (tür, NULL olabilir mi, varsayılanı var mı)} — tablo sırasıyla."""
    rows = cur.execute('''SELECT column_name, data_type, is_nullable, column_default
                          FROM information_schema.columns
                          WHERE table_schema = 'public' AND table_name = ?
                          ORDER BY ordinal_position''', table).fetchall()
    return {r[0]: (_kind(r[1]), r[2] == 'YES', r[3] is not None) for r in rows}


def read_csv(path: Path):
    """(başlık, [(satır no, [değerler])]) — satır no dosyadaki satırdır (başlık 1)."""
    if not path.exists():
        raise LoadError(f'{path.name} bulunamadı ({path.parent})')
    with path.open(encoding='utf-8-sig', newline='') as f:
        reader = csv.reader(f)
        try:
            header = [h.strip() for h in next(reader)]
        except StopIteration:
            raise LoadError(f'{path.name} boş') from None
        records = []
        for values in reader:
            if not values:
                continue
            if len(values) != len(header):
                raise LoadError(f'{path.name} satır {reader.line_num}: {len(values)} değer var, başlıkta '
                                f'{len(header)} kolon var')
            records.append((reader.line_num, values))
    return header, records


def check_header(table: str, header: list, cols: dict):
    unknown = [h for h in header if h not in cols]
    if unknown:
        raise LoadError(f'{table}.csv: tabloda olmayan kolon(lar): {", ".join(unknown)}')
    missing = [c for c, (_, nullable, has_default) in cols.items()
               if c not in header and not nullable and not has_default]
    if missing:
        raise LoadError(f'{table}.csv: zorunlu kolon(lar) eksik: {", ".join(missing)}')
    if len(set(header)) != len(header):
        raise LoadError(f'{table}.csv: aynı kolon iki kez var')


# --------------------------------------------------------------------------------------
# Tarih kaydırma
# --------------------------------------------------------------------------------------
def latest_day(data_dir: Path, schema: dict) -> dt.date | None:
    """Tüm tarih/zaman kolonlarındaki en son gün. ISO biçimli metinler sözlük sırasıyla
    karşılaştırılabildiği için önce metin olarak en büyük değer bulunur, sonra çözümlenir."""
    best = None
    for table in LOAD_ORDER:
        header, records = read_csv(data_dir / f'{table}.csv')
        idx = [(i, schema[table][h][0]) for i, h in enumerate(header) if schema[table].get(h, ('',))[0] in ('ts', 'date')]
        for i, kind in idx:
            vals = [v[i] for _, v in records if v[i] not in (NULL, '')]
            if not vals:
                continue
            top = max(vals)
            try:
                # gece yarısında biten veri (ör. 2026-11-16 00:00:00) bir önceki güne sayılır
                day = (dt.datetime.fromisoformat(top) - dt.timedelta(microseconds=1)).date() if kind == 'ts' \
                    else dt.date.fromisoformat(top)
            except ValueError:
                continue                                  # hatalı değer: yükleme sırasında satırıyla raporlanır
            best = day if best is None or day > best else best
    return best


def shift_days_for(last: dt.date | None, today: dt.date) -> int:
    """En son kayıt dünün tarihine gelsin diye gereken gün sayısı (veri gelecekteyse 0)."""
    if last is None:
        return 0
    return max(0, (today - dt.timedelta(days=1) - last).days)


# --------------------------------------------------------------------------------------
# Dönüştürme ve yükleme
# --------------------------------------------------------------------------------------
def convert(table: str, header: list, records: list, cols: dict, shift: dt.timedelta) -> list:
    kinds = [cols[h][0] for h in header]
    out = []
    for line, values in records:
        row = []
        for col, kind, v in zip(header, kinds, values):
            try:
                if v == NULL or (v == '' and kind != 'text'):
                    row.append(None)
                elif kind == 'int':
                    row.append(int(v))
                elif kind == 'bool':
                    low = v.strip().lower()
                    if low not in TRUE and low not in FALSE:
                        raise ValueError
                    row.append(low in TRUE)
                elif kind == 'ts':
                    row.append(dt.datetime.fromisoformat(v) + shift)
                elif kind == 'date':
                    row.append(dt.date.fromisoformat(v) + shift)
                else:
                    row.append(v)
            except ValueError:
                raise LoadError(f'{table}.csv satır {line}, kolon {col}: {v!r} bir {kind} değeri değil') from None
        out.append((line, row))
    if table in SELF_REF:
        out = _parents_first(out, header, *SELF_REF[table])
    return out


def _parents_first(rows: list, header: list, id_col: str, parent_col: str) -> list:
    i, p = header.index(id_col), header.index(parent_col)
    by_id = {r[i]: (line, r) for line, r in rows}
    done, ordered = set(), []

    def visit(key, depth=0):
        if key in done or key not in by_id or depth > len(rows):
            return
        line, r = by_id[key]
        visit(r[p], depth + 1)                            # önce üst kayıt
        done.add(key)
        ordered.append((line, r))

    for _, r in rows:
        visit(r[i])
    return ordered


def insert_rows(cur, table: str, header: list, rows: list):
    """Çok satırlı parametreli INSERT, BATCH_ROWS satırlık paketler. Her paket bir SAVEPOINT içindedir:
    paket hata verirse satır satır denenip hatalı CSV satırı bulunur ve raporlanır."""
    one = '(' + ','.join('?' * len(header)) + ')'
    head = f'INSERT INTO {table} ({", ".join(header)}) VALUES '
    for start in range(0, len(rows), BATCH_ROWS):
        chunk = rows[start:start + BATCH_ROWS]
        cur.execute('SAVEPOINT batch')
        try:
            cur.execute(head + ','.join([one] * len(chunk)), [v for _, r in chunk for v in r])
            cur.execute('RELEASE SAVEPOINT batch')
            continue
        except pyodbc.Error as batch_error:
            cur.execute('ROLLBACK TO SAVEPOINT batch')
            first_error = batch_error
        for line, r in chunk:                             # hatalı satırı bul
            cur.execute('SAVEPOINT one_row')
            try:
                cur.execute(head + one, r)
                cur.execute('RELEASE SAVEPOINT one_row')
            except pyodbc.Error as e:
                raise LoadError(f'{table}.csv satır {line}: {_db_message(e)}') from None
        raise LoadError(f'{table}: paket yüklenemedi: {_db_message(first_error)}')


def _db_message(e: pyodbc.Error) -> str:
    text = e.args[1] if len(e.args) > 1 else str(e)
    text = text.split('ERROR:', 1)[-1]
    return ' '.join(text.replace(';', '\n').split('\n')[0:2]).strip()


def reset_sequences(cur):
    """id'ler CSV'den geldiği için SERIAL dizileri en büyük id'ye ayarlanır (yeni kayıtlar çakışmasın)."""
    for t, c in cur.execute('''SELECT table_name, column_name FROM information_schema.columns
                               WHERE table_schema = 'public' AND column_default LIKE 'nextval(%' ''').fetchall():
        cur.execute(f"SELECT setval(pg_get_serial_sequence('{t}', '{c}'), COALESCE(max({c}), 1), "
                    f"max({c}) IS NOT NULL) FROM {t}")


def load_all(conn, cur, data_dir: Path, shift_days: int, role: str, log=print) -> int:
    """Tüm tabloları FK sırasıyla yükler; her tablo tek transaction (COMMIT). Toplam satır sayısını döndürür."""
    shift = dt.timedelta(days=shift_days)
    total, t_all = 0, time.perf_counter()
    for table in LOAD_ORDER:
        t0 = time.perf_counter()
        cols = table_columns(cur, table)
        header, records = read_csv(data_dir / f'{table}.csv')
        check_header(table, header, cols)
        rows = convert(table, header, records, cols, shift)
        try:
            insert_rows(cur, table, header, rows)
        except LoadError:
            conn.rollback()
            raise
        conn.commit()                                     # COMMIT — tablo yüklendi
        cur.execute(f'SET ROLE {role}')                   # yeni transaction için rol
        took = time.perf_counter() - t0
        total += len(rows)
        log(f'  {table:<16} {len(rows):>8,} satır  {took:6.2f} sn  ({len(rows) / max(took, 1e-6):>9,.0f} satır/sn)')
    reset_sequences(cur)
    conn.commit()
    log(f'  toplam {total:,} satır, {time.perf_counter() - t_all:.1f} sn')
    return total
