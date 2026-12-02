# Tonearm — REST API sözleşmesi

Frontend tüm veriyi bu endpoint'lerden okur. Sözleşmeyi `backend/routes/*.py` uygular
(Flask + pyodbc → psqlODBC → PostgreSQL). Frontend'de isteklerin geçtiği tek yer `js/api.js`;
adres `js/config.js` → `API_BASE`. `backend/tests/test_api.py` backend'i bu sözleşmeye göre
uçtan uca test eder.

```
Tarayıcı  ──HTTP/JSON──▶  backend/ (Flask)  ──ODBC──▶  PostgreSQL (tonearm)
```

> Backend'de her HTTP isteği tek bir veritabanı transaction'ıdır. İstek başında
> `SET LOCAL ROLE app_guest | app_user | app_moderator | app_admin` ve
> `set_config('app.user_id', …)` çalışır; yetki kontrollerini (sütun GRANT'ları, satır düzeyi
> güvenlik) PostgreSQL yapar. Ayrıntı: `database/README.md`.

---

## Genel kurallar

| Konu | Kural |
|---|---|
| Gövde | İstek ve yanıtlar `application/json` |
| Kimlik | `POST /api/auth/login` bir `token` döndürür; frontend sonraki isteklere `Authorization: Bearer <token>` ekler |
| Hata | HTTP durum kodu + `{ "message": "English description" }`. Frontend `message` alanını kullanıcıya olduğu gibi toast olarak gösterir; arayüz İngilizce olduğu için mesajlar da İngilizce. Backend'de veritabanı hataları SQLSTATE ve kısıt adına göre eşlenir (`backend/errors.py`): 23505 → 409, 23503 → 409/400, 23514 → 400, 42501 → 403 |
| 401 | Oturum yok ya da geçersiz → frontend giriş sayfasına yönlendirir |
| 403 | Rol yetmiyor |
| 409 | UNIQUE / PK ihlali, `ON DELETE RESTRICT` |
| 400 | CHECK / NOT NULL ihlali, geçersiz girdi, transaction ROLLBACK |
| Tarih | ISO 8601 (`2026-11-17T12:30:00.000Z`); `release_date` için `YYYY-MM-DD` |
| Gizlilik | `password_hash` hiçbir yanıtta yer almaz (sütun bazlı GRANT ile uyumlu) |
| CORS | Frontend farklı bir porttan servis edilirse `Access-Control-Allow-Origin` ve `Authorization` başlığına izin verin. En kolayı: bu klasörü backend'in statik dosyaları olarak servis edip `API_BASE: ''` kullanmak |

### Roller

`guest` (token yok) → `user` → `moderator` → `admin`. Üst rol alttakinin tüm yetkilerine sahiptir.

---

## Ortak JSON şekilleri

```jsonc
// User (herkese açık)
{ "user_id": 1416, "username": "ardaozturk1416", "display_name": "Arda Ozturk", "country": "IT", "role": "user" }

// Me — users satırı, password_hash HARİÇ
{ "user_id": 1416, "username": "ardaozturk1416", "email": "ardaozturk1416@tonearm.test", "display_name": "…", "bio": "…",
  "country": "IT", "role": "user", "is_active": true, "created_at": "…" }

// UserCard = User + sosyal sayılar
{ …User, "bio": "…", "created_at": "…", "is_active": true,
  "followers_count": 34, "following_count": 24, "ratings_count": 46,
  "is_following": false,   // oturumdaki kullanıcı bu kişiyi takip ediyor mu
  "follows_me": true }     // bu kişi oturumdaki kullanıcıyı takip ediyor mu

// ReleaseSummary — listelerde, kartlarda kullanılır
{ "release_id": 5, "title": "Sis Çanı", "release_type": "ALBUM", "release_date": "2021-12-09",
  "label": "Ferro Records", "cover_url": null,
  "artists": [{ "artist_id": 2, "name": "Selin Aras", "is_primary": true }],
  "genres":  [{ "genre_id": 17, "name": "Synth-pop" }],
  "avg_score": 8.42,      // AVG(ratings.score), puan yoksa null
  "rating_count": 19 }

// Review
{ "review_id": 10, "release_id": 5, "body": "…", "created_at": "…",
  "is_removed": false, "removed_by": null /* | User */,
  "user": User, "score": 9 /* yazarın bu yayına verdiği puan, yoksa null */,
  "like_count": 22, "liked_by_me": false,
  "release": ReleaseSummary /* yalnızca bazı endpoint'lerde */ }

// Listen (listening_log satırı + join)
{ "log_id": 812, "played_at": "…",
  "track":   { "track_id": 41, "title": "…", "track_no": 3, "duration_sec": 211 },
  "release": { "release_id": 5, "title": "…", "release_type": "ALBUM", "release_date": "…", "cover_url": null },
  "artists": [{ "artist_id": 2, "name": "Selin Aras", "role": "main" }] }

// Track (arama sonuçları)
{ "track_id": 41, "title": "…", "track_no": 3, "duration_sec": 211, "release": {…}, "artists": [...] }

// List
{ "list_id": 1, "user_id": 3, "title": "…", "description": "…", "is_public": true, "created_at": "…",
  "owner": User, "item_count": 10, "covers": [ReleaseSummary /* en fazla 5 */] }

// Page<T>
{ "items": [T], "total": 245, "page": 1, "limit": 100 }
```

