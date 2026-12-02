-- =========================================================
-- Tonearm — 01: tablolar ve kısıtlar
-- Ara rapor §2.1–2.16 ile birebir: kolon tipleri, PK/FK/UNIQUE/CHECK
-- ve yabancı anahtarlardaki silme kuralları (CASCADE / RESTRICT / SET NULL).
-- Tarih/saat kolonları TIMESTAMP (saat dilimsiz) ve UTC tutulur;
-- veritabanının saat dilimi setup.py tarafından 'UTC' yapılır.
-- =========================================================

-- 2.1 users
CREATE TABLE users (
    user_id        SERIAL        PRIMARY KEY,
    username       VARCHAR(30)   NOT NULL UNIQUE,
    email          VARCHAR(255)  NOT NULL UNIQUE,
    password_hash  VARCHAR(255)  NOT NULL,
    display_name   VARCHAR(60),
    bio            TEXT,
    country        CHAR(2),
    role           VARCHAR(10)   NOT NULL DEFAULT 'user'
                   CONSTRAINT users_role_check CHECK (role IN ('user', 'moderator', 'admin')),
    is_active      BOOLEAN       NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMP     NOT NULL DEFAULT now(),
    -- uygulama kuralı veritabanında da korunur: küçük harf, 3–30 karakter, a-z 0-9 _ .
    CONSTRAINT users_username_format CHECK (username ~ '^[a-z0-9_.]{3,30}$')
);

-- 2.2 artists
CREATE TABLE artists (
    artist_id    SERIAL        PRIMARY KEY,
    name         VARCHAR(150)  NOT NULL,
    country      CHAR(2),
    formed_year  SMALLINT      CONSTRAINT artists_formed_year_check CHECK (formed_year BETWEEN 1900 AND 2100),
    bio          TEXT
);

-- 2.3 genres (kendine referanslı: Rock → Indie Rock)
CREATE TABLE genres (
    genre_id         SERIAL       PRIMARY KEY,
    name             VARCHAR(60)  NOT NULL UNIQUE,
    parent_genre_id  INT          REFERENCES genres (genre_id) ON DELETE SET NULL,
    CONSTRAINT genres_not_own_parent CHECK (parent_genre_id IS NULL OR parent_genre_id <> genre_id)
);

-- 2.4 releases
CREATE TABLE releases (
    release_id    SERIAL        PRIMARY KEY,
    title         VARCHAR(200)  NOT NULL,
    release_type  VARCHAR(6)    NOT NULL
                  CONSTRAINT releases_type_check CHECK (release_type IN ('ALBUM', 'EP', 'SINGLE')),
    release_date  DATE,
    label         VARCHAR(100),
    cover_url     VARCHAR(500),
    created_by    INT           REFERENCES users (user_id) ON DELETE SET NULL
);

-- 2.5 release_artists (Release ↔ Artist, N:M)
CREATE TABLE release_artists (
    release_id  INT      NOT NULL REFERENCES releases (release_id) ON DELETE CASCADE,
    artist_id   INT      NOT NULL REFERENCES artists (artist_id)  ON DELETE RESTRICT,
    is_primary  BOOLEAN  NOT NULL DEFAULT TRUE,
    PRIMARY KEY (release_id, artist_id)
);

-- 2.6 release_genres (Release ↔ Genre, N:M)
CREATE TABLE release_genres (
    release_id  INT  NOT NULL REFERENCES releases (release_id) ON DELETE CASCADE,
    genre_id    INT  NOT NULL REFERENCES genres (genre_id)     ON DELETE CASCADE,
    PRIMARY KEY (release_id, genre_id)
);

