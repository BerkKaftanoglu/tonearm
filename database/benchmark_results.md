# İndeks performans karşılaştırması

Ölçüm: 2026-12-01 20:50 · PostgreSQL 17.10 on x86_64-windows · ODBC (pyodbc + psqlODBC) · her değer 5 çalıştırmanın ortancası.

Veri hacmi: listening_log 500,000, ratings 150,000, review_likes 60,000, follows 40,000, reviews 30,000, users 5,000, tracks 36,122.

**Yöntem.** Her sorgu `EXPLAIN (ANALYZE, BUFFERS)` ile iki kez çalıştırıldı. "İndeksler kapalı" sütununda indeksler silinmedi; planlayıcıya yalnızca o transaction için `enable_indexscan`, `enable_bitmapscan` ve `enable_indexonlyscan` kapatılarak indeks kullanmaması söylendi. Maliyet, planlayıcının tahmini toplam maliyetidir (birimsiz); süre gerçek yürütme süresidir.

| Sorgu | Kullanılan indeks | Maliyet (açık) | Maliyet (kapalı) | Süre ms (açık) | Süre ms (kapalı) | Hızlanma |
|---|---|---:|---:|---:|---:|---:|
| Rapor 1 — JOIN + GROUP BY / HAVING | `idx_ratings_release` | 17,708 | 19,090 | 63.46 | 79.35 | 1.3× |
| Rapor 2 — JOIN + SUBQUERY | `artists_pkey`, `follows_pkey`, `idx_listening_user_played`, `track_artists_pkey`, `tracks_pkey`, `users_username_key` | 677 | 31,448 | 0.40 | 58.42 | 147.5× |
| Rapor 3 — RANK() OVER (PARTITION BY) | `genres_pkey`, `idx_ratings_release`, `release_genres_pkey`, `releases_pkey` | 29,789 | 53,047 | 56.51 | 58.16 | 1.0× |
| Rapor 4 — SELF-JOIN | `idx_ratings_release`, `ratings_user_release_key`, `releases_pkey` | 105,256 | 151,402 | 721.49 | 802.02 | 1.1× |
| Rapor 5 — WINDOW FUNCTION (SUM OVER, LAG) | — (tablo taraması) | 105,658 | 105,658 | 248.14 | 229.83 | 0.9× |
| Dinleme günlüğü (kullanıcının son 100 kaydı) | `idx_listening_user_played` | 333 | 9,488 | 0.05 | 10.03 | 213.3× |
| Rapor 5, tek kullanıcı (aylık trend) | `idx_listening_user_played`, `releases_pkey`, `tracks_pkey`, `users_username_key` | 1,034 | 10,849 | 2.19 | 16.19 | 7.4× |
| Yayın sayfası: şarkı başına dinlenme | `idx_listening_track`, `tracks_release_track_no_key` | 66 | 85,628 | 0.04 | 164.63 | 4115.8× |
| Yayının yorumları (yeniden eskiye) | `idx_reviews_release` | 26 | 853 | 0.03 | 0.69 | 27.8× |
| Takipçi sayısı | `idx_follows_followed` | 4 | 717 | 0.01 | 0.72 | 80.4× |
| Haftanın trend yayınları | `idx_listening_played` | 11,824 | 15,039 | 5.14 | 49.54 | 9.6× |

## Planlar

### Rapor 1 — JOIN + GROUP BY / HAVING

```sql
SELECT g.name                       AS genre,
       COUNT(DISTINCT r.release_id) AS release_count,
       COUNT(rt.rating_id)          AS rating_count,
       ROUND(AVG(rt.score), 2)      AS avg_score
FROM genres g
JOIN release_genres rg ON rg.genre_id   = g.genre_id
JOIN releases r        ON r.release_id  = rg.release_id
JOIN ratings rt        ON rt.release_id = r.release_id
WHERE r.release_id IN (SELECT release_id
                       FROM ratings
                       GROUP BY release_id
                       HAVING COUNT(*) >= CAST(? AS INTEGER))
GROUP BY g.genre_id, g.name
ORDER BY avg_score DESC
```
Parametreler: `[50]`

<details><summary>İndeksler açık</summary>

```
Sort  (cost=17708.32..17708.42 rows=40 width=60) (actual time=63.263..63.267 rows=40 loops=1)
  Sort Key: (round(avg(rt.score), 2)) DESC
  Sort Method: quicksort  Memory: 27kB
  Buffers: shared hit=136954
  ->  GroupAggregate  (cost=4007.84..17707.26 rows=40 width=60) (actual time=16.857..63.249 rows=40 loops=1)
        Group Key: g.genre_id
        Buffers: shared hit=136954
        ->  Incremental Sort  (cost=4007.84..16717.14 rows=98952 width=22) (actual time=15.811..56.033 rows=131896 loops=1)
              Sort Key: g.genre_id, r.release_id
              Presorted Key: g.genre_id
              Full-sort Groups: 40  Sort Method: quicksort  Average Memory: 27kB  Peak Memory: 27kB
              Pre-sorted Groups: 40  Sort Method: quicksort  Average Memory: 403kB  Peak Memory: 455kB
              Buffers: shared hit=136954
              ->  Nested Loop  (cost=3713.70..9902.25 rows=98952 width=22) (actual time=14.675..43.092 rows=131896 loops=1)
                    Join Filter: (r.release_id = rt.release_id)
                    Buffers: shared hit=136954
                    ->  Merge Join  (cost=3713.28..3753.07 rows=2639 width=24) (actual time=14.666..14.849 rows=1204 loops=1)
                          Merge Cond: (rg.genre_id = g.genre_id)
                          Buffers: shared hit=1048
                          ->  Sort  (cost=3710.82..3717.41 rows=2639 width=16) (actual time=14.651..14.719 rows=1204 loops=1)
                                Sort Key: rg.genre_id
                                Sort Method: quicksort  Memory: 86kB
                                Buffers: shared hit=1047
                                ->  Hash Join  (cost=3417.16..3560.85 rows=2639 width=16) (actual time=13.891..14.561 rows=1204 loops=1)
                                      Hash Cond: (rg.release_id = r.release_id)
                                      Buffers: shared hit=1047
                                      ->  Hash Join  (cost=3272.16..3408.91 rows=2639 width=12) (actual time=13.509..14.049 rows=1204 loops=1)
                                            Hash Cond: (rg.release_id = ratings.release_id)
                                            Buffers: shared hit=992
                                            ->  Seq Scan on release_genres rg  (cost=0.00..115.78 rows=7978 width=8) (actual time=0.003..0.208 rows=7978 loops=1)
                                                  Buffers: shared hit=36
                                            ->  Hash  (cost=3255.62..3255.62 rows=1323 width=4) (actual time=13.498..13.499 rows=611 loops=1)
                                                  Buckets: 2048  Batches: 1  Memory Usage: 38kB
                                                  Buffers: shared hit=956
                                                  ->  HashAggregate  (cost=3206.00..3255.62 rows=1323 width=4) (actual time=13.320..13.460 rows=611 loops=1)
                                                        Group Key: ratings.release_id
                                                        Filter: (count(*) >= 50)
                                                        Batches: 1  Memory Usage: 465kB
                                                        Rows Removed by Filter: 3389
                                                        Buffers: shared hit=956
                                                        ->  Seq Scan on ratings  (cost=0.00..2456.00 rows=150000 width=4) (actual time=0.002..3.714 rows=150000 loops=1)
                                                              Buffers: shared hit=956
                                      ->  Hash  (cost=95.00..95.00 rows=4000 width=4) (actual time=0.361..0.361 rows=4000 loops=1)
                                            Buckets: 4096  Batches: 1  Memory Usage: 173kB
                                            Buffers: shared hit=55
                                            ->  Seq Scan on releases r  (cost=0.00..95.00 rows=4000 width=4) (actual time=0.006..0.159 rows=4000 loops=1)
                                                  Buffers: shared hit=55
                          ->  Sort  (cost=2.46..2.56 rows=40 width=12) (actual time=0.013..0.017 rows=40 loops=1)
                                Sort Key: g.genre_id
                                Sort Method: quicksort  Memory: 26kB
                                Buffers: shared hit=1
                                ->  Seq Scan on genres g  (cost=0.00..1.40 rows=40 width=12) (actual time=0.008..0.009 rows=40 loops=1)
                                      Buffers: shared hit=1
                    ->  Index Scan using idx_ratings_release on ratings rt  (cost=0.42..1.86 rows=38 width=10) (actual time=0.002..0.017 rows=110 loops=1204)
                          Index Cond: (release_id = rg.release_id)
                          Buffers: shared hit=135906
Planning:
  Buffers: shared hit=51
Planning Time: 0.555 ms
Execution Time: 63.447 ms
```
</details>

