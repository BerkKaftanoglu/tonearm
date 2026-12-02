"""
Tonearm — veritabanı seviyesinde yetkilendirme gösterimi (GRANT / REVOKE / satır düzeyi güvenlik)
================================================================================================
Uygulama kullanıcısı (tonearm_app) ile ODBC üzerinden bağlanır, her rol için gerçek SQL ifadeleri dener
ve veritabanının izin verip vermediğini tablo olarak yazar. Her deneme ROLLBACK ile geri alınır;
veritabanında hiçbir şey değişmez.

Kullanılan hesaplar backend/config.py → DEMO_USER / DEMO_MODERATOR / DEMO_ADMIN; id'leri ve beklenen
sayıları (ör. kullanıcının gizli liste sayısı) başlangıçta veritabanından okunur.

    backend\\.venv\\Scripts\\python database\\security_demo.py
"""
from __future__ import annotations

import sys
from pathlib import Path

import pyodbc

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'backend'))
import config  # noqa: E402


def facts(cur) -> dict:
    """Denemelerde kullanılacak id'ler ve beklenen değerler (yönetici rolüyle okunur, sonra ROLLBACK)."""
    cur.execute('SET LOCAL ROLE app_admin')
    uid = lambda name: cur.execute('SELECT user_id FROM users WHERE username = ?', name).fetchone()[0]  # noqa: E731
    f = {'U': uid(config.DEMO_USER), 'M': uid(config.DEMO_MODERATOR), 'A': uid(config.DEMO_ADMIN)}
    f['O'] = cur.execute("SELECT min(user_id) FROM users WHERE role = 'user' AND user_id <> ?", f['U']).fetchone()[0]
    f['ART'] = cur.execute('SELECT min(artist_id) FROM release_artists').fetchone()[0]
    f['REL'] = cur.execute('SELECT min(release_id) FROM releases').fetchone()[0]
    f['PRIV'] = cur.execute('SELECT count(*) FROM user_lists WHERE user_id = ? AND NOT is_public', f['U']).fetchone()[0]
    cur.connection.rollback()
    return f


def cases(f: dict) -> list:
    """(rol, oturum kullanıcısı, açıklama, SQL, beklenen: 'izin' | 'red' | '<n> satır')"""
    U, O, M, A, ART, REL = f['U'], f['O'], f['M'], f['A'], f['ART'], f['REL']
    return [
        (None, None, 'Rol seçmeden tablo okuma (NOINHERIT)', 'SELECT count(*) FROM ratings', 'red'),
        ('app_guest', None, 'Katalog okuma', 'SELECT count(*) FROM releases', 'izin'),
        ('app_guest', None, 'password_hash okuma (sütun GRANT)', 'SELECT password_hash FROM users LIMIT 1', 'red'),
        ('app_guest', None, 'email okuma (sütun GRANT)', 'SELECT email FROM users LIMIT 1', 'red'),
        ('app_guest', None, 'Puan ekleme', f'INSERT INTO ratings (user_id, release_id, score) VALUES ({U}, {REL}, 5)', 'red'),
        ('app_guest', None, 'Özel listeleri görme (RLS)', 'SELECT count(*) FROM user_lists WHERE NOT is_public', '0 satır'),
        ('app_guest', None, 'Giriş fonksiyonu (SECURITY DEFINER)', f"SELECT user_id FROM auth_lookup('{config.DEMO_USER}')", 'izin'),
        ('app_user', U, 'Kendi özel listelerini görme (RLS)', 'SELECT count(*) FROM user_lists WHERE NOT is_public',
         f'{f["PRIV"]} satır'),
        ('app_user', U, 'Kendi bio alanını güncelleme', f"UPDATE users SET bio = 'x' WHERE user_id = {U}", '1 satır'),
        ('app_user', U, 'Başka kullanıcının satırını güncelleme (RLS)', f"UPDATE users SET bio = 'x' WHERE user_id = {O}", '0 satır'),
        ('app_user', U, 'Kendi rolünü admin yapma (sütun GRANT)', f"UPDATE users SET role = 'admin' WHERE user_id = {U}", 'red'),
        ('app_user', U, 'Başkası adına puan verme (RLS WITH CHECK)',
         f'INSERT INTO ratings (user_id, release_id, score) VALUES ({O}, {REL}, 5)', 'red'),
        ('app_user', U, 'Başkasının yorumunu silme (RLS)',
         f'DELETE FROM reviews WHERE review_id = (SELECT min(review_id) FROM reviews WHERE user_id <> {U})', '0 satır'),
        ('app_user', U, 'Yorum gizleme alanı (sütun GRANT)', f'UPDATE reviews SET is_removed = TRUE WHERE user_id = {U}', 'red'),
        ('app_user', U, 'Kısıt: puan 11 (CHECK)', f'UPDATE ratings SET score = 11 WHERE user_id = {U}', 'red'),
        ('app_moderator', M, 'Başkasının yorumunu gizleme',
         f'UPDATE reviews SET is_removed = TRUE, removed_by = {M} '
         f'WHERE review_id = (SELECT min(review_id) FROM reviews WHERE user_id <> {M})', '1 satır'),
        ('app_moderator', M, 'password_hash okuma', 'SELECT password_hash FROM users LIMIT 1', 'red'),
        ('app_moderator', M, 'Kullanıcı rolü değiştirme', f"UPDATE users SET role = 'admin' WHERE user_id = {O}", 'red'),
        ('app_admin', A, 'Kullanıcı rolü değiştirme', f"UPDATE users SET role = 'moderator' WHERE user_id = {O}", '1 satır'),
        ('app_admin', A, 'Başkasının özel listelerini görme', 'SELECT count(*) FROM user_lists WHERE NOT is_public', 'izin'),
        ('app_admin', A, 'Sanatçı silme: yayını var (ON DELETE RESTRICT)', f'DELETE FROM artists WHERE artist_id = {ART}', 'red'),
    ]


