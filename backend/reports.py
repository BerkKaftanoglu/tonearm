"""Yönetici raporları — ara rapor §3.3'teki 5 analitik sorgu.

SQL metinleri arayüzdeki (js/pages/admin.js → REPORTS[].sql) metinlerle BİREBİR aynıdır;
admin "SQL" düğmesiyle gösterilen sorgu, burada ODBC ile çalıştırılan sorgudur.
`?` işaretlerine değerler `bind` sırasıyla bağlanır. Eşitlik testi: backend/tests/test_reports_sync.py
"""

from config import DEMO_USER

# param: (ad, tip, varsayılan, boşsa NULL)
REPORTS = {
    1: {
        'tech': 'JOIN + GROUP BY / HAVING',
        'params': [('min_ratings', 'number', 50, False)],
        'bind': ['min_ratings'],
        'columns': [('genre', 'Genre', 'text'), ('release_count', 'Releases', 'num'), ('rating_count', 'Ratings', 'num'), ('avg_score', 'Average', 'score')],
        'sql': '''SELECT g.name                       AS genre,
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
ORDER BY avg_score DESC''',
    },
    2: {
        'tech': 'JOIN + SUBQUERY',
        'params': [('username', 'text', DEMO_USER, False), ('days', 'number', 7, False)],
        'bind': ['username', 'days'],
        'columns': [('track_title', 'Track', 'text'), ('artist', 'Artist', 'text'), ('release_title', 'Release', 'text'), ('listeners', 'Listeners', 'num'), ('plays', 'Plays', 'num')],
        'sql': '''SELECT t.title AS track_title,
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
LIMIT 20''',
    },
    3: {
        'tech': 'RANK() OVER (PARTITION BY)',
        'params': [('min_ratings', 'number', 20, False), ('top_n', 'number', 3, False)],
        'bind': ['min_ratings', 'top_n'],
        'columns': [('genre', 'Genre', 'text'), ('genre_rank', 'RANK', 'num'), ('release_title', 'Release', 'text'), ('avg_score', 'Average', 'score'), ('rating_count', 'Ratings', 'num')],
        'sql': '''SELECT genre, genre_rank, release_title, avg_score, rating_count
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
ORDER BY genre, genre_rank, release_title''',
    },
    4: {
        'tech': 'SELF-JOIN',
        'params': [('min_score', 'number', 8, False), ('release_type', 'text', '', True), ('min_common', 'number', 4, False)],
        'bind': ['min_score', 'min_score', 'release_type', 'release_type', 'min_common'],
        'columns': [('user_1', 'User 1', 'text'), ('user_2', 'User 2', 'text'), ('shared_high_ratings', 'Shared high ratings', 'num')],
        'sql': '''SELECT u1.username AS user_1,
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
LIMIT 25''',
    },
    5: {
        'tech': 'WINDOW FUNCTION (SUM OVER, LAG)',
        'params': [('username', 'text', '', True)],
        'bind': ['username', 'username'],
        'columns': [('month', 'Month', 'text'), ('plays', 'Plays', 'num'), ('hours', 'Hours', 'num'),
                    ('album_share', 'Album share %', 'num'), ('cumulative', 'Running total', 'num'),
                    ('change', 'Change', 'num')],
        'sql': '''SELECT to_char(m.month, 'YYYY-MM') AS month,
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
ORDER BY m.month''',
    },
}
