// Local-only progress storage (localStorage). Nothing leaves the device.
const Store = (() => {
  const KEY = 'pupLetters.v1';
  const fresh = () => ({
    profile: null,            // {name, say, buddy}
    letters: {},              // L -> {rec, trace, spell, hints, seen}
    words: {},                // WORD -> times spelled
    log: [],                  // {ts, activity, item, result}
    treats: 0,
    badges: [],
    settings: { voiceName: '', rate: 0.85, pitch: 1.15, muted: false },
  });
  let d;
  try { d = Object.assign(fresh(), JSON.parse(localStorage.getItem(KEY) || '{}')); }
  catch (e) { d = fresh(); }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {} };

  const letter = (L) => d.letters[L] || (d.letters[L] = { rec: 0, trace: 0, spell: 0, hints: 0, seen: 0 });
  const total = (L) => { const l = d.letters[L]; return l ? l.rec + l.trace + l.spell : 0; };

  return {
    data: () => d,
    save,
    letter, total,
    record(activity, item, result, skill, letterKey) {
      const gain = result === 'first' ? 1 : 0.5;
      if (letterKey) {
        const l = letter(letterKey);
        l[skill] = Math.min(5, l[skill] + gain);
        l.seen++;
        if (result !== 'first') l.hints++;
      }
      d.log.push({ ts: Date.now(), activity, item, result });
      if (d.log.length > 1000) d.log.splice(0, d.log.length - 1000);
      save();
    },
    reset() { d = fresh(); save(); },
  };
})();
