"""
Tonearm — indeks performans karşılaştırması (rehber: "sorgu maliyeti analizleri ve indeks performans karşılaştırmaları")
=====================================================================================================================
Her sorgu EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ile iki kez ölçülür:
  • indeksler açık   — normal plan
  • indeksler kapalı — SET LOCAL enable_indexscan / enable_bitmapscan / enable_indexonlyscan = off
                       (indeks silinmez; planlayıcı yalnızca o transaction için indeks kullanamaz)
Her ölçüm 5 kez tekrarlanır, yürütme süresinin ortancası alınır. Sonuç:
  database/benchmark_results.md   (son rapora eklenecek tablo + planlar)

Kullanım (backend/.env'deki uygulama kullanıcısıyla, ODBC üzerinden):
    backend\\.venv\\Scripts\\python database\\benchmark.py
"""
from __future__ import annotations

import datetime as dt
import json
import statistics
import sys
from pathlib import Path

import pyodbc

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'backend'))
import config  # noqa: E402
from reports import REPORTS  # noqa: E402

RUNS = 5
OUT = Path(__file__).resolve().parent / 'benchmark_results.md'

def report_binds(d: dict) -> list:
    """Raporun arayüzdeki varsayılan parametreleri, bind sırasıyla (boş + nullable → NULL)."""
    defaults = {name: (None if nullable and default == '' else default) for name, _t, default, nullable in d['params']}
    return [defaults[k] for k in d['bind']]


def build_queries(uid: int) -> list:
    """Raporlar varsayılan parametreleriyle + uygulamanın sık çalıştırdığı işlem sorguları.
    uid: demo kullanıcısının id'si (config.DEMO_USER)."""
    user = config.DEMO_USER
    return [
        *[(f'Rapor {n} — {d["tech"]}', d['sql'], report_binds(d)) for n, d in REPORTS.items()],
        ('Dinleme günlüğü (kullanıcının son 100 kaydı)',
         'SELECT l.log_id, l.track_id, l.played_at FROM listening_log l WHERE l.user_id = ? '
         'ORDER BY l.played_at DESC LIMIT 100', [uid]),
        ('Rapor 5, tek kullanıcı (aylık trend)', REPORTS[5]['sql'], [user, user]),
        ('Yayın sayfası: şarkı başına dinlenme',
         'SELECT p.track_id, p.play_count FROM v_track_plays p WHERE p.release_id = ?', [1]),
        ('Yayının yorumları (yeniden eskiye)',
         'SELECT review_id, created_at FROM reviews WHERE release_id = ? ORDER BY created_at DESC', [1]),
        ('Takipçi sayısı', 'SELECT count(*) FROM follows WHERE followed_id = ?', [uid]),
        ('Haftanın trend yayınları',
         "SELECT t.release_id, count(*) AS plays FROM listening_log l JOIN tracks t ON t.track_id = l.track_id "
         "WHERE l.played_at >= now() - INTERVAL '7 days' GROUP BY t.release_id ORDER BY plays DESC LIMIT 10", []),
    ]


def indexes_in(plan: dict) -> set:
    found = set()
    if plan.get('Index Name'):
        found.add(plan['Index Name'])
    for child in plan.get('Plans', []):
        found |= indexes_in(child)
    return found


