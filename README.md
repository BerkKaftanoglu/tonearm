# Tonearm

BIL372 Veritabanı Sistemleri dönem projesi: albüm, EP ve single'lar için sosyal puanlama ve
dinleme günlüğü ("müziğin Letterboxd'u"). Üç katmanlı web uygulaması:

```
Tarayıcı (index.html, js/)  ──HTTP/JSON──▶  Uygulama sunucusu (backend/)  ──ODBC──▶  PostgreSQL 17 (database/)
  saf HTML/CSS/JS                            Python · Flask · pyodbc                   15 tablo · view · RLS · 500k dinleme
```

Arayüz dili İngilizce; kod yorumları ve dokümanlar ekip için Türkçe.

## Kurulum ve çalıştırma

Gerekenler:
- **PostgreSQL 15 veya üstü** (geliştirme ortamında 17).
- **PostgreSQL ODBC sürücüsü (psqlODBC).** Windows'ta `winget install PostgreSQL.psqlODBC`.
- **Python 3.12 veya üstü.**

```powershell
# 1) Backend ortamı (bir kez)
python -m venv backend\.venv
backend\.venv\Scripts\python -m pip install -r backend\requirements.txt

# 2) Veritabanı: roller, şema, database/data/*.csv'deki 946.456 satır, indeksler, yetkiler (~20 sn)
#    postgres süper kullanıcısının şifresini sorar; şifre hiçbir dosyaya yazılmaz.
backend\.venv\Scripts\python database\setup.py --reset

# 3) Uygulama sunucusu → http://localhost:8080  (arayüz + /api)
backend\.venv\Scripts\python backend\app.py
```

Veri `database/generate_data.py` ile üretilir (numpy, sabit tohum `SEED = 42`): betik
`database/data/` klasörüne tablo başına bir CSV yazar ve her çalıştığında bayt bayt aynı dosyaları
üretir (`backend\.venv\Scripts\python database\generate_data.py`, ~2 sn; başka klasör için `--out`).
`setup.py` veriyi bu CSV dosyalarından yükler; başka bir klasör için `--data <klasör>`. Veri 15 Kasım 2026'da biter. "Son 7 gün" ekranları ve
raporları boş kalmasın diye kurulum tüm tarihleri aynı sayıda gün ileri kaydırır, en son kayıt
dünün tarihine gelir; aralıklar ve sıralama korunur. Tarihleri CSV'deki gibi bırakmak için `--no-shift`.

`setup.py` ayrıca uygulamanın veritabanı kullanıcısı `tonearm_app` için rastgele bir şifre üretir ve
bağlantı bilgilerini `backend/.env` dosyasına yazar. Bu dosya gizlidir ve `.gitignore`'dadır.
`SQL_LOG=1` ortam değişkeniyle backend her SQL ifadesini, süresini ve BEGIN/COMMIT/ROLLBACK
adımlarını konsola yazar; demoda transaction'ları göstermek için kullanışlıdır.

Arayüz yalnızca gerçek backend'le çalışır; sahte (mock) veri katmanı yoktur. `index.html`
dosyadan (`file://`) açılırsa da istekler `http://localhost:8080`'e gider, yani backend'in
çalışıyor olması gerekir. Önerilen yol arayüzü doğrudan `http://localhost:8080` adresinden açmaktır.

### Demo hesapları

Verideki her kullanıcının şifresi kendi kullanıcı adıdır (`users.csv`'de tuzsuz SHA-256 olarak
duruyor; uygulama bu biçimi de doğrular, yeni hesaplar PBKDF2 ile saklanır).

| Kullanıcı | Şifre | Rol |
|---|---|---|
| `ardaozturk1416` | `ardaozturk1416` | kullanıcı — puanlar, yorumlar, 2 gizli liste, akış, günlük |
| `selinpolat2` | `selinpolat2` | moderatör — yorum moderasyonu |
| `laragunes1` | `laragunes1` | yönetici — katalog, kullanıcılar, raporlar |

Giriş sayfasında bu hesaplar için tek tıkla giriş düğmeleri var (`js/config.js` → `DEMO_ACCOUNTS`).
Testler ve demo betikleri aynı hesapları `backend/config.py` → `DEMO_USER`, `DEMO_MODERATOR`,
`DEMO_ADMIN` ayarlarından okur.

### Testler ve demo betikleri

