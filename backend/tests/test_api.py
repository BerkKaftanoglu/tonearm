"""
Tonearm — uçtan uca API testleri (tarayıcı → HTTP → Flask → ODBC → PostgreSQL)
==============================================================================
Çalışan backend'e karşı çalışır; yalnızca standart kütüphane kullanır.
    backend\\.venv\\Scripts\\python backend\\app.py            (ayrı terminalde)
    backend\\.venv\\Scripts\\python backend\\tests\\test_api.py [--base http://127.0.0.1:8080]

Testler kendi geçici kullanıcısını/yayınını/türünü oluşturur ve sonunda siler; yüklenen verideki
kayıtlar yalnızca okunur ya da eski hâline döndürülür. Demo hesapları backend/config.py → DEMO_*
(bu veri setinde şifre = kullanıcı adı).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import random
import sys
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import config  # noqa: E402

USER, MOD, ADMIN = config.DEMO_USER, config.DEMO_MODERATOR, config.DEMO_ADMIN
BASE = 'http://127.0.0.1:8080'
results = []


def call(method, path, body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header('Accept', 'application/json')
    if data is not None:
        req.add_header('Content-Type', 'application/json')
    if token:
        req.add_header('Authorization', 'Bearer ' + token)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw)
        except ValueError:
            return e.code, {'message': raw.decode(errors='replace')[:200]}


def check(name, cond, detail=''):
    results.append(bool(cond))
    print(('ok    ' if cond else 'FAIL  ') + name + (f'  — {detail}' if detail and not cond else ''))
    return cond


def expect(name, res, status):
    st, js = res
    msg = js.get('message') if isinstance(js, dict) else ''
    ok = st == status
    results.append(ok)
    print(('ok    ' if ok else 'FAIL  ') + f'{name} → {st}' + (f'  {msg}' if msg else '') +
          ('' if ok else f'  (beklenen {status})'))
    return js


def login(name):
    st, js = call('POST', '/api/auth/login', {'login': name, 'password': name})
    assert st == 200, (name, st, js)
    return js['token']


def main():
    global BASE
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default=BASE)
    BASE = ap.parse_args().base.rstrip('/')

    # ------------------------------------------------------------ misafir okuma uçları
    print('— misafir')
    for path in ['/api/stats/public', '/api/genres', '/api/catalog/facets', '/api/releases?limit=5',
                 '/api/releases?genre_id=1&type=ALBUM&sort=top', '/api/releases?q=night&sort=az',
                 '/api/releases/1', '/api/releases/1/reviews', '/api/releases/1/reviews?sort=new', '/api/artists',
                 '/api/artists/1', '/api/search?q=gece', '/api/search?q=zzzz', '/api/charts/top?min_ratings=50',
                 '/api/charts/trending?days=7', '/api/reviews/popular', '/api/users', f'/api/users?q={USER}',
                 f'/api/users/{USER}', f'/api/users/{USER}/ratings', f'/api/users/{USER}/reviews',
                 f'/api/users/{USER}/lists', f'/api/users/{USER}/listens', f'/api/users/{USER}/followers',
                 f'/api/users/{USER}/following', '/api/lists/1']:
        expect('GET ' + path, call('GET', path), 200)
    st, rel = call('GET', '/api/releases/1')
    check('yayın detayı: şarkılar, dağılım, dinlenme', rel['tracks'] and len(rel['rating_distribution']) == 10
          and rel['listen_count'] > 0)
    expect('olmayan yayın', call('GET', '/api/releases/999999'), 404)
    expect('olmayan endpoint', call('GET', '/api/yok'), 404)
    expect('misafir → oturum gerektiren uç', call('GET', '/api/me/feed'), 401)
    expect('yanlış şifre', call('POST', '/api/auth/login', {'login': USER, 'password': 'x'}), 401)
    st, stats = call('GET', '/api/stats/public')
    check(f'listening_log ≥ 250.000 satır ({stats["listens"]:,})', stats['listens'] >= 250_000)

    demo, mod, admin = login(USER), login(MOD), login(ADMIN)
    check('trending (son 7 gün) dolu', len(call('GET', '/api/charts/trending?days=7')[1]) > 0)

    # ------------------------------------------------------------ kullanıcı okuma uçları
    print(f'— kullanıcı ({USER})')
    for path in ['/api/auth/me', '/api/me/lists', '/api/me/listens', '/api/me/listens?from=2026-01-01T00:00:00Z',
                 '/api/me/feed', '/api/me/feed?type=listen', '/api/me/feed/top-tracks', '/api/me/stats',
                 '/api/me/stats?range=30d', '/api/me/stats?range=all', '/api/me/similar', '/api/me/similar?min_score=7']:
        expect('GET ' + path, call('GET', path, token=demo), 200)
    st, me = call('GET', '/api/auth/me', token=demo)
    check('me: password_hash dışarı çıkmaz', 'password_hash' not in me and me['username'] == USER and me['email'])
    st, feed = call('GET', '/api/me/feed', token=demo)
    check('akış dolu', feed['following_count'] > 0 and len(feed['items']) > 0)
    st, mine = call('GET', '/api/me/lists', token=demo)
    private = [x['list_id'] for x in mine if not x['is_public']]
    check('demo kullanıcısının gizli listesi var', private, mine)
    expect('gizli liste: sahibi görür', call('GET', f'/api/lists/{private[0]}', token=demo), 200)
    expect('gizli liste: misafir göremez', call('GET', f'/api/lists/{private[0]}'), 403)
    expect('kullanıcı → yönetici ucu', call('GET', '/api/admin/overview', token=demo), 403)

    # ------------------------------------------------------------ yönetici okuma uçları + raporlar
    print('— yönetici')
    for path in ['/api/admin/overview', '/api/admin/users', '/api/admin/users?status=inactive&role=user',
                 '/api/admin/reviews', '/api/admin/reviews?status=removed']:
        expect('GET ' + path, call('GET', path, token=admin), 200)
    expect('moderatör → moderasyon', call('GET', '/api/admin/reviews', token=mod), 200)
    expect('moderatör → kullanıcı yönetimi', call('GET', '/api/admin/users', token=mod), 403)
    for n, q in [(1, 'min_ratings=50'), (2, f'username={USER}&days=7'), (3, 'min_ratings=20&top_n=3'),
                 (4, 'min_score=8&min_common=4'), (4, 'min_score=8&release_type=album&min_common=4'),
                 (5, 'username='), (5, f'username={USER}')]:
        st, js = call('GET', f'/api/admin/reports/{n}?{q}', token=admin)
        check(f'rapor {n} ({q}) → {len(js["rows"]) if st == 200 else st} satır', st == 200 and len(js['rows']) > 0)
    st, ex = call('GET', f'/api/admin/reports/2/explain?username={USER}&days=7', token=admin)
    check('EXPLAIN: indeksli ve indekssiz plan', st == 200 and ex['with_index']['total_cost'] and
          ex['without_index']['total_cost'] and 'Execution Time' in ex['with_index']['plan'],
          str(ex)[:200])
    if st == 200:
        print(f'      rapor 2 maliyet: indeksli {ex["with_index"]["total_cost"]:.0f} '
              f'({ex["with_index"]["execution_ms"]:.1f} ms) / indekssiz {ex["without_index"]["total_cost"]:.0f} '
              f'({ex["without_index"]["execution_ms"]:.1f} ms)')

    # ------------------------------------------------------------ geçici kullanıcıyla yazma işlemleri
    print('— yazma işlemleri (geçici kullanıcı)')
    uname = f'apitest_{random.randint(10000, 99999)}'
    st, reg = call('POST', '/api/auth/register', {'username': uname, 'email': uname + '@example.com',
                                                   'password': 'secret1', 'display_name': 'API Test'})
    check('kayıt (register_user, SECURITY DEFINER)', st == 200 and reg['user']['role'] == 'user', reg)
    tok = reg['token']
    expect('UNIQUE kullanıcı adı', call('POST', '/api/auth/register', {'username': uname, 'email': 'x' + uname +
                                                                       '@example.com', 'password': 'secret1'}), 409)
    expect('UNIQUE e-posta', call('POST', '/api/auth/register', {'username': uname + 'x', 'email': uname +
                                                                 '@example.com', 'password': 'secret1'}), 409)
    expect('CHECK puan 1–10', call('PUT', '/api/releases/2/rating', {'score': 11}, tok), 400)
    st, r = call('PUT', '/api/releases/2/rating', {'score': 7}, tok)
    check('puan ver (upsert)', st == 200 and r['score'] == 7)
    st, lst = call('POST', '/api/lists', {'title': 'API test list', 'is_public': False}, tok)
    check('liste oluştur', st == 200)
    lid = lst['list_id']
    expect('özel liste: başka kullanıcı göremez', call('GET', f'/api/lists/{lid}', token=demo), 403)
    st, tx = call('POST', '/api/releases/2/log', {'score': 9, 'review': 'TX1 commit review', 'list_id': lid}, tok)
    check('TX1 COMMIT (ratings + reviews + list_items)', st == 200 and tx['committed'] == ['ratings', 'reviews', 'list_items'], tx)
    expect('TX1 ROLLBACK (yayın zaten listede → PK ihlali)',
           call('POST', '/api/releases/2/log', {'score': 3, 'review': 'should not be saved', 'list_id': lid}, tok), 409)
    st, rel2 = call('GET', '/api/releases/2', token=tok)
    check('TX1 ROLLBACK sonrası puan değişmedi (9)', rel2['my_rating'] == 9, rel2.get('my_rating'))
    st, revs = call('GET', '/api/releases/2/reviews?sort=new', token=tok)
    check('TX1 ROLLBACK sonrası yorum yazılmadı', not any(r['body'] == 'should not be saved' for r in revs))
    expect('TX1: başkasının listesi', call('POST', '/api/releases/3/log', {'score': 5, 'list_id': 1}, tok), 403)
    for rid in (4, 5, 6):
        call('POST', f'/api/lists/{lid}/items', {'release_id': rid}, tok)
    expect('liste: aynı yayın (PK)', call('POST', f'/api/lists/{lid}/items', {'release_id': 4}, tok), 409)
    expect('liste sırala', call('PUT', f'/api/lists/{lid}/items/order', {'release_ids': [6, 5, 4, 2]}, tok), 200)
    st, l2 = call('GET', f'/api/lists/{lid}', token=tok)
    check('liste sırası', [i['release']['release_id'] for i in l2['items']] == [6, 5, 4, 2])
    expect('listeden çıkar', call('DELETE', f'/api/lists/{lid}/items/5', token=tok), 200)
    st, l3 = call('GET', f'/api/lists/{lid}', token=tok)
    check('çıkarınca sıra 1..n', [i['position'] for i in l3['items']] == [1, 2, 3])
    expect('takip et', call('POST', f'/api/users/{USER}/follow', token=tok), 200)
    expect('kendini takip (CHECK)', call('POST', f'/api/users/{uname}/follow', token=tok), 400)
    st, ad = call('POST', '/api/me/listens', {'entries': [{'track_id': 1, 'played_at': dt.datetime.now(dt.timezone.utc).isoformat()}]}, tok)
    check('dinleme ekle', st == 200 and ad['inserted'] == 1)
    future = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=1)).isoformat()
    expect('gelecek tarihli dinleme', call('POST', '/api/me/listens', {'track_id': 1, 'played_at': future}, tok), 400)
    expect('olmayan şarkı (FK)', call('POST', '/api/me/listens', {'track_id': 99999999}, tok), 400)
    expect('dinleme sil', call('DELETE', f'/api/me/listens/{ad["items"][0]["log_id"]}', token=tok), 200)
    st, dre = call('GET', f'/api/users/{USER}/reviews')
    rv_id = dre[0]['review_id']
    st, lk = call('POST', f'/api/reviews/{rv_id}/like', token=tok)
    st2, ul = call('DELETE', f'/api/reviews/{rv_id}/like', token=tok)
    check('beğen / geri al', lk['liked_by_me'] and not ul['liked_by_me'] and lk['like_count'] == ul['like_count'] + 1)
    my_rv = [r for r in revs if r['body'] == 'TX1 commit review'][0]['review_id']
    expect('kendi yorumunu beğenme', call('POST', f'/api/reviews/{my_rv}/like', token=tok), 400)
    expect('başkasının yorumunu düzenleme', call('PUT', f'/api/reviews/{rv_id}', {'body': 'x'}, tok), 403)
    expect('profil güncelle', call('PUT', '/api/me', {'bio': 'test bio', 'country': 'tr'}, tok), 200)
    expect('UNIQUE e-posta (profil)', call('PUT', '/api/me', {'email': me['email']}, tok), 409)
    expect('hesap silme: yanlış onay', call('DELETE', '/api/me', {'confirm': 'nope'}, tok), 400)
    st, dl = call('DELETE', '/api/me', {'confirm': uname}, tok)
    check('TX3 hesap silme (CASCADE)', st == 200 and dl['deleted']['users'] == 1 and dl['deleted']['ratings'] == 1
          and dl['deleted']['list_items'] == 3, dl)
    expect('silinen kullanıcı giriş', call('POST', '/api/auth/login', {'login': uname, 'password': 'secret1'}), 401)

    # ------------------------------------------------------------ yönetici yazma işlemleri
    print('— yönetici yazma işlemleri')
    payload = {'title': 'API Test Release', 'release_type': 'EP', 'release_date': '2026-11-01',
               'artists': [{'artist_id': 1, 'is_primary': True}], 'genre_ids': [2, 5],
               'tracks': [{'title': 'One', 'duration_sec': 200, 'featured': [2]}, {'title': 'Two', 'duration_sec': 180}]}
    bad = dict(payload, tracks=[{'title': 'a', 'duration_sec': 100}, {'title': '', 'duration_sec': 100}])
    expect('TX2 ROLLBACK (boş şarkı adı)', call('POST', '/api/admin/releases', bad, admin), 400)
    bad_fk = dict(payload, artists=[{'artist_id': 999999, 'is_primary': True}])
    expect('TX2 ROLLBACK (olmayan sanatçı → FK)', call('POST', '/api/admin/releases', bad_fk, admin), 400)
    st, before = call('GET', '/api/releases?limit=1', token=admin)
    st, cr = call('POST', '/api/admin/releases', payload, admin)
    check('TX2 COMMIT (5 tablo)', st == 200 and len(cr['committed']) == 5, cr)
    st, after = call('GET', '/api/releases?limit=1', token=admin)
    check('ROLLBACK edilen yayınlar kaydedilmedi', after['total'] == before['total'] + 1)
    rid = cr['release_id']
    st, nr = call('GET', f'/api/releases/{rid}')
    check('TX2: şarkılar + featured', [t['title'] for t in nr['tracks']] == ['One', 'Two'] and
          [a['role'] for a in nr['tracks'][0]['artists']] == ['main', 'featured'])
    upd = dict(payload, title='API Test Release 2',
               tracks=[{'track_id': nr['tracks'][1]['track_id'], 'title': 'Two', 'duration_sec': 180},
                       {'title': 'Three', 'duration_sec': 90}])
    expect('TX2 güncelleme (sıra değişimi, ertelenmiş UNIQUE)', call('PUT', f'/api/admin/releases/{rid}', upd, admin), 200)
    st, nr2 = call('GET', f'/api/releases/{rid}')
    check('TX2 güncelleme: track_id korunur', [t['title'] for t in nr2['tracks']] == ['Two', 'Three'] and
          nr2['tracks'][0]['track_id'] == nr['tracks'][1]['track_id'])
    st, dr = call('DELETE', f'/api/admin/releases/{rid}', token=admin)
    check('yayın silme (CASCADE)', st == 200 and dr['deleted']['tracks'] == 2 and dr['deleted']['releases'] == 1, dr)
    expect('sanatçı silme: ON DELETE RESTRICT', call('DELETE', '/api/admin/artists/1', token=admin), 409)
    st, art = call('POST', '/api/admin/artists', {'name': 'API Test Artist', 'country': 'tr', 'formed_year': 2020}, admin)
    check('sanatçı ekle', st == 200 and art['country'] == 'TR')
    expect('sanatçı CHECK (kuruluş yılı)', call('PUT', f'/api/admin/artists/{art["artist_id"]}',
                                                {'name': 'x', 'formed_year': 1800}, admin), 400)
    expect('bağlantısız sanatçıyı sil', call('DELETE', f'/api/admin/artists/{art["artist_id"]}', token=admin), 200)
    st, gen = call('POST', '/api/admin/genres', {'name': 'API Test Genre', 'parent_genre_id': 1}, admin)
    check('tür ekle', st == 200)
    expect('tür döngüsü (tetikleyici)', call('PUT', '/api/admin/genres/1', {'name': 'Rock', 'parent_genre_id': gen['genre_id']}, admin), 400)
    expect('tür UNIQUE (büyük/küçük harf)', call('POST', '/api/admin/genres', {'name': 'rock'}, admin), 409)
    expect('tür sil', call('DELETE', f'/api/admin/genres/{gen["genre_id"]}', token=admin), 200)
    expect('kendi rolünü değiştirme', call('PUT', '/api/admin/users/1', {'role': 'user'}, admin), 400)
    st, s1 = call('PUT', '/api/admin/users/5', {'is_active': False}, admin)
    st2, s2 = call('PUT', '/api/admin/users/5', {'is_active': True}, admin)
    check('hesabı askıya al / geri aç', s1['is_active'] is False and s2['is_active'] is True)
    st, rm = call('POST', f'/api/admin/reviews/{rv_id}/remove', token=mod)
    st2, rs = call('POST', f'/api/admin/reviews/{rv_id}/restore', token=mod)
    check('moderasyon gizle / geri aç', rm['is_removed'] and rm['removed_by']['username'] == MOD
          and not rs['is_removed'] and rs['removed_by'] is None)
    expect('kullanıcı → moderasyon', call('POST', f'/api/admin/reviews/{rv_id}/remove', token=demo), 403)

    passed, total = sum(results), len(results)
    print(f'\n{passed}/{total} test geçti')
    sys.exit(0 if passed == total else 1)


if __name__ == '__main__':
    # Çıktı dosyaya/boruya yönlendirilince Windows cp1254'e düşer ve '→' gibi karakterlerde çöker
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding='utf-8')
    main()
