"""
Tonearm — sentetik veri üretici
===============================
database/data/ klasöründeki 15 CSV dosyasını (946.456 satır) üretir; setup.py bu dosyaları
csv_loader.py ile yükler. Tohum sabittir (SEED = 42): betik her çalıştığında aynı dosyaları,
bayt bayt aynı içerikle yazar.

Kullanım (proje kökünden, backend sanal ortamının Python'ıyla; numpy requirements.txt'tedir):
    backend\\.venv\\Scripts\\python database\\generate_data.py
    --out <klasör>   çıktı klasörü (varsayılan database/data)

Veri hacmi
  users 5.000 · artists 1.000 · genres 40 (10 üst tür, 30 alt tür) · releases 4.000
  ratings 150.000 · reviews 30.000 · review_likes 60.000 · user_lists 8.000 · follows 40.000
  listening_log 500.000 (ana işlem tablosu). Bağlantı tablolarının (release_artists, release_genres,
  tracks, track_artists, list_items) satır sayısı rastgele üretimden çıkar.

Dağılımlar
  - Popüler yayınlar daha çok puan alır, bazı kullanıcılar ve şarkılar daha çok dinlenir
    (Zipf benzeri ağırlıklar, karıştırılmış sırayla).
  - Puanlar ortalaması 7, standart sapması 1,8 olan normal dağılımdan alınıp 1–10'a kırpılır.
  - Yorumlar puan verilmiş (kullanıcı, yayın) çiftlerinin alt kümesidir; %2'si moderatörce gizlidir.
  - Kimse kendini takip etmez ve kendi yorumunu beğenmez; (kullanıcı, yayın) gibi tekil çiftler
    tekrarsız örneklenir.
  - Kullanıcılar 2023'te kaydolur; puan, yorum, liste ve takipler 1 Ocak 2024'ten, dinlemeler
    1 Ocak 2025'ten 15 Kasım 2026'ya kadardır. Dinlemeler kronolojiktir (log_id zamanla artar).
  - Kullanıcı adı ad + soyad + id; şifre özeti kullanıcı adının tuzsuz SHA-256'sıdır
    (şifre = kullanıcı adı). 1 numaralı kullanıcı yönetici, 2–4 moderatör.

CSV biçimi csv_loader.py'nin beklediği gibidir: UTF-8, ilk satır kolon adları, NULL için \\N,
boolean için 1/0, zaman YYYY-MM-DD HH:MM:SS, tarih YYYY-MM-DD.
Yazılan dosyalar sonda doğrulanır: birincil anahtarlar, UNIQUE çiftler ve puan aralığı.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import sys
import time
from pathlib import Path

try:
    import numpy as np
except ImportError:
    sys.exit('numpy gerekli: backend\\.venv\\Scripts\\python -m pip install -r backend\\requirements.txt')

HERE = Path(__file__).resolve().parent
DATA_DIR = HERE / 'data'

SEED = 42
U, A, G, R = 5000, 1000, 40, 4000          # kullanıcı, sanatçı, tür, yayın
N_RATINGS, N_REVIEWS, N_LIKES = 150_000, 30_000, 60_000
N_LISTS, N_FOLLOWS, N_LOG = 8_000, 40_000, 500_000
NULL = r'\N'


# --------------------------------------------------------------------------------------
# Zaman yardımcıları (saniye cinsinden Unix zamanı)
# --------------------------------------------------------------------------------------
def epoch(s):
    return int(np.datetime64(s, 's').astype('int64'))


USER_START, USER_END = epoch('2023-01-01'), epoch('2024-01-01')
ACT_START, END = epoch('2024-01-01'), epoch('2026-11-16')    # END hariç: son gün 15 Kasım 2026
LOG_START = epoch('2025-01-01')


def ts_str(sec):
    a = np.asarray(sec, dtype='int64').astype('datetime64[s]')
    return np.char.replace(np.datetime_as_string(a, unit='s'), 'T', ' ').tolist()


def date_str(days):
    a = np.asarray(days, dtype='int64').astype('datetime64[D]')
    return np.datetime_as_string(a, unit='D').tolist()


# --------------------------------------------------------------------------------------
# Örnekleme yardımcıları — hepsi aynı üreteci (rng) sırayla kullanır. Çağrı sırası değişirse
# veri de değişir; bu yüzden main()'deki adımların sırası korunmalıdır.
# --------------------------------------------------------------------------------------
def pick(rng, pool, n):
    return rng.choice(np.array(pool), n).tolist()


def zipf_w(rng, n, s):
    """n öğe için 1/k^s ağırlıkları, rastgele sırayla (popülerlik sıralaması id'den bağımsız)."""
    w = rng.permutation(1.0 / np.arange(1, n + 1) ** s)
    return w / w.sum()


def sample_pairs(rng, n, na, nb, wa=None, wb=None, forbid_equal=False):
    """1..na × 1..nb aralığından n tane tekrarsız (a, b) çifti."""
    m = int(n * 1.5) + 1000
    while True:
        a = rng.choice(na, m, p=wa) + 1
        b = rng.choice(nb, m, p=wb) + 1
        if forbid_equal:
            k = a != b
            a, b = a[k], b[k]
        code = a.astype('int64') * (nb + 1) + b
        _, idx = np.unique(code, return_index=True)
        if len(idx) >= n:
            break
        m *= 2
    idx = rng.permutation(idx)[:n]
    return a[idx], b[idx]


def write(out: Path, name, header, rows):
    with open(out / f'{name}.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f, lineterminator='\n')
        w.writerow(header)
        w.writerows(rows)
    print(f'  {name:16s} {len(rows):>9,} satır')


# --------------------------------------------------------------------------------------
# Sözlükler. Metinler veri setindeki hâliyle (çoğu Türkçe karaktersiz) korunur; değiştirmek
# CSV'leri değiştirir.
# --------------------------------------------------------------------------------------
FIRST = ['Ayse', 'Mehmet', 'Elif', 'Can', 'Zeynep', 'Emre', 'Deniz', 'Selin', 'Burak', 'Ece',
         'Mert', 'Defne', 'Kerem', 'Ada', 'Onur', 'Irem', 'Baran', 'Naz', 'Arda', 'Lara',
         'Efe', 'Mina', 'Tolga', 'Su', 'Kaan', 'Ceren', 'Yigit', 'Duru', 'Berk', 'Ilayda']
LAST = ['Yilmaz', 'Kaya', 'Demir', 'Celik', 'Sahin', 'Ozturk', 'Arslan', 'Dogan', 'Kilic',
        'Aydin', 'Erdem', 'Polat', 'Koc', 'Tas', 'Gunes', 'Aksoy', 'Yildiz', 'Cetin', 'Bulut', 'Kurt']
COUNTRIES = ['TR', 'US', 'GB', 'DE', 'FR', 'SE', 'JP', 'BR', 'CA', 'AU', 'ES', 'IT']
BIOS = ['Gece dinlemeleri icin plak biriktiriyorum.', 'Indie ve elektronik muzik tutkunu.',
        'Her hafta bir albumu detayli dinlerim.', 'Konser gezgini, playlist koleksiyoncusu.',
        'Caz ve soul ile uyanirim.', 'Muzik yazarligi hobim.']
ADJ = ['Velvet', 'Neon', 'Silent', 'Golden', 'Broken', 'Electric', 'Paper', 'Midnight', 'Crystal',
       'Wild', 'Hollow', 'Lunar', 'Rusty', 'Scarlet', 'Distant', 'Amber', 'Fading', 'Northern']
NOUN = ['Echoes', 'Tigers', 'Gardens', 'Signals', 'Rivers', 'Machines', 'Shadows', 'Letters',
        'Satellites', 'Horizons', 'Foxes', 'Engines', 'Dreams', 'Harbors', 'Wolves', 'Mirrors']
TITLE_W = ['Night', 'Light', 'Rain', 'Fire', 'Ocean', 'Road', 'Glass', 'Summer', 'Winter', 'Dust',
           'Gold', 'Smoke', 'Dance', 'Silence', 'Memory', 'Storm', 'Garden', 'Moon', 'City', 'Wire']
LABELS = ['Northwind Records', 'Blue Door', 'Parlor Sound', 'Atlas Music', 'Static Bloom',
          'Harbor Lane', 'Redwood Audio', 'Paper Moon']
SENT = ['Uretim cok temiz ve dengeli.', 'Ilk sarkidan itibaren icine ceken bir albüm.',
        'Sozler biraz zayif ama melodiler harika.', 'Her dinlemede yeni bir detay buluyorum.',
        'Beklentimin altinda kaldi.', 'Yilin en iyi islerinden biri.', 'Ikinci yarisi daha guclu.',
        'Canli calinca daha da iyi olacagina eminim.', 'Prodüksiyon biraz fazla parlatilmis.',
        'Bas hatlari muhtesem.', 'Kapak tasarimi da en az muzik kadar basarili.',
        'Tekrar tekrar dinlenebilir.']
LIST_T = ['Gece Surusu', 'Calisirken', 'Yaz 2025', 'Favori Albumler', 'Yeni Kesifler',
          'Nostalji', 'Hafta Sonu', 'Odaklanma', 'Yolculuk', 'Sakin Aksamlar']
TOP = ['Rock', 'Pop', 'Hip Hop', 'Electronic', 'Jazz', 'Classical', 'Metal', 'Folk', 'R&B', 'Reggae']
CHILD = [('Indie Rock', 1), ('Hard Rock', 1), ('Punk', 1), ('Alternative', 1), ('Synth Pop', 2),
         ('Dance Pop', 2), ('K-Pop', 2), ('Trap', 3), ('Boom Bap', 3), ('Lo-Fi Hip Hop', 3),
         ('House', 4), ('Techno', 4), ('Ambient', 4), ('Drum and Bass', 4), ('Bebop', 5),
         ('Smooth Jazz', 5), ('Jazz Fusion', 5), ('Baroque', 6), ('Romantic', 6), ('Minimalism', 6),
         ('Thrash Metal', 7), ('Black Metal', 7), ('Doom Metal', 7), ('Bluegrass', 8),
         ('Singer-Songwriter', 8), ('Neo Soul', 9), ('Contemporary R&B', 9), ('Funk', 9),
         ('Dub', 10), ('Ska', 10)]
MODS = [2, 3, 4]                             # moderatör kullanıcıların id'leri


# --------------------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(description='Tonearm sentetik verisini (15 CSV) üretir.')
    ap.add_argument('--out', default=str(DATA_DIR), help='çıktı klasörü (varsayılan database/data)')
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    rng = np.random.default_rng(SEED)
    t0 = time.perf_counter()
    print(f'Üretiliyor (SEED={SEED}): {out}')

    # ---- users ----
    u_created = rng.integers(USER_START, USER_END, U)
    u_cc = pick(rng, COUNTRIES, U)
    u_first, u_last = pick(rng, FIRST, U), pick(rng, LAST, U)
    u_bio = [b if x < 0.7 else NULL for b, x in zip(pick(rng, BIOS, U), rng.random(U))]
    u_active = (rng.random(U) < 0.97).astype(int)
    users = []
    for i in range(U):
        uid = i + 1
        uname = f'{u_first[i].lower()}{u_last[i].lower()}{uid}'
        role = 'admin' if uid == 1 else ('moderator' if uid <= 4 else 'user')
        users.append([uid, uname, f'{uname}@tonearm.test', hashlib.sha256(uname.encode()).hexdigest(),
                      f'{u_first[i]} {u_last[i]}', u_bio[i], u_cc[i], role,
                      int(u_active[i]) if uid > 4 else 1, ts_str([u_created[i]])[0]])
    write(out, 'users', ['user_id', 'username', 'email', 'password_hash', 'display_name', 'bio',
                         'country', 'role', 'is_active', 'created_at'], users)

    # ---- artists ----
    a_name = [f'{a} {n}' for a, n in zip(pick(rng, ADJ, A), pick(rng, NOUN, A))]
    a_cc = pick(rng, COUNTRIES, A)
    a_year = rng.integers(1960, 2023, A)
    a_bio = [NULL if x < 0.5 else 'Bagimsiz sahnede taninan topluluk.' for x in rng.random(A)]
    write(out, 'artists', ['artist_id', 'name', 'country', 'formed_year', 'bio'],
          [[i + 1, a_name[i], a_cc[i], int(a_year[i]), a_bio[i]] for i in range(A)])

    # ---- genres: 10 üst tür, 30 alt tür (parent_genre_id) ----
    genres = [[i + 1, n, NULL] for i, n in enumerate(TOP)]
    genres += [[11 + i, n, p] for i, (n, p) in enumerate(CHILD)]
    assert len(genres) == G
    write(out, 'genres', ['genre_id', 'name', 'parent_genre_id'], genres)

    # ---- releases, release_artists, release_genres ----
    r_type = rng.choice(['ALBUM', 'EP', 'SINGLE'], R, p=[0.6, 0.2, 0.2]).tolist()
    r_days = rng.integers(epoch('1965-01-01') // 86400, epoch('2026-10-31') // 86400, R)
    r_date = date_str(r_days)
    r_title = [f'{a} {b}' for a, b in zip(pick(rng, TITLE_W, R), pick(rng, TITLE_W, R))]
    r_label = [NULL if x < 0.1 else lb for lb, x in zip(pick(rng, LABELS, R), rng.random(R))]
    write(out, 'releases', ['release_id', 'title', 'release_type', 'release_date', 'label', 'cover_url',
                            'created_by'],
          [[i + 1, r_title[i], r_type[i], r_date[i], r_label[i],
            f'https://covers.tonearm.test/{i + 1}.jpg', 1] for i in range(R)])

    primary = rng.integers(1, A + 1, R)                 # her yayının ana sanatçısı
    ra_rows, ra_second = [], rng.random(R) < 0.15       # %15'inde ikinci sanatçı
    for i in range(R):
        ra_rows.append([i + 1, int(primary[i]), 1])
        if ra_second[i]:
            s = int(rng.integers(1, A + 1))
            while s == primary[i]:
                s = int(rng.integers(1, A + 1))
            ra_rows.append([i + 1, s, 0])
    write(out, 'release_artists', ['release_id', 'artist_id', 'is_primary'], ra_rows)

    rg_rows = []
    for i in range(R):                                  # yayın başına 1–3 tür
        for g in rng.choice(G, int(rng.integers(1, 4)), replace=False):
            rg_rows.append([i + 1, int(g) + 1])
    write(out, 'release_genres', ['release_id', 'genre_id'], rg_rows)

    # ---- tracks, track_artists ----
    tracks, ta_rows, tid = [], [], 0
    for i in range(R):
        t = r_type[i]                                   # albüm 10–16, EP 4–6, single 1–2 şarkı
        n = int(rng.integers(10, 17) if t == 'ALBUM' else rng.integers(4, 7) if t == 'EP' else rng.integers(1, 3))
        for no in range(1, n + 1):
            tid += 1
            w1, w2 = rng.choice(TITLE_W, 2)
            tracks.append([tid, i + 1, no, f'{w1} {w2}', int(rng.integers(120, 421))])
            ta_rows.append([tid, int(primary[i]), 'main'])
            if rng.random() < 0.10:                     # %10'unda konuk sanatçı
                f_ = int(rng.integers(1, A + 1))
                while f_ == primary[i]:
                    f_ = int(rng.integers(1, A + 1))
                ta_rows.append([tid, f_, 'featured'])
    T = tid
    write(out, 'tracks', ['track_id', 'release_id', 'track_no', 'title', 'duration_sec'], tracks)
    write(out, 'track_artists', ['track_id', 'artist_id', 'role'], ta_rows)

    # ---- ratings ----
    pop_r = zipf_w(rng, R, 0.6)
    ru, rr = sample_pairs(rng, N_RATINGS, U, R, wb=pop_r)
    score = np.clip(np.rint(rng.normal(7.0, 1.8, N_RATINGS)), 1, 10).astype(int)
    rated_at = rng.integers(ACT_START, END, N_RATINGS)
    write(out, 'ratings', ['rating_id', 'user_id', 'release_id', 'score', 'rated_at'],
          [[i + 1, int(ru[i]), int(rr[i]), int(score[i]), s] for i, s in enumerate(ts_str(rated_at))])

    # ---- reviews: puan verenlerin alt kümesi, puandan sonraki 30 gün içinde ----
    sel = rng.choice(N_RATINGS, N_REVIEWS, replace=False)
    rev_u, rev_r = ru[sel], rr[sel]
    rev_created = np.minimum(rated_at[sel] + rng.integers(0, 30 * 86400, N_REVIEWS), END)
    rev_removed = rng.random(N_REVIEWS) < 0.02
    rev_by = rng.choice(MODS, N_REVIEWS)
    rev_body = [' '.join(rng.choice(SENT, int(k), replace=False)) for k in rng.integers(1, 4, N_REVIEWS)]
    write(out, 'reviews', ['review_id', 'user_id', 'release_id', 'body', 'created_at', 'is_removed',
                           'removed_by'],
          [[i + 1, int(rev_u[i]), int(rev_r[i]), rev_body[i], c, int(rev_removed[i]),
            int(rev_by[i]) if rev_removed[i] else NULL] for i, c in enumerate(ts_str(rev_created))])

    # ---- review_likes ----
    lu, lr = sample_pairs(rng, N_LIKES + 1000, U, N_REVIEWS, wb=zipf_w(rng, N_REVIEWS, 0.7))
    k = lu != rev_u[lr - 1]                             # kimse kendi yorumunu beğenmez
    lu, lr = lu[k][:N_LIKES], lr[k][:N_LIKES]
    assert len(lu) == N_LIKES
    liked = np.minimum(rev_created[lr - 1] + rng.integers(0, 60 * 86400, N_LIKES), END)
    write(out, 'review_likes', ['user_id', 'review_id', 'liked_at'],
          [[int(lu[i]), int(lr[i]), s] for i, s in enumerate(ts_str(liked))])

    # ---- user_lists, list_items ----
    l_user = rng.integers(1, U + 1, N_LISTS)
    l_created = rng.integers(ACT_START, END, N_LISTS)
    l_title = pick(rng, LIST_T, N_LISTS)
    l_desc = [NULL if x < 0.5 else 'Kisisel secki.' for x in rng.random(N_LISTS)]
    l_pub = (rng.random(N_LISTS) < 0.8).astype(int)
    write(out, 'user_lists', ['list_id', 'user_id', 'title', 'description', 'is_public', 'created_at'],
          [[i + 1, int(l_user[i]), l_title[i], l_desc[i], int(l_pub[i]), c]
           for i, c in enumerate(ts_str(l_created))])
    li_rows = []
    for i in range(N_LISTS):                            # liste başına 3–12 farklı yayın
        n = int(rng.integers(3, 13))
        rels = rng.choice(R, n, replace=False) + 1
        added = ts_str(np.minimum(l_created[i] + rng.integers(0, 90 * 86400, n), END))
        for pos in range(n):
            li_rows.append([i + 1, int(rels[pos]), pos + 1, added[pos]])
    write(out, 'list_items', ['list_id', 'release_id', 'position', 'added_at'], li_rows)

    # ---- follows: kimse kendini takip etmez ----
    fa, fb = sample_pairs(rng, N_FOLLOWS, U, U, wb=zipf_w(rng, U, 0.5), forbid_equal=True)
    f_at = ts_str(rng.integers(ACT_START, END, N_FOLLOWS))
    write(out, 'follows', ['follower_id', 'followed_id', 'followed_at'],
          [[int(fa[i]), int(fb[i]), f_at[i]] for i in range(N_FOLLOWS)])

    # ---- listening_log: en büyük tablo, kronolojik (log_id zamanla artar) ----
    lg_u = rng.choice(U, N_LOG, p=zipf_w(rng, U, 0.4)) + 1
    lg_t = rng.choice(T, N_LOG, p=zipf_w(rng, T, 0.7)) + 1
    lg_at = np.sort(rng.integers(LOG_START, END, N_LOG))
    write(out, 'listening_log', ['log_id', 'user_id', 'track_id', 'played_at'],
          [[i + 1, int(lg_u[i]), int(lg_t[i]), s] for i, s in enumerate(ts_str(lg_at))])

    # ---- doğrulama: birincil anahtarlar, UNIQUE çiftler, aralıklar ----
    def uniq(rows, *cols):
        keys = [tuple(r[c] for c in cols) for r in rows]
        assert len(keys) == len(set(keys)), f'tekrar eden anahtar: {cols}'
    uniq(users, 0); uniq(users, 1); uniq(users, 2)
    uniq(tracks, 0); uniq([[t[1], t[2]] for t in tracks], 0, 1)
    uniq(ra_rows, 0, 1); uniq(rg_rows, 0, 1); uniq(ta_rows, 0, 1)
    assert len(set(zip(ru.tolist(), rr.tolist()))) == N_RATINGS
    assert len(set(zip(rev_u.tolist(), rev_r.tolist()))) == N_REVIEWS
    assert len(set(zip(lu.tolist(), lr.tolist()))) == N_LIKES
    assert len(set(zip(fa.tolist(), fb.tolist()))) == N_FOLLOWS and (fa != fb).all()
    assert score.min() >= 1 and score.max() <= 10
    uniq(li_rows, 0, 1); uniq(li_rows, 0, 2)
    assert ru.max() <= U and rr.max() <= R and lg_t.max() <= T

    total = (U + A + G + R + len(ra_rows) + len(rg_rows) + T + len(ta_rows) + N_RATINGS + N_REVIEWS
             + N_LIKES + N_LISTS + len(li_rows) + N_FOLLOWS + N_LOG)
    print(f'  toplam {total:,} satır, 15 dosya, doğrulandı · {time.perf_counter() - t0:.1f} sn')


if __name__ == '__main__':
    # Çıktı dosyaya/boruya yönlendirilince Windows cp1254'e düşer ve '→' gibi karakterlerde çöker
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding='utf-8')
    main()
