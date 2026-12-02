-- =========================================================
-- Tonearm — 05: veritabanı seviyesinde yetkilendirme (GRANT / REVOKE + RLS)
-- Ara rapor §3.5. Tablo sahibi (tonearm_owner) çalıştırır.
--
-- 1) GRANT/REVOKE: hangi rol hangi tabloda/sütunda ne yapabilir.
-- 2) Satır düzeyi güvenlik (RLS): "users'ta kendi satırı için UPDATE" gibi
--    kurallar. Oturumdaki kullanıcı app_uid() ile okunur.
-- Uygulama bu kuralları ayrıca kontrol eder; veritabanı son savunma hattıdır.
-- =========================================================

-- ---------- varsayılanları kapat ----------
REVOKE ALL ON DATABASE tonearm FROM PUBLIC;
GRANT  CONNECT, TEMPORARY ON DATABASE tonearm TO tonearm_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION app_uid(), auth_lookup(text), register_user(text, text, text, text),
                           list_exists(int), genres_no_cycle()
       FROM PUBLIC;
GRANT  USAGE ON SCHEMA public TO app_guest;   -- app_user/app_moderator/app_admin miras alır

-- ---------- app_guest: katalog ve view'larda yalnızca SELECT ----------
GRANT SELECT ON artists, genres, releases, release_artists, release_genres, tracks, track_artists,
                ratings, reviews, review_likes, user_lists, list_items, follows, listening_log
      TO app_guest;
-- users: password_hash ve email misafire açık değil (sütun bazlı GRANT)
GRANT SELECT (user_id, username, display_name, bio, country, role, is_active, created_at) ON users TO app_guest;
GRANT SELECT ON v_release_stats, v_track_plays, v_review_like_counts, v_user_stats,
                v_artist_stats, v_genre_descendants, v_genre_counts
      TO app_guest;
GRANT EXECUTE ON FUNCTION app_uid(), auth_lookup(text), register_user(text, text, text, text), list_exists(int)
      TO app_guest;

-- ---------- app_user: kendi etkileşim kayıtları ----------
GRANT SELECT (email) ON users TO app_user;                                     -- password_hash yine yok
GRANT UPDATE (email, display_name, bio, country, is_active) ON users TO app_user;  -- role değiştiremez
GRANT DELETE ON users TO app_user;                                             -- transaction #3, yalnızca kendi satırı (RLS)
GRANT INSERT, UPDATE, DELETE ON ratings, review_likes, user_lists, list_items, follows, listening_log TO app_user;
GRANT INSERT, DELETE ON reviews TO app_user;
GRANT UPDATE (body) ON reviews TO app_user;                                    -- gizleme alanlarına dokunamaz
GRANT USAGE ON SEQUENCE ratings_rating_id_seq, reviews_review_id_seq, user_lists_list_id_seq,
                        listening_log_log_id_seq
      TO app_user;

-- ---------- app_moderator: yorum gizleme / geri açma ----------
GRANT UPDATE (is_removed, removed_by) ON reviews TO app_moderator;

-- ---------- app_admin: tüm tablolarda tam yetki ----------
GRANT ALL ON ALL TABLES    IN SCHEMA public TO app_admin;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO app_admin;

-- =========================================================
-- Satır düzeyi güvenlik (RLS)
-- Politikalar rol üyeliğine göre birleşir: "TO app_user" kuralı
-- app_moderator ve app_admin için de geçerlidir.
-- Tablo sahibi ve süper kullanıcı RLS'ye takılmaz (toplu yükleme, yönetim).
-- =========================================================

-- users: herkes okur (sütun yetkileri ayrıca sınırlar); kullanıcı yalnızca kendi satırını
-- günceller/siler; yönetici hepsini.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
CREATE POLICY users_read        ON users FOR SELECT USING (true);
CREATE POLICY users_self_update ON users FOR UPDATE TO app_user
       USING (user_id = app_uid()) WITH CHECK (user_id = app_uid());