<details><summary>İndeksler kapalı</summary>

```
Sort  (cost=19090.34..19090.44 rows=40 width=60) (actual time=85.692..85.700 rows=40 loops=1)
  Sort Key: (round(avg(rt.score), 2)) DESC
  Sort Method: quicksort  Memory: 27kB
  Buffers: shared hit=2004, temp read=561 written=563
  ->  GroupAggregate  (cost=17851.78..19089.28 rows=40 width=60) (actual time=63.219..85.670 rows=40 loops=1)
        Group Key: g.genre_id
        Buffers: shared hit=2004, temp read=561 written=563
        ->  Sort  (cost=17851.78..18099.16 rows=98952 width=22) (actual time=62.833..75.577 rows=131896 loops=1)
              Sort Key: g.genre_id, r.release_id
              Sort Method: external merge  Disk: 4488kB
              Buffers: shared hit=2004, temp read=561 written=563
              ->  Hash Join  (cost=3603.39..7611.51 rows=98952 width=22) (actual time=14.901..32.525 rows=131896 loops=1)
                    Hash Cond: (rt.release_id = r.release_id)
                    Buffers: shared hit=2004
                    ->  Seq Scan on ratings rt  (cost=0.00..2456.00 rows=150000 width=10) (actual time=0.005..3.978 rows=150000 loops=1)
                          Buffers: shared hit=956
                    ->  Hash  (cost=3570.41..3570.41 rows=2639 width=24) (actual time=14.883..14.889 rows=1204 loops=1)
                          Buckets: 4096  Batches: 1  Memory Usage: 101kB
                          Buffers: shared hit=1048
                          ->  Hash Join  (cost=3419.06..3570.41 rows=2639 width=24) (actual time=14.052..14.792 rows=1204 loops=1)
                                Hash Cond: (rg.release_id = r.release_id)
                                Buffers: shared hit=1048
                                ->  Hash Join  (cost=3274.06..3418.47 rows=2639 width=20) (actual time=13.681..14.304 rows=1204 loops=1)
                                      Hash Cond: (rg.genre_id = g.genre_id)
                                      Buffers: shared hit=993
                                      ->  Hash Join  (cost=3272.16..3408.91 rows=2639 width=12) (actual time=13.668..14.207 rows=1204 loops=1)
                                            Hash Cond: (rg.release_id = ratings.release_id)
                                            Buffers: shared hit=992
                                            ->  Seq Scan on release_genres rg  (cost=0.00..115.78 rows=7978 width=8) (actual time=0.003..0.210 rows=7978 loops=1)
                                                  Buffers: shared hit=36
                                            ->  Hash  (cost=3255.62..3255.62 rows=1323 width=4) (actual time=13.654..13.655 rows=611 loops=1)
                                                  Buckets: 2048  Batches: 1  Memory Usage: 38kB
                                                  Buffers: shared hit=956
                                                  ->  HashAggregate  (cost=3206.00..3255.62 rows=1323 width=4) (actual time=13.484..13.621 rows=611 loops=1)
                                                        Group Key: ratings.release_id
                                                        Filter: (count(*) >= 50)
                                                        Batches: 1  Memory Usage: 465kB
                                                        Rows Removed by Filter: 3389
                                                        Buffers: shared hit=956
                                                        ->  Seq Scan on ratings  (cost=0.00..2456.00 rows=150000 width=4) (actual time=0.002..3.904 rows=150000 loops=1)
                                                              Buffers: shared hit=956
                                      ->  Hash  (cost=1.40..1.40 rows=40 width=12) (actual time=0.008..0.008 rows=40 loops=1)
                                            Buckets: 1024  Batches: 1  Memory Usage: 10kB
                                            Buffers: shared hit=1
                                            ->  Seq Scan on genres g  (cost=0.00..1.40 rows=40 width=12) (actual time=0.003..0.005 rows=40 loops=1)
                                                  Buffers: shared hit=1
                                ->  Hash  (cost=95.00..95.00 rows=4000 width=4) (actual time=0.357..0.358 rows=4000 loops=1)
                                      Buckets: 4096  Batches: 1  Memory Usage: 173kB
                                      Buffers: shared hit=55
                                      ->  Seq Scan on releases r  (cost=0.00..95.00 rows=4000 width=4) (actual time=0.003..0.162 rows=4000 loops=1)
                                            Buffers: shared hit=55
Planning:
  Buffers: shared hit=51
Planning Time: 0.561 ms
Execution Time: 86.720 ms
```
</details>

### Rapor 2 — JOIN + SUBQUERY

```sql
SELECT t.title AS track_title,
       (SELECT string_agg(a.name, ', ' ORDER BY a.name)
        FROM track_artists ta
        JOIN artists a ON a.artist_id = ta.artist_id
        WHERE ta.track_id = t.track_id
          AND ta.role = 'main')   AS artist,
       r.title AS release_title,
       COUNT(DISTINCT l.user_id)  AS listeners,
       COUNT(*)                   AS plays
FROM listening_log l
JOIN tracks t   ON t.track_id   = l.track_id
JOIN releases r ON r.release_id = t.release_id
WHERE l.user_id IN (SELECT f.followed_id
                    FROM follows f
                    JOIN users u ON u.user_id = f.follower_id
                    WHERE u.username = ?)
  AND l.played_at >= now() - CAST(? AS INTEGER) * INTERVAL '1 day'
GROUP BY t.track_id, t.title, r.title
ORDER BY plays DESC, listeners DESC
LIMIT 20
```
Parametreler: `['ardaozturk1416', 7]`

<details><summary>İndeksler açık</summary>

```
Limit  (cost=343.72..676.94 rows=20 width=74) (actual time=0.298..0.318 rows=7 loops=1)
  Buffers: shared hit=155
  ->  Result  (cost=343.72..7041.45 rows=402 width=74) (actual time=0.298..0.317 rows=7 loops=1)
        Buffers: shared hit=155
        ->  Sort  (cost=343.72..344.73 rows=402 width=42) (actual time=0.291..0.292 rows=7 loops=1)
              Sort Key: (count(*)) DESC, (count(DISTINCT l.user_id)) DESC
              Sort Method: quicksort  Memory: 25kB
              Buffers: shared hit=113
              ->  GroupAggregate  (cost=323.98..333.03 rows=402 width=42) (actual time=0.284..0.287 rows=7 loops=1)
                    Group Key: t.track_id, r.title
                    Buffers: shared hit=113
                    ->  Sort  (cost=323.98..324.99 rows=402 width=30) (actual time=0.282..0.284 rows=7 loops=1)
                          Sort Key: t.track_id, r.title, l.user_id
                          Sort Method: quicksort  Memory: 25kB
                          Buffers: shared hit=113
                          ->  Hash Join  (cost=192.57..306.59 rows=402 width=30) (actual time=0.062..0.280 rows=7 loops=1)
                                Hash Cond: (r.release_id = t.release_id)
                                Buffers: shared hit=113
                                ->  Seq Scan on releases r  (cost=0.00..95.00 rows=4000 width=15) (actual time=0.004..0.105 rows=4000 loops=1)
                                      Buffers: shared hit=55
                                ->  Hash  (cost=187.55..187.55 rows=402 width=23) (actual time=0.039..0.040 rows=7 loops=1)
                                      Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                      Buffers: shared hit=58
                                      ->  Nested Loop  (cost=13.55..187.55 rows=402 width=23) (actual time=0.021..0.037 rows=7 loops=1)
                                            Buffers: shared hit=58
                                            ->  Nested Loop  (cost=13.26..61.61 rows=402 width=8) (actual time=0.017..0.029 rows=7 loops=1)
                                                  Buffers: shared hit=37
                                                  ->  HashAggregate  (cost=12.83..12.91 rows=8 width=4) (actual time=0.012..0.013 rows=8 loops=1)
                                                        Group Key: f.followed_id
                                                        Batches: 1  Memory Usage: 24kB
                                                        Buffers: shared hit=6
                                                        ->  Nested Loop  (cost=0.57..12.81 rows=8 width=4) (actual time=0.009..0.011 rows=8 loops=1)
                                                              Buffers: shared hit=6
                                                              ->  Index Scan using users_username_key on users u  (cost=0.28..8.30 rows=1 width=4) (actual time=0.004..0.004 rows=1 loops=1)
                                                                    Index Cond: ((username)::text = 'ardaozturk1416'::text)
                                                                    Buffers: shared hit=3
                                                              ->  Index Only Scan using follows_pkey on follows f  (cost=0.29..4.43 rows=8 width=8) (actual time=0.005..0.005 rows=8 loops=1)
                                                                    Index Cond: (follower_id = u.user_id)
                                                                    Heap Fetches: 0
                                                                    Buffers: shared hit=3
                                                  ->  Index Scan using idx_listening_user_played on listening_log l  (cost=0.43..5.59 rows=50 width=8) (actual time=0.001..0.002 rows=1 loops=8)
                                                        Index Cond: ((user_id = f.followed_id) AND (played_at >= (now() - '7 days'::interval)))
                                                        Buffers: shared hit=31
                                            ->  Index Scan using tracks_pkey on tracks t  (cost=0.29..0.31 rows=1 width=19) (actual time=0.001..0.001 rows=1 loops=7)
                                                  Index Cond: (track_id = l.track_id)
                                                  Buffers: shared hit=21
        SubPlan 1
          ->  Aggregate  (cost=16.64..16.65 rows=1 width=32) (actual time=0.003..0.003 rows=1 loops=7)
                Buffers: shared hit=42
                ->  Sort  (cost=16.63..16.63 rows=1 width=14) (actual time=0.002..0.002 rows=1 loops=7)
                      Sort Key: a.name
                      Sort Method: quicksort  Memory: 25kB
                      Buffers: shared hit=42
                      ->  Nested Loop  (cost=0.56..16.62 rows=1 width=14) (actual time=0.002..0.002 rows=1 loops=7)
                            Buffers: shared hit=42
                            ->  Index Scan using track_artists_pkey on track_artists ta  (cost=0.29..8.31 rows=1 width=4) (actual time=0.001..0.001 rows=1 loops=7)
                                  Index Cond: (track_id = t.track_id)
                                  Filter: ((role)::text = 'main'::text)
                                  Rows Removed by Filter: 0
                                  Buffers: shared hit=21
                            ->  Index Scan using artists_pkey on artists a  (cost=0.28..8.29 rows=1 width=18) (actual time=0.001..0.001 rows=1 loops=7)
                                  Index Cond: (artist_id = ta.artist_id)
                                  Buffers: shared hit=21
Planning:
  Buffers: shared hit=73
Planning Time: 0.416 ms
Execution Time: 0.360 ms
```
</details>

