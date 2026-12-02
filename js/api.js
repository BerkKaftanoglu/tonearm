/* =========================================================
   Tonearm — API katmanı
   ---------------------------------------------------------
   Arayüzün veriye eriştiği TEK yer burası. Her fonksiyon bir
   REST endpoint'ine karşılık gelir (bkz. API.md); istekler fetch ile
   config.js → API_BASE adresindeki backend'e gider.
   ========================================================= */
(function (TA) {
  'use strict';

  const TOKEN_KEY = 'tonearm.token';
  let token = TA.u.store.get(TOKEN_KEY);

  async function request(method, path, body) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;

    let res;
    try {
      res = await fetch(TA.config.API_BASE + path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        credentials: TA.config.CREDENTIALS || 'same-origin',
      });
    } catch (e) {
      const err = new Error('Could not reach the server. Is the backend running? (' + (TA.config.API_BASE || location.host) + ')');
      err.status = 0;
      throw err;
    }
    if (res.status === 204) return null;
    const text = await res.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch (e) { data = text; }
    }
    if (!res.ok) {
      const err = new Error((data && (data.message || data.error)) || 'HTTP ' + res.status);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  const qs = TA.u.qs;
  const enc = encodeURIComponent;
  const get = (p, q) => request('GET', p + qs(q));
  const post = (p, b) => request('POST', p, b || {});
  const put = (p, b) => request('PUT', p, b || {});
  const del = (p, b) => request('DELETE', p, b);

  TA.api = {
    request,
    hasToken: () => !!token,
    setToken(t) {
      token = t || null;
      TA.u.store.set(TOKEN_KEY, token);
    },

    /* --- Kimlik --- */
    auth: {
      register: (b) => post('/api/auth/register', b), // {username,email,password,display_name}
      login: (b) => post('/api/auth/login', b), // {login,password} → {token,user}
      logout: () => post('/api/auth/logout'),
      me: () => get('/api/auth/me'),
    },

    /* --- Katalog (misafir) --- */
    stats: { public: () => get('/api/stats/public') },
    catalog: {
      facets: () => get('/api/catalog/facets'),
      genres: () => get('/api/genres'),
    },
    releases: {
      list: (q) => get('/api/releases', q), // {genre_id,type,year,q,sort,page,limit}
      get: (id) => get('/api/releases/' + id),
      reviews: (id, q) => get(`/api/releases/${id}/reviews`, q),
      rate: (id, score) => put(`/api/releases/${id}/rating`, { score }),
      unrate: (id) => del(`/api/releases/${id}/rating`),
      review: (id, body) => post(`/api/releases/${id}/reviews`, { body }),
      log: (id, b) => post(`/api/releases/${id}/log`, b), // TRANSACTION: {score,review,list_id}
    },
    reviews: {
      popular: (q) => get('/api/reviews/popular', q),
      update: (id, body) => put('/api/reviews/' + id, { body }),
      remove: (id) => del('/api/reviews/' + id),
      like: (id) => post(`/api/reviews/${id}/like`),
      unlike: (id) => del(`/api/reviews/${id}/like`),
    },
    artists: {
      list: (q) => get('/api/artists', q),
      get: (id) => get('/api/artists/' + id),
    },
    search: (q) => get('/api/search', q), // {q,type,limit}
    charts: {
      top: (q) => get('/api/charts/top', q), // {genre_id,min_ratings,limit}
      trending: (q) => get('/api/charts/trending', q), // {days,limit}
    },

    /* --- Listeler --- */
    lists: {
      get: (id) => get('/api/lists/' + id),
      create: (b) => post('/api/lists', b),
      update: (id, b) => put('/api/lists/' + id, b),
      remove: (id) => del('/api/lists/' + id),
      addItem: (id, releaseId) => post(`/api/lists/${id}/items`, { release_id: releaseId }),
      removeItem: (id, releaseId) => del(`/api/lists/${id}/items/${releaseId}`),
      reorder: (id, releaseIds) => put(`/api/lists/${id}/items/order`, { release_ids: releaseIds }),
    },

    /* --- Kullanıcılar / sosyal --- */
    users: {
      search: (q) => get('/api/users', q),
      get: (u) => get('/api/users/' + enc(u)),
      ratings: (u, q) => get(`/api/users/${enc(u)}/ratings`, q),
      reviews: (u) => get(`/api/users/${enc(u)}/reviews`),
      lists: (u) => get(`/api/users/${enc(u)}/lists`),
      listens: (u, q) => get(`/api/users/${enc(u)}/listens`, q),
      followers: (u) => get(`/api/users/${enc(u)}/followers`),
      following: (u) => get(`/api/users/${enc(u)}/following`),
      follow: (u) => post(`/api/users/${enc(u)}/follow`),
      unfollow: (u) => del(`/api/users/${enc(u)}/follow`),
    },

    /* --- Oturumdaki kullanıcı --- */
    me: {
      lists: () => get('/api/me/lists'),
      listens: (q) => get('/api/me/listens', q), // {from,to,page,limit}
      addListens: (entries) => post('/api/me/listens', { entries }), // [{track_id,played_at}]
      removeListen: (id) => del('/api/me/listens/' + id),
      feed: (q) => get('/api/me/feed', q), // {type,limit}
      feedTopTracks: (q) => get('/api/me/feed/top-tracks', q),
      stats: (q) => get('/api/me/stats', q), // {range: 12m|30d|all}
      similar: (q) => get('/api/me/similar', q), // {min_score,limit}
      update: (b) => put('/api/me', b),
      deactivate: () => post('/api/me/deactivate'),
      remove: (confirm) => del('/api/me', { confirm }), // TRANSACTION
    },

    /* --- Yönetici / moderatör --- */
    admin: {
      overview: () => get('/api/admin/overview'),
      createRelease: (b) => post('/api/admin/releases', b), // TRANSACTION
      updateRelease: (id, b) => put('/api/admin/releases/' + id, b), // TRANSACTION
      deleteRelease: (id) => del('/api/admin/releases/' + id),
      createArtist: (b) => post('/api/admin/artists', b),
      updateArtist: (id, b) => put('/api/admin/artists/' + id, b),
      deleteArtist: (id) => del('/api/admin/artists/' + id),
      createGenre: (b) => post('/api/admin/genres', b),
      updateGenre: (id, b) => put('/api/admin/genres/' + id, b),
      deleteGenre: (id) => del('/api/admin/genres/' + id),
      reviews: (q) => get('/api/admin/reviews', q), // {status,q,page,limit}
      removeReview: (id) => post(`/api/admin/reviews/${id}/remove`),
      restoreReview: (id) => post(`/api/admin/reviews/${id}/restore`),
      users: (q) => get('/api/admin/users', q),
      updateUser: (id, b) => put('/api/admin/users/' + id, b), // {role?, is_active?}
      report: (n, q) => get('/api/admin/reports/' + n, q),
      // Yürütme planı: indeksler açık / planlayıcının indeks kullanımı kapalı (yalnızca gerçek backend)
      explain: (n, q) => get('/api/admin/reports/' + n + '/explain', q),
    },
  };
})(window.TA);