def run_case(cur, role, uid, sql):
    try:
        if role:
            cur.execute(f'SET LOCAL ROLE {role}')
            cur.execute("SELECT set_config('app.user_id', ?, true)", str(uid or ''))
        cur.execute(sql)
        if cur.description:
            rows = cur.fetchall()
            if sql.lstrip().upper().startswith('SELECT COUNT'):
                return f'{rows[0][0]} satır', None
            return 'izin', None
        return f'{cur.rowcount} satır', None
    except pyodbc.Error as e:
        msg = e.args[1].split('ERROR:', 1)[-1].split(';')[0].split('\n')[0].strip() if len(e.args) > 1 else str(e)
        return 'red', f'[{e.args[0]}] {msg}'
    finally:
        cur.connection.rollback()


def main():
    conn = pyodbc.connect(config.odbc_connection_string(), autocommit=False)
    cur = conn.cursor()
    f = facts(cur)
    print(f'Bağlantı: {config.DB_USER}@{config.DB_NAME} (ODBC: {config.DB_DRIVER})')
    print(f'Hesaplar: kullanıcı {config.DEMO_USER} (id {f["U"]}), moderatör {config.DEMO_MODERATOR} (id {f["M"]}), '
          f'yönetici {config.DEMO_ADMIN} (id {f["A"]}); başka kullanıcı id {f["O"]}\n')
    print(f'{"rol":<14} {"işlem":<48} {"beklenen":<9} {"sonuç":<9}  açıklama')
    print('-' * 130)
    ok_all = True
    for role, uid, label, sql, expected in cases(f):
        got, err = run_case(cur, role, uid, sql)
        match = got == expected or (expected == 'izin' and got != 'red')
        ok_all &= match
        mark = '✓' if match else '✗'
        print(f'{(role or "(rolsüz)"):<14} {label:<48} {expected:<9} {got:<9} {mark} {err or ""}')
    conn.close()
    print('\nTümü beklendiği gibi.' if ok_all else '\nBeklenmeyen sonuç var!')
    sys.exit(0 if ok_all else 1)


if __name__ == '__main__':
    # Çıktı dosyaya/boruya yönlendirilince Windows cp1254'e düşer ve '→' gibi karakterlerde çöker
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding='utf-8')
    main()
