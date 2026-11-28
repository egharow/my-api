// Letter data: names, example words, stroke paths (0-100 box), unlock order.
const Letters = (() => {
  // Lavi's letters first (he already knows them), then the rest in friendly groups.
  const ORDER = 'LAVIPCSMTBDEOFGHNRUJKWYQXZ'.split('');
  const NAMES = { A:'ay',B:'bee',C:'see',D:'dee',E:'ee',F:'eff',G:'jee',H:'aitch',I:'eye',J:'jay',K:'kay',L:'ell',
    M:'em',N:'en',O:'oh',P:'pee',Q:'cue',R:'are',S:'ess',T:'tee',U:'you',V:'vee',W:'double you',X:'ex',Y:'why',Z:'zee' };
  const WORDS = { A:['apple','🍎'],B:['ball','⚽'],C:['cat','🐱'],D:['dog','🐶'],E:['elephant','🐘'],F:['fish','🐟'],
    G:['grapes','🍇'],H:['hat','🎩'],I:['ice cream','🍦'],J:['juice','🧃'],K:['kite','🪁'],L:['lion','🦁'],
    M:['moon','🌙'],N:['nest','🪺'],O:['octopus','🐙'],P:['pizza','🍕'],Q:['queen','👑'],R:['rainbow','🌈'],
    S:['sun','☀️'],T:['tree','🌳'],U:['umbrella','☂️'],V:['van','🚐'],W:['whale','🐳'],X:['x-ray','🩻'],
    Y:['yo-yo','🪀'],Z:['zebra','🦓'] };

  const arc = (cx, cy, rx, ry, a0, a1) => {
    const pts = [], n = Math.max(6, Math.ceil(Math.abs(a1 - a0) / 12));
    for (let i = 0; i <= n; i++) {
      const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180;
      pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
    }
    return pts;
  };
  const P = [[25,10],[52,10]], bowlP = [...arc(52,32,26,22,-90,90),[25,54]];
  const STROKES = {
    A: [[[50,10],[18,90]], [[50,10],[82,90]], [[30,62],[70,62]]],
    B: [[[25,10],[25,90]], [[25,10],[55,10],...arc(55,30,22,20,-90,90),[25,50]], [[25,50],[58,50],...arc(58,70,24,20,-90,90),[25,90]]],
    C: [arc(55,50,33,40,-40,-320)],
    D: [[[25,10],[25,90]], [[25,10],[45,10],...arc(45,50,35,40,-90,90),[25,90]]],
    E: [[[25,10],[25,90]], [[25,10],[75,10]], [[25,50],[65,50]], [[25,90],[75,90]]],
    F: [[[25,10],[25,90]], [[25,10],[75,10]], [[25,50],[65,50]]],
    G: [[...arc(50,50,35,40,-40,-360),[55,50]]],
    H: [[[25,10],[25,90]], [[75,10],[75,90]], [[25,50],[75,50]]],
    I: [[[50,10],[50,90]], [[30,10],[70,10]], [[30,90],[70,90]]],
    J: [[[65,10],[65,65],...arc(45,65,20,25,0,160)]],
    K: [[[25,10],[25,90]], [[75,10],[25,52]], [[40,40],[75,90]]],
    L: [[[25,10],[25,90]], [[25,90],[75,90]]],
    M: [[[20,90],[20,10],[50,60],[80,10],[80,90]]],
    N: [[[25,90],[25,10],[75,90],[75,10]]],
    O: [arc(50,50,33,40,-90,-450)],
    P: [[[25,10],[25,90]], [...P, ...bowlP]],
    Q: [arc(50,50,33,40,-90,-450), [[58,68],[80,92]]],
    R: [[[25,10],[25,90]], [...P, ...bowlP], [[45,54],[75,90]]],
    S: [[...arc(50,30,25,20,-30,-270), ...arc(50,70,28,20,-90,150)]],
    T: [[[20,10],[80,10]], [[50,10],[50,90]]],
    U: [[[25,10],[25,55],...arc(50,55,25,35,180,0),[75,10]]],
    V: [[[20,10],[50,90],[80,10]]],
    W: [[[10,10],[30,90],[50,35],[70,90],[90,10]]],
    X: [[[20,10],[80,90]], [[80,10],[20,90]]],
    Y: [[[20,10],[50,50]], [[80,10],[50,50],[50,90]]],
    Z: [[[20,10],[80,10],[20,90],[80,90]]],
  };

  // Lowercase: top line 8, midline 42, baseline 78, descender 98.
  const bowl = (cx) => arc(cx, 60, 20, 18, -15, -375);            // a/d/g/q bowl (counter-clockwise)
  const back = (cx) => arc(cx, 60, 18, 18, 180, 540);             // b/p bowl (clockwise)
  const hump = (x0, cx, rx, x1) => [[x0, 58], ...arc(cx, 58, rx, 16, 180, 360), [x1, 78]];
  const LOWER = {
    a: [bowl(46), [[66,42],[66,78]]],
    b: [[[30,8],[30,78]], back(48)],
    c: [arc(50,60,20,18,-40,-320)],
    d: [bowl(46), [[66,8],[66,78]]],
    e: [[[30,60],[70,60], ...arc(50,60,20,18,0,-320)]],
    f: [[...arc(52,20,12,12,-30,-180),[40,78]], [[28,44],[56,44]]],
    g: [arc(46,58,20,16,-15,-375), [[66,42],[66,88],...arc(48,88,18,10,0,160)]],
    h: [[[30,8],[30,78]], hump(30,48,18,66)],
    i: [[[50,42],[50,78]], [[50,26],[50,28.5]]],
    j: [[[56,42],[56,88],...arc(42,88,14,10,0,160)], [[56,26],[56,28.5]]],
    k: [[[32,8],[32,78]], [[64,42],[32,64]], [[44,56],[66,78]]],
    l: [[[50,8],[50,78]]],
    m: [[[22,42],[22,78]], hump(22,35,13,48), hump(48,61,13,74)],
    n: [[[30,42],[30,78]], hump(30,48,18,66)],
    o: [arc(50,60,20,18,-90,-450)],
    p: [[[30,42],[30,98]], back(48)],
    q: [bowl(46), [[66,42],[66,98]]],
    r: [[[34,42],[34,78]], [[34,58],...arc(50,58,16,14,180,320)]],
    s: [[...arc(50,51,16,9,-30,-270), ...arc(50,69,18,9,-90,150)]],
    t: [[[46,16],[46,72],...arc(56,72,10,6,180,30)], [[30,42],[62,42]]],
    u: [[[30,42],[30,62],...arc(48,62,18,16,180,0)], [[66,42],[66,78]]],
    v: [[[28,42],[50,78],[72,42]]],
    w: [[[18,42],[32,78],[50,50],[68,78],[82,42]]],
    x: [[[30,42],[70,78]], [[70,42],[30,78]]],
    y: [[[30,42],[50,78]], [[70,42],[38,98]]],
    z: [[[30,42],[70,42],[30,78],[70,78]]],
  };

  function resample(pts, step) {
    const out = [pts[0].slice()];
    let carry = 0;
    for (let i = 1; i < pts.length; i++) {
      let [x0, y0] = pts[i - 1]; const [x1, y1] = pts[i];
      let seg = Math.hypot(x1 - x0, y1 - y0);
      while (carry + seg >= step) {
        const t = (step - carry) / seg;
        x0 += (x1 - x0) * t; y0 += (y1 - y0) * t;
        out.push([x0, y0]);
        seg = Math.hypot(x1 - x0, y1 - y0); carry = 0;
      }
      carry += seg;
    }
    const last = pts[pts.length - 1], e = out[out.length - 1];
    if (Math.hypot(last[0] - e[0], last[1] - e[1]) > 0.5) out.push(last.slice());
    return out;
  }

  // Unlocked letters grow as Lavi masters the current ones.
  function pool() {
    let n = 4;
    while (n < 26) {
      const mastered = ORDER.slice(0, n).filter(L => Store.total(L) >= 3).length;
      if (mastered >= n - 2) n++; else break;
    }
    return ORDER.slice(0, n);
  }
  function pick(skill, avoid) {
    const p = pool();
    const w = p.map(L => L === avoid ? 0 : Math.max(0.5, 6 - ((Store.data().letters[L] || {})[skill] || 0)));
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < p.length; i++) { r -= w[i]; if (r <= 0) return p[i]; }
    return p[0];
  }
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function distractors(L, n) {
    const rest = ORDER.filter(x => x !== L);
    const p = pool().filter(x => x !== L);
    const src = shuffle(p).concat(shuffle(rest.filter(x => !p.includes(x))));
    return src.slice(0, n);
  }
  return { ORDER, NAMES, WORDS, strokes: (L, lower) => lower ? LOWER[L.toLowerCase()] : STROKES[L], resample, pool, pick, shuffle, distractors };
})();
