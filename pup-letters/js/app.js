// App shell: setup, hub, session runner, rewards, sticker book, nap time, parent dashboard.
(() => {
  const $app = document.getElementById('app');
  let D = Store.data();
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const NAME = () => D.profile ? D.profile.name : '';
  const SAY = () => D.profile ? (D.profile.say || D.profile.name) : '';
  const nameLetters = () => NAME().toUpperCase().split('').filter(c => /[A-Z]/.test(c));

  const SKILL = { meet: 'rec', trace: 'trace', pop: 'rec', sound: 'sound', memory: 'rec', keyboard: 'rec', spell: 'spell' };
  const EMOJI_STICKERS = '🐶🐕🦴🚒🚁🚤🚧♻️❄️🏆⭐🌈🦁🐘🐳🦊🦓🐙🍕🍦🎈🚀🌟🐾🏅🎉🐢🦖🐝🦋'.match(/\p{Extended_Pictographic}️?/gu);
  const STICKERS = () => Pups.stickerIds().concat(EMOJI_STICKERS);
  const BADGES = [
    { id: 'trace1', label: 'First Trace', icon: '✏️', ok: () => Object.values(D.letters).some(l => l.trace > 0) },
    { id: 'name', label: 'Name Master', icon: '🏅', ok: () => nameLetters().length > 0 && nameLetters().every(c => Store.total(c) >= 3) },
    { id: 'speller', label: 'Super Speller', icon: '🔤', ok: () => Object.keys(D.words).length >= 3 },
    { id: 'pop', label: 'Balloon Pro', icon: '🎈', ok: () => D.log.filter(x => x.activity === 'pop').length >= 10 },
    { id: 'little', label: 'Little Letters', icon: '🔡', ok: () => Object.values(D.letters).filter(l => l.lower > 0).length >= 3 },
    { id: 'streak3', label: '3-Day Streak', icon: '🔥', ok: () => Store.streak() >= 3 },
    { id: 'stickers10', label: '10 Stickers', icon: '📒', ok: () => D.stickers.length >= 10 },
    { id: 'half', label: 'Half the ABCs', icon: '⭐', ok: () => Letters.ORDER.filter(L => Store.total(L) >= 3).length >= 13 },
  ];
  const newBadges = () => { const got = BADGES.filter(b => !D.badges.includes(b.id) && b.ok()); got.forEach(b => D.badges.push(b.id)); Store.save(); return got; };
  const stars = L => Math.min(3, Math.floor(Store.total(L) / 3));

  // ---------- navigation: every screen change bumps the token so stale timers/callbacks are ignored ----------
  let token = 0, cleanup = () => {};
  function go(fn) { token++; try { cleanup(); } catch (e) {} cleanup = () => {}; unmountBuddy(); idle.stop(); Voice.stop(); document.querySelectorAll('.modal').forEach(m => m.remove()); fn(); }

  // ---------- the 3D pup as the game buddy (wears the outfit and badges chosen in My Pup) ----------
  let buddyPup = null;
  const use3dBuddy = () => D.settings.buddy3d && window.RealPup && RealPup.supported();
  function getBuddy() {
    if (!use3dBuddy()) return null;
    try { return buddyPup || (buddyPup = RealPup.get()); } catch (e) { D.settings.buddy3d = false; return null; }
  }
  function dressBuddy() {
    const p = getBuddy(); if (!p) return;
    p.setName(NAME()); p.setOutfit(D.settings.pupOutfit || 'none'); Badges.applyTo(p);
    p.talkingWhen(() => document.body.classList.contains('talking'));
  }
  function mountBuddy() {
    const face = document.querySelector('#act .pupface'), p = face && getBuddy(); if (!p) return;
    face.innerHTML = ''; face.classList.add('p3buddy');
    p.setView('buddy'); p.setState('stand'); p.mount(face);
  }
  function unmountBuddy() { if (buddyPup) buddyPup.unmount(); }

  // ---------- idle re-prompt: repeat the instruction if nothing happens for a while ----------
  const idle = (() => {
    let t = 0, el = null, n = 0;
    const arm = () => { clearTimeout(t); if (el) t = setTimeout(() => { if (el && el.isConnected && el._prompt && n < 3) { n++; Voice.say(el._prompt); } arm(); }, 15000); };
    const poke = () => { n = 0; arm(); };
    document.addEventListener('pointerdown', poke); document.addEventListener('keydown', poke);
    return { start(e) { el = e; poke(); }, stop() { clearTimeout(t); el = null; } };
  })();

  // ---------- time limit ----------
  let bonusUntil = 0;
  const overLimit = () => D.settings.limitMin > 0 && Store.todayMs() > D.settings.limitMin * 60000 && Date.now() > bonusUntil;

  function header(inner) { return `<header>${inner}</header>`; }

  // ---------- Setup ----------
  function setup() {
    go(() => {
      $app.innerHTML = `<div class="card setup"><h1>🐾 Pup Letters</h1><p>Grown-up: who is playing?</p>
        <label>Name <input id="n" value="Lavi" maxlength="12"></label>
        <label>How it sounds <input id="s" value="Lah-vee" maxlength="30"></label>
        <p class="small">Spell it how it should be said, like "Lah-vee". Press 🔊 to check. You can change it later in Grown-ups.</p>
        <p><button class="btn" id="test">🔊 Test</button> <button class="btn go big" id="start">Let's go!</button></p></div>`;
      const v = id => document.getElementById(id).value.trim();
      document.getElementById('test').onclick = () => Voice.say(`Hi ${v('s') || v('n')}!`);
      document.getElementById('start').onclick = () => {
        D.profile = { name: v('n') || 'Friend', say: v('s') || v('n') || 'Friend' };
        Store.save(); hub(true);
      };
    });
  }

  // ---------- Hub ----------
  function hub(greet) {
    go(() => {
      const P = Games.PUPS, pool = Letters.pool(), streak = Store.streak();
      $app.innerHTML = header(`<b class="logo"><span class="shield">${Pups.shield}</span>Pup Letters</b><span class="hi">Hi ${esc(NAME())}!</span>
          ${streak ? `<span class="pill" title="Days in a row">🔥 ${streak}</span>` : ''}<span class="pill">🦴 ${D.treats}</span>
          <button class="btn small" id="fs" title="Full screen">⛶</button><button class="btn small" id="parent">👪 Grown-ups</button>`) +
        `<main class="hub">
          <div class="toprow"><button class="btn go play" id="play">▶ Play!</button>
            <button class="btn big namebtn" id="name">✏️ ${esc(NAME())}</button>
            <button class="btn big" id="book">📒 ${D.stickers.length}</button>
            ${window.RealPup && RealPup.supported() ? '<button class="btn big mypupbtn" id="mypup">🐶 My Pup</button>' : ''}</div>
          <div class="pups">${Object.keys(P).map(k => `<button class="pupcard" data-k="${k}" style="--c:${P[k].color}"><span class="pupimg">${Pups.img(k)}<em>${P[k].emoji}</em></span><b>${P[k].name}</b><small>${P[k].job}</small></button>`).join('')}</div>
          <div class="map">${Letters.ORDER.slice().sort().map(L => `<button class="mapl ${pool.includes(L) ? '' : 'locked'}" data-l="${L}">${L}<i>${'★'.repeat(stars(L))}${'☆'.repeat(3 - stars(L))}</i></button>`).join('')}</div>
          <div class="shelf">${BADGES.map(b => `<span class="badge ${D.badges.includes(b.id) ? 'on' : ''}">${b.icon}<small>${b.label}</small></span>`).join('')}</div></main>`;
      const $ = id => document.getElementById(id);
      $('parent').onclick = () => gate(dashboard);
      $('fs').onclick = () => { const de = document.documentElement; document.fullscreenElement ? document.exitFullscreen() : de.requestFullscreen && de.requestFullscreen().catch(() => {}); };
      $('play').onclick = () => session(playPlan());
      $('name').onclick = () => session(nameLetters().map((L, i) => ({ act: 'trace', L, lower: i > 0 })));
      $('book').onclick = stickerBook;
      if ($('mypup')) $('mypup').onclick = myPup;
      $app.querySelectorAll('.pupcard').forEach(c => {
        const p = P[c.dataset.k];
        c.onclick = () => { if (c.classList.contains('go')) return; c.classList.add('go'); Sfx.woof(); Voice.say(`${p.name}, let's go!`);
          const my = token; setTimeout(() => { if (my === token) session(Array(p.act === 'spell' || p.act === 'memory' ? 2 : 3).fill(p.act)); }, 1100); };
        c.onmouseenter = () => Voice.say(`${p.name}. ${p.job.replace('…', '')}`);
      });
      $app.querySelectorAll('.mapl').forEach(b => b.onclick = () => session([{ act: 'meet', L: b.dataset.l }, { act: 'trace', L: b.dataset.l }, { act: 'sound', L: b.dataset.l }]));
      if (greet) Voice.say(`Hi ${SAY()}! The pups need your help! Press the green Play button!`);
      // build the 3D pup ahead of time so the games start smoothly
      const my = token; setTimeout(() => { if (my === token) getBuddy(); }, 1500);
    });
  }
  // ---------- My Pup: the 3D puppy, with outfits Lavi can switch ----------
  const OUTFIT_UI = [['none', '🐶', 'No clothes', 'Just my pup!'], ['fire', '🚒', 'Firefighter', 'Firefighter pup!'],
    ['build', '🚧', 'Builder', 'Builder pup!'], ['police', '🚓', 'Police', 'Police pup!']];
  function myPup() {
    go(() => {
      $app.innerHTML = header(`<button class="btn small" id="home">🏠</button><b class="hi">My Pup</b>`) +
        `<main class="mypup"><div id="pupstage" class="pupstage"><div class="puploading">Getting your pup ready… 🐾</div></div>
          <div class="outfitbar">${OUTFIT_UI.map(([id, ic, label]) => `<button class="btn outfit ${D.settings.pupOutfit === id ? 'on' : ''}" data-o="${id}">${ic}<small>${label}</small></button>`).join('')}</div>
          <div class="pupacts"><button class="btn big on" data-s="stand">🧍</button><button class="btn big" data-s="walk">🚶</button><button class="btn big" data-s="sit">🪑</button><button class="btn big go" id="woof">🔊 Woof!</button></div></main>`;
      const $ = id => document.getElementById(id);
      $('home').onclick = () => hub();
      const my = token;
      let pup = null;
      cleanup = () => { if (pup) pup.unmount(); };
      // let the "Getting ready" message paint before the (1-2 second) first build
      setTimeout(() => {
        if (my !== token) return;
        try { pup = RealPup.get(); } catch (e) { $('pupstage').innerHTML = '<p class="puploading">Sorry, this computer can\'t show the 3D pup.</p>'; return; }
        if (my !== token) return;
        $('pupstage').innerHTML = '';
        pup.setName(NAME());
        pup.setOutfit(D.settings.pupOutfit || 'none');
        Badges.applyTo(pup);
        pup.setView('stage');
        pup.setState('stand');
        pup.onStateChange(s => $app.querySelectorAll('[data-s]').forEach(b => b.classList.toggle('on', b.dataset.s === s)));
        pup.mount($('pupstage'));
        Voice.say(`This is your pup, ${SAY()}! Tap him to hear him bark!`);
      }, 60);
      $app.querySelectorAll('[data-o]').forEach(b => b.onclick = () => {
        if (!pup) return;
        const o = OUTFIT_UI.find(x => x[0] === b.dataset.o);
        Sfx.tap();
        pup.setOutfit(o[0]); D.settings.pupOutfit = o[0]; Store.save();
        $app.querySelectorAll('[data-o]').forEach(x => x.classList.toggle('on', x === b));
        Voice.say(o[3]);
      });
      $app.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { if (pup) pup.setState(b.dataset.s); });
      $('woof').onclick = () => { if (pup) pup.bark(); };
    });
  }

  function playPlan() {
    const pick = a => a[Math.floor(Math.random() * a.length)];
    return ['meet', 'trace', 'pop', 'sound', 'trace', pick(['memory', 'keyboard']), 'spell'];
  }

  // ---------- Session runner ----------
  function session(plan) {
    go(() => {
      const my = token; let i = 0, earned = 0, last = null;
      dressBuddy();
      const next = () => {
        if (my !== token) return;
        if (overLimit()) return nap();
        if (i >= plan.length) return reward(earned, () => session(plan));
        const step = typeof plan[i] === 'string' ? { act: plan[i] } : plan[i];
        const act = step.act, L = step.L || Letters.pick(SKILL[act], last); last = L;
        const lower = step.lower != null ? step.lower : act === 'trace' && Store.letter(L).trace >= 3 && Math.random() < 0.5;
        const skill = act === 'trace' && lower ? 'lower' : SKILL[act];
        $app.innerHTML = header(`<button class="btn small" id="home">🏠</button><div class="dots">${plan.map((_, j) => `<i class="${j < i ? 'on' : j === i ? 'now' : ''}"></i>`).join('')}</div><span class="pill">🦴 ${D.treats}</span>`) + `<main id="act"></main>`;
        document.getElementById('home').onclick = () => hub();
        const el = document.getElementById('act'), t0 = Date.now();
        cleanup = Games[act](el, L, (result, info = {}) => {
          if (my !== token) return;
          if (!info.scored) Store.score(L, skill, result);
          Store.log(act, info.item || (lower ? L.toLowerCase() : L), result);
          Store.addTime(Math.min(Date.now() - t0, 180000));
          D.treats++; earned++; Store.save(); i++;
          try { cleanup(); } catch (e) {} cleanup = () => {};
          next();
        }, { lower });
        mountBuddy();
        idle.start(el);
      };
      next();
    });
  }

  function reward(earned, again) {
    go(() => {
      const all = STICKERS(), owned = new Set(D.stickers), fresh = all.filter(s => !owned.has(s));
      const freshImg = fresh.filter(s => s.startsWith('img:')); // sheet stickers first
      const from = freshImg.length ? freshImg : fresh.length ? fresh : all;
      const sticker = from[Math.floor(Math.random() * from.length)];
      D.stickers.push(sticker); Store.save();
      const got = newBadges();
      $app.innerHTML = `<main class="reward"><div class="confetti">${[...'🎉⭐🦴🐾🎈🎉⭐🦴🐾🎈🎉⭐🦴🐾🎈🎉⭐🦴🐾🎈'].filter(c => c.trim()).map((c, i) => `<i style="left:${(i * 37) % 100}%;animation-delay:${(i % 7) * 0.4}s">${c}</i>`).join('')}</div>
        <div class="pupparade">${Pups.keys.map((k, i) => `<span style="animation-delay:${i * 0.12}s">${Pups.img(k)}</span>`).join('')}</div><h1>Mission complete!</h1><p class="bigp">Great job, ${esc(NAME())}! 🦴 +${earned}</p>
        <button class="stickerreveal" id="reveal" title="Open your sticker">🎁</button>
        ${got.map(b => `<p class="newbadge">${b.icon} New badge: ${b.label}!</p>`).join('')}
        <p><button class="btn go big" id="again">Play again</button> <button class="btn big" id="home">🏠 Home</button></p></main>`;
      Sfx.win(); Voice.say(`Mission complete! The pups say thank you, ${SAY()}! Click the present to get your sticker!`);
      const r = document.getElementById('reveal');
      r.onclick = () => { if (r.classList.contains('open')) return; r.classList.add('open'); r.innerHTML = Pups.stickerHTML(sticker); Sfx.win(); Voice.say(`A new sticker for your sticker book!`); };
      document.getElementById('again').onclick = again; document.getElementById('home').onclick = () => hub();
    });
  }

  function stickerBook() {
    go(() => {
      const owned = new Set(D.stickers);
      $app.innerHTML = header(`<button class="btn small" id="home">🏠</button><b class="logo">📒 ${esc(NAME())}'s Sticker Book</b>`) +
        `<main class="book">${STICKERS().map(s => `<span class="stk ${owned.has(s) ? 'on' : ''}">${owned.has(s) ? Pups.stickerHTML(s) : '❔'}</span>`).join('')}</main>`;
      document.getElementById('home').onclick = () => hub();
      $app.querySelectorAll('.stk.on').forEach(s => s.onclick = () => { Sfx.pop(); s.classList.add('spin3d'); setTimeout(() => s.classList.remove('spin3d'), 900); });
      Voice.say(`You have ${owned.size} stickers!`);
    });
  }

  function nap() {
    go(() => {
      $app.innerHTML = `<main class="reward"><div class="napemoji"><span class="sleepy">${Pups.img('chase')}</span>💤</div><h1>The pups need a nap!</h1><p class="bigp">Great playing today, ${esc(NAME())}. See you tomorrow!</p>
        <p><button class="btn small" id="more">👪 Grown-up: 10 more minutes</button></p></main>`;
      Voice.say(`The pups are sleepy! Great playing today, ${SAY()}! Let's play again tomorrow!`);
      document.getElementById('more').onclick = () => gate(() => { bonusUntil = Date.now() + 10 * 60000; hub(); });
    });
  }

  // ---------- Parent gate + dashboard ----------
  function gate(then) {
    const a = 3 + Math.floor(Math.random() * 6), b = 3 + Math.floor(Math.random() * 6);
    const m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = `<div class="card"><h2>Grown-ups only</h2><p>What is ${a} + ${b}?</p><p><input id="ans" type="number" inputmode="numeric"> <button class="btn go" id="ok">OK</button> <button class="btn" id="x">Cancel</button></p></div>`;
    document.body.appendChild(m);
    const ans = m.querySelector('#ans'); ans.focus();
    const ok = () => { if (+ans.value === a + b) { m.remove(); then(); } else { m.querySelector('p').textContent = `Try again: ${a} + ${b}`; ans.value = ''; } };
    m.querySelector('#ok').onclick = ok; ans.onkeydown = e => { if (e.key === 'Enter') ok(); e.stopPropagation(); };
    m.querySelector('#x').onclick = () => m.remove();
  }

  function dashboard() {
    go(() => {
      const bar = v => `<span class="bar"><i style="width:${(v || 0) * 20}%"></i></span>`;
      const rows = Letters.ORDER.slice().sort().map(L => { const l = D.letters[L] || {};
        return `<tr><td><b>${L}${L.toLowerCase()}</b></td><td>${bar(l.rec)}</td><td>${bar(l.sound)}</td><td>${bar(l.trace)}</td><td>${bar(l.lower)}</td><td>${bar(l.spell)}</td><td>${l.hints || 0}</td></tr>`; }).join('');
      const hard = Object.entries(D.letters).filter(([, l]) => l.hints > 0).sort((a, b) => b[1].hints / (b[1].seen || 1) - a[1].hints / (a[1].seen || 1)).slice(0, 5).map(([L]) => L).join(', ') || '—';
      const week = [...Array(7)].map((_, k) => { const t = new Date(); t.setDate(t.getDate() - 6 + k); const ms = D.days[Store.dayKey(t)] || 0;
        return `<div class="day"><i style="height:${Math.min(100, ms / 600)}px"></i><small>${t.toLocaleDateString(undefined, { weekday: 'short' })}<br>${Math.round(ms / 60000)}m</small></div>`; }).join('');
      const vs = Voice.voices(), cur = Voice.best();
      $app.innerHTML = header(`<button class="btn small" id="home">🏠</button><b>Grown-ups: ${esc(NAME())}'s progress</b>`) +
        `<main class="dash">
        <section class="stats"><div><b>${D.log.length}</b><small>activities</small></div><div><b>${Store.streak()}</b><small>day streak</small></div>
          <div><b>${Letters.pool().length}/26</b><small>letters unlocked</small></div><div><b>${Letters.ORDER.filter(L => Store.total(L) >= 3).length}</b><small>letters known</small></div>
          <div><b>${Object.keys(D.words).length}</b><small>words spelled</small></div><div class="week">${week}</div></section>
        <p>Needs practice: <b>${hard}</b>. Tip: click a letter on the home screen to practice just that one.</p>
        <table><tr><th></th><th>Knows it</th><th>Starts-with</th><th>Trace big</th><th>Trace little</th><th>Spell</th><th>Hints</th></tr>${rows}</table>
        <h3>Settings</h3>
        <div class="grid">
          <label>Name <input id="n" value="${esc(NAME())}" maxlength="12"></label>
          <label>Pronounced <input id="s" value="${esc(SAY())}" maxlength="30"></label>
          <label>Voice <select id="v"><option value="">Auto (best: ${esc(cur ? cur.name : 'none')})</option>${vs.map(v => `<option ${v.name === D.settings.voiceName ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>
          <label>Speed <input id="r" type="range" min="0.6" max="1.1" step="0.05" value="${D.settings.rate}"></label>
          <label>Daily time limit (min, 0 = none) <input id="lim" type="number" min="0" max="120" value="${D.settings.limitMin}"></label>
          <label><input id="hv" type="checkbox" ${D.settings.hoverTrace ? 'checked' : ''}> Easy tracing (trackpad/mouse: no need to hold the button)</label>
          <label><input id="m" type="checkbox" ${D.settings.muted ? 'checked' : ''}> Mute voice</label>
          <label><input id="b3" type="checkbox" ${D.settings.buddy3d ? 'checked' : ''}> 3D pup as the game buddy (turn off if games feel slow)</label>
          <label class="wide">Extra spelling words (comma separated) <input id="cw" value="${esc((D.customWords || []).join(', '))}" placeholder="MAX, NANA, PAW"></label>
        </div>
        <p><button class="btn" id="test">🔊 Test voice</button> <button class="btn go" id="save">Save</button></p>
        <h3>Sticker sheet</h3>
        <p class="small">Load a sticker sheet picture from this laptop. It's cut into separate stickers here on your laptop. Click a sticker, then click a pup name to use it as that pup's picture. "Add all to sticker book" makes them Lavi's rewards.</p>
        <p><label class="btn small">📄 Load sticker sheet<input id="sheet" type="file" accept="image/*" hidden></label>
          Rows <input id="rows" type="number" min="1" max="10" value="5" class="num"> Columns <input id="cols" type="number" min="1" max="10" value="5" class="num">
          <button class="btn small warn" id="clrstk">Remove sheet stickers (${Pups.stickers().length})</button></p>
        <div id="sheetgrid" class="sheetgrid"></div>
        <div id="sheetact" class="sheetact" hidden>Use selected sticker as: ${Pups.keys.map(k => `<button class="btn small" data-assign="${k}">${Games.PUPS[k].name}</button>`).join('')}
          <button class="btn small go" id="addall">Add all to sticker book</button></div>
        <h3>Pup pictures</h3>
        <p class="small">Want the real Paw Patrol pups? Click a pup and pick a picture saved on this laptop. Pictures stay on this laptop (home use only).</p>
        <div class="picrow">${Pups.keys.map(k => `<div class="pupslot"><label title="Choose a picture"><span class="pupimg">${Pups.img(k)}</span><input type="file" accept="image/*" data-k="${k}" hidden></label>
          <b>${Games.PUPS[k].name}</b><button class="btn small" data-make3d="${k}">🧊 Make 3D</button><button class="btn small" data-clear="${k}">Use drawing</button></div>`).join('')}</div>
        <h3>Pup badges</h3>
        <p class="small">Load a picture of a badge you drew (photo, scan or saved image). Drag a box around the badge, then choose where each outfit wears it. Lavi sees them in 🐶 My Pup.</p>
        <p><label class="btn small">🖼 Load picture<input id="bfile" type="file" accept="image/*" hidden></label></p>
        <div id="badgelist" class="badgelist"></div>
        <table id="badgemap" class="badgemap"></table>
        <p><button class="btn small" id="exp">⬇ Backup progress</button> <label class="btn small">⬆ Restore backup<input id="imp" type="file" accept=".json" hidden></label>
           <button class="btn small warn" id="reset">Reset all progress</button></p>
        <p class="small">Voice: uses the browser's built-in voices. For the nicest free voice, open this in Microsoft Edge (Natural voices). Recorded/neural voice files are planned (see README).</p></main>`;
      const $ = id => document.getElementById(id);
      $('home').onclick = () => hub();
      const apply = () => {
        D.profile.name = $('n').value.trim() || D.profile.name; D.profile.say = $('s').value.trim() || D.profile.name;
        Object.assign(D.settings, { voiceName: $('v').value, rate: +$('r').value, muted: $('m').checked, hoverTrace: $('hv').checked, buddy3d: $('b3').checked, limitMin: Math.max(0, +$('lim').value || 0) });
        D.customWords = $('cw').value.toUpperCase().split(/[,\s]+/).map(w => w.replace(/[^A-Z]/g, '')).filter(w => w.length >= 2 && w.length <= 8);
        Store.save();
      };
      $('test').onclick = () => { apply(); Voice.say(`Hi ${SAY()}! Ready to play with the pups?`); };
      $('save').onclick = () => { apply(); hub(); };
      $('exp').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([Store.exportJSON()], { type: 'application/json' }));
        a.download = `pup-letters-${Store.dayKey()}.json`; a.click(); };
      $('imp').onchange = e => { const f = e.target.files[0]; if (!f) return; f.text().then(t => { try { Store.importJSON(t); location.reload(); } catch (err) { alert('That file could not be read.'); } }); };
      $app.querySelectorAll('.pupslot input').forEach(inp => inp.onchange = async () => {
        const f = inp.files[0]; if (!f) return;
        try { const url = await Pups.fromFile(f); if (Pups.setPic(inp.dataset.k, url)) inp.closest('.pupslot').querySelector('.pupimg').innerHTML = Pups.img(inp.dataset.k); }
        catch (e) { alert('That file is not a picture we can use.'); }
      });
      let tiles = [], sel = -1, lastFile = null;
      const showTiles = () => { $('sheetgrid').style.gridTemplateColumns = `repeat(${+$('cols').value || 5}, 72px)`;
        $('sheetgrid').innerHTML = tiles.map((t, i) => `<img src="${t}" data-i="${i}" class="${i === sel ? 'sel' : ''}">`).join('');
        $('sheetact').hidden = !tiles.length;
        $('sheetgrid').querySelectorAll('img').forEach(im => im.onclick = () => { sel = +im.dataset.i; showTiles(); }); };
      const cut = async () => { if (!lastFile) return; try { tiles = await Pups.sliceSheet(lastFile, Math.max(1, +$('rows').value || 5), Math.max(1, +$('cols').value || 5)); sel = -1; showTiles(); } catch (e) { alert('That file is not a picture we can use.'); } };
      $('sheet').onchange = () => { lastFile = $('sheet').files[0]; cut(); };
      $('rows').onchange = $('cols').onchange = cut;
      $app.querySelectorAll('[data-assign]').forEach(b => b.onclick = () => {
        if (sel < 0) return alert('Click a sticker first.');
        if (Pups.setPic(b.dataset.assign, tiles[sel])) { const slot = $app.querySelector(`.pupslot input[data-k="${b.dataset.assign}"]`); if (slot) slot.closest('.pupslot').querySelector('.pupimg').innerHTML = Pups.img(b.dataset.assign); b.textContent = '✓ ' + Games.PUPS[b.dataset.assign].name; }
      });
      $('addall').onclick = () => { if (Pups.saveStickers(Pups.stickers().concat(tiles))) { $('addall').textContent = `✓ Added ${tiles.length} stickers`; $('clrstk').textContent = `Remove sheet stickers (${Pups.stickers().length})`; } };
      $('clrstk').onclick = () => { if (confirm('Remove all sheet stickers from the sticker book?')) { Pups.saveStickers([]); D.stickers = D.stickers.filter(s => !s.startsWith('img:')); Store.save(); $('clrstk').textContent = 'Remove sheet stickers (0)'; } };
      $app.querySelectorAll('[data-make3d]').forEach(b => b.onclick = async () => {
        const k = b.dataset.make3d, src = Pups.picSrc(k);
        if (!src) return alert('First click the pup above and choose a picture, then press Make 3D.');
        const url = await Pups.editor3d(src);
        if (url && Pups.set3d(k, url)) b.closest('.pupslot').querySelector('.pupimg').innerHTML = Pups.img(k);
      });
      $app.querySelectorAll('[data-clear]').forEach(b => b.onclick = () => { Pups.setPic(b.dataset.clear, null); b.closest('.pupslot').querySelector('.pupimg').innerHTML = Pups.img(b.dataset.clear); });
      // ---------- pup badges ----------
      const OUTF = [['fire', '🚒 Firefighter'], ['build', '🚧 Builder'], ['police', '🚓 Police']], SPOTS = [['hat', 'Hat'], ['side', 'Both sides']];
      const drawBadges = () => {
        const L = Badges.list(), M = Badges.map();
        $('badgelist').innerHTML = L.length ? L.map((b, i) => `<span class="bthumb"><img src="${b.url}" alt=""><b>${i + 1}</b><button class="btn small warn" data-bdel="${b.id}" title="Delete">✕</button></span>`).join('')
          : '<p class="small">No badges yet.</p>';
        $('badgemap').innerHTML = `<tr><th></th>${SPOTS.map(s => `<th>${s[1]}</th>`).join('')}</tr>` + OUTF.map(([o, label]) => `<tr><td><b>${label}</b></td>${SPOTS.map(([s]) =>
          `<td><select data-bo="${o}" data-bs="${s}"><option value="">Its own badge</option>${L.map((b, i) => `<option value="${b.id}" ${(M[o] || {})[s] === b.id ? 'selected' : ''}>Badge ${i + 1}</option>`).join('')}</select></td>`).join('')}</tr>`).join('');
        $app.querySelectorAll('[data-bdel]').forEach(x => x.onclick = () => { if (confirm('Delete this badge?')) { Badges.remove(x.dataset.bdel); drawBadges(); } });
        $app.querySelectorAll('[data-bo]').forEach(x => x.onchange = () => Badges.assign(x.dataset.bo, x.dataset.bs, x.value));
      };
      $('bfile').onchange = async () => {
        const f = $('bfile').files[0]; $('bfile').value = ''; if (!f) return;
        const url = await Badges.editor(f);
        if (url && Badges.add(url)) drawBadges();
      };
      drawBadges();
      $('reset').onclick = () => { if (confirm('Erase all progress? This cannot be undone.')) { Store.reset(); location.reload(); } };
    });
  }

  // ---------- 3D interaction layer (works on drawings and on parent-loaded pictures) ----------
  // Cards tilt toward the pointer and the pup pops out of the card.
  document.addEventListener('pointermove', e => {
    const c = e.target.closest && e.target.closest('.pupcard, .stk.on, .piccard, .mcard.up');
    document.querySelectorAll('.tilted').forEach(t => { if (t !== c) { t.classList.remove('tilted'); t.style.removeProperty('--rx'); t.style.removeProperty('--ry'); } });
    if (!c) return;
    const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    c.classList.add('tilted'); c.style.setProperty('--rx', (-y * 22).toFixed(1) + 'deg'); c.style.setProperty('--ry', (x * 26).toFixed(1) + 'deg');
  });
  // The pup next to the instructions reacts: jump + spin when right, head tilt when wrong; clicking it makes it bark.
  const buddy = () => document.querySelector('#act .pupface');
  const react = cls => { const b = buddy(); if (!b) return;
    if (b.classList.contains('p3buddy')) { if (buddyPup) buddyPup.react(cls); return; }
    b.classList.remove('happy', 'oops'); void b.offsetWidth; b.classList.add(cls); setTimeout(() => b.classList.remove(cls), 1000); };
  document.addEventListener('pup-happy', () => react('happy'));
  document.addEventListener('pup-oops', () => react('oops'));
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('#act .pupface'); if (b && !b.classList.contains('p3buddy')) { Sfx.woof(); react('happy'); } });

  // Chrome loads voices asynchronously; touch the list early.
  if (window.speechSynthesis) { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => {}; }
  D.profile ? hub() : setup();
})();