<details><summary>İndeksler kapalı</summary>

```
Limit  (cost=14760.41..31448.33 rows=20 width=74) (actual time=52.382..57.639 rows=7 loops=1)
  Buffers: shared hit=5429
  ->  Result  (cost=14760.41..350187.65 rows=402 width=74) (actual time=52.381..57.637 rows=7 loops=1)
        Buffers: shared hit=5429
        ->  Sort  (cost=14760.41..14761.41 rows=402 width=42) (actual time=51.430..51.433 rows=7 loops=1)
              Sort Key: (count(*)) DESC, (count(DISTINCT l.user_id)) DESC
              Sort Method: quicksort  Memory: 25kB
              Buffers: shared hit=3840
              ->  GroupAggregate  (cost=14740.67..14749.71 rows=402 width=42) (actual time=51.424..51.428 rows=7 loops=1)
                    Group Key: t.track_id, r.title
                    Buffers: shared hit=3840
                    ->  Sort  (cost=14740.67..14741.67 rows=402 width=30) (actual time=51.420..51.423 rows=7 loops=1)
                          Sort Key: t.track_id, r.title, l.user_id
                          Sort Method: quicksort  Memory: 25kB
                          Buffers: shared hit=3840
                          ->  Hash Join  (cost=2125.45..14723.28 rows=402 width=30) (actual time=50.900..51.418 rows=7 loops=1)
                                Hash Cond: (t.release_id = r.release_id)
                                Buffers: shared hit=3840
                                ->  Hash Join  (cost=1980.45..14577.22 rows=402 width=23) (actual time=50.488..51.002 rows=7 loops=1)
                                      Hash Cond: (l.track_id = t.track_id)
                                      Buffers: shared hit=3785
                                      ->  Hash Semi Join  (cost=906.70..13502.42 rows=402 width=8) (actual time=46.701..47.213 rows=7 loops=1)
                                            Hash Cond: (l.user_id = f.followed_id)
                                            Buffers: shared hit=3524
                                            ->  Seq Scan on listening_log l  (cost=0.00..11935.00 rows=250000 width=8) (actual time=44.137..44.616 rows=4447 loops=1)
                                                  Filter: (played_at >= (now() - '7 days'::interval))
                                                  Rows Removed by Filter: 495553
                                                  Buffers: shared hit=3185
                                            ->  Hash  (cost=906.60..906.60 rows=8 width=4) (actual time=2.464..2.465 rows=8 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                  Buffers: shared hit=339
                                                  ->  Hash Join  (cost=184.51..906.60 rows=8 width=4) (actual time=0.366..2.461 rows=8 loops=1)
                                                        Hash Cond: (f.follower_id = u.user_id)
                                                        Buffers: shared hit=339
                                                        ->  Seq Scan on follows f  (cost=0.00..617.00 rows=40000 width=8) (actual time=0.009..1.040 rows=40000 loops=1)
                                                              Buffers: shared hit=217
                                                        ->  Hash  (cost=184.50..184.50 rows=1 width=4) (actual time=0.223..0.223 rows=1 loops=1)
                                                              Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                              Buffers: shared hit=122
                                                              ->  Seq Scan on users u  (cost=0.00..184.50 rows=1 width=4) (actual time=0.068..0.218 rows=1 loops=1)
                                                                    Filter: ((username)::text = 'ardaozturk1416'::text)
                                                                    Rows Removed by Filter: 4999
                                                                    Buffers: shared hit=122
                                      ->  Hash  (cost=622.22..622.22 rows=36122 width=19) (actual time=3.658..3.659 rows=36122 loops=1)
                                            Buckets: 65536  Batches: 1  Memory Usage: 2386kB
                                            Buffers: shared hit=261
                                            ->  Seq Scan on tracks t  (cost=0.00..622.22 rows=36122 width=19) (actual time=0.003..1.409 rows=36122 loops=1)
                                                  Buffers: shared hit=261
                                ->  Hash  (cost=95.00..95.00 rows=4000 width=15) (actual time=0.398..0.398 rows=4000 loops=1)
                                      Buckets: 4096  Batches: 1  Memory Usage: 224kB
                                      Buffers: shared hit=55
                                      ->  Seq Scan on releases r  (cost=0.00..95.00 rows=4000 width=15) (actual time=0.004..0.173 rows=4000 loops=1)
                                            Buffers: shared hit=55
        SubPlan 1
          ->  Aggregate  (cost=834.37..834.38 rows=1 width=32) (actual time=0.885..0.886 rows=1 loops=7)
                Buffers: shared hit=1589
                ->  Sort  (cost=834.36..834.37 rows=1 width=14) (actual time=0.885..0.885 rows=1 loops=7)
                      Sort Key: a.name
                      Sort Method: quicksort  Memory: 25kB
                      Buffers: shared hit=1589
                      ->  Hash Join  (cost=812.72..834.35 rows=1 width=14) (actual time=0.854..0.881 rows=1 loops=7)
                            Hash Cond: (a.artist_id = ta.artist_id)
                            Buffers: shared hit=1589
                            ->  Seq Scan on artists a  (cost=0.00..19.00 rows=1000 width=18) (actual time=0.001..0.026 rows=1000 loops=7)
                                  Buffers: shared hit=63
                            ->  Hash  (cost=812.70..812.70 rows=1 width=4) (actual time=0.819..0.819 rows=1 loops=7)
                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                  Buffers: shared hit=1526
                                  ->  Seq Scan on track_artists ta  (cost=0.00..812.70 rows=1 width=4) (actual time=0.482..0.817 rows=1 loops=7)
                                        Filter: ((track_id = t.track_id) AND ((role)::text = 'main'::text))
                                        Rows Removed by Filter: 39646
                                        Buffers: shared hit=1526
Planning:
  Buffers: shared hit=73
Planning Time: 0.433 ms
Execution Time: 57.913 ms
```
</details>

### Rapor 3 — RANK() OVER (PARTITION BY)