def measure(cur, sql: str, params: list, no_index: bool):
    times, last = [], None
    for _ in range(RUNS):
        cur.execute('SET LOCAL ROLE app_admin')
        if no_index:
            for gname in ('enable_indexscan', 'enable_bitmapscan', 'enable_indexonlyscan'):
                cur.execute(f'SET LOCAL {gname} = off')
        cur.execute('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + sql, params)
        last = json.loads(cur.fetchone()[0])[0]
        times.append(last['Execution Time'])
        cur.connection.rollback()
    cur.execute('SET LOCAL ROLE app_admin')
    if no_index:
        for gname in ('enable_indexscan', 'enable_bitmapscan', 'enable_indexonlyscan'):
            cur.execute(f'SET LOCAL {gname} = off')
    cur.execute('EXPLAIN (ANALYZE, BUFFERS) ' + sql, params)
    text = '\n'.join(r[0] for r in cur.fetchall())
    cur.connection.rollback()
    plan = last['Plan']
    return {'cost': plan['Total Cost'], 'ms': statistics.median(times), 'indexes': sorted(indexes_in(plan)),
            'buffers': plan.get('Shared Hit Blocks', 0) + plan.get('Shared Read Blocks', 0), 'text': text}


def main():
    conn = pyodbc.connect(config.odbc_connection_string(), autocommit=False)
    cur = conn.cursor()
    cur.execute('SET LOCAL ROLE app_admin')
    counts = {t: cur.execute(f'SELECT count(*) FROM {t}').fetchone()[0]
              for t in ('listening_log', 'ratings', 'review_likes', 'follows', 'reviews', 'users', 'tracks')}
    version = cur.execute('SELECT version()').fetchone()[0]
    uid = cur.execute('SELECT user_id FROM users WHERE username = ?', config.DEMO_USER).fetchone()[0]
    conn.rollback()

    rows = []
    print(f'{"sorgu":<46} {"maliyet (açık / kapalı)":>26} {"süre ms (açık / kapalı)":>26}  kat')
    for name, sql, params in build_queries(uid):
        on = measure(cur, sql, params, no_index=False)
        off = measure(cur, sql, params, no_index=True)
        speed = off['ms'] / on['ms'] if on['ms'] else 0
        rows.append((name, sql, params, on, off, speed))
        print(f'{name[:46]:<46} {on["cost"]:>12,.0f} / {off["cost"]:>11,.0f} {on["ms"]:>12.2f} / {off["ms"]:>11.2f}  {speed:5.1f}×')
    conn.close()

    md = [
        '# İndeks performans karşılaştırması',
        '',
        f'Ölçüm: {dt.datetime.now():%Y-%m-%d %H:%M} · {version.split(",")[0]} · ODBC (pyodbc + psqlODBC) · '
        f'her değer {RUNS} çalıştırmanın ortancası.',
        '',
        'Veri hacmi: ' + ', '.join(f'{t} {n:,}' for t, n in counts.items()) + '.',
        '',
        '**Yöntem.** Her sorgu `EXPLAIN (ANALYZE, BUFFERS)` ile iki kez çalıştırıldı. "İndeksler kapalı" sütununda indeksler '
        'silinmedi; planlayıcıya yalnızca o transaction için `enable_indexscan`, `enable_bitmapscan` ve '
        '`enable_indexonlyscan` kapatılarak indeks kullanmaması söylendi. Maliyet, planlayıcının tahmini toplam '
        'maliyetidir (birimsiz); süre gerçek yürütme süresidir.',
        '',
        '| Sorgu | Kullanılan indeks | Maliyet (açık) | Maliyet (kapalı) | Süre ms (açık) | Süre ms (kapalı) | Hızlanma |',
        '|---|---|---:|---:|---:|---:|---:|',
    ]
    for name, _sql, _p, on, off, speed in rows:
        idx = ', '.join(f'`{i}`' for i in on['indexes']) or '— (tablo taraması)'
        md.append(f'| {name} | {idx} | {on["cost"]:,.0f} | {off["cost"]:,.0f} | {on["ms"]:.2f} | {off["ms"]:.2f} | {speed:.1f}× |')
    md += ['', '## Planlar', '']
    for name, sql, params, on, off, _ in rows:
        md += [f'### {name}', '', '```sql', sql.strip(), '```', f'Parametreler: `{params}`', '',
               '<details><summary>İndeksler açık</summary>', '', '```', on['text'], '```', '</details>', '',
               '<details><summary>İndeksler kapalı</summary>', '', '```', off['text'], '```', '</details>', '']
    OUT.write_text('\n'.join(md) + '\n', encoding='utf-8')
    print(f'\n→ {OUT.relative_to(ROOT)}')


if __name__ == '__main__':
    # Çıktı dosyaya/boruya yönlendirilince Windows cp1254'e düşer ve '→' gibi karakterlerde çöker
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding='utf-8')
    main()