---

## 1. Kimlik — `users`

| Metot | Path | Gövde / Query | Yanıt | Not |
|---|---|---|---|---|
| POST | `/api/auth/register` | `{username, email, password, display_name?}` | `{token, user: Me}` | username `^[a-z0-9_.]{3,30}$`, şifre ≥ 6; UNIQUE → 409 |
| POST | `/api/auth/login` | `{login, password}` | `{token, user: Me}` | `login` = kullanıcı adı **veya** e-posta. `is_active=false` → 403 |
| POST | `/api/auth/logout` | — | `{ok:true}` | |
| GET | `/api/auth/me` | — | `Me` | 401 ise frontend oturumu kapatır |

## 2. Katalog — misafir erişimi

| Metot | Path | Query | Yanıt | Not |
|---|---|---|---|---|
| GET | `/api/stats/public` | — | `{releases, artists, tracks, users, ratings, reviews, listens, listens_7d}` | Ana sayfa sayaçları |
| GET | `/api/genres` | — | `[{genre_id, name, parent_genre_id, release_count}]` | |
| GET | `/api/catalog/facets` | — | `{genres:[…], years:[2026,…], types:['ALBUM','EP','SINGLE']}` | Keşfet filtreleri |
| GET | `/api/releases` | `genre_id, type, year, q, sort, page, limit` | `Page<ReleaseSummary>` | `genre_id` **alt türleri de kapsar** (`WITH RECURSIVE`). `sort`: `new` \| `old` \| `top` \| `popular` \| `az` |
| GET | `/api/releases/:id` | — | `ReleaseDetail` ↓ | |
| GET | `/api/releases/:id/reviews` | `sort=top\|new` | `[Review]` | Gizlenmiş yorumlar yalnızca moderatöre ve yazarına döner |
| GET | `/api/artists` | `q` | `[artist + {release_count, track_count}]` | |
| GET | `/api/artists/:id` | — | `{…artist, releases:[ReleaseSummary+is_primary], featured:[{track_id,title,duration_sec,release}], genres, stats:{release_count, rating_count, avg_score, listen_count}}` | |
| GET | `/api/search` | `q, type=all\|releases\|artists\|tracks\|users, limit` | `{releases, artists, tracks, users}` | Yayın araması sanatçı adında da arar |
| GET | `/api/charts/top` | `genre_id, type, min_ratings, limit` | `[ReleaseSummary]` | `HAVING COUNT(*) >= min_ratings`, `avg_score DESC` |
| GET | `/api/charts/trending` | `days=7, limit` | `[ReleaseSummary + {plays}]` | listening_log son N gün |
| GET | `/api/reviews/popular` | `limit` | `[Review + release]` | Ana sayfa |

```jsonc
// ReleaseDetail = ReleaseSummary +
{ "created_by": 1,
  "tracks": [{ "track_id": 41, "release_id": 5, "track_no": 1, "title": "…", "duration_sec": 377,
               "artists": [{ "artist_id": 2, "name": "…", "role": "main" }, { …, "role": "featured" }],
               "play_count": 23 }],
  "total_duration_sec": 2580, "listen_count": 23,
  "rating_distribution": [0,0,0,0,0,1,4,6,3,5],   // 1..10 puan için adet
  "review_count": 4,
  "my_rating": 9,          // yalnızca oturum varsa; puan yoksa null
  "my_list_ids": [1, 3] }  // oturumdaki kullanıcının bu yayını içeren listeleri
```

## 3. Puan · yorum · beğeni — `ratings`, `reviews`, `review_likes`