```sql
SELECT genre, genre_rank, release_title, avg_score, rating_count
FROM (SELECT g.name AS genre,
             RANK() OVER (PARTITION BY g.genre_id
                          ORDER BY AVG(rt.score) DESC) AS genre_rank,
             r.title                 AS release_title,
             ROUND(AVG(rt.score), 2) AS avg_score,
             COUNT(*)                AS rating_count
      FROM genres g
      JOIN release_genres rg ON rg.genre_id   = g.genre_id
      JOIN releases r        ON r.release_id  = rg.release_id
      JOIN ratings rt        ON rt.release_id = r.release_id
      GROUP BY g.genre_id, g.name, r.release_id, r.title
      HAVING COUNT(*) >= CAST(? AS INTEGER)) AS ranked
WHERE genre_rank <= CAST(? AS INTEGER)
ORDER BY genre, genre_rank, release_title
```
Parametreler: `[20, 3]`

<details><summary>İndeksler açık</summary>

```
Sort  (cost=29655.93..29789.26 rows=53333 width=67) (actual time=56.040..56.044 rows=123 loops=1)
  Sort Key: ranked.genre, ranked.genre_rank, ranked.release_title
  Sort Method: quicksort  Memory: 33kB
  Buffers: shared hit=755
  ->  Subquery Scan on ranked  (cost=21547.75..23281.06 rows=53333 width=67) (actual time=55.677..56.009 rows=123 loops=1)
        Buffers: shared hit=755
        ->  WindowAgg  (cost=21547.75..22747.73 rows=53333 width=107) (actual time=55.677..56.002 rows=123 loops=1)
              Run Condition: (rank() OVER (?) <= 3)
              Buffers: shared hit=755
              ->  Sort  (cost=21547.73..21681.07 rows=53333 width=67) (actual time=55.672..55.793 rows=5613 loops=1)
                    Sort Key: g.genre_id, (avg(rt.score)) DESC
                    Sort Method: quicksort  Memory: 563kB
                    Buffers: shared hit=755
                    ->  GroupAggregate  (cost=1.13..15172.86 rows=53333 width=67) (actual time=0.073..53.777 rows=5613 loops=1)
                          Group Key: r.release_id, g.genre_id
                          Filter: (count(*) >= 20)
                          Rows Removed by Filter: 2365
                          Buffers: shared hit=755
                          ->  Merge Join  (cost=1.13..9781.11 rows=299175 width=29) (actual time=0.044..38.776 rows=296496 loops=1)
                                Merge Cond: (r.release_id = rt.release_id)
                                Buffers: shared hit=755
                                ->  Merge Join  (cost=0.71..699.12 rows=7978 width=31) (actual time=0.034..2.795 rows=7978 loops=1)
                                      Merge Cond: (rg.release_id = r.release_id)
                                      Buffers: shared hit=176
                                      ->  Nested Loop  (cost=0.43..419.06 rows=7978 width=16) (actual time=0.026..1.691 rows=7978 loops=1)
                                            Buffers: shared hit=105
                                            ->  Index Only Scan using release_genres_pkey on release_genres rg  (cost=0.28..215.95 rows=7978 width=8) (actual time=0.020..0.375 rows=7978 loops=1)
                                                  Heap Fetches: 68
                                                  Buffers: shared hit=25
                                            ->  Memoize  (cost=0.15..0.17 rows=1 width=12) (actual time=0.000..0.000 rows=1 loops=7978)
                                                  Cache Key: rg.genre_id
                                                  Cache Mode: logical
                                                  Hits: 7938  Misses: 40  Evictions: 0  Overflows: 0  Memory Usage: 5kB
                                                  Buffers: shared hit=80
                                                  ->  Index Scan using genres_pkey on genres g  (cost=0.14..0.16 rows=1 width=12) (actual time=0.001..0.001 rows=1 loops=40)
                                                        Index Cond: (genre_id = rg.genre_id)
                                                        Buffers: shared hit=80
                                      ->  Index Scan using releases_pkey on releases r  (cost=0.28..170.34 rows=4000 width=15) (actual time=0.006..0.302 rows=4000 loops=1)
                                            Buffers: shared hit=71
                                ->  Materialize  (cost=0.42..4949.42 rows=150000 width=6) (actual time=0.009..18.896 rows=296494 loops=1)
                                      Buffers: shared hit=579
                                      ->  Index Only Scan using idx_ratings_release on ratings rt  (cost=0.42..4574.42 rows=150000 width=6) (actual time=0.008..6.083 rows=150000 loops=1)
                                            Heap Fetches: 65
                                            Buffers: shared hit=579
Planning:
  Buffers: shared hit=54
Planning Time: 0.467 ms
Execution Time: 56.167 ms
```
</details>

<details><summary>İndeksler kapalı</summary>

```
Sort  (cost=52914.01..53047.34 rows=53333 width=67) (actual time=58.554..58.559 rows=123 loops=1)
  Sort Key: ranked.genre, ranked.genre_rank, ranked.release_title
  Sort Method: quicksort  Memory: 33kB
  Buffers: shared hit=1048
  ->  Subquery Scan on ranked  (cost=44805.83..46539.14 rows=53333 width=67) (actual time=58.185..58.527 rows=123 loops=1)
        Buffers: shared hit=1048
        ->  WindowAgg  (cost=44805.83..46005.81 rows=53333 width=107) (actual time=58.185..58.521 rows=123 loops=1)
              Run Condition: (rank() OVER (?) <= 3)
              Buffers: shared hit=1048
              ->  Sort  (cost=44805.81..44939.15 rows=53333 width=67) (actual time=58.181..58.295 rows=5613 loops=1)
                    Sort Key: g.genre_id, (avg(rt.score)) DESC
                    Sort Method: quicksort  Memory: 563kB
                    Buffers: shared hit=1048
                    ->  HashAggregate  (cost=31940.66..38430.94 rows=53333 width=67) (actual time=54.995..56.303 rows=5613 loops=1)
                          Group Key: g.genre_id, r.release_id
                          Filter: (count(*) >= 20)
                          Planned Partitions: 8  Batches: 1  Memory Usage: 2321kB
                          Rows Removed by Filter: 2365
                          Buffers: shared hit=1048
                          ->  Hash Join  (cost=406.53..6604.28 rows=299175 width=29) (actual time=2.637..31.937 rows=296496 loops=1)
                                Hash Cond: (rt.release_id = r.release_id)
                                Buffers: shared hit=1048
                                ->  Seq Scan on ratings rt  (cost=0.00..2456.00 rows=150000 width=6) (actual time=0.006..4.208 rows=150000 loops=1)
                                      Buffers: shared hit=956
                                ->  Hash  (cost=306.80..306.80 rows=7978 width=31) (actual time=2.599..2.601 rows=7978 loops=1)
                                      Buckets: 8192  Batches: 1  Memory Usage: 591kB
                                      Buffers: shared hit=92
                                      ->  Hash Join  (cost=146.90..306.80 rows=7978 width=31) (actual time=0.444..1.942 rows=7978 loops=1)
                                            Hash Cond: (rg.release_id = r.release_id)
                                            Buffers: shared hit=92
                                            ->  Hash Join  (cost=1.90..140.84 rows=7978 width=16) (actual time=0.019..0.879 rows=7978 loops=1)
                                                  Hash Cond: (rg.genre_id = g.genre_id)
                                                  Buffers: shared hit=37
                                                  ->  Seq Scan on release_genres rg  (cost=0.00..115.78 rows=7978 width=8) (actual time=0.003..0.255 rows=7978 loops=1)
                                                        Buffers: shared hit=36
                                                  ->  Hash  (cost=1.40..1.40 rows=40 width=12) (actual time=0.010..0.010 rows=40 loops=1)
                                                        Buckets: 1024  Batches: 1  Memory Usage: 10kB
                                                        Buffers: shared hit=1
                                                        ->  Seq Scan on genres g  (cost=0.00..1.40 rows=40 width=12) (actual time=0.004..0.006 rows=40 loops=1)
                                                              Buffers: shared hit=1
                                            ->  Hash  (cost=95.00..95.00 rows=4000 width=15) (actual time=0.413..0.413 rows=4000 loops=1)
                                                  Buckets: 4096  Batches: 1  Memory Usage: 224kB
                                                  Buffers: shared hit=55
                                                  ->  Seq Scan on releases r  (cost=0.00..95.00 rows=4000 width=15) (actual time=0.003..0.191 rows=4000 loops=1)
                                                        Buffers: shared hit=55
Planning:
  Buffers: shared hit=54
Planning Time: 0.392 ms
Execution Time: 59.038 ms
```
</details>

### Rapor 4 — SELF-JOIN

