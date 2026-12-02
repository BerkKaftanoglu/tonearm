# Tonearm — veritabanı

PostgreSQL 17 üzerinde `tonearm` veritabanı. Şema ara rapordaki 15 tabloyla birebir aynıdır
(§2.1–2.16: kolon adları, tipler, anahtarlar). Bu belge son rapora girecek tasarım kararlarını,
ara rapora göre eklenenleri ve ölçüm sonuçlarını toplar.

## Dosyalar ve kurulum sırası

`setup.py` her şeyi sırayla, ODBC üzerinden kurar (`backend\.venv\Scripts\python database\setup.py --reset`, ~20 sn):

| Adım | Dosya | Çalıştıran | Not |
|---|---|---|---|
| 1 | `sql/00_roles.sql` | süper kullanıcı | rolleri oluşturur; tekrar çalıştırılabilir |
| 2 | `CREATE DATABASE tonearm OWNER tonearm_owner` | süper kullanıcı | UTF8, saat dilimi UTC |
| 3 | `sql/01_schema.sql`, `02_views.sql`, `03_functions.sql` | `tonearm_owner` | tüm nesnelerin sahibi tek bir NOLOGIN rol |
| 4 | `data/*.csv` → `csv_loader.py` → toplu INSERT | `tonearm_owner` | tablo başına tek transaction; tarihler bugüne kaydırılır |
| 5 | `sql/04_indexes.sql` | `tonearm_owner` | veri yüklendikten **sonra** (yükleme indekssiz daha hızlı) |
| 6 | `sql/05_security.sql` | `tonearm_owner` | GRANT/REVOKE + RLS |
| 7 | `VACUUM (ANALYZE)` | `tonearm_owner` | planlayıcı istatistikleri, indeks-yalnız taramalar için görünürlük haritası |
| 8 | `backend/.env` | — | uygulama kullanıcısının bağlantı bilgileri (gizli, `.gitignore`'da) |

Süper kullanıcı şifresi yalnızca kurulum sırasında kullanılır, hiçbir dosyaya yazılmaz.
Uygulama süper kullanıcıyla değil, yetkisiz bir giriş rolüyle (`tonearm_app`) bağlanır.

## Ara rapora göre eklenenler

| Ekleme | Neden |
|---|---|
| `app_moderator` rolü | Ara raporda `users.role` içinde `moderator` vardı ama veritabanı rolü yoktu. Moderatör, `app_user`'ın yetkilerine ek olarak yalnızca `reviews(is_removed, removed_by)` sütunlarını güncelleyebilir. |
| Satır düzeyi güvenlik (RLS) | "Kullanıcı yalnızca kendi satırını günceller" kuralı GRANT ile ifade edilemez; 8 tabloda politika olarak yazıldı (↓ Güvenlik). |
| Adlandırılmış CHECK kısıtları | `users_username_format` (`^[a-z0-9_.]{3,30}$`), `reviews_body_check` (1–5000 karakter, yalnız boşluk olamaz), `user_lists_title_check`, `genres_not_own_parent`, `follows_no_self`. Backend hata mesajını kısıt adından seçer (`backend/errors.py`). |
| Tür döngüsü tetikleyicisi | `genres_not_own_parent` yalnızca A→A'yı engeller. `trg_genres_no_cycle`, A→B→A gibi daha uzun döngüleri INSERT/UPDATE sırasında yakalar (SQLSTATE 23514). |
| `uq_genres_name_lower` | `UNIQUE (lower(name))`: "Rock" ile "rock" aynı tür sayılır. |
| `tracks_release_track_no_key DEFERRABLE` | Transaction #2'de şarkıların sırası değişirken (1↔2) ara adımlar UNIQUE'i ihlal eder; kısıt o transaction içinde COMMIT'e ertelenir. |
| `idx_ratings_release` kapsayan indeks | Ara raporda `(release_id)` idi, `(release_id, score, user_id)` yapıldı (↓ Performans). |
| Ek indeksler | Uygulamanın gerçek sorgu desenlerinden çıkanlar ve şarkı araması için bir trigram indeksi. Fark yaratmadığı ölçülen 6 indeks kaldırıldı (↓ İndeksler). |
| `listening_log.log_id BIGSERIAL` | En büyük tablo; uzun vadede INT sınırına yaklaşabilecek tek tablo. |

## Şema

15 tablo, tüm FK'ler adlandırılmış ve silme kuralı açık:

| Kural | Nerede | Anlamı |
|---|---|---|
| `ON DELETE CASCADE` | kullanıcının ratings, reviews, review_likes, user_lists, follows, listening_log kayıtları; yayının release_artists, release_genres, tracks, ratings, reviews, list_items kayıtları; şarkının track_artists ve listening_log kayıtları | sahibi silinince bağlı kayıtlar da silinir (Transaction #3 buna dayanır) |
| `ON DELETE RESTRICT` | `release_artists.artist_id`, `track_artists.artist_id` | yayını ya da şarkısı olan sanatçı silinemez → API 409 |
| `ON DELETE SET NULL` | `releases.created_by`, `reviews.removed_by`, `genres.parent_genre_id` | kaydı ekleyen yönetici ya da gizleyen moderatör silinse de kayıt kalır; üst tür silinirse alt tür kök olur |

Türetilen değerler (ortalama puan, beğeni sayısı, dinlenme sayısı, takipçi sayısı…) tabloda
tutulmaz, ara raporda planlandığı gibi view'larda hesaplanır.

### View'lar — `sql/02_views.sql`

Hepsi `WITH (security_invoker = true)`: view'u sorgulayan rolün yetkileri ve RLS politikaları
geçerlidir. View, yetkisi olmayan bir rolün veriye arka kapıdan ulaşmasını sağlamaz.

| View | İçerik | Teknik |
|---|---|---|
| `v_release_stats` | yayın başına `rating_count`, `avg_score` | GROUP BY |
| `v_track_plays` | şarkı başına `play_count` | ilişkili alt sorgu |
| `v_review_like_counts` | yorum başına beğeni | GROUP BY |
| `v_user_stats` | takipçi/takip, puan, ortalama, yorum, dinleme sayıları | alt sorgular |
| `v_artist_stats` | yayın, şarkı, puan ve dinleme sayıları | JOIN + GROUP BY |
| `v_genre_descendants` | her türün tüm alt türleri ve derinliği | `WITH RECURSIVE` |
| `v_genre_counts` | alt türler dahil, tür başına yayın sayısı | `v_genre_descendants` üzerinden |

### Fonksiyonlar — `sql/03_functions.sql`

| Fonksiyon | Tür | Ne için |
|---|---|---|
| `app_uid()` | STABLE | oturumdaki kullanıcı (`current_setting('app.user_id')`); RLS politikaları bunu kullanır |
| `auth_lookup(login)` | SECURITY DEFINER | giriş: misafir `password_hash`'i okuyamaz; fonksiyon yalnızca eşleşen tek satırı döndürür |
| `register_user(…)` | SECURITY DEFINER | kayıt: misafirin `users`'a INSERT yetkisi yok; fonksiyon yalnızca `role='user'` satır açabilir |
| `list_exists(id)` | SECURITY DEFINER | gizli liste için 403 ile olmayan liste için 404'ü ayırt etmek (RLS gizli satırı göstermez) |
| `genres_no_cycle()` | tetikleyici | tür ağacında döngü kontrolü |

SECURITY DEFINER fonksiyonların hepsinde `SET search_path = public, pg_temp` var (search_path
saldırısına karşı) ve `EXECUTE` yetkisi PUBLIC'ten alınıp yalnızca `app_guest`'e verildi.

## İndeksler — `sql/04_indexes.sql`

PK ve UNIQUE kısıtlarının kendi indeksleri dışında 15 indeks var. PostgreSQL yabancı anahtar
kolonlarına kendiliğinden indeks açmaz (MySQL/InnoDB açar); gerekenler elle tanımlı.

| Grup | İndeksler |
|---|---|
| Ara raporda planlanan (§2.17) | `idx_listening_user_played (user_id, played_at DESC)`, `idx_listening_track`, `idx_ratings_release (release_id, score, user_id)`, `idx_reviews_release (release_id, created_at DESC)`, `idx_follows_followed`, `idx_release_genres_genre`, `idx_review_likes_review` |
| Uygulama sırasında eklenen | `idx_listening_played` (haftalık trend, son 7 gün), `idx_reviews_user`, `idx_release_artists_artist`, `idx_track_artists_artist`, `idx_list_items_release` (yayın silinince CASCADE), `idx_user_lists_user`, `uq_genres_name_lower` (kısıt) |
| Arama (`pg_trgm`, GIN) | `tracks.title`: sonuçsuz ya da seyrek şarkı aramasında 36 bin satırın taranmasını önler (3,6 ms → 0,01 ms) |

### Ölçüp kaldırdıklarımız

Uygulama sırasında eklenen indekslerin kullanımı `pg_stat_user_indexes` ile izlendi. Kullanılmayan
ya da az kullanılanlar, ait oldukları gerçek uygulama sorguları ve FK silme işlemleriyle indeksli ve
indekssiz ölçüldü (her deneme bir transaction içinde, ROLLBACK ile). Fark yaratmayan 6 indeks
kaldırıldı; toplam yaklaşık 5,3 MB yer ve her yazma işleminde bakım maliyeti kazanıldı.

| Kaldırılan | Boyut | Ölçüm ve neden |
|---|---:|---|
| `ratings (user_id, rated_at DESC)` | 4,6 MB | `ratings_user_release_key (user_id, release_id)` kullanıcının puanlarını zaten buluyor; ~30 satırı sıralamak bedava. Profil, akış, istatistik ve rapor 4'te süre ve maliyet aynı (rapor 4: maliyet iki durumda da 105.172). |
| `users` trigram (`username`) | 384 kB | Hiç kullanılmadı: arama `username ILIKE ? OR display_name ILIKE ?`; `OR`'un diğer tarafı indekssiz olduğu için planlayıcı kullanamıyor. |
| `releases` trigram (`title`) | 120 kB | Hiç kullanılmadı: arama `title ILIKE ? OR sanatçı adı ILIKE ?`; aynı sebep. |
| `releases (release_date DESC)` | 104 kB | Sorgular `DESC NULLS LAST` sıralıyor; `DESC` indeks NULL'ları başa koyduğu için bu sırayı veremiyor. Yıl filtresinde kullanılsa da fark yok (24,26 / 24,28 ms). |
| `artists` trigram (`name`) | 64 kB | 1.000 satır; yalnız sonuçsuz aramada 0,13 ms'yi 0,02 ms'ye indiriyordu. |
| `genres (parent_genre_id)` | 16 kB | 40 satırlık tablo; hiç kullanılmadı. Tür ağacı sorgusu ve tür silme aynı hızda. |

Az kullanılmasına rağmen tutulanlar: `idx_list_items_release` (yayın silinirken `list_items`
CASCADE'i 1,78 ms'den 0,51 ms'ye iner) ve `idx_tracks_title_trgm` (yukarıda).

Ayrıca MySQL'de denenen `listening_log (track_id, played_at)` indeksi PostgreSQL'de ölçüldü:
`(track_id)` yerine konunca `track_id` kullanan sorgular %5–11 yavaşladı, indeks 4,2 MB'tan 15 MB'a
büyüdü. PostgreSQL B-tree'deki tekrarlı değerleri sıkıştırdığı için tek kolonlu indeks çok küçük
kalıyor; yanına zaman damgası eklenince bu sıkıştırma çalışmıyor. Bu yüzden tek kolonlu indeks kaldı.

## Güvenlik

### Bağlantı modeli

```
tonearm_app (LOGIN, NOINHERIT)  ── üye ──▶  app_guest ⊂ app_user ⊂ app_moderator ⊂ app_admin   (NOLOGIN)
tonearm_owner (NOLOGIN)         ── tüm tabloların, view'ların ve fonksiyonların sahibi
```

- `tonearm_app` NOINHERIT olduğu için rol seçmeden hiçbir tabloyu okuyamaz.
- Backend her HTTP isteğini tek bir transaction içinde çalıştırır ve başında
  `SET LOCAL ROLE <oturumun rolü>` ile `set_config('app.user_id', <id>, true)` çağırır.
  İkisi de transaction bitince sıfırlanır; havuzdaki bağlantı bir sonraki isteğe yetki taşımaz.
- Uygulama yetkiyi kendisi de kontrol eder (403 mesajları için). Kuralların asıl uygulayıcısı
  PostgreSQL'dir: backend'de bir hata olsa bile veritabanı izin vermez.

### Yetki matrisi — `sql/05_security.sql`

`REVOKE ALL … FROM PUBLIC` ile başlar; aşağıdakiler dışında hiçbir rolün yetkisi yoktur. Her rol
bir öncekinin yetkilerini miras alır.

| Tablo | `app_guest` | `app_user` (+) | `app_moderator` (+) | `app_admin` |
|---|---|---|---|---|
| katalog: artists, genres, releases, release_artists, release_genres, tracks, track_artists | SELECT | — | — | ALL |
| users | SELECT (`password_hash` ve `email` hariç, sütun GRANT) | SELECT(email); UPDATE(email, display_name, bio, country, is_active) ve DELETE — **yalnız kendi satırı** (RLS); `role` güncellenemez | — | ALL |
| ratings, review_likes, follows, listening_log | SELECT | INSERT/UPDATE/DELETE — yalnız kendi kaydı (RLS `WITH CHECK`) | — | ALL |
| reviews | SELECT | INSERT, DELETE, UPDATE(body) — yalnız kendi | UPDATE(is_removed, removed_by) — herkesin | ALL |
| user_lists, list_items | SELECT — yalnız herkese açık listeler (RLS) | kendi gizli listelerini de görür; yalnız kendi listesine yazar | — | ALL |
| view'lar | SELECT | — | — | — |

Bilinen sınır: `app_user` e-posta sütununu okuyabilir ve `users` için okuma politikası tüm satırlara
açıktır. Yani veritabanı seviyesinde oturum açmış bir kullanıcı başkalarının e-postasını
sorgulayabilir. API yalnızca kişinin kendi e-postasını döndürür. Bunu veritabanında da kapatmak
için e-postayı ayrı bir tabloya ya da SECURITY DEFINER bir fonksiyona taşımak gerekir.

### Gösterim — `security_demo.py`

`tonearm_app` ile ODBC üzerinden 21 gerçek SQL ifadesi dener; her biri ROLLBACK edilir. Sonuç:
21/21 beklendiği gibi. Öne çıkanlar:

| Rol | Deneme | Sonuç |
|---|---|---|
| (rolsüz) | `SELECT count(*) FROM ratings` | red: permission denied (NOINHERIT) |
| app_guest | `SELECT password_hash FROM users` | red: sütun GRANT'ı yok |
| app_guest | gizli listeleri sayma | 0 satır (RLS) |
| app_user | başka kullanıcının bio'sunu güncelleme | 0 satır (RLS) |
| app_user | kendi rolünü `admin` yapma | red: sütun GRANT'ı yok |
| app_user | başkası adına puan ekleme | red: RLS `WITH CHECK` |
| app_moderator | başkasının yorumunu gizleme | 1 satır |
| app_moderator | kullanıcı rolü değiştirme | red |
| app_admin | yayını olan sanatçıyı silme | red: `ON DELETE RESTRICT` |

## Veri yükleme

Veri `database/data/` klasöründeki 15 CSV dosyasındadır, tablo başına bir dosya (UTF-8, ilk satır
kolon adları, NULL için `\N`, boolean için `1/0`). Dosyaları `generate_data.py` üretir (numpy,
sabit tohum `SEED = 42`; her çalıştırmada bayt bayt aynı çıktı). `csv_loader.py` dosyaları okur,
değerleri kolon tiplerine çevirir ve ODBC üzerinden toplu yükler.

Üretimdeki dağılımlar: popüler yayınlar daha çok puan alır, bazı kullanıcılar ve şarkılar daha çok
dinlenir (Zipf benzeri ağırlıklar); puanlar ortalaması 7 olan normal dağılımdan 1–10'a kırpılır;
yorumlar puan verilmiş çiftlerin alt kümesidir. Kimse kendini takip etmez ve kendi yorumunu beğenmez.
Dinlemeler 1 Ocak 2025 – 15 Kasım 2026 arasındadır.

| Tablo | Satır |
|---|---:|
| **listening_log** | **500.000** |
| ratings | 150.000 |
| list_items | 60.089 |
| review_likes | 60.000 |
| follows | 40.000 |
| track_artists | 39.647 |
| tracks | 36.122 |
| reviews | 30.000 |
| user_lists | 8.000 |
| release_genres | 7.978 |
| users | 5.000 |
| release_artists | 4.580 |
| releases | 4.000 |
| artists | 1.000 |
| genres | 40 |
| **toplam** | **946.456** |

Yükleme adımları:

1. Kolon tipleri koddan değil, kurulmuş şemadan (`information_schema.columns`) okunur. CSV başlığı
   tabloyla karşılaştırılır: tabloda olmayan kolon ya da eksik zorunlu kolon hata verir.
2. Değerler çevrilir: `\N` → NULL, `1/0` → boolean, zaman ve tarih → datetime/date. Çevrilemeyen
   değer dosya, satır ve kolonla raporlanır.
3. Kendine referanslı `genres` tablosunda üst türler alt türlerden önce yüklenir.
4. Satırlar 1.000'lik çok satırlı parametreli `INSERT … VALUES (?,…),(?,…)` ile gönderilir. Her
   paket bir SAVEPOINT içindedir: paket hata verirse satır satır denenir ve hatalı CSV satırı
   raporlanır. Örnek: `ratings.csv satır 5000: duplicate key value violates unique constraint
   "ratings_user_release_key" … Key (user_id, release_id)=(1902, 62) already exists.`
5. Tablolar FK sırasıyla (önce ebeveynler) yüklenir; her tablo tek transaction'dır (COMMIT).
6. id'ler CSV'den geldiği için SERIAL dizileri `setval` ile en büyük id'ye ayarlanır.
7. İndeksler ve yetkiler yüklemeden sonra kurulur, ardından `VACUUM (ANALYZE)`.

946.456 satır 18,0 saniyede yüklenir (saniyede yaklaşık 52.600 satır); kurulumun tamamı ~22 saniye.

**Tarih kaydırma.** CSV'deki en son kayıt 15 Kasım 2026'dadır. Kurulum tüm tarih ve zaman
kolonlarını aynı sayıda gün ileri kaydırır; en son gün kurulumdan bir önceki güne gelir
(2 Aralık'taki kurulumda 16 gün). Aralıklar, sıralama ve saatler korunur; "son 7 gün" ekranları ve
rapor 2 dolu gelir. Kapatmak için `setup.py --no-shift`.

**Veri denetimi.** Yüklemeden önce tüm dosyalar şemaya göre denetlendi: yinelenen anahtar, kırık FK,
aralık dışı değer, fazla uzun metin ya da tür ağacında döngü yok; kısıtlara takılan satır olmadı.

Veriye özgü notlar:

- **Şifreler** tuzsuz SHA-256 özeti (64 hex karakter) ve her kullanıcının şifresi kendi kullanıcı
  adı. Uygulama bu biçimi de doğrular (`backend/security.py`); yeni hesaplar PBKDF2 ile saklanır.
  Gerçek bir sistemde bu özetler ilk girişte PBKDF2'ye yükseltilmeli ya da şifreler sıfırlanmalıdır.
- **Kapak adresleri** `covers.tonearm.test` alan adında. `.test` ayrılmış bir alan adıdır ve hiçbir
  zaman çözülmez; arayüz kapağı kendisi çizer, görsel yüklenirse üstüne koyar.
- **245 sanatçı adı** tekrar ediyor; şemada sanatçı adı UNIQUE olmadığı için geçerli.

## Transaction'lar

Üçü de backend'de açık `COMMIT` / `ROLLBACK` ile yazıldı. `SQL_LOG=1` ile çalıştırılırsa adımlar
konsolda görünür.

| # | Uç nokta | Adımlar | Hata durumu |
|---|---|---|---|
| 1 | `POST /api/releases/:id/log` (`routes/interactions.py`) | ratings UPSERT → reviews INSERT → liste sahipliği kontrolü → list_items INSERT → COMMIT | yayın listede zaten varsa PK ihlali → ROLLBACK, puan ve yorum da kaydedilmez (409) |
| 2 | `POST/PUT /api/admin/releases` (`routes/admin.py`) | releases → release_artists → release_genres → tracks → track_artists → COMMIT; sıra değişikliği için `SET CONSTRAINTS … DEFERRED` | ana sanatçı yok, şarkı yok, geçersiz süre ya da FK hatası → ROLLBACK (400) |
| 3 | `DELETE /api/me` (`routes/me.py`) | silinecek kayıtları say → `DELETE FROM users` → CASCADE / SET NULL → COMMIT | hata → ROLLBACK, hesap olduğu gibi kalır |

Üçü de `backend/tests/test_api.py` içinde gerçek veritabanına karşı test edilir. TX1 ve TX2 için
ROLLBACK senaryoları da var: ROLLBACK sonrası puanın, yorumun ve yayının kaydedilmediği ayrıca
doğrulanır.

## Performans

`benchmark.py` her sorguyu `EXPLAIN (ANALYZE, BUFFERS)` ile iki kez çalıştırır: indeksler açıkken ve
planlayıcının indeks kullanımı kapalıyken (`enable_indexscan / bitmapscan / indexonlyscan = off`,
yalnız o transaction için). İndeksler silinmez. Değerler 5 çalıştırmanın ortancasıdır. Tam tablo
ve planlar: [`benchmark_results.md`](benchmark_results.md). Aynı karşılaştırma arayüzde
`#/admin/reports` → **Explain** düğmesiyle canlı gösterilir.

| Sorgu | ms (indeks açık) | ms (kapalı) | Hızlanma |
|---|---:|---:|---:|
| Rapor 1: JOIN + GROUP BY / HAVING | 63,5 | 79,4 | 1,3× |
| Rapor 2: JOIN + alt sorgu (takip ettiklerinin dinledikleri) | 0,40 | 58,4 | 148× |
| Rapor 3: `RANK() OVER (PARTITION BY)` | 56,5 | 58,2 | 1,0× |
| Rapor 4: self-join + `releases` (ortak yüksek puanlar, tüm tipler) | 721 | 802 | 1,1× |
| Rapor 5: 3 tablo + alt sorgu + `SUM OVER`, `LAG` (platform geneli) | 248 | 230 | 0,9× |
| Rapor 5, tek kullanıcı | 2,2 | 16,2 | 7,4× |
| Dinleme günlüğü (son 100 kayıt) | 0,05 | 10,0 | 213× |
| Yayın sayfası: şarkı başına dinlenme | 0,04 | 165 | 4.100× |
| Haftanın trend yayınları | 5,1 | 49,5 | 9,6× |

Milisaniyenin altındaki sorgularda oran her ölçümde değişir (ör. dinleme günlüğü bir ölçümde 122×,
birinde 333×), çünkü çok küçük bir sayıya bölünür. Anlamlı olan büyüklük mertebesidir.

Yorum:
- **Seçici sorgularda** (tek kullanıcı, tek yayın, son 7 gün) indeks yüz binlerce satırlık taramayı
  birkaç sayfa okumaya indirir. Kazanç burada büyük.
- **Tüm tabloyu toplayan sorgularda** (rapor 1, 3 ve platform geneli rapor 5) tablonun neredeyse
  hepsi zaten okunmak zorunda; sıralı tarama en ucuz yoldur. Rapor 5'te iki planın maliyeti aynıdır
  (105.658); süre farkı ölçüm gürültüsüdür. Aynı rapor tek kullanıcı için çalıştırıldığında
  `idx_listening_user_played` yaklaşık 7 kat hızlandırır; kazancın sınırlı kalmasının nedeni kullanıcının
  kayıtlarının `tracks` ve `releases` ile birleştirilmesidir.
- **Rapor 4** (`ratings` self-join, `releases` ile isteğe bağlı yayın tipi; varsayılan tüm tipler) ara
  rapordaki tek kolonlu `ratings(release_id)` indeksiyle 1.714 ms sürüyor, indekssiz hâli 787 ms: indeks
  sorguyu iki kattan fazla **yavaşlatıyor**. Plan nedenini gösteriyor: nested loop'un iç tarafı her
  eşleşme için tabloya geri dönüyor, yaklaşık 6,2 milyon buffer okunuyor (indekssiz plan 2.211 buffer
  okuyor). Çözüm iki adımdı: (1) indeks kapsayan hâle getirildi,
  `(release_id, score, user_id)`; iç taraf tabloya gitmeden indeks-yalnız tarama yapar ve
  `score >= ?` koşulu indeks koşuluna girer. (2) Sorgu önce kullanıcı id çiftlerini toplayıp sonra
  `users` ile birleşecek şekilde yeniden yazıldı; sonuç kümesi aynıdır. Şimdi indeksli ~720–735 ms,
  indekssiz ~790–800 ms. Kapsayan indeks yavaşlamayı ortadan kaldırdı ama bu veride belirgin bir
  hızlanma sağlamıyor, çünkü yüksek puanların neredeyse hepsi okunmak zorunda. Yalnızca albümler
  süzüldüğünde okunacak puan azalır ve üç durum da 555–646 ms arasında kalır.