Önce backend'in çalıştığından emin olun (`backend\app.py`). Sonra:

```powershell
backend\.venv\Scripts\python backend\tests\test_api.py           # 117 uçtan uca test (HTTP → ODBC → PostgreSQL)
backend\.venv\Scripts\python backend\tests\test_reports_sync.py  # arayüzdeki rapor SQL'i = backend'in çalıştırdığı SQL
backend\.venv\Scripts\python database\security_demo.py           # GRANT/REVOKE/RLS: rol rol izin/red tablosu
backend\.venv\Scripts\python database\benchmark.py               # indeks performansı → database/benchmark_results.md
```

`test_api.py` kendi geçici kullanıcı, yayın ve türünü açar, sonunda siler; yüklenen veriyi değiştirmez.

## Klasör yapısı

```
index.html                arayüz (tek sayfa, hash router)
API.md                    REST sözleşmesi (backend/routes/ bunu uygular)
css/  js/                 arayüz — js/api.js backend'e giden tek katman
backend/
  app.py                  Flask uygulaması: istek başına transaction + veritabanı rolü, hata eşleme, statik dosyalar
  db.py                   ODBC bağlantı havuzu; SET LOCAL ROLE, COMMIT/ROLLBACK
  security.py             şifre doğrulama (PBKDF2; içe aktarılan SHA-256), imzalı token, rol kontrolü
  shapes.py               JSON şekilleri (toplu sorgularla, N+1 yok)
  reports.py              5 analitik sorgu (arayüzdekiyle birebir aynı SQL)
  routes/                 auth · catalog · interactions (TX1) · lists · listens · social · me (TX3) · admin (TX2, raporlar, EXPLAIN)
  tests/                  test_api.py, test_reports_sync.py
database/
  sql/00_roles.sql        roller (app_guest, app_user, app_moderator, app_admin, tonearm_app)
  sql/01_schema.sql       15 tablo, PK/FK/UNIQUE/CHECK, ON DELETE CASCADE / RESTRICT / SET NULL
  sql/02_views.sql        türetilen değerler için view'lar (ortalama puan, beğeni, dinlenme…)
  sql/03_functions.sql    giriş/kayıt (SECURITY DEFINER), tür döngüsü tetikleyicisi
  sql/04_indexes.sql      indeksler (B-tree, kapsayan, trigram)
  sql/05_security.sql     GRANT/REVOKE + satır düzeyi güvenlik (RLS)
  generate_data.py        sentetik veri üretici (numpy, SEED = 42) → data/*.csv
  data/*.csv              veri: tablo başına bir CSV (946.456 satır; listening_log 500.000)
  csv_loader.py           CSV okuma, tip dönüştürme, tarih kaydırma, ODBC batch INSERT, hatalı satırı bulma
  setup.py                kurulum: roller → şema → veri → indeksler → yetkiler
  benchmark.py            indeksli / indekssiz EXPLAIN ANALYZE karşılaştırması
  security_demo.py        veritabanı seviyesinde yetki gösterimi
  README.md               veritabanı tasarım notları (son rapor için)
```

## Gereksinimlerin karşılığı

### Proje rehberi (BIL372)

| Rehber | Nerede |
|---|---|
| Tablolar, anahtarlar, tekil değerler, sınırlar; FK silme kuralları | `database/sql/01_schema.sql` (ara rapor §2.1–2.16 ile birebir) |
| İndeksler | `database/sql/04_indexes.sql` |
| Rol bazlı erişim (GRANT/REVOKE) | `database/sql/00_roles.sql`, `05_security.sql`; gösterim: `database/security_demo.py` |
| Toplu veri yükleme, ana tabloda 250.000+ satır | `database/generate_data.py` → `database/data/*.csv` → `csv_loader.py` (ODBC batch INSERT); `listening_log` 500.000 satır |
| Web uygulaması, üç katman, ODBC | `backend/` (Flask + pyodbc + psqlODBC) |
| Transaction (BEGIN/COMMIT/ROLLBACK) | TX1 `routes/interactions.py`, TX2 `routes/admin.py`, TX3 `routes/me.py` |
| View'lar | `database/sql/02_views.sql` |
| 5 karmaşık analitik sorgu | `backend/reports.py`; arayüzde `#/admin/reports` |
| Sorgu maliyeti ve indeks performansı | `database/benchmark.py` → `database/benchmark_results.md`; arayüzde rapor → **Explain** |

