-- =========================================================
-- Tonearm — 02: view'lar
-- Ara rapor §2.18: "Ortalama puan, beğeni sayısı gibi türetilebilir
-- değerler saklanmaz, view ile hesaplanır."
-- security_invoker = true → view'u sorgulayan rolün yetkileri ve satır
-- düzeyi güvenlik (RLS) kuralları alttaki tablolar için de geçerli olur.
-- =========================================================

-- Yayın başına puan sayısı ve ortalama (sıralama/filtre için tüm yayınlarda kullanılır)
CREATE VIEW v_release_stats WITH (security_invoker = true) AS
SELECT r.release_id,
       count(rt.rating_id)::int  AS rating_count,
       round(avg(rt.score), 2)   AS avg_score
FROM releases r
LEFT JOIN ratings rt ON rt.release_id = r.release_id
GROUP BY r.release_id;

-- Şarkı başına dinlenme sayısı (listening_log(track_id) indeksiyle şarkı şarkı hesaplanır)
CREATE VIEW v_track_plays WITH (security_invoker = true) AS
SELECT t.track_id,
       t.release_id,
       (SELECT count(*) FROM listening_log l WHERE l.track_id = t.track_id)::int AS play_count
FROM tracks t;

-- Yorum başına beğeni sayısı
CREATE VIEW v_review_like_counts WITH (security_invoker = true) AS
SELECT rv.review_id,
       (SELECT count(*) FROM review_likes rl WHERE rl.review_id = rv.review_id)::int AS like_count
FROM reviews rv;

-- Kullanıcı başına sosyal ve etkinlik sayıları
CREATE VIEW v_user_stats WITH (security_invoker = true) AS
SELECT u.user_id,
       (SELECT count(*) FROM follows f WHERE f.followed_id = u.user_id)::int              AS followers_count,
       (SELECT count(*) FROM follows f WHERE f.follower_id = u.user_id)::int              AS following_count,
       (SELECT count(*) FROM ratings r WHERE r.user_id = u.user_id)::int                  AS ratings_count,
       (SELECT round(avg(r.score), 2) FROM ratings r WHERE r.user_id = u.user_id)         AS avg_score,
       (SELECT count(*) FROM reviews rv WHERE rv.user_id = u.user_id)::int                AS reviews_count,
       (SELECT count(*) FROM reviews rv WHERE rv.user_id = u.user_id AND NOT rv.is_removed)::int AS visible_reviews_count,
       (SELECT count(*) FROM listening_log l WHERE l.user_id = u.user_id)::int            AS listens_count
FROM users u;

-- Sanatçı başına yayın/şarkı sayısı, ana sanatçısı olduğu yayınların puanları ve dinlenme
CREATE VIEW v_artist_stats WITH (security_invoker = true) AS
SELECT a.artist_id,
       (SELECT count(*) FROM release_artists ra WHERE ra.artist_id = a.artist_id)::int AS release_count,
       (SELECT count(*) FROM track_artists ta WHERE ta.artist_id = a.artist_id)::int   AS track_count,
       ps.rating_count,
       ps.avg_score,
       (SELECT count(*)
          FROM release_artists ra
          JOIN tracks t        ON t.release_id = ra.release_id
          JOIN listening_log l ON l.track_id = t.track_id
         WHERE ra.artist_id = a.artist_id)::int                                         AS listen_count
FROM artists a
LEFT JOIN LATERAL (
    SELECT count(rt.rating_id)::int AS rating_count, round(avg(rt.score), 2) AS avg_score
      FROM release_artists ra
      JOIN ratings rt ON rt.release_id = ra.release_id
     WHERE ra.artist_id = a.artist_id AND ra.is_primary
) ps ON TRUE;

-- Tür ağacı (kendine referanslı ilişki, WITH RECURSIVE): her tür için kendisi + tüm alt türleri
CREATE VIEW v_genre_descendants WITH (security_invoker = true) AS
WITH RECURSIVE tree (ancestor_id, genre_id, depth) AS (
    SELECT g.genre_id, g.genre_id, 0
      FROM genres g
    UNION ALL
    SELECT t.ancestor_id, g.genre_id, t.depth + 1
      FROM tree t
      JOIN genres g ON g.parent_genre_id = t.genre_id
)
SELECT ancestor_id, genre_id, depth FROM tree;

-- Tür başına yayın sayısı
CREATE VIEW v_genre_counts WITH (security_invoker = true) AS
SELECT g.genre_id, g.name, g.parent_genre_id,
       (SELECT count(*) FROM release_genres rg WHERE rg.genre_id = g.genre_id)::int AS release_count
FROM genres g;
