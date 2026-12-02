/* =========================================================
   Tonearm — üretken kapak sanatı
   ---------------------------------------------------------
   Her yayına release_id + başlıktan türetilen deterministik bir SVG
   kapak çizilir (Calcite paletiyle; bkz. js/palette.js → art, orbs).
   cover_url varsa görsel bunun üstüne biner; yüklenemezse bu kapak kalır.
   ========================================================= */
(function (TA) {
  'use strict';
  const art = () => TA.palette.art;
  let uid = 0;

  function mix(hex, to, t) {
    const a = parseInt(hex.slice(1), 16), b = parseInt(to.slice(1), 16);
    const ch = (s) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
    return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
  }
  function shuffle(arr, R) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(R() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  // Grenli 3B küre: sol üstte ışık, kenarlara doğru koyulaşır (referans görseldeki gibi)
  function sphere(defs, id, color, cx, cy, r) {
    const a = art();
    const lift = a.dark.includes(color) ? 0.22 : 0.3;
    defs.push(
      `<radialGradient id="${id}" cx="36%" cy="30%" r="78%">` +
        `<stop offset="0" stop-color="${mix(color, '#ffffff', lift)}"/>` +
        `<stop offset=".42" stop-color="${color}"/>` +
        `<stop offset="1" stop-color="${mix(color, a.shade, 0.86)}"/>` +
      `</radialGradient>`
    );
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${id})"/>`;
  }
  const f = (n) => n.toFixed(1);

  const STYLES = {
    orbs(R, bg, pal, k, defs) {
      let s = '';
      const n = 3 + Math.floor(R() * 5);
      for (let i = 0; i < n; i++) s += sphere(defs, k + i, pal[i % 3], f(R() * 110 - 5), f(R() * 110 - 5), f(10 + R() * 26));
      return s;
    },
    rings(R, bg, pal) {
      const cx = 25 + R() * 50, cy = 25 + R() * 50;
      const step = 5 + R() * 4, sw = 1.4 + R() * 2.4;
      let s = '';
      for (let r = step, i = 0; r < 120; r += step, i++)
        s += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="none" stroke="${pal[i % 2]}" stroke-width="${f(sw)}" opacity="${Math.max(0.25, 1 - i * 0.06).toFixed(2)}"/>`;
      return s + `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(step * 1.5)}" fill="${pal[2]}"/><circle cx="${f(cx)}" cy="${f(cy)}" r="1.3" fill="${bg}"/>`;
    },
    bars(R, bg, pal) {
      const n = 6 + Math.floor(R() * 9), w = 100 / n;
      let s = '';
      for (let i = 0; i < n; i++) {
        const h = 12 + R() * 74;
        s += `<rect x="${f(i * w + w * 0.14)}" y="${f(100 - h)}" width="${f(w * 0.72)}" height="${f(h + 1)}" fill="${pal[i % 2]}"/>`;
      }
      return s + `<circle cx="${f(15 + R() * 70)}" cy="${f(13 + R() * 12)}" r="${f(5 + R() * 6)}" fill="${pal[2]}"/>`;
    },
    bauhaus(R, bg, pal) {
      const c = Math.floor(R() * 4);
      let s = `<circle cx="${c % 2 ? 100 : 0}" cy="${c > 1 ? 100 : 0}" r="${f(62 + R() * 24)}" fill="${pal[0]}"/>`;
      s += `<rect x="${R() > 0.5 ? 50 : 0}" y="${f(40 + R() * 20)}" width="50" height="${f(7 + R() * 10)}" fill="${pal[1]}"/>`;
      return s + `<circle cx="${f(28 + R() * 44)}" cy="${f(28 + R() * 44)}" r="${f(7 + R() * 10)}" fill="${pal[2]}"/>`;
    },
    dots(R, bg, pal) {
      const n = 6, g = 100 / n;
      let s = '';
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const v = R();
          if (v < 0.12) continue;
          s += `<circle cx="${f(g * i + g / 2)}" cy="${f(g * j + g / 2)}" r="${f((0.12 + v * 0.36) * g)}" fill="${v > 0.8 ? pal[0] : pal[1]}"/>`;
        }
      return s;
    },
    arcs(R, bg, pal) {
      const n = 3, g = 100 / n;
      let s = '';
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          if (R() < 0.18) continue;
          const x = i * g, y = j * g, c = Math.floor(R() * 4);
          const ox = c % 2 ? x + g : x, oy = c > 1 ? y + g : y;
          const sx = c % 2 ? ox - g : ox + g, ey = c > 1 ? oy - g : oy + g;
          s += `<path d="M${f(ox)} ${f(oy)} L${f(sx)} ${f(oy)} A${f(g)} ${f(g)} 0 0 ${c === 0 || c === 3 ? 1 : 0} ${f(ox)} ${f(ey)} Z" fill="${pal[Math.floor(R() * 3)]}"/>`;
        }
      return s;
    },
  };
  const KEYS = Object.keys(STYLES);

  TA.coverArt = function (id, title) {
    const R = TA.u.rng((Number(id) * 2654435761) ^ TA.u.hash(String(title || '')));
    const style = KEYS[Math.floor(R() * KEYS.length)];
    const { colors: ALL, accent } = art();
    const bg = ALL[Math.floor(R() * ALL.length)];
    let pal = shuffle(ALL.filter((c) => c !== bg), R);
    if (bg !== accent && R() < 0.7) pal = [accent].concat(pal.filter((c) => c !== accent));
    const k = 'cv' + ++uid + '_';
    const defs = [];
    const body = STYLES[style](R, bg, pal, k, defs);
    return (
      `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">` +
      (defs.length ? '<defs>' + defs.join('') + '</defs>' : '') +
      `<rect width="100" height="100" fill="${bg}"/>${body}</svg>`
    );
  };

  /* Büyük alanlar için küre sahnesi (ana sayfa, giriş, sanatçı) */
  TA.orbScene = function (seed, w, h, n, o) {
    o = o || {};
    const R = TA.u.rng(seed);
    const k = 'os' + ++uid + '_';
    const defs = [];
    const cols = o.colors || TA.palette.orbs;
    const xMin = o.xMin != null ? o.xMin : 0, xMax = o.xMax != null ? o.xMax : 1;
    const items = [];
    for (let i = 0; i < n; i++) {
      items.push({
        x: (xMin + R() * (xMax - xMin)) * w,
        y: (o.yMin || 0) * h + R() * h * ((o.yMax || 1) - (o.yMin || 0)),
        r: ((o.rMin || 0.05) + R() * ((o.rMax || 0.16) - (o.rMin || 0.05))) * w,
        c: cols[Math.floor(R() * cols.length)],
      });
    }
    items.sort((a, b) => a.r - b.r);
    const body = items.map((it, i) => sphere(defs, k + i, it.c, it.x.toFixed(0), it.y.toFixed(0), it.r.toFixed(0))).join('');
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><defs>${defs.join('')}</defs>${body}</svg>`;
  };

  /* =========================================================
     Müzik sahnesi (ana sayfa, giriş, sanatçı):
     arkada plak + pikap kolu, önde alçak, durağan 3B segmentli EQ çubukları.
     Renkler: js/palette.js → scene. Vurgu rengi yalnızca plak etiketinde;
     çubuklar tek bir nötr/ikincil renk ailesinde (yazı ve etiketle karışmasın).
     Yerleşim kuralı: plak ve çubuklar sayfa başlığının arkasına girmez; etiket çubukların üstünde kalır.
     Konumlar w/h'ye oranla verilir:
       rec:  { x, y, r }                    plak merkezi ve yarıçapı (r: h'nin oranı)
       bars: { x0, x1, base, maxH, n, seg } çubuk alanı, taban çizgisi, en yüksek boy,
                                            çubuk ve segment sayısı (false → çubuk yok)
       arm:  true → pikap kolu   spin: false → etiket dönmez   labelSeed: etiket rengi seed'e göre
       align: preserveAspectRatio hizası (varsayılan 'xMidYMid')
     Tek hareket, etiketin yavaş dönüşüdür (SMIL); "hareketi azalt" açıksa o da durur.
     ========================================================= */
  const P = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const pts = (arr) => arr.map((p) => f(p[0]) + ',' + f(p[1])).join(' ');
  const still = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // o: { art(x, y, size) → etikete kapak görseli, single → 45'lik (büyük delik + adaptör),
  //      holeFill → delikten görünen zemin, rim → dış kenar çizgisinin belirginliği }
  function record(defs, k, cx, cy, r, sc, label, spin, rot, o) {
    o = o || {};
    let s = '';
    const lr = r * (o.single ? 0.4 : 0.34);   // etiket yarıçapı
    // gövde: merkeze doğru hafifçe açılan ton
    defs.push(
      `<radialGradient id="${k}vb" cx="50%" cy="50%" r="50%">` +
        `<stop offset=".35" stop-color="${mix(sc.vinyl, '#ffffff', 0.08)}"/><stop offset="1" stop-color="${sc.vinyl}"/>` +
      `</radialGradient>`
    );
    s += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="url(#${k}vb)"/>`;
    // oluklar
    const step = Math.max(2.4, r / 110);
    let g = '';
    for (let rr = lr * 1.1, i = 0; rr < r * 0.965; rr += step, i++)
      g += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(rr)}" stroke-opacity="${i % 3 === 0 ? 0.08 : 0.035}"/>`;
    s += `<g fill="none" stroke="${sc.groove}" stroke-width="${f(Math.max(0.6, step * 0.32))}">${g}</g>`;
    // şarkı araları: oluksuz koyu halkalar
    (o.single ? [0.62, 0.8] : [0.5, 0.63, 0.76, 0.87]).forEach((t) => {
      s += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * t)}" fill="none" stroke="${sc.vinyl}" stroke-width="${f(step * 1.8)}"/>`;
    });
    // ışık yansıması: karşılıklı iki dilim (plak dönse de yansıma yerinde kalır)
    const a0 = -0.95, th = 0.24;
    [a0, a0 + Math.PI].forEach((a, i) => {
      const p1 = P(cx, cy, r, a - th), p2 = P(cx, cy, r, a + th);
      const g1 = P(cx, cy, r * 0.7, a - th), g2 = P(cx, cy, r * 0.7, a + th);
      defs.push(
        `<linearGradient id="${k}sh${i}" gradientUnits="userSpaceOnUse" x1="${f(g1[0])}" y1="${f(g1[1])}" x2="${f(g2[0])}" y2="${f(g2[1])}">` +
          `<stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity="${sc.sheen}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>` +
        `</linearGradient>`
      );
      s += `<path d="M${f(cx)} ${f(cy)} L${f(p1[0])} ${f(p1[1])} A${f(r)} ${f(r)} 0 0 1 ${f(p2[0])} ${f(p2[1])} Z" fill="url(#${k}sh${i})"/>`;
    });
    s += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r - 0.6)}" fill="none" stroke="${sc.groove}" stroke-opacity="${o.rim || 0.14}" stroke-width="1.2"/>`;
    // etiket: baskı çizgileri dönüşü görünür kılar
    const bar = (y, w, h, o) => `<rect x="${f(cx - lr * w)}" y="${f(cy + lr * y)}" width="${f(lr * w * 2)}" height="${f(lr * h)}" rx="${f(lr * h / 2)}" fill="${sc.label2}" opacity="${o}"/>`;
    let lab = o.art
      ? (defs.push(`<clipPath id="${k}lc"><circle cx="${f(cx)}" cy="${f(cy)}" r="${f(lr)}"/></clipPath>`),
        `<g clip-path="url(#${k}lc)">${o.art(cx - lr, cy - lr, lr * 2)}</g>` +
        // etiket kenarı: kapak görseli koyuysa plaktan ayrışsın
        `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(lr)}" fill="none" stroke="${sc.groove}" stroke-opacity=".3" stroke-width="${f(lr * 0.035)}"/>`)
      : `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(lr)}" fill="${label}"/>` +
      `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(lr * 0.86)}" fill="none" stroke="${sc.label2}" stroke-opacity=".3" stroke-width="${f(lr * 0.018)}"/>` +
      bar(-0.56, 0.4, 0.09, 0.55) + bar(-0.4, 0.26, 0.055, 0.35) + bar(0.34, 0.32, 0.055, 0.35) + bar(0.46, 0.18, 0.055, 0.3);
    if (spin) lab += `<animateTransform attributeName="transform" type="rotate" from="${f(rot)} ${f(cx)} ${f(cy)}" to="${f(rot + 360)} ${f(cx)} ${f(cy)}" dur="14s" repeatCount="indefinite"/>`;
    s += `<g transform="rotate(${f(rot)} ${f(cx)} ${f(cy)})">${lab}</g>`;
    const hole = o.holeFill || 'var(--bg)';
    if (o.single) {
      // 45'lik: büyük orta delik + üç kollu adaptör
      const hr = r * 0.215;
      let ad = `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(hr * 0.38)}"/>`;
      for (let i = 0; i < 3; i++)
        ad += `<rect x="${f(cx - hr * 0.13)}" y="${f(cy - hr * 1.02)}" width="${f(hr * 0.26)}" height="${f(hr * 0.7)}" rx="${f(hr * 0.06)}" transform="rotate(${i * 120 + 18} ${f(cx)} ${f(cy)})"/>`;
      s += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(hr)}" style="fill:${hole}"/>` +
        `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(hr)}" fill="none" stroke="${sc.groove}" stroke-opacity=".25" stroke-width="1"/>` +
        `<g fill="${sc.adapter || sc.arm}">${ad}</g><circle cx="${f(cx)}" cy="${f(cy)}" r="${f(hr * 0.12)}" style="fill:${hole}"/>`;
    } else {
      // mil deliği ve mil
      s += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(lr * 0.075)}" style="fill:${hole}"/><circle cx="${f(cx)}" cy="${f(cy)}" r="${f(lr * 0.045)}" fill="${sc.arm}"/>`;
    }
    return s;
  }

  function tonearm(cx, cy, r, sc) {
    const px = cx + r * 0.95, py = cy - r * 0.86;     // pivot (plağın sağ üstünde, sahne içinde kalır)
    const sx = cx + r * 0.5, sy = cy + r * 0.16;      // iğnenin plağa değdiği nokta
    const ang = Math.atan2(sy - py, sx - px);
    const deg = (ang * 180) / Math.PI;
    const cw = [px - Math.cos(ang) * r * 0.24, py - Math.sin(ang) * r * 0.24];
    const end = [sx - Math.cos(ang) * r * 0.08, sy - Math.sin(ang) * r * 0.08];
    const w = Math.max(3, r * 0.026);
    const line = (dx, dy, stroke, width, op) =>
      `<line x1="${f(cw[0] + dx)}" y1="${f(cw[1] + dy)}" x2="${f(end[0] + dx)}" y2="${f(end[1] + dy)}" stroke="${stroke}" stroke-width="${f(width)}" stroke-linecap="round"${op ? ` stroke-opacity="${op}"` : ''}/>`;
    const dark = mix(sc.arm, '#000000', 0.55);
    let s = '';
    s += line(r * 0.03, r * 0.05, '#000000', w * 1.6, 0.28); // gölge
    s += `<circle cx="${f(px)}" cy="${f(py)}" r="${f(r * 0.14)}" fill="${dark}"/>`;
    s += `<circle cx="${f(px)}" cy="${f(py)}" r="${f(r * 0.14)}" fill="none" stroke="${sc.arm}" stroke-opacity=".35" stroke-width="${f(r * 0.008)}"/>`;
    s += line(0, 0, dark, w + 3) + line(0, 0, sc.arm, w) + line(-w * 0.18, -w * 0.18, '#ffffff', w * 0.28, 0.45);
    s += `<rect x="${f(-r * 0.075)}" y="${f(-r * 0.06)}" width="${f(r * 0.15)}" height="${f(r * 0.12)}" rx="${f(r * 0.02)}" fill="${dark}" stroke="${sc.arm}" stroke-opacity=".4" transform="translate(${f(cw[0])} ${f(cw[1])}) rotate(${f(deg)})"/>`;
    s += `<circle cx="${f(px)}" cy="${f(py)}" r="${f(r * 0.055)}" fill="${sc.arm}"/>`;
    // kafa (headshell) + kartuş — kartuş nötr; vurgu rengi yalnızca plak etiketinde
    s += `<g transform="translate(${f(sx)} ${f(sy)}) rotate(${f(deg + 24)})">` +
      `<rect x="${f(-r * 0.13)}" y="${f(-r * 0.042)}" width="${f(r * 0.17)}" height="${f(r * 0.084)}" rx="${f(r * 0.012)}" fill="${sc.arm}" stroke="${dark}" stroke-width="1.5"/>` +
      `<rect x="${f(-r * 0.02)}" y="${f(-r * 0.03)}" width="${f(r * 0.05)}" height="${f(r * 0.06)}" rx="${f(r * 0.008)}" fill="${dark}"/>` +
    `</g>`;
    return s;
  }

  /* Durağan EQ: alçak, segmentli 3B çubuklar. Tek renk ailesi (scene.bars: alt → üst);
     vurgu rengi kullanılmaz ki yazıyla ve plak etiketiyle karışmasın. */
  function eqBars(defs, k, o, sc, R) {
    const { x0, x1, base, maxH, n, seg } = o;
    const slot = (x1 - x0) / n;
    const bw = slot * 0.62, dx = bw * 0.36, dy = dx * 0.58;
    const gap = dy + Math.max(2, dy * 0.4);            // segmentler ayrı LED blokları gibi dursun
    const sh = (maxH - (seg - 1) * gap) / seg;
    const capH = Math.max(3, sh * 0.3);
    const segTop = (j) => base - (j + 1) * sh - j * gap;
    const box = (x, y, h, c) =>
      `<rect x="${f(x)}" y="${f(y)}" width="${f(bw)}" height="${f(h)}" fill="${c}"/>` +
      `<polygon points="${pts([[x, y], [x + dx, y - dy], [x + bw + dx, y - dy], [x + bw, y]])}" fill="${mix(c, '#ffffff', 0.28)}"/>` +
      `<polygon points="${pts([[x + bw, y], [x + bw + dx, y - dy], [x + bw + dx, y + h - dy], [x + bw, y + h]])}" fill="${mix(c, '#000000', 0.32)}"/>`;
    const colorAt = (j) => sc.bars[Math.min(2, Math.floor((j / seg) * 3))];
    defs.push(
      `<linearGradient id="${k}fl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".22"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>`
    );
    let s = `<rect x="${f(x0)}" y="${f(base)}" width="${f(x1 - x0)}" height="${f(sh * 0.9)}" fill="url(#${k}fl)"/>`;
    const ph = R() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const x = x0 + i * slot + (slot - bw - dx) / 2;
      const t = i / Math.max(1, n - 1);
      // spektrum eğrisi: bas tarafı yüksek, tize doğru iner; araya birkaç tepe
      const v = 0.5 + 0.38 * Math.cos(t * Math.PI * 0.95) + 0.14 * Math.sin(i * 1.7 + ph) + (R() - 0.5) * 0.16;
      const L = Math.max(1, Math.min(seg, Math.round(seg * v)));
      for (let j = 0; j < L; j++) s += box(x, segTop(j), sh, colorAt(j));
      // tepe göstergesi: bazı çubuklarda bir-iki segment yukarıda asılı kalır
      const hold = R() < 0.55 ? 1 : 2;
      if (L + hold <= seg && R() < 0.75) s += box(x, segTop(L + hold - 1) + sh - capH, capH, sc.bars[2]);
    }
    return s;
  }

  /* Yayın sayfası: kılıfın (kapak) arkasından çıkan plak. Etikette yayının kendi kapağı;
     single'lar 45'lik olarak çizilir. Kare SVG döner; konum/animasyon CSS'te (.sleeve). */
  TA.discArt = function (rel, o) {
    o = o || {};
    const sc = TA.palette.scene;
    const k = 'dk' + ++uid + '_';
    const defs = [];
    // Üretilen kapak altta; cover_url yüklenirse üstünü örter, yüklenemezse <image> kaldırılır
    // (kaldırılmazsa tarayıcı kırık görsel simgesi çizer)
    const art = (x, y, s) =>
      TA.coverArt(rel.release_id, rel.title).replace('<svg ', `<svg x="${f(x)}" y="${f(y)}" width="${f(s)}" height="${f(s)}" `) +
      (rel.cover_url
        ? `<image href="${TA.u.esc(rel.cover_url)}" x="${f(x)}" y="${f(y)}" width="${f(s)}" height="${f(s)}" preserveAspectRatio="xMidYMid slice" onerror="this.remove()"/>`
        : '');
    const body = record(defs, k, 100, 100, 99, sc, sc.label, false, 0, {
      art, single: rel.release_type === 'SINGLE', holeFill: o.holeFill || 'var(--deep)', rim: 0.28,
    });
    return `<svg viewBox="0 0 200 200" aria-hidden="true" focusable="false"><defs>${defs.join('')}</defs>${body}</svg>`;
  };

  TA.musicScene = function (seed, w, h, o) {
    o = o || {};
    const sc = TA.palette.scene;
    const R = TA.u.rng(seed);
    const k = 'ms' + ++uid + '_';
    const defs = [];
    // Çubuklu sahnede etiket hep vurgu rengi; yalnız plak olan küçük kartlarda renk seed'e göre değişir
    const labels = [sc.label, sc.bars[2], sc.bars[1]];
    const label = o.labelSeed && !o.bars ? labels[Math.floor(R() * labels.length)] : sc.label;
    const rec = o.rec || { x: 0.5, y: 0.5, r: 0.45 };
    const cx = rec.x * w, cy = rec.y * h, r = rec.r * h;
    let body = `<g class="ms-rec">${record(defs, k, cx, cy, r, sc, label, !still() && o.spin !== false, R() * 360)}</g>`;
    if (o.arm) body += `<g class="ms-arm">${tonearm(cx, cy, r, sc)}</g>`;
    if (o.bars) {
      const b = o.bars;
      body += `<g class="ms-bars">${eqBars(defs, k, { x0: b.x0 * w, x1: b.x1 * w, base: b.base * h, maxH: b.maxH * h, n: b.n, seg: b.seg }, sc, R)}</g>`;
    }
    // align: sahnenin hangi kenara yaslanacağı (ör. 'xMaxYMid' → sağa; kırpma soldan, yazı tarafından olur)
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="${o.align || 'xMidYMid'} slice" aria-hidden="true" focusable="false"><defs>${defs.join('')}</defs>${body}</svg>`;
  };
})(window.TA);
