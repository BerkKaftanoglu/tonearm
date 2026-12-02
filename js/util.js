/* Tonearm — küçük yardımcılar (biçimlendirme, tarih, rastgelelik) */
(function (TA) {
  'use strict';

  const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => (s == null ? '' : String(s).replace(/[&<>"']/g, (c) => MAP[c]));

  const nf = new Intl.NumberFormat('en-US');
  const num = (n) => (n == null || Number.isNaN(n) ? '—' : nf.format(n));
  const score = (s) =>
    s == null ? '—' : Number(s).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const pct = (x) => Math.round(x * 100) + '%';
  // "1 track" / "12 tracks"
  const pl = (n, one, many) => `${num(n)} ${n === 1 ? one : many || one + 's'}`;

  const dur = (sec) => {
    if (sec == null || sec === '') return '—';
    sec = Math.round(sec);
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  };
  const longDur = (sec) => {
    sec = Math.round(sec || 0);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return h ? `${num(h)} h ${m} min` : `${m} min`;
  };

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const pad = (n) => String(n).padStart(2, '0');

  const toDate = (v) => (v instanceof Date ? v : new Date(String(v).length === 10 ? v + 'T00:00:00' : v));
  const date = (v) => {
    if (!v) return '—';
    const d = toDate(v);
    return `${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  };
  const time = (v) => {
    const d = toDate(v);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  const dateTime = (v) => date(v) + ' · ' + time(v);
  const ago = (v) => {
    const s = (Date.now() - toDate(v).getTime()) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    const d = Math.floor(s / 86400);
    if (d === 1) return 'yesterday';
    if (d < 7) return d + ' days ago';
    if (d < 30) return pl(Math.floor(d / 7), 'week') + ' ago';
    return date(v);
  };
  const year = (d) => (d ? String(d).slice(0, 4) : '—');
  const dayKey = (v) => {
    const d = toDate(v);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const toLocalInput = (d) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const monthLabel = (ym) => MON[+ym.slice(5, 7) - 1];
  const monthLong = (ym) => MONTHS[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4);

  const typeLabel = (t) => ({ ALBUM: 'Album', EP: 'EP', SINGLE: 'Single' }[t] || t);
  const roleLabel = (r) => ({ user: 'User', moderator: 'Moderator', admin: 'Admin' }[r] || r);
  const artistLine = (artists) =>
    (artists || [])
      .filter((a) => a.is_primary !== false && a.role !== 'featured')
      .map((a) => a.name)
      .join(', ');

  const qs = (params) => {
    if (!params) return '';
    const p = new URLSearchParams();
    Object.keys(params).forEach((k) => {
      const v = params[k];
      if (v !== undefined && v !== null && v !== '') p.append(k, v);
    });
    const s = p.toString();
    return s ? '?' + s : '';
  };

  // Deterministik rastgelelik (kapak üretimi için)
  const hash = (str) => {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };
  const rng = (seed) => {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  const debounce = (fn, ms) => {
    let t;
    return (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
  };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const two = (n) => String(n).padStart(2, '0');

  const store = {
    get(k) {
      try { return localStorage.getItem(k); } catch (e) { return null; }
    },
    set(k, v) {
      try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* gizli sekme vb. */ }
    },
  };

  TA.u = {
    esc, num, score, pct, pl, dur, longDur, date, time, dateTime, ago, year, dayKey, toLocalInput,
    monthLabel, monthLong, typeLabel, roleLabel, artistLine, qs, hash, rng, debounce, $, $$, two,
    store, MONTHS, MON, DAYS,
  };
})(window.TA = window.TA || {});
