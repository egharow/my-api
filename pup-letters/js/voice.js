// Voice layer.
// TODO(replace-voice): swap browser speech for recorded/neural audio files.
//   Put files in audio/ and map text -> file, e.g. Voice.files['Great job!'] = 'audio/great-job.mp3';
//   Anything not in Voice.files falls back to the browser's speech synthesis.
// Best free voices today: Microsoft Edge "… Online (Natural)" voices (Ava, Jenny, Aria), then Chrome "Google US English", then macOS "Samantha".
const Voice = (() => {
  const files = {};
  const synth = window.speechSynthesis;
  let gen = 0, audio = null, utter = null; // keep utterance referenced (Chrome GC bug drops onend)
  const PREF = [/(Ava|Jenny|Aria|Emma|Michelle).*Natural/i, /Natural/i, /Google US English/i, /Samantha/i, /Ava/i, /Allison/i, /Karen/i, /Moira/i, /Zira/i];

  const voices = () => synth ? synth.getVoices().filter(v => /^en/i.test(v.lang)) : [];
  function best() {
    const want = Store.data().settings.voiceName, vs = voices();
    if (want) { const v = vs.find(v => v.name === want); if (v) return v; }
    for (const re of PREF) { const v = vs.find(v => re.test(v.name) && /en-US/i.test(v.lang)) || vs.find(v => re.test(v.name)); if (v) return v; }
    return vs.find(v => /en-US/i.test(v.lang)) || vs[0] || null;
  }
  function speak(text, g) {
    const s = Store.data().settings;
    return new Promise(resolve => {
      if (s.muted || g !== gen) return resolve();
      document.body.classList.add('talking');
      const done = () => { if (g === gen) document.body.classList.remove('talking'); resolve(); };
      setTimeout(done, 1500 + text.length * 120); // never hang
      if (files[text]) { audio = new Audio(files[text]); audio.onended = audio.onerror = done; audio.play().catch(done); return; }
      if (!synth) return done();
      setTimeout(() => { // tiny gap after cancel(): Chrome sometimes drops an utterance spoken immediately
        if (g !== gen) return done();
        utter = new SpeechSynthesisUtterance(text);
        const v = best(); if (v) utter.voice = v;
        utter.rate = s.rate; utter.pitch = s.pitch;
        utter.onend = utter.onerror = done;
        synth.speak(utter);
      }, 60);
    });
  }
  function stop() { gen++; document.body.classList.remove('talking'); if (synth) synth.cancel(); if (audio) { audio.pause(); audio = null; } }
  function say(text) { stop(); return speak(text, gen); }
  async function seq(...texts) { stop(); const g = gen; for (const t of texts) { if (g !== gen) return; await speak(t, g); } }
  return { say, seq, stop, voices, best, files };
})();

// Tiny synthesized sound effects (no files needed).
const Sfx = (() => {
  let ctx;
  function tone(freq, t0, dur, type = 'sine', vol = 0.15) {
    if (Store.data().settings.muted) return;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = freq;
      g.gain.setValueAtTime(vol, ctx.currentTime + t0);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t0 + dur);
      o.connect(g); g.connect(ctx.destination);
      o.start(ctx.currentTime + t0); o.stop(ctx.currentTime + t0 + dur);
    } catch (e) {}
  }
  function sweep(f0, f1, t0, dur) {
    if (Store.data().settings.muted) return;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      o.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 900;
      o.frequency.setValueAtTime(f0, ctx.currentTime + t0); o.frequency.exponentialRampToValueAtTime(f1, ctx.currentTime + t0 + dur);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t0); g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t0 + dur);
      o.connect(f); f.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + t0); o.stop(ctx.currentTime + t0 + dur);
    } catch (e) {}
  }
  return {
    pop() { tone(660, 0, 0.1, 'triangle'); tone(990, 0.05, 0.12, 'triangle'); },
    woof() { sweep(380, 170, 0, 0.13); sweep(420, 190, 0.17, 0.15); },
    win() { document.dispatchEvent(new Event('pup-happy')); [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.25, 'triangle')); },
    oops() { document.dispatchEvent(new Event('pup-oops')); tone(300, 0, 0.15, 'sine', 0.1); tone(250, 0.12, 0.18, 'sine', 0.1); },
    tap() { tone(520, 0, 0.06, 'square', 0.04); },
    flip() { tone(440, 0, 0.08, 'triangle', 0.08); },
  };
})();
