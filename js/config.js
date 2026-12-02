/* =========================================================
   Tonearm — yapılandırma
   ---------------------------------------------------------
   Arayüz yalnızca gerçek backend'le çalışır
   (backend/app.py → ODBC → PostgreSQL). Endpoint sözleşmesi: API.md

   API_BASE
     ''  → arayüzle aynı adres. Normal kullanım budur: backend arayüzü de
           servis eder (http://localhost:8080), CORS gerekmez.
     index.html dosyadan (file://) açılırsa istekler http://localhost:8080'e
     gider; backend'in çalışıyor olması gerekir.
     Ayrı bir sunucu için tam adres yazın, ör. 'http://192.168.1.20:8080'.
   ========================================================= */
window.TA = window.TA || {};

TA.config = {
  API_BASE: location.protocol === 'file:' ? 'http://localhost:8080' : '',

  // Bearer token kullanılıyor; cookie tabanlı oturuma geçilirse 'include' yapın.
  CREDENTIALS: 'same-origin',

  // Giriş sayfasındaki tek tıkla giriş düğmeleri. Hesaplar database/data/users.csv'den;
  // bu veri setinde her kullanıcının şifresi kullanıcı adıdır. Gizlemek için boş dizi: [].
  // Aynı adlar backend/config.py → DEMO_ADMIN / DEMO_MODERATOR / DEMO_USER içinde de var.
  DEMO_ACCOUNTS: [
    { login: 'ardaozturk1416', password: 'ardaozturk1416', role: 'user' },
    { login: 'selinpolat2', password: 'selinpolat2', role: 'moderator' },
    { login: 'laragunes1', password: 'laragunes1', role: 'admin' },
  ],
};
