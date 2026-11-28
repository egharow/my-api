// Activities. Each: (el, target, finish) -> cleanup fn. finish(result) where result = 'first' | 'hint'.
const Games = (() => {
  const nm = () => Store.data().profile;
  const sayName = () => (nm() && nm().say) || (nm() && nm().name) || 'friend';
  const cap = (el, text) => { const c = el.querySelector('.cap'); if (c) c.textContent = text; };
  const stage = (el, who, inner) => {
    el.innerHTML = `<div class="stage"><div class="who"><span class="pupface" style="background:${who.color}">${who.emoji}</span><div class="cap"></div></div>${inner}</div>`;
  };
  const PUPS = {
    chase:    { name: 'Chase',    emoji: '🐕‍🦺', color: '#3a7bd5', job: 'Meet a letter' },
    marshall: { name: 'Marshall', emoji: '🚒',   color: '#e53935', job: 'Trace it' },
    skye:     { name: 'Skye',     emoji: '🚁',   color: '#f06292', job: 'Letter pop' },
    zuma:     { name: 'Zuma',     emoji: '🚤',   color: '#fb8c00', job: 'Spell it' },
    everest:  { name: 'Everest',  emoji: '❄️',   color: '#26a69a', job: 'Find the key' },
  };

  // ---- Meet the Letter (Chase) -------------------------------------------------
  function meet(el, L, finish) {
    const [word, emoji] = Letters.WORDS[L];
    stage(el, PUPS.chase, `<div class="meet"><div class="bigletter">${L}<small>${L.toLowerCase()}</small></div>
      <div class="meetword"><span>${emoji}</span><b>${word}</b></div>
      <button class="btn" id="hear">🔊 Hear it</button> <button class="btn go" id="next">Next ▶</button></div>`);
    const hear = () => { cap(el, `${L} is for ${word}`); return Voice.say(`The letter ${L}. ${L} is for ${word}.`); };
    el.querySelector('#hear').onclick = hear;
    el.querySelector('#next').onclick = () => finish('first');
    Voice.say(`This is the letter ${L}.`).then(() => Voice.say(`${L} is for ${word}.`));
    cap(el, `This is the letter ${L}`);
    return () => {};
  }

  // ---- Trace the Letter (Marshall) ---------------------------------------------
  function trace(el, L, finish) {
    stage(el, PUPS.marshall, `<canvas id="tc"></canvas><div class="row"><button class="btn" id="hear">🔊</button></div>`);
    cap(el, `Trace the letter ${L}!`);
    Voice.say(`Let's trace the letter ${L}. Follow the pup!`);
    el.querySelector('#hear').onclick = () => Voice.say(`Trace the letter ${L}.`);
    const cv = el.querySelector('#tc'), ctx = cv.getContext('2d');
    const strokes = Letters.strokes(L).map(s => Letters.resample(s, 2.2));
    const TOL = 12, LOOK = 14;
    let cur = 0, prog = 0, down = false, wander = 0, done = false, raf = 0;
    function fit() {
      const px = Math.min(el.clientWidth * 0.7, window.innerHeight * 0.62, 560) | 0, r = devicePixelRatio || 1;
      cv.style.width = cv.style.height = px + 'px'; cv.width = cv.height = px * r; ctx.setTransform(r * px / 100, 0, 0, r * px / 100, 0, 0);
    }
    fit(); window.addEventListener('resize', fit);
    const line = (pts, w, col, dash) => { ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
      ctx.lineWidth = w; ctx.strokeStyle = col; ctx.lineCap = ctx.lineJoin = 'round'; ctx.setLineDash(dash || []); ctx.stroke(); };
    function draw(t) {
      ctx.clearRect(0, 0, 100, 100);
      strokes.forEach(s => line(s, 13, '#e4edf8'));
      strokes.forEach(s => line(s, 1.2, '#9db4cf', [2, 3]));
      strokes.forEach((s, i) => { if (i < cur) line(s, 9, '#3aa0ff'); else if (i === cur && prog > 1) line(s.slice(0, prog), 9, '#3aa0ff'); });
      if (cur < strokes.length) {
        const s = strokes[cur];
        if (prog === 0) { const r = 5 + Math.sin(t / 200) * 1.2; ctx.fillStyle = '#43a047'; ctx.beginPath(); ctx.arc(s[0][0], s[0][1], r, 0, 7); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.font = 'bold 7px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(cur + 1, s[0][0], s[0][1] + 0.5); }
        const p = s[Math.min(prog, s.length - 1)], bob = Math.sin(t / 150) * 1.5;
        ctx.font = '12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(prog === 0 ? '🐾' : '🚒', p[0], p[1] - 9 + bob);
      }
    }
    const loop = (t) => { draw(t); raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop);
    function move(e) {
      if (!down || done) return;
      const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 100, y = (e.clientY - r.top) / r.height * 100;
      const s = strokes[cur]; let best = -1;
      for (let i = prog; i < Math.min(s.length, prog + LOOK); i++) if (Math.hypot(s[i][0] - x, s[i][1] - y) < TOL) best = i;
      if (best >= 0) { prog = best + 1; if (prog % 6 === 0) Sfx.tap(); } else wander++;
      if (prog >= s.length - 1) { cur++; prog = 0; if (cur >= strokes.length) win(); else Sfx.pop(); }
    }
    function win() {
      done = true; Sfx.win(); cap(el, `You traced ${L}! 🎉`);
      Voice.say(`Great tracing, ${sayName()}! That's ${L}!`);
      setTimeout(() => finish(wander > 80 ? 'hint' : 'first'), 2200);
    }
    cv.style.touchAction = 'none';
    cv.addEventListener('pointerdown', e => { down = true; cv.setPointerCapture(e.pointerId); move(e); });
    cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', () => down = false); cv.addEventListener('pointercancel', () => down = false);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', fit); };
  }

  // ---- Letter Pop (Skye) -------------------------------------------------------
  function pop(el, L, finish) {
    const opts = Letters.shuffle([L, ...Letters.distractors(L, 5)]);
    const cols = ['#ef5350', '#ffb300', '#66bb6a', '#42a5f5', '#ab47bc', '#ff7043'];
    stage(el, PUPS.skye, `<div class="sky">${opts.map((o, i) => `<button class="balloon" data-l="${o}" style="left:${6 + i * 15.5}%;background:${cols[i]};animation-duration:${11 + (i % 3) * 2}s;animation-delay:${-i * 2.2}s">${o}</button>`).join('')}</div>`);
    cap(el, `Pop the letter ${L}!`);
    Voice.say(`Find the letter ${L}!`);
    let miss = 0, done = false;
    el.querySelectorAll('.balloon').forEach(b => b.onclick = () => {
      if (done) return;
      if (b.dataset.l === L) { done = true; b.classList.add('popped'); Sfx.pop(); cap(el, `Yes! ${L}! 🎉`); Voice.say(`Yes! That's ${L}! Great job, ${sayName()}!`); setTimeout(() => finish(miss ? 'hint' : 'first'), 1800); }
      else { miss++; b.classList.add('wobble'); setTimeout(() => b.classList.remove('wobble'), 500); Sfx.oops(); Voice.say(`That's ${b.dataset.l}. Try to find ${L}.`);
        if (miss >= 2) el.querySelector(`.balloon[data-l="${L}"]`).classList.add('glow'); }
    });
    return () => {};
  }

  // ---- Spell It (Zuma) ---------------------------------------------------------
  const WORDLIST = [['CAT','🐱'],['DOG','🐶'],['SUN','☀️'],['PUP','🐕'],['BUS','🚌'],['HAT','🎩'],['PIG','🐷'],['BED','🛏️'],['CUP','🥤'],['BAT','🦇'],['FOX','🦊'],['VAN','🚐']];
  function pickWord() {
    const d = Store.data(), n = nm(), name = n && n.name ? n.name.toUpperCase().replace(/[^A-Z]/g, '') : '';
    if (name && (d.words[name] || 0) < 3) return { w: name, e: '⭐', say: sayName() };
    const w = WORDLIST.map(x => [x, d.words[x[0]] || 0]).sort((a, b) => a[1] - b[1] + (Math.random() - 0.5))[0][0];
    return { w: w[0], e: w[1], say: w[0].toLowerCase() };
  }
  function spell(el, _L, finish) {
    const { w, e, say } = pickWord(), letters = w.split('');
    const tiles = Letters.shuffle([...letters, ...Letters.distractors(letters[0], 3).filter(x => !letters.includes(x)).slice(0, 2)]);
    stage(el, PUPS.zuma, `<div class="spell"><div class="pic">${e}</div>
      <div class="slots">${letters.map(() => '<span class="slot"></span>').join('')}</div>
      <div class="tiles">${tiles.map(t => `<button class="tile" data-l="${t}">${t}</button>`).join('')}</div></div>`);
    cap(el, `Spell: ${w}`);
    Voice.say(`Let's spell ${say}.`).then(() => Voice.say(`${say}.`));
    const slots = [...el.querySelectorAll('.slot')];
    let i = 0, miss = 0, done = false;
    function press(L) {
      if (done) return;
      if (L === letters[i]) {
        slots[i].textContent = L; slots[i].classList.add('filled'); Sfx.pop();
        el.querySelectorAll('.tile').forEach(t => t.classList.remove('glow'));
        const tile = [...el.querySelectorAll('.tile:not(.used)')].find(t => t.dataset.l === L); if (tile) tile.classList.add('used');
        i++;
        if (i === letters.length) { done = true; Sfx.win();
          const d = Store.data(); d.words[w] = (d.words[w] || 0) + 1;
          letters.forEach(x => Store.record('spell', w, miss ? 'hint' : 'first', 'spell', x));
          cap(el, `${w}! 🎉`);
          Voice.say(`${letters.map(x => Letters.NAMES[x]).join(', ')}. ${say}! You spelled it, ${sayName()}!`);
          setTimeout(() => finish('done'), 3200);
        } else Voice.say(Letters.NAMES[L]);
      } else { miss++; Sfx.oops(); Voice.say(`Hmm, try again. Look for ${letters[i]}.`);
        if (miss >= 2) [...el.querySelectorAll('.tile:not(.used)')].filter(t => t.dataset.l === letters[i]).forEach(t => t.classList.add('glow')); }
    }
    el.querySelectorAll('.tile').forEach(t => t.onclick = () => press(t.dataset.l));
    const key = ev => { if (/^[a-z]$/i.test(ev.key)) press(ev.key.toUpperCase()); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }

  // ---- Keyboard Explorer (Everest) ---------------------------------------------
  function keyboard(el, L, finish) {
    const rows = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
    stage(el, PUPS.everest, `<div class="kbtarget">${L}</div><div class="kb">${rows.map(r => `<div>${r.split('').map(k => `<button class="key" data-k="${k}">${k}</button>`).join('')}</div>`).join('')}</div>`);
    cap(el, `Find the ${L} key!`);
    Voice.say(`Find the ${L} key on the keyboard!`);
    let miss = 0, done = false;
    const keyEl = k => el.querySelector(`.key[data-k="${k}"]`);
    const hintTimer = setTimeout(() => keyEl(L).classList.add('glow'), 9000);
    function press(k) {
      if (done) return;
      if (k === L) { done = true; clearTimeout(hintTimer); keyEl(L).classList.add('good'); Sfx.win(); cap(el, `You found ${L}! 🎉`);
        Voice.say(`You found the ${L} key! Great job, ${sayName()}!`); setTimeout(() => finish(miss ? 'hint' : 'first'), 2200); }
      else { miss++; Sfx.oops(); Voice.say(`That's ${k}. Look for ${L}.`); if (miss >= 2) keyEl(L).classList.add('glow'); }
    }
    el.querySelectorAll('.key').forEach(b => b.onclick = () => press(b.dataset.k));
    const key = ev => { if (/^[a-z]$/i.test(ev.key)) { ev.preventDefault(); press(ev.key.toUpperCase()); } };
    document.addEventListener('keydown', key);
    return () => { clearTimeout(hintTimer); document.removeEventListener('keydown', key); };
  }

  return { PUPS, meet, trace, pop, spell, keyboard };
})();