### Ara rapordaki menüler

| Ara rapor | Sayfa |
|---|---|
| Misafir: kayıt, giriş, keşfet, arama, yayın/sanatçı sayfası, en yüksek puanlılar | `#/register` `#/login` `#/explore` `#/search` `#/release/:id` `#/artist/:id` `#/top` |
| Kullanıcı: puanla, yorum + beğeni | Yayın sayfası (VU-metre puan girişi, yorum formu, beğeni) |
| Listelerim (oluştur, ekle/çıkar, sırala, gizlilik) | `#/lists`, `#/list/:id` (sürükle-bırak sıralama) |
| Dinleme günlüğü (ekle, tarih aralığı) | `#/diary`; yayın sayfasında şarkı başına "dinledim" |
| Sosyal, akış, profil | `#/social`, `#/feed`, `#/u/:username`, `#/settings` |
| İstatistiklerim, benzer kullanıcılar | `#/stats`, `#/similar` |
| Yönetici: katalog, moderasyon, kullanıcılar, raporlar | `#/admin/*` |
| 5 analitik sorgu | `#/admin/reports`: **SQL** düğmesi ODBC'ye giden sorguyu ve `?` parametrelerini, **Explain** düğmesi indeksli/indekssiz yürütme planını gösterir |
| Transaction #1 (puan + yorum + liste) | Yayın sayfası → **Rate + review + list** |
| Transaction #2 (yayın ekleme) | `#/admin/release/new` |
| Transaction #3 (hesap silme) | `#/settings` → Delete account |

## Tasarım

- Tek, sabit renk teması **Calcite** (sıcak taş grisi, turuncu vurgu): `#DDDCDB` zemin ·
  `#E8E7E6` paneller · `#3C4044` koyu bloklar (alt bilgi, SQL) · `#FD7B41` birincil vurgu ·
  `#EDBF9B` ikincil vurgu. Renkler `css/base.css` başındaki rol tokenlarında (`--bg`, `--deep`,
  `--wine`, `--rose`, `--teal`, `--on-rose`…); bileşenler sabit renk kullanmaz. JS'te çizilen
  kapak, plak sahnesi ve avatar renkleri `js/palette.js`'te.
- Tipografi: Archivo (genişletilmiş, başlıklar) + DM Mono (etiketler, veriler) — Google Fonts.
- Köşeler 2–6 px: keskin ama tam keskin değil.
- Puanlar yıldız yerine 10 çubuklu VU-metre ile gösterilir ve girilir.
- Büyük görsel alanlar (ana sayfa, giriş/kayıt, sanatçı) `TA.musicScene` ile çizilir:
  - arkada etiketi yavaşça dönen bir plak ve pikap kolu;
  - önünde alçak, durağan, 3B segmentli EQ çubukları (girişte çubuk yok);
  - arama sonuçlarındaki sanatçı kartları küçük plaklardır.
- Yayın sayfasında kapak bir plak kılıfıdır; plak arkasından sağa kayarak çıkar (`TA.discArt`).
  - Etikette yayının kendi kapak görseli vardır; single'lar büyük delikli ve adaptörlü 45'lik
    olarak çizilir.
  - Kayma yalnızca sayfa ilk açıldığında bir kez oynar. Kapağın üstüne gelince plak biraz daha
    çıkıp döner.
  - Etiket kılıfın kenarına değmez; kılıfın ince açık kenarı koyu kapakları koyu plaktan ayırır.

  Kural: **aynı renkli parçalar üst üste gelmez**.
  - Plak başlığın yalnızca vurgu renkli satırına (ör. "ARCHIVE.") biner; koyu satırlara değmez.
  - Vurgu rengindeki etiket hiçbir yazıya ve çubuğa değmez.
  - Çubuklar plağın alt kısmının önüne biner ve plaktan farklı tek bir renk ailesindedir.
  - Dar ekranlarda sahne gizlenir.

  Renkler `js/palette.js` → `scene` alanından gelir.
- Kapak rozetleri (sağ üst köşede küçük kare): albüm = plak, EP = kaset, single = rozetsiz.
  Kapak bir şarkıyı temsil ediyorsa (günlük, şarkı araması…) rozet gösterilmez. Kullanıcı
  avatarları daire, kapaklar kare.
