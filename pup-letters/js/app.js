// App shell: setup, hub, session runner, rewards, parent dashboard.
(() => {
  const $app = document.getElementById('app');
  const D = Store.data();
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const NAME = () => D.profile ? D.profile.name : '';
  const SAY = () => D.profile ? (D.profile.say || D.profile.name) : '';
  let cleanup = () => {};

  const SKILL = { meet: 'rec', trace: 'trace', pop: 'rec', keyboard: 'rec', spell: 'spell' };
  const BADGES = [
    { id: 'trace1', label: 'First Trace', icon: '✏️', ok: () => Object.values(D.letters).some(l => l.trace > 0) },
    { id: 'name', label: 'Name Master', icon: '🏅', ok: () => D.profile && D.profile.name.toUpperCase().split('').filter(c => /[A-Z]/.test(c)).every(c => Store.total(c) >= 3) },
    { id: 'speller', label: 'Super Speller', icon: '🔤', ok: () => Object.keys(D.words).length >= 3 },
    { id: 'pop', label: 'Balloon Pro', icon: '🎈', ok: () => D.log.filter(x => x.activity === 'pop').length >= 10 },
    { id: 'treats25', label: '25 Treats', icon: '🦴', ok: () => D.treats >= 25 },
    { id: 'half', label: 'Half the ABCs', icon: '⭐', ok: () => Letters.ORDER.filter(L => Store.total(L) >= 3).length >= 13 },
  ];
  function newBadges() {
    const got = [];
    BADGES.forEach(b => { if (!D.badges.includes(b.id) && b.ok()) { D.badges.push(b.id); got.push(b); } });
    Store.save(); return got;
  }
  const stars = L => Math.min(3, Math.floor(Store.total(L) / 2.5));

  function go(fn) { cleanup(); cleanup = () => {}; Voice.stop(); fn(); }

  // ---------- Setup ----------
  function setup() {
    $app.innerHTML = `<div class="card setup"><h1>🐾 Pup Letters</h1><p>Who is playing?</p>
      <label>Name <input id="n" value="Lavi"></label>
      <label>How it sounds <input id="s" value="Lah-vee"></label>
      <p class="small">Tip: spell it how it should be said, like "Lah-vee". Change it later in Grown-ups.</p>
      <button class="btn go big" id="start">Let's go!</button></div>`;
    document.getElementById('start').onclick = () => {
      D.profile = { name: document.getElementById('n').value.trim() || 'Friend', say: document.getElementById('s').value.trim() || document.getElementById('n').value.trim(), buddy: 'chase' };
      Store.save(); Voice.say(`Hi ${SAY()}! Let's play with the pups!`); hub();
    };
  }

  // ---------- Hub ----------
  function hub() {
    go(() => {
      const P = Games.PUPS;
      $app.innerHTML = `<header><b class="logo">🐾 Pup Letters</b><span class="hi">Hi ${esc(NAME())}!</span>
        <span class="treats">🦴 ${D.treats}</span><button class="btn small" id="parent">👪 Grown-ups</button></header>
        <main class="hub"><button class="btn go play" id="play">▶ Play!</button>
        <div class="pups">${Object.keys(P).map(k => `<button class="pupcard" data-k="${k}" style="--c:${P[k].color}"><span>${P[k].emoji}</span><b>${P[k].name}</b><small>${P[k].job}</small></button>`).join('')}</div>
        <div class="map">${Letters.ORDER.slice().sort().map(L => `<button class="mapl ${Letters.pool().includes(L) ? '' : 'locked'}" data-l="${L}">${L}<i>${'★'.repeat(stars(L))}${'☆'.repeat(3 - stars(L))}</i></button>`).join('')}</div>
        <div class="shelf">${BADGES.map(b => `<span class="badge ${D.badges.includes(b.id) ? 'on' : ''}" title="${b.label}">${b.icon}<small>${b.label}</small></span>`).join('')}</div></main>`;
      document.getElementById('parent').onclick = parent;
      document.getElementById('play').onclick = () => session(['meet', 'trace', 'pop', 'keyboard', 'spell', 'trace']);
      const map = { chase: 'meet', marshall: 'trace', skye: 'pop', zuma: 'spell', everest: 'keyboard' };
      $app.querySelectorAll('.pupcard').forEach(c => c.onclick = () => { const k = map[c.dataset.k]; session(Array(k === 'spell' ? 2 : 3).fill(k)); });
      $app.querySelectorAll('.mapl').forEach(b => b.onclick = () => session(['meet', 'trace'], b.dataset.l));
    });
  }

  // ---------- Session runner ----------
  function session(plan, fixed) {
    go(() => {
      let i = 0, earned = 0, last = null;
      const kind = plan[0], again = () => session(plan, fixed);
      const next = () => {
        if (i >= plan.length) return reward(earned, again);
        const act = plan[i], L = fixed || Letters.pick(SKILL[act], last); last = L;
        $app.innerHTML = `<header><button class="btn small" id="home">🏠</button><div class="dots">${plan.map((_, j) => `<i class="${j < i ? 'on' : j === i ? 'now' : ''}"></i>`).join('')}</div><span class="treats">🦴 ${D.treats}</span></header><main id="act"></main>`;
        document.getElementById('home').onclick = hub;
        const el = document.getElementById('act');
        cleanup = Games[act](el, L, result => {
          if (act !== 'spell') Store.record(act, L, result, SKILL[act], L); else Store.record('spell', 'word', result);
          D.treats++; earned++; Store.save(); i++; cleanup(); cleanup = () => {}; next();
        });
      };
      next();
    });
  }

  function reward(earned, again) {
    const got = newBadges();
    $app.innerHTML = `<main class="reward"><div class="confetti">${'🎉⭐🦴🐾🎈'.repeat(6).split(/(?:)/u).map((c, i) => `<i style="left:${(i * 37) % 100}%;animation-delay:${(i % 7) * 0.3}s">${c}</i>`).join('')}</div>
      <h1>Mission complete!</h1><p class="bigp">Great job, ${esc(NAME())}!</p><p class="bigp">🦴 +${earned}</p>
      ${got.map(b => `<p class="newbadge">${b.icon} New badge: ${b.label}!</p>`).join('')}
      <button class="btn go big" id="again">Play again</button> <button class="btn big" id="home">🏠 Home</button></main>`;
    Sfx.win(); Voice.say(`Mission complete! Great job, ${SAY()}! You earned ${earned} pup treats!`);
    document.getElementById('again').onclick = again; document.getElementById('home').onclick = hub;
  }

  // ---------- Parent dashboard ----------
  function parent() {
    const a = 3 + Math.floor(Math.random() * 6), b = 3 + Math.floor(Math.random() * 6);
    const gate = document.createElement('div'); gate.className = 'modal';
    gate.innerHTML = `<div class="card"><h2>Grown-ups only</h2><p>What is ${a} + ${b}?</p><input id="ans" type="number"> <button class="btn go" id="ok">OK</button> <button class="btn" id="x">Cancel</button></div>`;
    document.body.appendChild(gate);
    gate.querySelector('#x').onclick = () => gate.remove();
    gate.querySelector('#ok').onclick = () => { if (+gate.querySelector('#ans').value === a + b) { gate.remove(); dashboard(); } else gate.querySelector('p').textContent = 'Try again: ' + a + ' + ' + b; };
  }
  function dashboard() {
    go(() => {
      const rows = Letters.ORDER.slice().sort().map(L => { const l = D.letters[L] || { rec: 0, trace: 0, spell: 0, hints: 0 };
        return `<tr><td>${L}</td><td>${bar(l.rec)}</td><td>${bar(l.trace)}</td><td>${bar(l.spell)}</td><td>${l.hints}</td></tr>`; }).join('');
      const bar = v => `<span class="bar"><i style="width:${v * 20}%"></i></span>`;
      const hard = Object.entries(D.letters).filter(([, l]) => l.hints > 0).sort((a, b) => b[1].hints - a[1].hints).slice(0, 5).map(([L]) => L).join(', ') || '—';
      const days = new Set(D.log.map(x => new Date(x.ts).toDateString())).size;
      const voices = Voice.voices();
      $app.innerHTML = `<header><button class="btn small" id="home">🏠</button><b>Grown-ups: ${esc(NAME())}'s progress</b></header>
        <main class="dash"><p>Activities done: <b>${D.log.length}</b> · Days played: <b>${days}</b> · Treats: <b>${D.treats}</b> · Letters unlocked: <b>${Letters.pool().length}/26</b></p>
        <p>Needs practice: <b>${hard}</b></p>
        <table><tr><th></th><th>Know it</th><th>Trace</th><th>Spell</th><th>Hints</th></tr>${rows}</table>
        <h3>Settings</h3>
        <label>Name <input id="n" value="${esc(NAME())}"></label> <label>Pronounced <input id="s" value="${esc(SAY())}"></label>
        <label>Voice <select id="v"><option value="">Auto (best available)</option>${voices.map(v => `<option ${v.name === D.settings.voiceName ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>
        <label>Speed <input id="r" type="range" min="0.6" max="1.1" step="0.05" value="${D.settings.rate}"></label>
        <label><input id="m" type="checkbox" ${D.settings.muted ? 'checked' : ''}> Mute voice</label>
        <p><button class="btn" id="test">🔊 Test voice</button> <button class="btn go" id="save">Save</button> <button class="btn warn" id="reset">Reset all progress</button></p>
        <p class="small">Voice note: currently using the browser's built-in voice. Planned: replace with recorded/neural voice files (see README).</p></main>`;
      document.getElementById('home').onclick = hub;
      const apply = () => { D.profile.name = document.getElementById('n').value.trim() || D.profile.name; D.profile.say = document.getElementById('s').value.trim() || D.profile.name;
        D.settings.voiceName = document.getElementById('v').value; D.settings.rate = +document.getElementById('r').value; D.settings.muted = document.getElementById('m').checked; Store.save(); };
      document.getElementById('test').onclick = () => { apply(); Voice.say(`Hi ${SAY()}! Ready to play with the pups?`); };
      document.getElementById('save').onclick = () => { apply(); hub(); };
      document.getElementById('reset').onclick = () => { if (confirm('Erase all progress?')) { Store.reset(); location.reload(); } };
    });
  }

  if (window.speechSynthesis) speechSynthesis.getVoices();
  D.profile ? hub() : setup();
})();