| Metot | Path | Gövde | Yanıt | Not |
|---|---|---|---|---|
| PUT | `/api/releases/:id/rating` | `{score}` | ratings satırı | **Upsert** — UNIQUE(user_id, release_id). CHECK 1–10 → 400 |
| DELETE | `/api/releases/:id/rating` | — | `{ok}` | |
| POST | `/api/releases/:id/reviews` | `{body}` | `Review` | |
| PUT | `/api/reviews/:id` | `{body}` | `Review` | Yalnızca yazar (veya admin) |
| DELETE | `/api/reviews/:id` | — | `{ok}` | review_likes CASCADE |
| POST | `/api/reviews/:id/like` | — | `{review_id, like_count, liked_by_me}` | İdempotent; kendi yorumunu beğenme → 400 |
| DELETE | `/api/reviews/:id/like` | — | `{review_id, like_count, liked_by_me}` | |
| POST | `/api/releases/:id/log` | `{score?, review?, list_id?}` | `{ok, committed:['ratings','reviews','list_items']}` | **Transaction #1** ↓ |

**Transaction #1 — puan + yorum + listeye ekleme.** Üç adım tek `BEGIN … COMMIT` içinde.
Herhangi biri başarısız olursa (ör. yayın zaten listede → PK ihlali) `ROLLBACK`; puan ve yorum da
yazılmamalı. Hata mesajı `"ROLLBACK — …"` ile başlarsa arayüz bunu kullanıcıya açıkça gösterir.
`committed` dizisi gerçekten yazılan tabloları listeler.

## 4. Listeler — `user_lists`, `list_items`

| Metot | Path | Gövde | Yanıt | Not |
|---|---|---|---|---|
| GET | `/api/me/lists` | — | `[List]` | Özel listeler dahil |
| GET | `/api/users/:username/lists` | — | `[List]` | Başkasının yalnızca `is_public` listeleri |
| GET | `/api/lists/:id` | — | `List + {items:[{position, added_at, release: ReleaseSummary}]}` | Özel liste + sahibi değil → 403 |
| POST | `/api/lists` | `{title, description?, is_public}` | `List` | |
| PUT | `/api/lists/:id` | herhangi bir alt küme | `List` | |
| DELETE | `/api/lists/:id` | — | `{ok}` | list_items CASCADE |
| POST | `/api/lists/:id/items` | `{release_id}` | `{ok, position}` | Sona eklenir; zaten varsa 409 |
| DELETE | `/api/lists/:id/items/:releaseId` | — | `{ok}` | Kalan `position`'lar 1..n yeniden numaralanır |
| PUT | `/api/lists/:id/items/order` | `{release_ids:[6,5,4]}` | `{ok}` | Dizideki sıra = yeni `position` |

## 5. Dinleme günlüğü — `listening_log`

| Metot | Path | Gövde / Query | Yanıt | Not |
|---|---|---|---|---|
| GET | `/api/me/listens` | `from, to` (ISO), `page, limit` | `Page<Listen> + {total_seconds}` | `played_at DESC`. İndeks: `(user_id, played_at DESC)` |
| POST | `/api/me/listens` | `{entries:[{track_id, played_at}]}` | `{inserted, items:[Listen]}` | Tek kayıt için `{track_id, played_at}` de kabul edilir. Gelecek tarih → 400 |
| DELETE | `/api/me/listens/:id` | — | `{ok}` | Yalnızca kendi kaydı |

## 6. Sosyal — `follows`, `users`

| Metot | Path | Yanıt | Not |
|---|---|---|---|
| GET | `/api/users?q=&limit=` | `[UserCard]` | `q` boşsa en çok takip edilenler |
| GET | `/api/users/:username` | `UserCard + {is_self, avg_score, counts:{ratings, reviews, lists, followers, following, listens}}` | Profil başlığı |
| GET | `/api/users/:username/ratings?limit=` | `[{score, rated_at, release}]` | |
| GET | `/api/users/:username/reviews` | `[Review + release]` | |
| GET | `/api/users/:username/listens?limit=` | `[Listen]` | |
| GET | `/api/users/:username/followers` | `[UserCard]` | |
| GET | `/api/users/:username/following` | `[UserCard]` | |
| POST | `/api/users/:username/follow` | `{following:true, followers_count}` | Kendini takip → 400 (CHECK) |
| DELETE | `/api/users/:username/follow` | `{following:false, followers_count}` | |

## 7. Akış · istatistik · öneri

