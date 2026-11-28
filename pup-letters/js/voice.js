// Voice layer. TODO(replace-voice): swap browser speech for recorded/neural audio files.
// To use files: put them in audio/ and map text -> file in Voice.files, e.g.
//   Voice.files['Great job!'] = 'audio/great-job.mp3';
// Anything not in Voice.files falls back to the browser's speech synthesis.
const Voice = (() => {
  const files = {};
  let cur = null;
  const synth = window.speechSynthesis;
  const GOOD = [/natural/i, /neural/i, /online/i, /aria/i, /jenny/i, /samantha/i, /google us english/i,
                /ava/i, /allison/i, /karen/i, /moira/i, /zira/i];

  function voices() { return synth ? synth.getVoices().filter(v => /^en/i.test(v.lang)) : []; }
  function best() {
    const s = Store.data().settings, vs = voices();
    if (s.voiceName) { const v = vs.find(v => v.name === s.voiceName); if (v) return v; }
    for (const re of GOOD) { const v = vs.find(v => re.test(v.name)); if (v) return v; }
    return vs.find(v => /en-US/i.test(v.lang)) || vs[0] || null;
  }
  function say(text, opts = {}) {
    const s = Store.data().settings;
    stop();
    if (s.muted) return Promise.resolve();
    return new Promise(resolve => {
      if (files[text]) {
        const a = new Audio(files[text]); cur = a;
        a.onended = a.onerror = () => resolve(); a.play().catch(resolve); return;
      }
      if (!synth) return resolve();
      const u = new SpeechSynthesisUtterance(text);
      const v = best(); if (v) u.voice = v;
      u.rate = opts.rate || s.rate; u.pitch = opts.pitch || s.pitch;
      u.onend = u.onerror = () => resolve();
      synth.speak(u);
      setTimeout(resolve, 9000); // never hang the game
    });
  }
  function stop() { if (synth) synth.cancel(); if (cur) { cur.pause(); cur = null; } }
  return { say, stop, voices, files };
})();

// Tiny synthesized sound effects (no files needed).
const Sfx = (() => {
  let ctx;
  function tone(freq, t0, dur, type = 'sine', vol = 0.15) {
    if (Store.data().settings.muted) return;
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, ctx.currentTime + t0);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t0 + dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(ctx.currentTime + t0); o.stop(ctx.currentTime + t0 + dur);
  }
  return {
    pop() { try { tone(660, 0, 0.1, 'triangle'); tone(990, 0.05, 0.12, 'triangle'); } catch (e) {} },
    win() { try { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.25, 'triangle')); } catch (e) {} },
    oops() { try { tone(300, 0, 0.15, 'sine', 0.1); tone(250, 0.12, 0.18, 'sine', 0.1); } catch (e) {} },
    tap() { try { tone(520, 0, 0.06, 'square', 0.05); } catch (e) {} },
  };
})();