```sql
SELECT u1.username AS user_1,
       u2.username AS user_2,
       p.shared_high_ratings
FROM (SELECT a.user_id AS user_a,
             b.user_id AS user_b,
             COUNT(*)  AS shared_high_ratings
      FROM ratings a
      JOIN ratings b  ON b.release_id = a.release_id
                     AND b.user_id    > a.user_id
      JOIN releases r ON r.release_id = a.release_id
      WHERE a.score >= CAST(? AS INTEGER)
        AND b.score >= CAST(? AS INTEGER)
        AND (CAST(? AS VARCHAR) IS NULL OR r.release_type = UPPER(?))
      GROUP BY a.user_id, b.user_id
      HAVING COUNT(*) >= CAST(? AS INTEGER)) p
JOIN users u1 ON u1.user_id = p.user_a
JOIN users u2 ON u2.user_id = p.user_b
ORDER BY p.shared_high_ratings DESC, user_1, user_2
LIMIT 25
```
Parametreler: `[8, 8, None, None, 4]`

<details><summary>İndeksler açık</summary>

```
Limit  (cost=105256.41..105256.48 rows=25 width=34) (actual time=786.586..786.591 rows=25 loops=1)
  Buffers: shared hit=344460
  ->  Sort  (cost=105256.41..106029.03 rows=309046 width=34) (actual time=786.586..786.589 rows=25 loops=1)
        Sort Key: (count(*)) DESC, u1.username, u2.username
        Sort Method: top-N heapsort  Memory: 27kB
        Buffers: shared hit=344460
        ->  Hash Join  (cost=482.37..96535.36 rows=309046 width=34) (actual time=9.331..786.527 rows=80 loops=1)
              Hash Cond: (b.user_id = u2.user_id)
              Buffers: shared hit=344460
              ->  Hash Join  (cost=247.87..95488.92 rows=309046 width=25) (actual time=8.727..785.862 rows=80 loops=1)
                    Hash Cond: (a.user_id = u1.user_id)
                    Buffers: shared hit=344338
                    ->  GroupAggregate  (cost=13.37..91352.03 rows=309046 width=16) (actual time=8.125..785.182 rows=80 loops=1)
                          Group Key: a.user_id, b.user_id
                          Filter: (count(*) >= 4)
                          Rows Removed by Filter: 1382208
                          Buffers: shared hit=344216
                          ->  Incremental Sort  (cost=13.37..72809.27 rows=927138 width=8) (actual time=0.498..642.900 rows=1461793 loops=1)
                                Sort Key: a.user_id, b.user_id
                                Presorted Key: a.user_id
                                Full-sort Groups: 4659  Sort Method: quicksort  Average Memory: 26kB  Peak Memory: 26kB
                                Pre-sorted Groups: 4274  Sort Method: quicksort  Average Memory: 120kB  Peak Memory: 121kB
                                Buffers: shared hit=344216
                                ->  Nested Loop  (cost=1.14..26190.13 rows=927138 width=8) (actual time=0.245..459.213 rows=1461793 loops=1)
                                      Buffers: shared hit=344216
                                      ->  Nested Loop  (cost=0.71..11417.04 rows=58520 width=12) (actual time=0.062..68.006 rows=58660 loops=1)
                                            Buffers: shared hit=158868
                                            ->  Index Scan using ratings_user_release_key on ratings a  (cost=0.42..8769.40 rows=58520 width=8) (actual time=0.007..47.972 rows=58660 loops=1)
                                                  Filter: (score >= 8)
                                                  Rows Removed by Filter: 91340
                                                  Buffers: shared hit=150427
                                            ->  Memoize  (cost=0.29..0.31 rows=1 width=4) (actual time=0.000..0.000 rows=1 loops=58660)
                                                  Cache Key: a.release_id
                                                  Cache Mode: logical
                                                  Hits: 54661  Misses: 3999  Evictions: 0  Overflows: 0  Memory Usage: 407kB
                                                  Buffers: shared hit=8441
                                                  ->  Index Only Scan using releases_pkey on releases r  (cost=0.28..0.30 rows=1 width=4) (actual time=0.001..0.001 rows=1 loops=3999)
                                                        Index Cond: (release_id = a.release_id)
                                                        Heap Fetches: 442
                                                        Buffers: shared hit=8441
                                      ->  Memoize  (cost=0.43..0.71 rows=5 width=8) (actual time=0.002..0.005 rows=25 loops=58660)
                                            Cache Key: a.user_id, a.release_id
                                            Cache Mode: binary
                                            Hits: 0  Misses: 58660  Evictions: 38369  Overflows: 0  Memory Usage: 8193kB
                                            Buffers: shared hit=185348
                                            ->  Index Only Scan using idx_ratings_release on ratings b  (cost=0.42..0.70 rows=5 width=8) (actual time=0.002..0.003 rows=25 loops=58660)
                                                  Index Cond: ((release_id = a.release_id) AND (score >= 8) AND (user_id > a.user_id))
                                                  Heap Fetches: 622
                                                  Buffers: shared hit=185348
                    ->  Hash  (cost=172.00..172.00 rows=5000 width=17) (actual time=0.571..0.571 rows=5000 loops=1)
                          Buckets: 8192  Batches: 1  Memory Usage: 316kB
                          Buffers: shared hit=122
                          ->  Seq Scan on users u1  (cost=0.00..172.00 rows=5000 width=17) (actual time=0.019..0.286 rows=5000 loops=1)
                                Buffers: shared hit=122
              ->  Hash  (cost=172.00..172.00 rows=5000 width=17) (actual time=0.574..0.574 rows=5000 loops=1)
                    Buckets: 8192  Batches: 1  Memory Usage: 316kB
                    Buffers: shared hit=122
                    ->  Seq Scan on users u2  (cost=0.00..172.00 rows=5000 width=17) (actual time=0.008..0.287 rows=5000 loops=1)
                          Buffers: shared hit=122
Planning:
  Buffers: shared hit=44
Planning Time: 0.339 ms
Execution Time: 787.378 ms
```
</details>

<details><summary>İndeksler kapalı</summary>

```
Limit  (cost=151401.95..151402.01 rows=25 width=34) (actual time=801.912..801.919 rows=25 loops=1)
  Buffers: shared hit=2211, temp read=5130 written=10712
  ->  Sort  (cost=151401.95..152174.56 rows=309046 width=34) (actual time=801.910..801.916 rows=25 loops=1)
        Sort Key: (count(*)) DESC, u1.username, u2.username
        Sort Method: top-N heapsort  Memory: 28kB
        Buffers: shared hit=2211, temp read=5130 written=10712
        ->  Hash Join  (cost=119134.07..142680.89 rows=309046 width=34) (actual time=554.345..801.864 rows=80 loops=1)
              Hash Cond: (b.user_id = u2.user_id)
              Buffers: shared hit=2211, temp read=5130 written=10712
              ->  Hash Join  (cost=118899.57..141634.46 rows=309046 width=25) (actual time=553.638..801.112 rows=80 loops=1)
                    Hash Cond: (a.user_id = u1.user_id)
                    Buffers: shared hit=2089, temp read=5130 written=10712
                    ->  HashAggregate  (cost=118665.07..137497.56 rows=309046 width=16) (actual time=553.051..800.471 rows=80 loops=1)
                          Group Key: a.user_id, b.user_id
                          Filter: (count(*) >= 4)
                          Planned Partitions: 16  Batches: 81  Memory Usage: 8337kB  Disk Usage: 47456kB
                          Rows Removed by Filter: 1382208
                          Buffers: shared hit=1967, temp read=5130 written=10712
                          ->  Merge Join  (cost=15228.38..64195.71 rows=927138 width=8) (actual time=29.191..288.795 rows=1461793 loops=1)
                                Merge Cond: (a.release_id = b.release_id)
                                Join Filter: (b.user_id > a.user_id)
                                Rows Removed by Join Filter: 1520453
                                Buffers: shared hit=1967
                                ->  Sort  (cost=7763.58..7909.88 rows=58520 width=12) (actual time=17.179..24.138 rows=58660 loops=1)
                                      Sort Key: a.release_id
                                      Sort Method: quicksort  Memory: 3370kB
                                      Buffers: shared hit=1011
                                      ->  Hash Join  (cost=145.00..3129.78 rows=58520 width=12) (actual time=0.405..11.094 rows=58660 loops=1)
                                            Hash Cond: (a.release_id = r.release_id)
                                            Buffers: shared hit=1011
                                            ->  Seq Scan on ratings a  (cost=0.00..2831.00 rows=58520 width=8) (actual time=0.008..5.655 rows=58660 loops=1)
                                                  Filter: (score >= 8)
                                                  Rows Removed by Filter: 91340
                                                  Buffers: shared hit=956
                                            ->  Hash  (cost=95.00..95.00 rows=4000 width=4) (actual time=0.386..0.386 rows=4000 loops=1)
                                                  Buckets: 4096  Batches: 1  Memory Usage: 173kB
                                                  Buffers: shared hit=55
                                                  ->  Seq Scan on releases r  (cost=0.00..95.00 rows=4000 width=4) (actual time=0.006..0.175 rows=4000 loops=1)
                                                        Buffers: shared hit=55
                                ->  Sort  (cost=7464.80..7611.10 rows=58520 width=8) (actual time=12.007..85.160 rows=2982231 loops=1)
                                      Sort Key: b.release_id
                                      Sort Method: quicksort  Memory: 2911kB
                                      Buffers: shared hit=956
                                      ->  Seq Scan on ratings b  (cost=0.00..2831.00 rows=58520 width=8) (actual time=0.013..6.267 rows=58660 loops=1)
                                            Filter: (score >= 8)
                                            Rows Removed by Filter: 91340
                                            Buffers: shared hit=956
                    ->  Hash  (cost=172.00..172.00 rows=5000 width=17) (actual time=0.562..0.562 rows=5000 loops=1)
                          Buckets: 8192  Batches: 1  Memory Usage: 316kB
                          Buffers: shared hit=122
                          ->  Seq Scan on users u1  (cost=0.00..172.00 rows=5000 width=17) (actual time=0.005..0.232 rows=5000 loops=1)
                                Buffers: shared hit=122
              ->  Hash  (cost=172.00..172.00 rows=5000 width=17) (actual time=0.683..0.684 rows=5000 loops=1)
                    Buckets: 8192  Batches: 1  Memory Usage: 316kB
                    Buffers: shared hit=122
                    ->  Seq Scan on users u2  (cost=0.00..172.00 rows=5000 width=17) (actual time=0.013..0.327 rows=5000 loops=1)
                          Buffers: shared hit=122
Planning:
  Buffers: shared hit=44
Planning Time: 0.406 ms
Execution Time: 808.967 ms
```
</details>