| Metot | Path | Query | Yanıt |
|---|---|---|---|
| GET | `/api/me/feed` | `type=all\|rating\|review\|listen, limit` | `{following_count, items:[FeedItem]}` |
| GET | `/api/me/feed/top-tracks` | `days=7, limit` | `[Track + {plays, listeners}]` — rapor 2'nin kullanıcıya özel hali |
| GET | `/api/me/stats` | `range=12m\|30d\|all` | ↓ |
| GET | `/api/me/similar` | `min_score=8, limit` | `{min_score, my_high_count, items:[{user: UserCard, common_count, similarity, common:[ReleaseSummary]}]}` |

```jsonc
// FeedItem — type'a göre
{ "type": "rating", "at": "…", "user": User, "release": ReleaseSummary, "score": 8 }
{ "type": "review", "at": "…", "user": User, "release": ReleaseSummary, "review": Review }
{ "type": "listen", "at": "…", "user": User, "track": {…}, "release": {…}, "artists": [...] }

// /api/me/stats
{ "range": "12m",
  "totals": { "plays": 1139, "seconds": 300780, "artists": 22, "releases": 42, "ratings": 46, "avg_score": 7.1, "reviews": 15 },
  "monthly": [{ "month": "2025-12", "plays": 48, "cumulative": 48 }, …],   // boş aylar 0 ile doldurulur
  "top_artists": [{ "artist_id": 20, "name": "…", "plays": 230 }],
  "top_genres":  [{ "genre_id": 15, "name": "Fusion", "plays": 359 }],
  "top_tracks":  [Track + { "plays": 30 }],
  "rating_distribution": [{ "score": 1, "count": 0 }, …, { "score": 10, "count": 3 }] }
```

`similarity` = Jaccard (ortak yüksek puan / iki kullanıcının yüksek puanlarının birleşimi), 0–1 arası.

## 8. Profil / hesap

| Metot | Path | Gövde | Yanıt | Not |
|---|---|---|---|---|
| PUT | `/api/me` | `{display_name?, email?, bio?, country?}` | `Me` | `country` CHAR(2); e-posta UNIQUE |
| POST | `/api/me/deactivate` | — | `{ok}` | `is_active = FALSE` |
| DELETE | `/api/me` | `{confirm: "<username>"}` | `{ok, deleted:{tablo: satır_sayısı}}` | **Transaction #3** — bağlı tüm kayıtlar CASCADE, `releases.created_by` ve `reviews.removed_by` SET NULL |

## 9. Yönetici / moderatör

| Metot | Path | Rol | Gövde / Query | Yanıt |
|---|---|---|---|---|
| GET | `/api/admin/overview` | admin | — | `{tables:[{name, rows}], roles:[{role,count}], inactive_users, removed_reviews, listens_today, ratings_today}` |
| POST | `/api/admin/releases` | admin | `ReleasePayload` ↓ | `{release_id, committed:[…]}` — **Transaction #2** |
| PUT | `/api/admin/releases/:id` | admin | `ReleasePayload` | aynı |
| DELETE | `/api/admin/releases/:id` | admin | — | `{ok, deleted:{tablo: n}}` |
| POST · PUT · DELETE | `/api/admin/artists[/:id]` | admin | `{name, country?, formed_year?, bio?}` | artist satırı. Yayını/şarkısı olan sanatçı silinirse **409 (RESTRICT)** |
| POST · PUT · DELETE | `/api/admin/genres[/:id]` | admin | `{name, parent_genre_id?}` | genre satırı. Silmede alt türler SET NULL, release_genres CASCADE; döngü → 400 |
| GET | `/api/admin/reviews` | moderator | `status=all\|active\|removed, q, page, limit` | `Page<Review + release>` |
| POST | `/api/admin/reviews/:id/remove` | moderator | — | `Review` (`is_removed=true, removed_by=me`) |
| POST | `/api/admin/reviews/:id/restore` | moderator | — | `Review` |
| GET | `/api/admin/users` | admin | `q, role, status=active\|inactive, page, limit` | `Page<Me + {ratings_count, reviews_count, listens_count}>` |
| PUT | `/api/admin/users/:id` | admin | `{role?}` ve/veya `{is_active?}` | aynı şekil. Kendi hesabına → 400 |
| GET | `/api/admin/reports/:n` | admin | rapora göre ↓ | `{columns:[{key,label,type}], rows:[…]}` |
| GET | `/api/admin/reports/:n/explain` | admin | rapor parametreleriyle aynı | `{with_index, without_index}` — yalnız gerçek backend ↓ |

