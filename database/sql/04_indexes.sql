-- =========================================================
-- Tonearm — 04: indeksler
-- Birincil anahtar ve UNIQUE kısıtları kendi indekslerini zaten oluşturur
-- (ör. ratings(user_id, release_id), follows(follower_id, followed_id)).
-- PostgreSQL yabancı anahtar kolonlarına kendiliğinden indeks açmaz; gerekenler aşağıda.
-- Veri yüklendikten sonra çalıştırılır (toplu yükleme indekssiz daha hızlıdır).
-- =========================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;   -- şarkı araması için trigram indeksi (en altta)

-- Ara rapor §2.17'de planlanan indeksler
CREATE INDEX idx_listening_user_played   ON listening_log (user_id, played_at DESC);  -- kullanıcı geçmişi, aylık trend
CREATE INDEX idx_listening_track         ON listening_log (track_id);                 -- şarkı bazlı dinleme sayıları
-- ratings(release_id): ara raporda tek kolondu. Rapor 4'ün self-join'i için kapsayan (covering) hâle
-- getirildi: (release_id, score, user_id) → iç tarafta tabloya gitmeden indeks-yalnız tarama, score
-- aralığı indeks koşulunda. Ölçüm ve gerekçe: database/README.md → Performans, benchmark_results.md.
-- release_id ön eki yayın ortalaması için yine kullanılır.
CREATE INDEX idx_ratings_release         ON ratings (release_id, score, user_id);     -- yayın ortalama puanı, rapor 4
CREATE INDEX idx_reviews_release         ON reviews (release_id, created_at DESC);    -- yayının yorumları
CREATE INDEX idx_follows_followed        ON follows (followed_id);                    -- takipçi listesi
CREATE INDEX idx_release_genres_genre    ON release_genres (genre_id);                -- türe göre yayın listesi
CREATE INDEX idx_review_likes_review     ON review_likes (review_id);                 -- yorum beğeni sayısı

-- Uygulama sırasında eklenenler
CREATE INDEX idx_listening_played        ON listening_log (played_at);                -- haftalık trend, son 7 gün
CREATE INDEX idx_reviews_user            ON reviews (user_id, created_at DESC);       -- profil yorumları, hesap silme
CREATE INDEX idx_release_artists_artist  ON release_artists (artist_id);              -- sanatçı diskografisi, RESTRICT
CREATE INDEX idx_track_artists_artist    ON track_artists (artist_id);                -- konuk olduğu şarkılar, RESTRICT
CREATE INDEX idx_list_items_release      ON list_items (release_id);                  -- yayın silinince CASCADE (3,5× hızlı)
CREATE INDEX idx_user_lists_user         ON user_lists (user_id, created_at DESC);    -- kullanıcının listeleri
CREATE UNIQUE INDEX uq_genres_name_lower ON genres (lower(name));                     -- 'Rock' ile 'rock' aynı tür (kısıt)

-- Arama: ILIKE '%…%' için trigram (pg_trgm) GIN indeksi. Eşleşen aramada planlayıcı ilk 20 sonuçta
-- durur; sonuçsuz/seyrek aramada 36 bin şarkının taranmasını önler (3,6 ms → 0,01 ms).
CREATE INDEX idx_tracks_title_trgm       ON tracks   USING gin (title gin_trgm_ops);

-- ---------------------------------------------------------
-- Ölçüp kaldırdıklarımız (pg_stat_user_indexes ile kullanılmayanlar bulundu, gerçek uygulama
-- sorgularıyla indeksli/indekssiz ölçüldü; ayrıntı: database/README.md → İndeksler)
--   ratings (user_id, rated_at DESC)      4,6 MB  ratings_user_release_key (user_id, …) zaten kullanıcının
--                                                 puanlarını buluyor; ~30 satırı sıralamak bedava. Fark yok.
--   users USING gin (username trgm)       384 kB  arama "username ILIKE ? OR display_name ILIKE ?";
--                                                 OR'un diğer tarafı indekssiz → planlayıcı kullanamıyor.
--   releases USING gin (title trgm)       120 kB  arama "title ILIKE ? OR sanatçı adı ILIKE ?"; aynı sebep.
--   releases (release_date DESC)          104 kB  sorgular DESC NULLS LAST sıralıyor, indeks bu sırayı veremez;
--                                                 yıl filtresinde de fark yok (24,26 / 24,28 ms).
--   artists USING gin (name trgm)          64 kB  1.000 satır; kazanç 0,1 ms.
--   genres (parent_genre_id)               16 kB  40 satır; hiç kullanılmadı.
-- ---------------------------------------------------------
