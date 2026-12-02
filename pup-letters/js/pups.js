// Original cartoon pup portraits (SVG), plus optional parent-supplied pictures stored on this laptop only.
const Pups = (() => {
  const LOOK = {
    chase:    { fur: '#a0673a', muzzle: '#f1d3a8', ear: '#6b3f1f', pointy: true,  hat: 'police',   col: '#1e4fa3', dark: '#0f2f6b' },
    marshall: { fur: '#ffffff', muzzle: '#ffffff', ear: '#2b2b2b', pointy: false, hat: 'fire',     col: '#d32f2f', dark: '#8e1b1b', spots: true },
    skye:     { fur: '#e8c79a', muzzle: '#fff1dc', ear: '#c9a06b', pointy: false, hat: 'aviator',  col: '#ec5f9a', dark: '#b03a6e' },
    rubble:   { fur: '#d9a25f', muzzle: '#f6e0bf', ear: '#b07a3c', pointy: false, hat: 'hardhat',  col: '#ffc107', dark: '#c79100', short: true },
    rocky:    { fur: '#9aa3ab', muzzle: '#e3e6ea', ear: '#78828b', pointy: false, hat: 'cap',      col: '#2e9e4b', dark: '#1c6b31' },
    zuma:     { fur: '#7a4a2a', muzzle: '#c48b5c', ear: '#5b341b', pointy: false, hat: 'helmet',   col: '#ff8a00', dark: '#b85f00' },
    everest:  { fur: '#7c8790', muzzle: '#ffffff', ear: '#5d6770', pointy: true,  hat: 'beanie',   col: '#1fa79a', dark: '#12756c', mask: true },
  };
  const PICS_KEY = 'pupLetters.pics';
  let pics = {};
  try { pics = JSON.parse(localStorage.getItem(PICS_KEY) || '{}') || {}; } catch (e) {}

  function ears(c) {
    if (c.pointy) return `<path d="M24 44 L20 10 L44 30Z" fill="${c.ear}"/><path d="M76 44 L80 10 L56 30Z" fill="${c.ear}"/>
      <path d="M27 36 L25 19 L37 30Z" fill="#f4b6b6"/><path d="M73 36 L75 19 L63 30Z" fill="#f4b6b6"/>`;
    const ry = c.short ? 14 : 20;
    return `<ellipse cx="22" cy="54" rx="10" ry="${ry}" fill="${c.ear}" transform="rotate(22 22 54)"/><ellipse cx="78" cy="54" rx="10" ry="${ry}" fill="${c.ear}" transform="rotate(-22 78 54)"/>`;
  }
  function hat(c) {
    const { col, dark } = c;
    switch (c.hat) {
      case 'police': return `<path d="M25 35 Q50 2 75 35Z" fill="${col}"/><rect x="23" y="31" width="54" height="8" rx="4" fill="#111"/><circle cx="50" cy="22" r="5.5" fill="#ffd54f" stroke="#c79a00"/>`;
      case 'fire': return `<path d="M27 36 Q50 0 73 36Z" fill="${col}"/><ellipse cx="50" cy="36" rx="31" ry="5" fill="${dark}"/><path d="M50 12 l6 7 -6 7 -6 -7z" fill="#ffd54f" stroke="#c79a00"/>`;
      case 'aviator': return `<path d="M23 42 Q50 4 77 42Z" fill="${col}"/><path d="M28 31 H72" stroke="#555" stroke-width="3"/>
        <circle cx="41" cy="30" r="7" fill="#bfe9ff" stroke="#666" stroke-width="2.5"/><circle cx="59" cy="30" r="7" fill="#bfe9ff" stroke="#666" stroke-width="2.5"/>
        <circle cx="39" cy="28" r="2" fill="#fff"/><circle cx="57" cy="28" r="2" fill="#fff"/>`;
      case 'hardhat': return `<path d="M28 36 Q50 2 72 36Z" fill="${col}"/><rect x="20" y="33" width="60" height="7" rx="3.5" fill="${dark}"/><path d="M50 9 V34" stroke="${dark}" stroke-width="4"/>`;
      case 'cap': return `<path d="M28 37 Q50 6 72 37Z" fill="${col}"/><path d="M48 34 Q72 28 86 38 Q68 42 48 39Z" fill="${dark}"/><circle cx="50" cy="13" r="3" fill="${dark}"/>`;
      case 'helmet': return `<path d="M26 38 Q50 0 74 38Z" fill="${col}"/><ellipse cx="50" cy="37" rx="27" ry="4" fill="${dark}"/><path d="M30 26 Q50 14 70 26" stroke="#fff" stroke-width="3" fill="none"/>`;
      case 'beanie': return `<path d="M26 38 Q50 4 74 38Z" fill="${col}"/><rect x="24" y="32" width="52" height="9" rx="4.5" fill="${dark}"/><circle cx="50" cy="9" r="6" fill="#fff"/>`;
    }
    return '';
  }
  function svg(key) {
    const c = LOOK[key]; if (!c) return '';
    return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-label="${key}">
      ${ears(c)}
      <ellipse cx="50" cy="57" rx="29" ry="26" fill="${c.fur}" stroke="${c.fur === '#ffffff' ? '#ddd' : 'none'}"/>
      ${c.mask ? `<path d="M24 60 Q50 46 76 60 Q74 84 50 84 Q26 84 24 60Z" fill="#fff"/>` : ''}
      ${c.spots ? `<circle cx="30" cy="62" r="3.5" fill="#222"/><circle cx="70" cy="48" r="3" fill="#222"/><circle cx="66" cy="70" r="2.5" fill="#222"/><circle cx="33" cy="46" r="2.2" fill="#222"/>` : ''}
      <ellipse cx="50" cy="68" rx="15" ry="11" fill="${c.muzzle}"/>
      <ellipse cx="39.5" cy="53" rx="4.6" ry="5.6" fill="#2b1a10"/><circle cx="41" cy="51" r="1.7" fill="#fff"/>
      <ellipse cx="60.5" cy="53" rx="4.6" ry="5.6" fill="#2b1a10"/><circle cx="62" cy="51" r="1.7" fill="#fff"/>
      <circle cx="32" cy="64" r="3.5" fill="#ff9aa8" opacity=".55"/><circle cx="68" cy="64" r="3.5" fill="#ff9aa8" opacity=".55"/>
      <ellipse cx="50" cy="62" rx="5.5" ry="3.8" fill="#222"/><ellipse cx="48.5" cy="61" rx="1.6" ry="1" fill="#777"/>
      <path d="M43.5 68 Q50 74 56.5 68" stroke="#3b2516" stroke-width="1.8" fill="none" stroke-linecap="round"/>
      <path d="M47.5 70.5 Q50 77 52.5 70.5Z" fill="#ff7b8a"/>
      <rect x="31" y="80" width="38" height="7" rx="3.5" fill="${c.col}"/>
      <circle cx="50" cy="89" r="6" fill="#ffd54f" stroke="#c79a00"/>
      <g fill="#c79a00"><circle cx="50" cy="90.5" r="2"/><circle cx="47.3" cy="87.4" r=".9"/><circle cx="50" cy="86.4" r=".9"/><circle cx="52.7" cy="87.4" r=".9"/></g>
      ${hat(c)}
    </svg>`;
  }
  // 3D pups: a background-free cut-out stacked in depth, so it turns like a thick toy figure.
  const P3D_KEY = 'pupLetters.pics3d';
  let p3d = {};
  try { p3d = JSON.parse(localStorage.getItem(P3D_KEY) || '{}') || {}; } catch (e) {}
  function set3d(key, url) {
    if (url) p3d[key] = url; else delete p3d[key];
    if (typeof Pup3D !== 'undefined') Pup3D.forget(key);
    try { localStorage.setItem(P3D_KEY, JSON.stringify(p3d)); return true; }
    catch (e) { delete p3d[key]; alert('Not enough room to save this 3D pup. Try a smaller picture.'); return false; }
  }
  function stack(src) {
    const N = 10; let h = '';
    for (let i = N - 1; i >= 0; i--) h += `<img class="l" src="${src}" alt="" style="transform:translateZ(${(-i * 1.6).toFixed(1)}px)${i ? `;filter:brightness(${(0.42 + 0.03 * (N - i)).toFixed(2)})` : ''}">`;
    return `<span class="p3d"><i class="p3d-shadow"></i><span class="p3d-rot">${h}</span></span>`;
  }
  const img = (key) => p3d[key] ? (typeof Pup3D !== 'undefined' && Pup3D.available() ? Pup3D.html(key) : stack(p3d[key])) : pics[key] ? `<img src="${pics[key]}" alt="${key}">` : svg(key);

  // Editor: removes the background (auto + click-to-remove), then crops and saves a transparent cut-out.
  function editor3d(src) {
    return new Promise(resolve => {
      const S = 256, m = document.createElement('div'); m.className = 'modal';
      m.innerHTML = `<div class="card ed3d"><h2>🧊 Make a 3D pup</h2>
        <p class="small">The background is removed automatically. If some is left, click it to remove it. If too much was removed, switch to "Click brings back" and click that part. When only the pup is left, press Save.</p>
        <canvas width="${S}" height="${S}"></canvas>
        <p><button class="btn" data-a="reset">↺ Start over</button> <button class="btn" data-a="auto">✨ Auto remove</button> <button class="btn" data-a="mode">🧽 Click removes</button> <button class="btn" data-a="undo">↶ Undo</button>
           <button class="btn go" data-a="save">Save 3D pup</button> <button class="btn" data-a="x">Cancel</button></p></div>`;
      document.body.appendChild(m);
      const cv = m.querySelector('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
      const im = new Image();
      let orig = null, mode = 'remove';
      const reset = () => { g.clearRect(0, 0, S, S); g.drawImage(im, 0, 0, S, S); orig = g.getImageData(0, 0, S, S); };
      const history = [];
      const snap = () => { history.push(g.getImageData(0, 0, S, S)); if (history.length > 30) history.shift(); };
      const undo = () => { if (history.length) g.putImageData(history.pop(), 0, 0); };
      // Restore transparent pockets that are completely surrounded by the pup (e.g. a white chest or eye shine).
      function fillHoles() {
        const d = g.getImageData(0, 0, S, S), p = d.data, out = new Uint8Array(S * S), st = [];
        for (let k = 0; k < S; k++) for (const i of [k, (S - 1) * S + k, k * S, k * S + S - 1]) if (!p[i * 4 + 3] && !out[i]) { out[i] = 1; st.push(i); }
        while (st.length) { const i = st.pop(), x = i % S;
          for (const j of [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, i - S, i + S]) if (j >= 0 && j < S * S && !out[j] && p[j * 4 + 3] < 200) { out[j] = 1; st.push(j); } }
        for (let i = 0; i < S * S; i++) if (!out[i] && p[i * 4 + 3] < 255) p[i * 4 + 3] = orig.data[i * 4 + 3];
        g.putImageData(d, 0, 0);
      }
      // "Bring back" mode: restore the clicked area from the original picture.
      function restore(seed) {
        const d = g.getImageData(0, 0, S, S), p = d.data, o = orig.data, seen = new Uint8Array(S * S), st = [seed]; seen[seed] = 1;
        const df = (i, j) => Math.abs(o[i * 4] - o[j * 4]) + Math.abs(o[i * 4 + 1] - o[j * 4 + 1]) + Math.abs(o[i * 4 + 2] - o[j * 4 + 2]);
        while (st.length) { const i = st.pop(), x = i % S;
          for (const j of [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, i - S, i + S]) if (j >= 0 && j < S * S && !seen[j] && df(i, j) < 24) { seen[j] = 1; st.push(j); } }
        for (let i = 0; i < S * S; i++) if (seen[i]) { p[i * 4 + 3] = o[i * 4 + 3]; }
        g.putImageData(d, 0, 0);
      }
      const diff = (p, i, j) => Math.abs(p[i * 4] - p[j * 4]) + Math.abs(p[i * 4 + 1] - p[j * 4 + 1]) + Math.abs(p[i * 4 + 2] - p[j * 4 + 2]);
      function fill(seeds, tol, bg, bgTol) {
        const d = g.getImageData(0, 0, S, S), p = d.data, seen = new Uint8Array(S * S), st = [];
        seeds.forEach(i => { if (!seen[i]) { seen[i] = 1; st.push(i); } });
        while (st.length) {
          const i = st.pop(), x = i % S, y = (i / S) | 0;
          for (const j of [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, y > 0 ? i - S : -1, y < S - 1 ? i + S : -1]) {
            if (j < 0 || seen[j]) continue;
            const clear = p[j * 4 + 3] === 0;
            if (!clear) {
              if (diff(p, i, j) > tol) continue;
              if (bg && Math.abs(p[j * 4] - bg[0]) + Math.abs(p[j * 4 + 1] - bg[1]) + Math.abs(p[j * 4 + 2] - bg[2]) > bgTol) continue;
            }
            seen[j] = 1; st.push(j);
          }
        }
        for (let i = 0; i < S * S; i++) if (seen[i]) p[i * 4 + 3] = 0;
        for (let i = 0; i < S * S; i++) { // soften the edge
          if (p[i * 4 + 3] !== 255) continue;
          const x = i % S, y = (i / S) | 0;
          if ((x > 0 && !p[(i - 1) * 4 + 3]) || (x < S - 1 && !p[(i + 1) * 4 + 3]) || (y > 0 && !p[(i - S) * 4 + 3]) || (y < S - 1 && !p[(i + S) * 4 + 3])) p[i * 4 + 3] = 160;
        }
        g.putImageData(d, 0, 0);
      }
      // Keep only the biggest connected shape (the pup); drop leftover lines and specks.
      function keepLargest(p) {
        const lab = new Int32Array(S * S); let best = 0, bestSize = 0, id = 0;
        for (let s0 = 0; s0 < S * S; s0++) {
          if (lab[s0] || p[s0 * 4 + 3] < 20) continue;
          id++; let size = 0; const st = [s0]; lab[s0] = id;
          while (st.length) {
            const i = st.pop(), x = i % S; size++;
            for (const j of [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, i - S, i + S]) {
              if (j < 0 || j >= S * S || lab[j] || p[j * 4 + 3] < 20) continue;
              lab[j] = id; st.push(j);
            }
          }
          if (size > bestSize) { bestSize = size; best = id; }
        }
        for (let i = 0; i < S * S; i++) if (lab[i] && lab[i] !== best) p[i * 4 + 3] = 0;
      }
      function auto() {
        const p = g.getImageData(0, 0, S, S).data, seeds = [], sum = [0, 0, 0];
        for (let k = 0; k < S; k++) seeds.push(k, (S - 1) * S + k, k * S, k * S + S - 1);
        seeds.forEach(i => { sum[0] += p[i * 4]; sum[1] += p[i * 4 + 1]; sum[2] += p[i * 4 + 2]; });
        fill(seeds, 20, sum.map(v => v / seeds.length), 110);
        { const d = g.getImageData(0, 0, S, S); keepLargest(d.data); g.putImageData(d, 0, 0); }
        fillHoles();
      }
      function save() {
        const p = g.getImageData(0, 0, S, S).data; let x0 = S, y0 = S, x1 = -1, y1 = -1;
        for (let i = 0; i < S * S; i++) if (p[i * 4 + 3] > 20) { const x = i % S, y = (i / S) | 0; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
        if (x1 < 0) return alert('The whole picture was removed. Press Start over.');
        const w = x1 - x0 + 1, h = y1 - y0 + 1, k = (S * 0.92) / Math.max(w, h), out = document.createElement('canvas');
        out.width = out.height = S;
        out.getContext('2d').drawImage(cv, x0, y0, w, h, (S - w * k) / 2, S - h * k - S * 0.04, w * k, h * k);
        done(out.toDataURL('image/webp', 0.92));
      }
      const done = v => { m.remove(); resolve(v); };
      cv.onclick = e => { const r = cv.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * S), y = Math.floor((e.clientY - r.top) / r.height * S);
        snap();
        if (mode === 'restore') restore(y * S + x);
        else { // only spread through colors close to the one clicked, so it can't run into the pup's fur
          // use the typical color around the click (not one blended edge pixel), and start from every nearby pixel of that color
          const R = 3, w = g.getImageData(0, 0, S, S).data, chans = [[], [], []], near = [];
          for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= S || yy >= S) continue;
            const i = yy * S + xx; if (!w[i * 4 + 3]) continue; near.push(i); for (let c = 0; c < 3; c++) chans[c].push(w[i * 4 + c]); }
          if (!near.length) return;
          const med = chans.map(v => v.sort((m, n) => m - n)[v.length >> 1]);
          const close = i => Math.abs(w[i * 4] - med[0]) + Math.abs(w[i * 4 + 1] - med[1]) + Math.abs(w[i * 4 + 2] - med[2]) < 60;
          fill(near.filter(close), 45, med, 75); } };
      const mb = m.querySelector('[data-a="mode"]');
      const setMode = v => { mode = v; mb.textContent = v === 'remove' ? '🧽 Click removes' : '🖌️ Click brings back'; mb.classList.toggle('go', v === 'restore'); };
      m.querySelectorAll('[data-a]').forEach(b => b.onclick = () => ({ reset: () => { snap(); reset(); }, auto: () => { snap(); auto(); }, undo, save, mode: () => setMode(mode === 'remove' ? 'restore' : 'remove'), x: () => done(null) })[b.dataset.a]());
      im.onload = () => { reset(); auto(); };
      im.onerror = () => done(null);
      im.src = src;
    });
  }

  function setPic(key, dataUrl) {
    if (dataUrl) pics[key] = dataUrl; else delete pics[key];
    if (p3d[key]) set3d(key, null); // a new picture replaces the old 3D pup
    try { localStorage.setItem(PICS_KEY, JSON.stringify(pics)); return true; }
    catch (e) { delete pics[key]; alert('That picture is too big to save. Try a smaller one.'); return false; }
  }
  // Center-crop and shrink an uploaded image to a 256px square.
  function fromFile(file) {
    return new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => {
        const s = 256, cv = document.createElement('canvas'), m = Math.min(im.width, im.height);
        cv.width = cv.height = s;
        cv.getContext('2d').drawImage(im, (im.width - m) / 2, (im.height - m) / 2, m, m, 0, 0, s, s);
        URL.revokeObjectURL(im.src);
        resolve(cv.toDataURL('image/webp', 0.9));
      };
      im.onerror = reject;
      im.src = URL.createObjectURL(file);
    });
  }
  // Sticker images cut from a parent-supplied sticker sheet (stored on this laptop only).
  const ST_KEY = 'pupLetters.stickerpics';
  let stk = [];
  try { stk = JSON.parse(localStorage.getItem(ST_KEY) || '[]') || []; } catch (e) {}
  function saveStickers(list) {
    try { localStorage.setItem(ST_KEY, JSON.stringify(list)); stk = list; return true; }
    catch (e) { alert('Not enough room to save all of these stickers. Try a smaller sheet.'); return false; }
  }
  const stickerIds = () => stk.map((_, i) => 'img:' + i);
  const stickerHTML = id => String(id).startsWith('img:') ? (stk[+id.slice(4)] ? `<img src="${stk[+id.slice(4)]}" alt="sticker">` : '⭐') : id;
  // Cut a sheet image into rows x cols squares (with a small inset to drop the borders).
  function sliceSheet(file, rows, cols, size = 200) {
    return new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => {
        const out = [], cw = im.width / cols, ch = im.height / rows, ins = 0.05;
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const sx = c * cw + cw * ins, sy = r * ch + ch * ins, sw = cw * (1 - 2 * ins), sh = ch * (1 - 2 * ins), m = Math.min(sw, sh);
          const cv = document.createElement('canvas'); cv.width = cv.height = size;
          const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, size, size);
          g.drawImage(im, sx + (sw - m) / 2, sy + (sh - m) / 2, m, m, 0, 0, size, size);
          out.push(cv.toDataURL('image/webp', 0.88));
        }
        URL.revokeObjectURL(im.src); resolve(out);
      };
      im.onerror = reject; im.src = URL.createObjectURL(file);
    });
  }
  const shield = `<svg viewBox="0 0 100 110" xmlns="http://www.w3.org/2000/svg"><path d="M50 4 L92 18 Q92 76 50 106 Q8 76 8 18Z" fill="#1e4fa3" stroke="#ffd54f" stroke-width="6"/>
    <g fill="#ffd54f"><ellipse cx="50" cy="66" rx="16" ry="13"/><circle cx="30" cy="46" r="7"/><circle cx="43" cy="36" r="7"/><circle cx="57" cy="36" r="7"/><circle cx="70" cy="46" r="7"/></g></svg>`;
  return { src3d: k => p3d[k], svg, img, setPic, set3d, editor3d, picSrc: k => pics[k], is3d: k => !!p3d[k], sliceSheet, stickerIds, stickerHTML, saveStickers, stickers: () => stk.slice(), fromFile, has: k => !!pics[k], shield, keys: Object.keys(LOOK) };
})();