CREATE POLICY users_self_delete ON users FOR DELETE TO app_user USING (user_id = app_uid());
CREATE POLICY users_admin       ON users FOR ALL TO app_admin USING (true) WITH CHECK (true);

-- ratings / review_likes / listening_log: herkes okur, kullanıcı yalnızca kendi kaydını yazar
ALTER TABLE ratings ENABLE ROW LEVEL SECURITY;
CREATE POLICY ratings_read  ON ratings FOR SELECT USING (true);
CREATE POLICY ratings_own   ON ratings FOR ALL TO app_user
       USING (user_id = app_uid()) WITH CHECK (user_id = app_uid());
CREATE POLICY ratings_admin ON ratings FOR ALL TO app_admin USING (true) WITH CHECK (true);

ALTER TABLE review_likes ENABLE ROW LEVEL SECURITY;
CREATE POLICY review_likes_read  ON review_likes FOR SELECT USING (true);
CREATE POLICY review_likes_own   ON review_likes FOR ALL TO app_user
       USING (user_id = app_uid()) WITH CHECK (user_id = app_uid());
CREATE POLICY review_likes_admin ON review_likes FOR ALL TO app_admin USING (true) WITH CHECK (true);

ALTER TABLE listening_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY listening_read  ON listening_log FOR SELECT USING (true);
CREATE POLICY listening_own   ON listening_log FOR ALL TO app_user
       USING (user_id = app_uid()) WITH CHECK (user_id = app_uid());
CREATE POLICY listening_admin ON listening_log FOR ALL TO app_admin USING (true) WITH CHECK (true);

-- reviews: kullanıcı kendi yorumunu yazar/düzenler/siler; moderatör her yorumu gizleyip açabilir
ALTER TABLE reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY reviews_read      ON reviews FOR SELECT USING (true);
CREATE POLICY reviews_own       ON reviews FOR ALL TO app_user
       USING (user_id = app_uid()) WITH CHECK (user_id = app_uid());
CREATE POLICY reviews_moderate  ON reviews FOR UPDATE TO app_moderator USING (true) WITH CHECK (true);
CREATE POLICY reviews_admin     ON reviews FOR ALL TO app_admin USING (true) WITH CHECK (true);

-- follows: yalnızca kendi adına takip et / bırak
ALTER TABLE follows ENABLE ROW LEVEL SECURITY;
CREATE POLICY follows_read  ON follows FOR SELECT USING (true);
CREATE POLICY follows_own   ON follows FOR ALL TO app_user
       USING (follower_id = app_uid()) WITH CHECK (follower_id = app_uid());
CREATE POLICY follows_admin ON follows FOR ALL TO app_admin USING (true) WITH CHECK (true);

-- user_lists: özel listeleri yalnızca sahibi görür (gizlilik veritabanında da korunur)
ALTER TABLE user_lists ENABLE ROW LEVEL SECURITY;
CREATE POLICY lists_read  ON user_lists FOR SELECT USING (is_public OR user_id = app_uid());
CREATE POLICY lists_own   ON user_lists FOR ALL TO app_user
       USING (user_id = app_uid()) WITH CHECK (user_id = app_uid());
CREATE POLICY lists_admin ON user_lists FOR ALL TO app_admin USING (true) WITH CHECK (true);

-- list_items: listesi görünen kayıtlar okunur; yalnızca liste sahibi ekler/çıkarır/sıralar
ALTER TABLE list_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY list_items_read  ON list_items FOR SELECT
       USING (EXISTS (SELECT 1 FROM user_lists l WHERE l.list_id = list_items.list_id));
CREATE POLICY list_items_own   ON list_items FOR ALL TO app_user
       USING      (EXISTS (SELECT 1 FROM user_lists l WHERE l.list_id = list_items.list_id AND l.user_id = app_uid()))
       WITH CHECK (EXISTS (SELECT 1 FROM user_lists l WHERE l.list_id = list_items.list_id AND l.user_id = app_uid()));
CREATE POLICY list_items_admin ON list_items FOR ALL TO app_admin USING (true) WITH CHECK (true);
