-- =========================================================
-- Tonearm — 03: fonksiyonlar ve tetikleyiciler
-- =========================================================

-- Oturumdaki uygulama kullanıcısı. Backend her istekte
--   SET LOCAL ROLE app_x;  SELECT set_config('app.user_id', '<id>', true);
-- çalıştırır; satır düzeyi güvenlik kuralları bu değeri okur.
CREATE FUNCTION app_uid() RETURNS int
LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.user_id', true), '')::int $$;

-- Giriş: password_hash'i okuyabilen tek yol. app_guest/app_user o sütunu
-- doğrudan SELECT edemez (sütun bazlı GRANT); bu fonksiyon tablo sahibinin
-- yetkisiyle çalışır (SECURITY DEFINER) ve yalnızca eşleşen satırı döndürür.
CREATE FUNCTION auth_lookup(p_login text)
RETURNS TABLE (user_id int, username varchar, email varchar, password_hash varchar,
               display_name varchar, bio text, country char(2), role varchar,
               is_active boolean, created_at timestamp)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS
$$
    SELECT u.user_id, u.username, u.email, u.password_hash, u.display_name, u.bio,
           u.country, u.role, u.is_active, u.created_at
      FROM users u
     WHERE u.username = lower(btrim(p_login)) OR u.email = lower(btrim(p_login))
     LIMIT 1
$$;

-- Kayıt: misafir rolü users tablosuna doğrudan INSERT yapamaz; yeni hesap
-- her zaman role = 'user', is_active = TRUE ile bu fonksiyonla açılır.
CREATE FUNCTION register_user(p_username text, p_email text, p_password_hash text, p_display_name text)
RETURNS int
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS
$$
    INSERT INTO users (username, email, password_hash, display_name)
    VALUES (lower(btrim(p_username)), lower(btrim(p_email)), p_password_hash, nullif(btrim(p_display_name), ''))
    RETURNING user_id
$$;

-- Özel bir listeye erişimde 403 ile 404'ü ayırt etmek için (RLS özel listeyi gizler)
CREATE FUNCTION list_exists(p_list_id int) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS
$$ SELECT EXISTS (SELECT 1 FROM user_lists WHERE list_id = p_list_id) $$;

-- Tür ağacında döngü olmasın: bir tür kendi alt türünün altına taşınamaz
CREATE FUNCTION genres_no_cycle() RETURNS trigger
LANGUAGE plpgsql AS
$$
BEGIN
    IF NEW.parent_genre_id IS NOT NULL AND EXISTS (
        WITH RECURSIVE sub (genre_id) AS (
            SELECT NEW.genre_id
            UNION
            SELECT g.genre_id FROM genres g JOIN sub s ON g.parent_genre_id = s.genre_id
        )
        SELECT 1 FROM sub WHERE genre_id = NEW.parent_genre_id
    ) THEN
        RAISE EXCEPTION 'That would create a cycle: a genre cannot be moved under its own subgenre.'
            USING ERRCODE = 'check_violation', CONSTRAINT = 'genres_no_cycle';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_genres_no_cycle
BEFORE INSERT OR UPDATE OF parent_genre_id ON genres
FOR EACH ROW EXECUTE FUNCTION genres_no_cycle();
