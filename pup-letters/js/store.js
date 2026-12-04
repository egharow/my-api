// Local-only progress storage (localStorage). Nothing leaves the device.
const Store = (() => {
  const KEY = 'pupLetters.v1';
  const fresh = () => ({
    profile: null,            // {name, say}
    letters: {},              // L -> {rec, trace, sound, spell, lower, hints, seen}
    words: {},                // WORD -> times spelled
    log: [],                  // {ts, activity, item, result}
    days: {},                 // 'YYYY-MM-DD' -> ms played
    treats: 0, badges: [], stickers: [], customWords: [],
    settings: { voiceName: '', rate: 0.85, pitch: 1.1, muted: false, limitMin: 20, hoverTrace: true, pupOutfit: 'none', buddy3d: true },
  });
  let d;
  function load() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) {}
    d = Object.assign(fresh(), s);
    d.settings = Object.assign(fresh().settings, s.settings || {}); // migrate new settings
  }
  load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {} };
  const dayKey = (t = new Date()) => t.toLocaleDateString('en-CA');
  const letter = (L) => (d.letters[L] = Object.assign({ rec: 0, trace: 0, sound: 0, spell: 0, lower: 0, hints: 0, seen: 0 }, d.letters[L]));
  const total = (L) => { const l = d.letters[L]; return l ? (l.rec || 0) + (l.trace || 0) + (l.sound || 0) + (l.spell || 0) : 0; };

  return {
    data: () => d, save, letter, total, dayKey,
    score(L, skill, result) {
      const l = letter(L);
      l[skill] = Math.min(5, (l[skill] || 0) + (result === 'first' ? 1 : 0.5));
      l.seen++; if (result !== 'first') l.hints++;
      save();
    },
    log(activity, item, result) {
      d.log.push({ ts: Date.now(), activity, item, result });
      if (d.log.length > 2000) d.log.splice(0, d.log.length - 2000);
      save();
    },
    addTime(ms) { const k = dayKey(); d.days[k] = (d.days[k] || 0) + ms; save(); },
    todayMs: () => d.days[dayKey()] || 0,
    streak() {
      let n = 0; const t = new Date();
      if (!d.days[dayKey(t)]) t.setDate(t.getDate() - 1); // today not played yet: count up to yesterday
      while (d.days[dayKey(t)]) { n++; t.setDate(t.getDate() - 1); }
      return n;
    },
    exportJSON: () => JSON.stringify(d, null, 1),
    importJSON(txt) { const o = JSON.parse(txt); if (!o || typeof o !== 'object') throw new Error('bad file'); localStorage.setItem(KEY, JSON.stringify(o)); load(); },
    reset() { d = fresh(); save(); },
  };
})();