### Rapor 5 — WINDOW FUNCTION (SUM OVER, LAG)

```sql
SELECT to_char(m.month, 'YYYY-MM') AS month,
       m.plays,
       m.hours,
       m.album_share,
       SUM(m.plays) OVER (ORDER BY m.month)              AS cumulative,
       m.plays - LAG(m.plays) OVER (ORDER BY m.month)    AS change
FROM (SELECT date_trunc('month', l.played_at)                AS month,
             COUNT(*)                                        AS plays,
             ROUND(SUM(t.duration_sec) / 3600.0, 1)          AS hours,
             ROUND(100.0 * COUNT(*) FILTER (WHERE r.release_type = 'ALBUM')
                   / COUNT(*), 1)                            AS album_share
      FROM listening_log l
      JOIN tracks t   ON t.track_id   = l.track_id
      JOIN releases r ON r.release_id = t.release_id
      WHERE (CAST(? AS VARCHAR) IS NULL
             OR l.user_id = (SELECT u.user_id FROM users u WHERE u.username = ?))
      GROUP BY date_trunc('month', l.played_at)) m
ORDER BY m.month
```
Parametreler: `[None, None]`

<details><summary>İndeksler açık</summary>

```
WindowAgg  (cost=71025.76..105658.24 rows=496255 width=152) (actual time=177.615..223.397 rows=23 loops=1)
  Buffers: shared hit=3501, temp read=1698 written=1705
  ->  GroupAggregate  (cost=70864.21..94492.50 rows=496255 width=80) (actual time=175.594..223.353 rows=23 loops=1)
        Group Key: (date_trunc('month'::text, l.played_at))
        Buffers: shared hit=3501, temp read=1698 written=1705
        ->  Sort  (cost=70864.21..72114.21 rows=500000 width=17) (actual time=174.553..195.150 rows=500000 loops=1)
              Sort Key: (date_trunc('month'::text, l.played_at))
              Sort Method: external merge  Disk: 13584kB
              Buffers: shared hit=3501, temp read=1698 written=1705
              ->  Hash Join  (cost=1218.75..13280.29 rows=500000 width=17) (actual time=4.178..132.999 rows=500000 loops=1)
                    Hash Cond: (t.release_id = r.release_id)
                    Buffers: shared hit=3501
                    ->  Hash Join  (cost=1073.75..10571.40 rows=500000 width=16) (actual time=3.764..72.535 rows=500000 loops=1)
                          Hash Cond: (l.track_id = t.track_id)
                          Buffers: shared hit=3446
                          ->  Seq Scan on listening_log l  (cost=0.00..8185.00 rows=500000 width=12) (actual time=0.004..14.984 rows=500000 loops=1)
                                Buffers: shared hit=3185
                          ->  Hash  (cost=622.22..622.22 rows=36122 width=12) (actual time=3.622..3.623 rows=36122 loops=1)
                                Buckets: 65536  Batches: 1  Memory Usage: 2065kB
                                Buffers: shared hit=261
                                ->  Seq Scan on tracks t  (cost=0.00..622.22 rows=36122 width=12) (actual time=0.004..1.507 rows=36122 loops=1)
                                      Buffers: shared hit=261
                    ->  Hash  (cost=95.00..95.00 rows=4000 width=9) (actual time=0.396..0.396 rows=4000 loops=1)
                          Buckets: 4096  Batches: 1  Memory Usage: 201kB
                          Buffers: shared hit=55
                          ->  Seq Scan on releases r  (cost=0.00..95.00 rows=4000 width=9) (actual time=0.006..0.189 rows=4000 loops=1)
                                Buffers: shared hit=55
Planning:
  Buffers: shared hit=28
Planning Time: 0.247 ms
Execution Time: 224.979 ms
```
</details>

<details><summary>İndeksler kapalı</summary>

```
WindowAgg  (cost=71025.76..105658.24 rows=496255 width=152) (actual time=187.342..238.468 rows=23 loops=1)
  Buffers: shared hit=3501, temp read=1698 written=1705
  ->  GroupAggregate  (cost=70864.21..94492.50 rows=496255 width=80) (actual time=185.087..238.416 rows=23 loops=1)
        Group Key: (date_trunc('month'::text, l.played_at))
        Buffers: shared hit=3501, temp read=1698 written=1705
        ->  Sort  (cost=70864.21..72114.21 rows=500000 width=17) (actual time=183.930..208.337 rows=500000 loops=1)
              Sort Key: (date_trunc('month'::text, l.played_at))
              Sort Method: external merge  Disk: 13584kB
              Buffers: shared hit=3501, temp read=1698 written=1705
              ->  Hash Join  (cost=1218.75..13280.29 rows=500000 width=17) (actual time=4.019..137.536 rows=500000 loops=1)
                    Hash Cond: (t.release_id = r.release_id)
                    Buffers: shared hit=3501
                    ->  Hash Join  (cost=1073.75..10571.40 rows=500000 width=16) (actual time=3.541..73.959 rows=500000 loops=1)
                          Hash Cond: (l.track_id = t.track_id)
                          Buffers: shared hit=3446
                          ->  Seq Scan on listening_log l  (cost=0.00..8185.00 rows=500000 width=12) (actual time=0.004..15.338 rows=500000 loops=1)
                                Buffers: shared hit=3185
                          ->  Hash  (cost=622.22..622.22 rows=36122 width=12) (actual time=3.413..3.415 rows=36122 loops=1)
                                Buckets: 65536  Batches: 1  Memory Usage: 2065kB
                                Buffers: shared hit=261
                                ->  Seq Scan on tracks t  (cost=0.00..622.22 rows=36122 width=12) (actual time=0.003..1.533 rows=36122 loops=1)
                                      Buffers: shared hit=261
                    ->  Hash  (cost=95.00..95.00 rows=4000 width=9) (actual time=0.456..0.456 rows=4000 loops=1)
                          Buckets: 4096  Batches: 1  Memory Usage: 201kB
                          Buffers: shared hit=55
                          ->  Seq Scan on releases r  (cost=0.00..95.00 rows=4000 width=9) (actual time=0.007..0.211 rows=4000 loops=1)
                                Buffers: shared hit=55
Planning:
  Buffers: shared hit=28
Planning Time: 0.281 ms
Execution Time: 240.358 ms
```
</details>

### Dinleme günlüğü (kullanıcının son 100 kaydı)

```sql
SELECT l.log_id, l.track_id, l.played_at FROM listening_log l WHERE l.user_id = ? ORDER BY l.played_at DESC LIMIT 100
```
Parametreler: `[1416]`