-- 2.7 tracks
CREATE TABLE tracks (
    track_id      SERIAL        PRIMARY KEY,
    release_id    INT           NOT NULL REFERENCES releases (release_id) ON DELETE CASCADE,
    track_no      SMALLINT      NOT NULL CONSTRAINT tracks_track_no_check CHECK (track_no > 0),
    title         VARCHAR(200)  NOT NULL,
    duration_sec  INT           CONSTRAINT tracks_duration_check CHECK (duration_sec > 0),
    CONSTRAINT tracks_release_track_no_key UNIQUE (release_id, track_no)
        DEFERRABLE INITIALLY IMMEDIATE   -- yayın editöründe sıra değişirken (transaction #2) ertelenebilir
);

-- 2.8 track_artists (Track ↔ Artist, N:M)
CREATE TABLE track_artists (
    track_id   INT          NOT NULL REFERENCES tracks (track_id)   ON DELETE CASCADE,
    artist_id  INT          NOT NULL REFERENCES artists (artist_id) ON DELETE RESTRICT,
    role       VARCHAR(10)  NOT NULL CONSTRAINT track_artists_role_check CHECK (role IN ('main', 'featured')),
    PRIMARY KEY (track_id, artist_id)
);

-- 2.9 ratings — bir kullanıcı bir yayına tek puan verir
CREATE TABLE ratings (
    rating_id   SERIAL     PRIMARY KEY,
    user_id     INT        NOT NULL REFERENCES users (user_id)       ON DELETE CASCADE,
    release_id  INT        NOT NULL REFERENCES releases (release_id) ON DELETE CASCADE,
    score       SMALLINT   NOT NULL CONSTRAINT ratings_score_check CHECK (score BETWEEN 1 AND 10),
    rated_at    TIMESTAMP  NOT NULL DEFAULT now(),
    CONSTRAINT ratings_user_release_key UNIQUE (user_id, release_id)
);

-- 2.10 reviews
CREATE TABLE reviews (
    review_id   SERIAL     PRIMARY KEY,
    user_id     INT        NOT NULL REFERENCES users (user_id)       ON DELETE CASCADE,
    release_id  INT        NOT NULL REFERENCES releases (release_id) ON DELETE CASCADE,
    body        TEXT       NOT NULL CONSTRAINT reviews_body_check CHECK (length(btrim(body)) BETWEEN 1 AND 5000),
    created_at  TIMESTAMP  NOT NULL DEFAULT now(),
    is_removed  BOOLEAN    NOT NULL DEFAULT FALSE,
    removed_by  INT        REFERENCES users (user_id) ON DELETE SET NULL
);

-- 2.11 review_likes
CREATE TABLE review_likes (
    user_id    INT        NOT NULL REFERENCES users (user_id)     ON DELETE CASCADE,
    review_id  INT        NOT NULL REFERENCES reviews (review_id) ON DELETE CASCADE,
    liked_at   TIMESTAMP  NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, review_id)
);

-- 2.12 user_lists
CREATE TABLE user_lists (
    list_id      SERIAL        PRIMARY KEY,
    user_id      INT           NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    title        VARCHAR(100)  NOT NULL CONSTRAINT user_lists_title_check CHECK (length(btrim(title)) > 0),
    description  TEXT,
    is_public    BOOLEAN       NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMP     NOT NULL DEFAULT now()
);

-- 2.13 list_items
CREATE TABLE list_items (
    list_id     INT        NOT NULL REFERENCES user_lists (list_id)  ON DELETE CASCADE,
    release_id  INT        NOT NULL REFERENCES releases (release_id) ON DELETE CASCADE,
    position    INT        NOT NULL CONSTRAINT list_items_position_check CHECK (position > 0),
    added_at    TIMESTAMP  NOT NULL DEFAULT now(),
    PRIMARY KEY (list_id, release_id)
);

-- 2.14 follows (User ↔ User, N:M recursive)
CREATE TABLE follows (
    follower_id  INT        NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    followed_id  INT        NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    followed_at  TIMESTAMP  NOT NULL DEFAULT now(),
    PRIMARY KEY (follower_id, followed_id),
    CONSTRAINT follows_no_self CHECK (follower_id <> followed_id)
);

-- 2.15 listening_log (en büyük tablo, 250.000+ satır)
CREATE TABLE listening_log (
    log_id     BIGSERIAL  PRIMARY KEY,
    user_id    INT        NOT NULL REFERENCES users (user_id)   ON DELETE CASCADE,
    track_id   INT        NOT NULL REFERENCES tracks (track_id) ON DELETE CASCADE,
    played_at  TIMESTAMP  NOT NULL
);

COMMENT ON TABLE listening_log IS 'Dinleme kayıtları — sistemin en yüksek hacimli tablosu (250.000+ satır).';
COMMENT ON COLUMN users.password_hash IS 'PBKDF2-SHA256; app_guest/app_user rollerine SELECT verilmez (sütun bazlı GRANT).';
