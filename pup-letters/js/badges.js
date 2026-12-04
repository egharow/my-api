// Custom badges for the 3D pup's outfits: made from pictures the parent loads (e.g. their own drawings).
// Everything stays in this browser (localStorage).
const Badges = (() => {
  const LIST = 'pupLetters.badges', MAP = 'pupLetters.badgeMap';
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { alert('Not enough space to save that. Delete a badge and try again.'); return false; } };

  const list = () => read(LIST, []);                       // [{id, url}]
  const map = () => read(MAP, {});                          // {fire: {hat: id, side: id}, ...}
  function add(url) { const l = list(); const id = 'b' + Date.now().toString(36); l.push({ id, url }); return write(LIST, l) ? id : null; }
  function remove(id) {
    write(LIST, list().filter((b) => b.id !== id));
    const m = map(); for (const o in m) for (const s in m[o]) if (m[o][s] === id) delete m[o][s];
    write(MAP, m);
  }
  function assign(outfit, spot, id) { const m = map(); m[outfit] = m[outfit] || {}; if (id) m[outfit][spot] = id; else delete m[outfit][spot]; write(MAP, m); }
  function url(id) { const b = list().find((x) => x.id === id); return b ? b.url : null; }
  function load(src) { return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; }); }

  // Put every assigned badge on a RealPup instance.
  async function applyTo(pup) {
    const m = map();
    for (const o of ['fire', 'build', 'police']) for (const s of ['hat', 'side']) {
      const u = m[o] && m[o][s] ? url(m[o][s]) : null;
      try { pup.setBadge(o, s, u ? await load(u) : null); } catch (e) { pup.setBadge(o, s, null); }
    }
  }

  // ---------- editor: drag a box around the badge, optionally remove the paper background, pick a shape ----------
  function editor(file) {
    return new Promise((resolve) => {
      const fr = new FileReader();
      fr.onerror = () => { alert('That file is not a picture we can use.'); resolve(null); };
      fr.onload = async () => {
        let img;
        try { img = await load(fr.result); } catch (e) { alert('That file is not a picture we can use.'); return resolve(null); }
        const W = 520, H = 380, k = Math.min(W / img.width, H / img.height, 1);
        const cw = Math.round(img.width * k), ch = Math.round(img.height * k);
        const m = document.createElement('div'); m.className = 'modal';
        m.innerHTML = `<div class="card badged"><h2>Make a badge</h2>
          <p class="small">Drag a box around the badge in your picture.</p>
          <div class="badgerow"><canvas id="bsrc" width="${cw}" height="${ch}"></canvas>
            <div class="badgeopts"><canvas id="bprev" width="160" height="160"></canvas>
              <label><input type="checkbox" id="bbg" checked> Remove plain background</label>
              <label>How much <input type="range" id="btol" min="5" max="120" value="45"></label>
              <label>Shape <select id="bshape"><option value="as">As drawn</option><option value="circle">Circle</option><option value="round">Rounded square</option></select></label>
            </div></div>
          <p><button class="btn go" id="bok">Save badge</button> <button class="btn" id="bx">Cancel</button></p></div>`;
        document.body.appendChild(m);
        const src = m.querySelector('#bsrc'), sg = src.getContext('2d');
        const prev = m.querySelector('#bprev'), pg = prev.getContext('2d');
        let box = { x: 0, y: 0, w: cw, h: ch }, drag = null;
        const out = document.createElement('canvas'); out.width = out.height = 256;

        function drawSrc() {
          sg.clearRect(0, 0, cw, ch); sg.drawImage(img, 0, 0, cw, ch);
          sg.fillStyle = 'rgba(0,0,0,.45)';
          sg.fillRect(0, 0, cw, box.y); sg.fillRect(0, box.y + box.h, cw, ch - box.y - box.h);
          sg.fillRect(0, box.y, box.x, box.h); sg.fillRect(box.x + box.w, box.y, cw - box.x - box.w, box.h);
          sg.strokeStyle = '#ffd54f'; sg.lineWidth = 3; sg.setLineDash([8, 6]); sg.strokeRect(box.x + 1.5, box.y + 1.5, box.w - 3, box.h - 3); sg.setLineDash([]);
        }
        function render() {
          // crop at full resolution, fit into 256x256
          const sx = box.x / k, sy = box.y / k, sw = Math.max(1, box.w / k), sh = Math.max(1, box.h / k);
          const f = Math.min(256 / sw, 256 / sh), dw = Math.round(sw * f), dh = Math.round(sh * f);
          const c = document.createElement('canvas'); c.width = dw; c.height = dh;
          const g = c.getContext('2d'); g.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
          if (m.querySelector('#bbg').checked) removeBg(g, dw, dh, +m.querySelector('#btol').value);
          const og = out.getContext('2d'); og.clearRect(0, 0, 256, 256); og.save();
          const shape = m.querySelector('#bshape').value;
          if (shape !== 'as') {
            og.beginPath();
            if (shape === 'circle') og.arc(128, 128, 126, 0, Math.PI * 2); else og.roundRect(2, 2, 252, 252, 48);
            og.clip();
            // fill the shape: cover instead of contain
            const cf = Math.max(256 / dw, 256 / dh);
            og.drawImage(c, (256 - dw * cf) / 2, (256 - dh * cf) / 2, dw * cf, dh * cf);
          } else og.drawImage(c, (256 - dw) / 2, (256 - dh) / 2);
          og.restore();
          pg.clearRect(0, 0, 160, 160); pg.drawImage(out, 0, 0, 160, 160);
        }
        const pt = (e) => { const r = src.getBoundingClientRect(); return [Math.max(0, Math.min(cw, (e.clientX - r.left) * cw / r.width)), Math.max(0, Math.min(ch, (e.clientY - r.top) * ch / r.height))]; };
        src.onpointerdown = (e) => { drag = pt(e); src.setPointerCapture(e.pointerId); };
        src.onpointermove = (e) => { if (!drag) return; const [x, y] = pt(e);
          box = { x: Math.min(x, drag[0]), y: Math.min(y, drag[1]), w: Math.abs(x - drag[0]), h: Math.abs(y - drag[1]) }; drawSrc(); };
        src.onpointerup = () => { drag = null; if (box.w < 8 || box.h < 8) box = { x: 0, y: 0, w: cw, h: ch }; drawSrc(); render(); };
        ['#bbg', '#btol', '#bshape'].forEach((s) => m.querySelector(s).oninput = render);
        m.querySelector('#bx').onclick = () => { m.remove(); resolve(null); };
        m.querySelector('#bok').onclick = () => { m.remove(); resolve(out.toDataURL('image/png')); };
        drawSrc(); render();
      };
      fr.readAsDataURL(file);
    });
  }

  // Flood-fill from the edges: pixels close to the edge color (the paper) become transparent.
  function removeBg(g, w, h, tol) {
    const d = g.getImageData(0, 0, w, h), p = d.data;
    let r = 0, gg = 0, b = 0, n = 0;
    const edge = (x, y) => { const i = (y * w + x) * 4; r += p[i]; gg += p[i + 1]; b += p[i + 2]; n++; };
    for (let x = 0; x < w; x++) { edge(x, 0); edge(x, h - 1); }
    for (let y = 0; y < h; y++) { edge(0, y); edge(w - 1, y); }
    r /= n; gg /= n; b /= n;
    const near = (i) => Math.hypot(p[i] - r, p[i + 1] - gg, p[i + 2] - b) < tol;
    const seen = new Uint8Array(w * h), stack = [];
    const push = (x, y) => { const j = y * w + x; if (!seen[j] && near(j * 4)) { seen[j] = 1; stack.push(j); } };
    for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
    for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
    while (stack.length) {
      const j = stack.pop(), x = j % w, y = (j / w) | 0;
      p[j * 4 + 3] = 0;
      if (x > 0) push(x - 1, y); if (x < w - 1) push(x + 1, y); if (y > 0) push(x, y - 1); if (y < h - 1) push(x, y + 1);
    }
    // soften the cut edge a little
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const j = y * w + x; if (seen[j]) continue;
      if (seen[j - 1] || seen[j + 1] || seen[j - w] || seen[j + w]) p[j * 4 + 3] = 150;
    }
    g.putImageData(d, 0, 0);
  }

  return { list, map, add, remove, assign, url, load, applyTo, editor };
})();
