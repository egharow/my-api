// Activities. Signature: (el, L, finish, opts) -> cleanup fn.
// finish(result, info): result = 'first' | 'hint'; info.scored = true when the game already scored letters itself.
// el._prompt holds the spoken instruction the app repeats if the child goes idle.
const Games = (() => {
  const kid = () => { const p = Store.data().profile || {}; return p.say || p.name || 'friend'; };
  const PUPS = {
    chase:    { name: 'Chase',    emoji: '🐕‍🦺', color: '#3a7bd5', job: 'Meet a letter', act: 'meet' },
    marshall: { name: 'Marshall', emoji: '🚒',   color: '#e53935', job: 'Trace it',      act: 'trace' },
    skye:     { name: 'Skye',     emoji: '🚁',   color: '#f06292', job: 'Letter pop',    act: 'pop' },
    rubble:   { name: 'Rubble',   emoji: '🚧',   color: '#f9a825', job: 'Starts with…',  act: 'sound' },
    rocky:    { name: 'Rocky',    emoji: '♻️',   color: '#43a047', job: 'Memory match',  act: 'memory' },
    zuma:     { name: 'Zuma',     emoji: '🚤',   color: '#fb8c00', job: 'Spell it',      act: 'spell' },
    everest:  { name: 'Everest',  emoji: '❄️',   color: '#26a69a', job: 'Find the key',  act: 'keyboard' },
  };
  Object.keys(PUPS).forEach(k => PUPS[k].key = k);
  const PRAISE = ['Great job', 'Awesome', 'Super', 'Way to go', 'Pawsome', 'You did it'];
  const praise = () => `${PRAISE[Math.floor(Math.random() * PRAISE.length)]}, ${kid()}!`;

  function stage(el, pup, inner) {
    el.innerHTML = `<div class="stage"><div class="who"><span class="pupface" style="background:${pup.color}">${Pups.img(pup.key)}<em>${pup.emoji}</em></span><div class="cap"></div></div>${inner}</div>`;
  }
  // Show a caption and speak; remember it so the app can repeat it when idle.
  function ask(el, caption, speech) {
    const c = el.querySelector('.cap'); if (c) c.textContent = caption;
    el._prompt = speech || caption;
    return Voice.say(el._prompt);
  }
  function cheer(el, caption, speech) {
    el._prompt = null;
    const c = el.querySelector('.cap'); if (c) c.textContent = caption;
    Sfx.win(); return Voice.say(speech);
  }
  const later = (ms, fn) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); };

  // ---- Meet the Letter (Chase) -------------------------------------------------
  function meet(el, L, finish) {
    const [word, emoji] = Letters.WORDS[L];
    stage(el, PUPS.chase, `<div class="meet"><button class="bigletter" id="big">${L}<small>${L.toLowerCase()}</small></button>
      <div class="meetword"><span>${emoji}</span><b>${word}</b></div>
      <button class="btn" id="hear">🔊 Again</button> <button class="btn go big" id="next">Next ▶</button></div>`);
    const intro = () => { const c = el.querySelector('.cap'); c.textContent = `${L} is for ${word}`; el._prompt = `${L} is for ${word}. Press the green button!`;
      return Voice.seq(`This is the letter ${L}.`, `Big ${L}, and little ${L}.`, `${L} is for ${word}!`); };
    el.querySelector('#hear').onclick = intro;
    el.querySelector('#big').onclick = () => { Sfx.tap(); Voice.say(`${L}!`); };
    el.querySelector('#next').onclick = () => finish('first');
    intro();
    return () => {};
  }

  // ---- Trace the Letter (Marshall) ---------------------------------------------
  function trace(el, L, finish, o = {}) {
    const lower = !!o.lower, ch = lower ? L.toLowerCase() : L, size = lower ? 'little' : 'big';
    stage(el, PUPS.marshall, `<canvas id="tc"></canvas><div class="row"><button class="btn" id="show">👀 Show me</button><button class="btn" id="hear">🔊</button></div>`);
    ask(el, `Trace ${size} ${ch}!`, `Let's trace ${size} ${L}. Watch the fire truck, then you try!`);
    const hover = Store.data().settings.hoverTrace;
    const cv = el.querySelector('#tc'), ctx = cv.getContext('2d');
    const strokes = Letters.strokes(L, lower).map(s => Letters.resample(s, 2.2));
    const TOL = 13, LOOK = 14;
    let cur = 0, prog = 0, down = false, wander = 0, done = false, raf = 0, demo = { t0: performance.now() + 1500 }, stopWin = () => {};
    function fit() {
      const px = Math.max(240, Math.min(el.clientWidth * 0.7, window.innerHeight - 260, 560)) | 0, r = devicePixelRatio || 1;
      cv.style.width = cv.style.height = px + 'px'; cv.width = cv.height = px * r; ctx.setTransform(r * px / 100, 0, 0, r * px / 100, 0, 0);
    }
    fit(); window.addEventListener('resize', fit);
    const line = (pts, w, col, dash) => { ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
      ctx.lineWidth = w; ctx.strokeStyle = col; ctx.lineCap = ctx.lineJoin = 'round'; ctx.setLineDash(dash || []); ctx.stroke(); };
    const emoji = (e, p, bob) => { ctx.font = '12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(e, p[0], p[1] - 9 + bob); };
    function draw(t) {
      ctx.clearRect(0, 0, 100, 100);
      if (lower) { line([[4, 8], [96, 8]], 0.6, '#c9d6e6'); line([[4, 42], [96, 42]], 0.6, '#c9d6e6', [2, 2]); line([[4, 78], [96, 78]], 1, '#9db4cf'); }
      strokes.forEach(s => line(s, 13, '#e4edf8'));
      strokes.forEach(s => line(s, 1.2, '#9db4cf', [2, 3]));
      strokes.forEach((s, i) => { if (i < cur) line(s, 9, '#3aa0ff'); else if (i === cur && prog > 1) line(s.slice(0, prog), 9, '#3aa0ff'); });
      if (cur >= strokes.length) return;
      const s = strokes[cur], bob = Math.sin(t / 150) * 1.5;
      if (prog === 0) { // numbered, pulsing start dot
        const r = 5 + Math.sin(t / 200) * 1.2; ctx.fillStyle = '#43a047'; ctx.beginPath(); ctx.arc(s[0][0], s[0][1], r, 0, 7); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = 'bold 7px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(cur + 1, s[0][0], s[0][1] + 0.5);
      }
      if (demo) { // fire truck drives the stroke once to show direction
        const k = Math.floor((t - demo.t0) / 22), idx = Math.max(0, Math.min(k, s.length - 1));
        if (k > 0) line(s.slice(0, idx + 1), 4, '#ffb74d');
        emoji('🚒', s[idx], bob);
        if (k > s.length + 30) demo = null;
      } else emoji(prog === 0 ? '🐾' : '🚒', s[Math.min(prog, s.length - 1)], bob);
    }
    const loop = (t) => { draw(t); raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop);
    function move(e) {
      if (done || !(down || (hover && e.pointerType === 'mouse'))) return;
      const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 100, y = (e.clientY - r.top) / r.height * 100;
      const s = strokes[cur]; let best = -1;
      if (prog === 0) { // a stroke only starts when the pointer touches its green start dot
        if (Math.hypot(s[0][0] - x, s[0][1] - y) < 8) best = 0;
      } else for (let i = prog; i < Math.min(s.length, prog + LOOK); i++) if (Math.hypot(s[i][0] - x, s[i][1] - y) < TOL) best = i;
      if (best >= 0) { demo = null; prog = best + 1; if (prog % 6 === 0) Sfx.tap(); } else if (down) wander++;
      if (prog >= s.length - 1) { cur++; prog = 0; if (cur >= strokes.length) win(); else { Sfx.pop(); Voice.say(`Now number ${cur + 1}!`); } }
    }
    function win() {
      done = true; cheer(el, `You traced ${ch}! 🎉`, `${praise()} That's ${size} ${L}!`);
      stopWin = later(2400, () => finish(wander > 80 ? 'hint' : 'first'));
    }
    cv.style.touchAction = 'none';
    cv.addEventListener('pointerdown', e => { down = true; demo = null; try { cv.setPointerCapture(e.pointerId); } catch (_) {} move(e); });
    cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', () => down = false); cv.addEventListener('pointercancel', () => down = false);
    el.querySelector('#show').onclick = () => { demo = { t0: performance.now() }; Voice.say(`Watch! Start at the green dot.`); };
    el.querySelector('#hear').onclick = () => Voice.say(el._prompt || `Trace ${size} ${L}.`);
    return () => { cancelAnimationFrame(raf); stopWin(); window.removeEventListener('resize', fit); };
  }

  // ---- Letter Pop (Skye) -------------------------------------------------------
  function pop(el, L, finish) {
    const opts = Letters.shuffle([L, ...Letters.distractors(L, 5)]);
    const cols = Letters.shuffle(['#ef5350', '#ffb300', '#66bb6a', '#42a5f5', '#ab47bc', '#ff7043']);
    stage(el, PUPS.skye, `<div class="sky">${opts.map((o, i) => { const dur = 16 + (i % 3) * 3;
      return `<button class="balloon" data-l="${o}" style="left:${5 + i * 15.5}%;background:${cols[i]};animation-duration:${dur}s;animation-delay:${-(0.15 + 0.6 * ((i * 0.37) % 1)) * dur}s">${o}</button>`; }).join('')}</div>`);
    ask(el, `Pop the letter ${L}!`, `Find the letter ${L}! Pop it!`);
    let miss = 0, done = false, stop = () => {};
    el.querySelectorAll('.balloon').forEach(b => b.onclick = () => {
      if (done) return;
      if (b.dataset.l === L) { done = true; b.classList.add('popped'); Sfx.pop(); cheer(el, `Yes! ${L}! 🎉`, `Yes! That's ${L}! ${praise()}`); stop = later(1900, () => finish(miss ? 'hint' : 'first')); }
      else { miss++; b.classList.add('wobble'); setTimeout(() => b.classList.remove('wobble'), 500); Sfx.oops(); Voice.say(`That's ${b.dataset.l}. Find ${L}.`);
        if (miss >= 2) el.querySelector(`.balloon[data-l="${L}"]`).classList.add('glow'); }
    });
    return () => stop();
  }

  // ---- Starts With… (Rubble) ---------------------------------------------------
  function sound(el, L, finish) {
    const opts = Letters.shuffle([L, ...Letters.distractors(L, 2)]);
    stage(el, PUPS.rubble, `<div class="sound"><div class="kbtarget">${L}</div><div class="pics">${opts.map(o =>
      `<button class="piccard" data-l="${o}"><span>${Letters.WORDS[o][1]}</span><small>${Letters.WORDS[o][0]}</small></button>`).join('')}</div></div>`);
    ask(el, `Which one starts with ${L}?`, `Dig it up! Which picture starts with ${L}?`);
    let miss = 0, done = false, stop = () => {}, hoverT = 0;
    el.querySelectorAll('.piccard').forEach(c => {
      const w = Letters.WORDS[c.dataset.l][0];
      c.onmouseenter = () => { clearTimeout(hoverT); hoverT = setTimeout(() => !done && Voice.say(w), 350); };
      c.onmouseleave = () => clearTimeout(hoverT);
      c.onclick = () => {
        if (done) return; clearTimeout(hoverT);
        if (c.dataset.l === L) { done = true; c.classList.add('good'); cheer(el, `${w}! 🎉`, `${w}! ${w} starts with ${L}! ${praise()}`); stop = later(2600, () => finish(miss ? 'hint' : 'first')); }
        else { miss++; Sfx.oops(); c.classList.add('wobble'); setTimeout(() => c.classList.remove('wobble'), 500); Voice.say(`That's ${w}. ${w} starts with ${c.dataset.l}. Try again!`);
          if (miss >= 2) el.querySelector(`.piccard[data-l="${L}"]`).classList.add('glow'); }
      };
    });
    return () => { stop(); clearTimeout(hoverT); };
  }

  // ---- Memory Match (Rocky) ----------------------------------------------------
  function memory(el, L, finish) {
    const set = [L, ...Letters.distractors(L, 2)];
    const upperLower = Store.letter(L).rec >= 2; // first letter↔picture, later big↔little
    const face = (k, i) => i === 0 ? { show: k, speak: k } : upperLower ? { show: k.toLowerCase(), speak: `little ${k}` } : { show: Letters.WORDS[k][1], speak: Letters.WORDS[k][0] };
    const cards = Letters.shuffle(set.flatMap(k => [0, 1].map(i => ({ k, ...face(k, i) }))));
    stage(el, PUPS.rocky, `<div class="memory">${cards.map((c, i) => `<button class="mcard" data-i="${i}"><span class="back">🐾</span><span class="front">${c.show}</span></button>`).join('')}</div>`);
    ask(el, 'Find the matching pairs!', upperLower ? 'Find big letters and little letters that match!' : 'Find each letter and the picture that starts with it!');
    let open = [], matched = 0, flips = 0, busy = false, stop = () => {};
    const btns = [...el.querySelectorAll('.mcard')];
    btns.forEach((b, i) => b.onclick = () => {
      if (busy || b.classList.contains('up')) return;
      b.classList.add('up'); Sfx.flip(); flips++; Voice.say(cards[i].speak); open.push(i);
      if (open.length < 2) return;
      const [a, c] = open; open = [];
      if (cards[a].k === cards[c].k) {
        matched++; btns[a].classList.add('done'); btns[c].classList.add('done'); Sfx.pop();
        if (matched === set.length) { cheer(el, 'All matched! 🎉', `You matched them all! ${praise()}`); stop = later(2400, () => finish(flips > set.length * 2 + 6 ? 'hint' : 'first')); }
        else setTimeout(() => Voice.say(`Match! ${cards[a].k}!`), 500);
      } else { busy = true; setTimeout(() => { btns[a].classList.remove('up'); btns[c].classList.remove('up'); busy = false; }, 1300); }
    });
    return () => stop();
  }

  // ---- Spell It (Zuma) ---------------------------------------------------------
  const WORDLIST = [['CAT','🐱'],['DOG','🐶'],['SUN','☀️'],['PUP','🐕'],['BUS','🚌'],['HAT','🎩'],['PIG','🐷'],['BED','🛏️'],['CUP','🥤'],['BAT','🦇'],['FOX','🦊'],['VAN','🚐'],['MOM','👩'],['DAD','👨'],['BUG','🐛'],['HEN','🐔']];
  function pickWord() {
    const d = Store.data(), p = d.profile || {}, name = (p.name || '').toUpperCase().replace(/[^A-Z]/g, '');
    if (name && (d.words[name] || 0) < 3) return { w: name, e: '⭐', say: kid() };
    const list = WORDLIST.concat((d.customWords || []).map(w => [w, '💛']));
    const w = list.map(x => [x, (d.words[x[0]] || 0) + Math.random()]).sort((a, b) => a[1] - b[1])[0][0];
    return { w: w[0], e: w[1], say: w[0].toLowerCase() };
  }
  function spell(el, _L, finish) {
    const { w, e, say } = pickWord(), letters = w.split('');
    const ghost = (Store.data().words[w] || 0) < 2; // faint letters to copy until he's done it twice
    const extra = Letters.distractors(letters[0], 6).filter(x => !letters.includes(x)).slice(0, 2);
    const tiles = Letters.shuffle([...letters, ...extra]);
    stage(el, PUPS.zuma, `<div class="spell"><div class="pic">${e}</div>
      <div class="slots">${letters.map(l => `<span class="slot">${ghost ? `<i>${l}</i>` : ''}</span>`).join('')}</div>
      <div class="tiles">${tiles.map(t => `<button class="tile" data-l="${t}">${t}</button>`).join('')}</div></div>`);
    el.querySelector('.cap').textContent = `Spell: ${w}`; el._prompt = `Let's spell ${say}. Find ${letters[0]}.`;
    Voice.seq(`Let's spell ${say}!`, ghost ? `Find the letters to match.` : `${say}.`, `First, find ${letters[0]}.`);
    const slots = [...el.querySelectorAll('.slot')];
    let i = 0, miss = 0, done = false, stop = () => {};
    function press(k) {
      if (done) return;
      if (k === letters[i]) {
        slots[i].textContent = k; slots[i].classList.add('filled'); Sfx.pop();
        el.querySelectorAll('.tile').forEach(t => t.classList.remove('glow'));
        const tile = [...el.querySelectorAll('.tile:not(.used)')].find(t => t.dataset.l === k); if (tile) tile.classList.add('used');
        i++;
        if (i === letters.length) {
          done = true; const d = Store.data(); d.words[w] = (d.words[w] || 0) + 1;
          letters.forEach(x => Store.score(x, 'spell', miss ? 'hint' : 'first'));
          cheer(el, `${w}! 🎉`, `${letters.join(', ')}. ${say}! You spelled ${say}! ${praise()}`);
          stop = later(4200, () => finish(miss ? 'hint' : 'first', { scored: true, item: w }));
        } else { el._prompt = `Now find ${letters[i]}.`; Voice.say(`${k}! Now find ${letters[i]}.`); }
      } else { miss++; Sfx.oops(); Voice.say(`That's ${k}. Look for ${letters[i]}.`);
        if (miss >= 2) [...el.querySelectorAll('.tile:not(.used)')].filter(t => t.dataset.l === letters[i]).forEach(t => t.classList.add('glow')); }
    }
    el.querySelectorAll('.tile').forEach(t => t.onclick = () => press(t.dataset.l));
    const key = ev => { if (/^[a-z]$/i.test(ev.key) && !ev.metaKey && !ev.ctrlKey) press(ev.key.toUpperCase()); };
    document.addEventListener('keydown', key);
    return () => { stop(); document.removeEventListener('keydown', key); };
  }

  // ---- Keyboard Explorer (Everest) ---------------------------------------------
  function keyboard(el, L, finish) {
    const rows = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
    stage(el, PUPS.everest, `<div class="kbtarget">${L}</div><div class="kb">${rows.map(r => `<div>${r.split('').map(k => `<button class="key" data-k="${k}">${k}</button>`).join('')}</div>`).join('')}</div>`);
    ask(el, `Find the ${L} key!`, `Find the ${L} key on your keyboard, and press it!`);
    let miss = 0, done = false, stop = () => {};
    const keyEl = k => el.querySelector(`.key[data-k="${k}"]`);
    const hint = setTimeout(() => keyEl(L).classList.add('glow'), 10000);
    function press(k) {
      if (done) return;
      keyEl(k).classList.add('pressed'); setTimeout(() => keyEl(k) && keyEl(k).classList.remove('pressed'), 200);
      if (k === L) { done = true; clearTimeout(hint); keyEl(L).classList.add('good'); cheer(el, `You found ${L}! 🎉`, `You found the ${L} key! ${praise()}`); stop = later(2300, () => finish(miss ? 'hint' : 'first')); }
      else { miss++; Sfx.oops(); Voice.say(`That's ${k}. Look for ${L}.`); if (miss >= 2) keyEl(L).classList.add('glow'); }
    }
    el.querySelectorAll('.key').forEach(b => b.onclick = () => press(b.dataset.k));
    const key = ev => { if (/^[a-z]$/i.test(ev.key) && !ev.metaKey && !ev.ctrlKey) { ev.preventDefault(); press(ev.key.toUpperCase()); } };
    document.addEventListener('keydown', key);
    return () => { stop(); clearTimeout(hint); document.removeEventListener('keydown', key); };
  }

  return { PUPS, meet, trace, pop, sound, memory, spell, keyboard };
})();