<details><summary>İndeksler açık</summary>

```
Limit  (cost=0.42..333.40 rows=100 width=20) (actual time=0.004..0.023 rows=100 loops=1)
  Buffers: shared hit=87
  ->  Index Scan using idx_listening_user_played on listening_log l  (cost=0.42..4552.23 rows=1367 width=20) (actual time=0.004..0.019 rows=100 loops=1)
        Index Cond: (user_id = 1416)
        Buffers: shared hit=87
Planning Time: 0.030 ms
Execution Time: 0.029 ms
```
</details>

<details><summary>İndeksler kapalı</summary>

```
Limit  (cost=9487.25..9487.50 rows=100 width=20) (actual time=10.112..10.118 rows=100 loops=1)
  Buffers: shared hit=3185
  ->  Sort  (cost=9487.25..9490.66 rows=1367 width=20) (actual time=10.112..10.113 rows=100 loops=1)
        Sort Key: played_at DESC
        Sort Method: top-N heapsort  Memory: 39kB
        Buffers: shared hit=3185
        ->  Seq Scan on listening_log l  (cost=0.00..9435.00 rows=1367 width=20) (actual time=0.028..9.990 rows=1211 loops=1)
              Filter: (user_id = 1416)
              Rows Removed by Filter: 498789
              Buffers: shared hit=3185
Planning Time: 0.064 ms
Execution Time: 10.130 ms
```
</details>

### Rapor 5, tek kullanıcı (aylık trend)

```sql
SELECT to_char(m.month, 'YYYY-MM') AS month,
       m.plays,
       m.hours,
       m.album_share,
       SUM(m.plays) OVER (ORDER BY m.month)              AS cumulative,
       m.plays - LAG(m.plays) OVER (ORDER BY m.month)    AS change
FROM (SELECT date_trunc('month', l.played_at)                AS month,
             COUNT(*)                                        AS plays,
             ROUND(SUM(t.duration_sec) / 3600.0, 1)          AS hours,
             ROUND(100.0 * COUNT(*) FILTER (WHERE r.release_type = 'ALBUM')
                   / COUNT(*), 1)                            AS album_share
      FROM listening_log l
      JOIN tracks t   ON t.track_id   = l.track_id
      JOIN releases r ON r.release_id = t.release_id
      WHERE (CAST(? AS VARCHAR) IS NULL
             OR l.user_id = (SELECT u.user_id FROM users u WHERE u.username = ?))
      GROUP BY date_trunc('month', l.played_at)) m
ORDER BY m.month
```
Parametreler: `['ardaozturk1416', 'ardaozturk1416']`

<details><summary>İndeksler açık</summary>

```
WindowAgg  (cost=1027.28..1034.21 rows=100 width=152) (actual time=2.011..2.117 rows=23 loops=1)
  Buffers: shared hit=8286
  ->  GroupAggregate  (cost=1027.21..1031.96 rows=100 width=80) (actual time=1.997..2.096 rows=23 loops=1)
        Group Key: (date_trunc('month'::text, l.played_at))
        Buffers: shared hit=8286
        InitPlan 1
          ->  Index Scan using users_username_key on users u  (cost=0.28..8.30 rows=1 width=4) (actual time=0.003..0.004 rows=1 loops=1)
                Index Cond: ((username)::text = 'ardaozturk1416'::text)
                Buffers: shared hit=3
        ->  Sort  (cost=1018.91..1019.16 rows=100 width=17) (actual time=1.988..2.013 rows=1211 loops=1)
              Sort Key: (date_trunc('month'::text, l.played_at))
              Sort Method: quicksort  Memory: 95kB
              Buffers: shared hit=8286
              ->  Nested Loop  (cost=5.77..1015.59 rows=100 width=17) (actual time=0.146..1.919 rows=1211 loops=1)
                    Buffers: shared hit=8286
                    ->  Nested Loop  (cost=5.49..984.84 rows=100 width=16) (actual time=0.144..1.219 rows=1211 loops=1)
                          Buffers: shared hit=4653
                          ->  Bitmap Heap Scan on listening_log l  (cost=5.20..350.09 rows=100 width=12) (actual time=0.142..0.434 rows=1211 loops=1)
                                Recheck Cond: (user_id = (InitPlan 1).col1)
                                Heap Blocks: exact=1009
                                Buffers: shared hit=1020
                                ->  Bitmap Index Scan on idx_listening_user_played  (cost=0.00..5.17 rows=100 width=0) (actual time=0.078..0.079 rows=1211 loops=1)
                                      Index Cond: (user_id = (InitPlan 1).col1)
                                      Buffers: shared hit=11
                          ->  Index Scan using tracks_pkey on tracks t  (cost=0.29..6.35 rows=1 width=12) (actual time=0.001..0.001 rows=1 loops=1211)
                                Index Cond: (track_id = l.track_id)
                                Buffers: shared hit=3633
                    ->  Index Scan using releases_pkey on releases r  (cost=0.28..0.31 rows=1 width=9) (actual time=0.000..0.000 rows=1 loops=1211)
                          Index Cond: (release_id = t.release_id)
                          Buffers: shared hit=3633
Planning:
  Buffers: shared hit=28
Planning Time: 0.203 ms
Execution Time: 2.180 ms
```
</details>

<details><summary>İndeksler kapalı</summary>

```
WindowAgg  (cost=10842.41..10849.34 rows=100 width=152) (actual time=15.750..15.863 rows=23 loops=1)
  Buffers: shared hit=3623
  ->  GroupAggregate  (cost=10842.34..10847.09 rows=100 width=80) (actual time=15.740..15.845 rows=23 loops=1)
        Group Key: (date_trunc('month'::text, l.played_at))
        Buffers: shared hit=3623
        InitPlan 1
          ->  Seq Scan on users u  (cost=0.00..184.50 rows=1 width=4) (actual time=0.075..0.266 rows=1 loops=1)
                Filter: ((username)::text = 'ardaozturk1416'::text)
                Rows Removed by Filter: 4999
                Buffers: shared hit=122
        ->  Sort  (cost=10657.84..10658.09 rows=100 width=17) (actual time=15.734..15.762 rows=1211 loops=1)
              Sort Key: (date_trunc('month'::text, l.played_at))
              Sort Method: quicksort  Memory: 95kB
              Buffers: shared hit=3623
              ->  Hash Join  (cost=1218.75..10654.52 rows=100 width=17) (actual time=4.131..15.658 rows=1211 loops=1)
                    Hash Cond: (t.release_id = r.release_id)
                    Buffers: shared hit=3623
                    ->  Hash Join  (cost=1073.75..10509.01 rows=100 width=16) (actual time=3.710..14.972 rows=1211 loops=1)
                          Hash Cond: (l.track_id = t.track_id)
                          Buffers: shared hit=3568
                          ->  Seq Scan on listening_log l  (cost=0.00..9435.00 rows=100 width=12) (actual time=0.294..11.268 rows=1211 loops=1)
                                Filter: (user_id = (InitPlan 1).col1)
                                Rows Removed by Filter: 498789
                                Buffers: shared hit=3307
                          ->  Hash  (cost=622.22..622.22 rows=36122 width=12) (actual time=3.285..3.285 rows=36122 loops=1)
                                Buckets: 65536  Batches: 1  Memory Usage: 2065kB
                                Buffers: shared hit=261
                                ->  Seq Scan on tracks t  (cost=0.00..622.22 rows=36122 width=12) (actual time=0.003..1.452 rows=36122 loops=1)
                                      Buffers: shared hit=261
                    ->  Hash  (cost=95.00..95.00 rows=4000 width=9) (actual time=0.406..0.406 rows=4000 loops=1)
                          Buckets: 4096  Batches: 1  Memory Usage: 201kB
                          Buffers: shared hit=55
                          ->  Seq Scan on releases r  (cost=0.00..95.00 rows=4000 width=9) (actual time=0.005..0.183 rows=4000 loops=1)
                                Buffers: shared hit=55
Planning:
  Buffers: shared hit=28
Planning Time: 0.208 ms
Execution Time: 16.036 ms
```
</details>

### Yayın sayfası: şarkı başına dinlenme

```sql
SELECT p.track_id, p.play_count FROM v_track_plays p WHERE p.release_id = ?
```
Parametreler: `[1]`

<details><summary>İndeksler açık</summary>

