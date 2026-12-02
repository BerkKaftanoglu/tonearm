-- =========================================================
-- Tonearm — 00: roller (sunucu düzeyinde; süper kullanıcı çalıştırır)
-- Ara rapor §3.5: app_guest, app_user, app_admin. Moderatör yetkileri için
-- app_moderator eklendi (app_user + yorum gizleme/geri açma).
--
--   tonearm_owner  NOLOGIN  tabloların, view'ların ve fonksiyonların sahibi
--   app_guest      NOLOGIN  misafir: yalnızca okuma
--   app_user       NOLOGIN  kullanıcı  (app_guest'in yetkilerini miras alır)
--   app_moderator  NOLOGIN  moderatör  (app_user'ın yetkilerini miras alır)
--   app_admin      NOLOGIN  yönetici   (tüm tablolarda tam yetki)
--   tonearm_app    LOGIN    uygulama sunucusunun ODBC kullanıcısı. NOINHERIT:
--                           kendi başına hiçbir tabloya erişemez; her istekte
--                           SET ROLE ile oturumdaki kullanıcının rolüne geçer.
-- Şifre setup.py tarafından ayrıca atanır (bu dosyada şifre yoktur).
-- =========================================================
DO $$
DECLARE r text;
BEGIN
    FOREACH r IN ARRAY ARRAY['tonearm_owner', 'app_guest', 'app_user', 'app_moderator', 'app_admin'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('CREATE ROLE %I NOLOGIN', r);
        END IF;
    END LOOP;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tonearm_app') THEN
        CREATE ROLE tonearm_app LOGIN NOINHERIT;
    END IF;
END
$$;

-- Yetki hiyerarşisi: misafir ⊂ kullanıcı ⊂ moderatör ⊂ yönetici
GRANT app_guest     TO app_user;
GRANT app_user      TO app_moderator;
GRANT app_moderator TO app_admin;

-- Uygulama kullanıcısı bu rollere SET ROLE ile geçebilir (miras yok: NOINHERIT)
GRANT app_guest, app_user, app_moderator, app_admin TO tonearm_app;