```jsonc
// ReleasePayload (Transaction #2: releases → release_artists → release_genres → tracks → track_artists)
{ "title": "…", "release_type": "EP", "release_date": "2026-11-01", "label": "…", "cover_url": "",
  "artists":   [{ "artist_id": 1, "is_primary": true }, { "artist_id": 7, "is_primary": false }],
  "genre_ids": [2, 5],
  "tracks": [
    { "track_id": 41,   "title": "Bir", "duration_sec": 200, "featured": [2] },  // track_id: mevcut şarkı korunur (güncelleme)
    { "track_id": null, "title": "İki", "duration_sec": 180, "featured": [] }   // null: yeni şarkı
  ] }
```

Kurallar: en az bir ana sanatçı ve en az bir şarkı olmalı; şarkı adı boş olamaz; `duration_sec > 0`.
Hata → `400 "ROLLBACK — …"`. `track_no` gönderilen sıraya göre 1..n atanır. Her şarkıya ana
sanatçılar `role='main'`, `featured` dizisindekiler `role='featured'` olarak `track_artists`'e yazılır.
Güncellemede payload'da olmayan eski şarkılar silinir (listening_log CASCADE).

### Raporlar — `columns[].type`: `text` \| `num` \| `score`

| n | Teknik | Query | `?` bağlama sırası | Kolonlar |
|---|---|---|---|---|
| 1 | JOIN + GROUP BY / HAVING | `min_ratings=50` | `min_ratings` | `genre, release_count, rating_count, avg_score` |
| 2 | JOIN + subquery | `username=ardaozturk1416, days=7` | `username, days` | `track_title, artist, release_title, listeners, plays` |
| 3 | `RANK() OVER (PARTITION BY)` | `min_ratings=20, top_n=3` | `min_ratings, top_n` | `genre, genre_rank, release_title, avg_score, rating_count` |
| 4 | Self-join + `releases` | `min_score=8, release_type=` (boş = tüm tipler; `album`, `ep`, `single`), `min_common=4` | `min_score, min_score, release_type, release_type, min_common` — tip boşsa ikisi de **NULL** | `user_1, user_2, shared_high_ratings` |
| 5 | 3 tablo JOIN + alt sorgu + window (`SUM OVER`, `LAG`) | `username` (boş = platform) | `username, username` — boşsa ikisi de **NULL** | `month, plays, hours, album_share, cumulative, change` |

Her raporun SQL'i `js/pages/admin.js` içindeki `REPORTS` dizisinde (`sql` alanı) duruyor ve
arayüzde **SQL** düğmesiyle gösteriliyor. Backend aynı metni `backend/reports.py`'den ODBC'ye
**olduğu gibi** verir (iki kopyanın aynı olduğunu `backend/tests/test_reports_sync.py` denetler):

- Değerler string birleştirmeyle değil, `?` işaretlerine yukarıdaki sırayla parametre olarak
  bağlanır (`SQLBindParameter`; pyodbc'de `cursor.execute(sql, (…))`). Aynı parametre iki kez
  geçiyorsa iki kez bağlanır.
- Sayılar `CAST(? AS INTEGER)` ile yazıldı; sürücü değeri metin olarak gönderse de PostgreSQL
  tipi doğru çözer. Rapor 5'teki `CAST(? AS VARCHAR) IS NULL` de aynı nedenle (tek başına
  `? IS NULL` → "could not determine data type of parameter" hatası verebilir).
- Rapor 5'te kullanıcı boş gelirse backend iki parametreye de `NULL` bağlar → tüm platform.

### `GET /api/admin/reports/:n/explain` — indeks etkisi

Aynı sorguyu aynı parametrelerle iki kez `EXPLAIN (ANALYZE, BUFFERS)` ile çalıştırır:
önce normal, sonra `SET LOCAL enable_indexscan / enable_bitmapscan / enable_indexonlyscan = off`
ile. İkisi de ROLLBACK edilir; veride ya da oturum ayarlarında iz kalmaz. Arayüzde rapor
kartındaki **Explain** düğmesi bunu iki sütun hâlinde gösterir.

```jsonc
// rapor 2, username=ardaozturk1416, days=7 — plan: EXPLAIN'in metin çıktısı
{ "with_index":    { "total_cost": 676.84,   "execution_ms": 0.43,  "planning_ms": 0.54, "plan": "Limit  (cost=343.62..676.84 …)\n  ->  …Index Scan using idx_listening_user_played…" },
  "without_index": { "total_cost": 31448.33, "execution_ms": 66.91, "planning_ms": 0.40, "plan": "Limit  (cost=14760.41..31448.33 …)\n  ->  …Seq Scan on listening_log…" } }
```