```
Index Scan using tracks_release_track_no_key on tracks t  (cost=0.29..66.50 rows=9 width=8) (actual time=0.006..0.028 rows=14 loops=1)
  Index Cond: (release_id = 1)
  Buffers: shared hit=46
  SubPlan 1
    ->  Aggregate  (cost=4.88..4.89 rows=1 width=8) (actual time=0.001..0.002 rows=1 loops=14)
          Buffers: shared hit=43
          ->  Index Only Scan using idx_listening_track on listening_log l  (cost=0.42..4.83 rows=23 width=0) (actual time=0.001..0.001 rows=13 loops=14)
                Index Cond: (track_id = t.track_id)
                Heap Fetches: 0
                Buffers: shared hit=43
Planning Time: 0.039 ms
Execution Time: 0.036 ms
```
</details>

<details><summary>İndeksler kapalı</summary>

```
Seq Scan on tracks t  (cost=0.00..85628.16 rows=9 width=8) (actual time=11.266..161.643 rows=14 loops=1)
  Filter: (release_id = 1)
  Rows Removed by Filter: 36108
  Buffers: shared hit=44851
  SubPlan 1
    ->  Aggregate  (cost=9435.06..9435.07 rows=1 width=8) (actual time=11.489..11.489 rows=1 loops=14)
          Buffers: shared hit=44590
          ->  Seq Scan on listening_log l  (cost=0.00..9435.00 rows=23 width=0) (actual time=2.203..11.480 rows=13 loops=14)
                Filter: (track_id = t.track_id)
                Rows Removed by Filter: 499987
                Buffers: shared hit=44590
Planning Time: 0.105 ms
Execution Time: 161.667 ms
```
</details>

### Yayının yorumları (yeniden eskiye)

```sql
SELECT review_id, created_at FROM reviews WHERE release_id = ? ORDER BY created_at DESC
```
Parametreler: `[1]`

<details><summary>İndeksler açık</summary>

```
Sort  (cost=26.47..26.48 rows=6 width=12) (actual time=0.009..0.009 rows=4 loops=1)
  Sort Key: created_at DESC
  Sort Method: quicksort  Memory: 25kB
  Buffers: shared hit=5
  ->  Bitmap Heap Scan on reviews  (cost=4.33..26.39 rows=6 width=12) (actual time=0.006..0.007 rows=4 loops=1)
        Recheck Cond: (release_id = 1)
        Heap Blocks: exact=3
        Buffers: shared hit=5
        ->  Bitmap Index Scan on idx_reviews_release  (cost=0.00..4.33 rows=6 width=0) (actual time=0.003..0.003 rows=4 loops=1)
              Index Cond: (release_id = 1)
              Buffers: shared hit=2
Planning Time: 0.025 ms
Execution Time: 0.015 ms
```
</details>

<details><summary>İndeksler kapalı</summary>

```
Sort  (cost=852.87..852.88 rows=6 width=12) (actual time=0.690..0.690 rows=4 loops=1)
  Sort Key: created_at DESC
  Sort Method: quicksort  Memory: 25kB
  Buffers: shared hit=477
  ->  Seq Scan on reviews  (cost=0.00..852.79 rows=6 width=12) (actual time=0.024..0.687 rows=4 loops=1)
        Filter: (release_id = 1)
        Rows Removed by Filter: 29996
        Buffers: shared hit=477
Planning Time: 0.033 ms
Execution Time: 0.697 ms
```
</details>

### Takipçi sayısı

```sql
SELECT count(*) FROM follows WHERE followed_id = ?
```
Parametreler: `[1416]`

<details><summary>İndeksler açık</summary>

```
Aggregate  (cost=4.43..4.44 rows=1 width=8) (actual time=0.004..0.004 rows=1 loops=1)
  Buffers: shared hit=3
  ->  Index Only Scan using idx_follows_followed on follows  (cost=0.29..4.41 rows=7 width=0) (actual time=0.002..0.003 rows=5 loops=1)
        Index Cond: (followed_id = 1416)
        Heap Fetches: 0
        Buffers: shared hit=3
Planning Time: 0.018 ms
Execution Time: 0.008 ms
```
</details>

<details><summary>İndeksler kapalı</summary>

```
Aggregate  (cost=717.02..717.03 rows=1 width=8) (actual time=0.691..0.691 rows=1 loops=1)
  Buffers: shared hit=217
  ->  Seq Scan on follows  (cost=0.00..717.00 rows=7 width=0) (actual time=0.098..0.690 rows=5 loops=1)
        Filter: (followed_id = 1416)
        Rows Removed by Filter: 39995
        Buffers: shared hit=217
Planning Time: 0.029 ms
Execution Time: 0.698 ms
```
</details>

### Haftanın trend yayınları

```sql
SELECT t.release_id, count(*) AS plays FROM listening_log l JOIN tracks t ON t.track_id = l.track_id WHERE l.played_at >= now() - INTERVAL '7 days' GROUP BY t.release_id ORDER BY plays DESC LIMIT 10
```
Parametreler: `[]`

<details><summary>İndeksler açık</summary>

```
Limit  (cost=11823.88..11823.91 rows=10 width=12) (actual time=4.496..4.497 rows=10 loops=1)
  Buffers: shared hit=305
  ->  Sort  (cost=11823.88..11833.72 rows=3935 width=12) (actual time=4.495..4.496 rows=10 loops=1)
        Sort Key: (count(*)) DESC
        Sort Method: top-N heapsort  Memory: 25kB
        Buffers: shared hit=305
        ->  HashAggregate  (cost=11699.50..11738.85 rows=3935 width=12) (actual time=4.304..4.419 rows=2104 loops=1)
              Group Key: t.release_id
              Batches: 1  Memory Usage: 465kB
              Buffers: shared hit=305
              ->  Hash Join  (cost=1074.17..10449.50 rows=250000 width=4) (actual time=3.117..3.926 rows=4447 loops=1)
                    Hash Cond: (l.track_id = t.track_id)
                    Buffers: shared hit=305
                    ->  Index Scan using idx_listening_played on listening_log l  (cost=0.43..8719.43 rows=250000 width=4) (actual time=0.004..0.246 rows=4447 loops=1)
                          Index Cond: (played_at >= (now() - '7 days'::interval))
                          Buffers: shared hit=44
                    ->  Hash  (cost=622.22..622.22 rows=36122 width=8) (actual time=2.996..2.996 rows=36122 loops=1)
                          Buckets: 65536  Batches: 1  Memory Usage: 1924kB
                          Buffers: shared hit=261
                          ->  Seq Scan on tracks t  (cost=0.00..622.22 rows=36122 width=8) (actual time=0.004..1.203 rows=36122 loops=1)
                                Buffers: shared hit=261
Planning:
  Buffers: shared hit=15
Planning Time: 0.102 ms
Execution Time: 4.711 ms
```
</details>

<details><summary>İndeksler kapalı</summary>

```
Limit  (cost=15039.46..15039.48 rows=10 width=12) (actual time=49.983..49.985 rows=10 loops=1)
  Buffers: shared hit=3446
  ->  Sort  (cost=15039.46..15049.29 rows=3935 width=12) (actual time=49.983..49.984 rows=10 loops=1)
        Sort Key: (count(*)) DESC
        Sort Method: top-N heapsort  Memory: 25kB
        Buffers: shared hit=3446
        ->  HashAggregate  (cost=14915.07..14954.42 rows=3935 width=12) (actual time=49.792..49.906 rows=2104 loops=1)
              Group Key: t.release_id
              Batches: 1  Memory Usage: 465kB
              Buffers: shared hit=3446
              ->  Hash Join  (cost=1073.75..13665.07 rows=250000 width=4) (actual time=47.734..49.197 rows=4447 loops=1)
                    Hash Cond: (l.track_id = t.track_id)
                    Buffers: shared hit=3446
                    ->  Seq Scan on listening_log l  (cost=0.00..11935.00 rows=250000 width=4) (actual time=44.430..45.187 rows=4447 loops=1)
                          Filter: (played_at >= (now() - '7 days'::interval))
                          Rows Removed by Filter: 495553
                          Buffers: shared hit=3185
                    ->  Hash  (cost=622.22..622.22 rows=36122 width=8) (actual time=3.160..3.160 rows=36122 loops=1)
                          Buckets: 65536  Batches: 1  Memory Usage: 1924kB
                          Buffers: shared hit=261
                          ->  Seq Scan on tracks t  (cost=0.00..622.22 rows=36122 width=8) (actual time=0.014..1.311 rows=36122 loops=1)
                                Buffers: shared hit=261
Planning:
  Buffers: shared hit=15
Planning Time: 0.151 ms
Execution Time: 50.177 ms
```
</details>

