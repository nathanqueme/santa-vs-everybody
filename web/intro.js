// ---- before each level ------------------------------------------------------
// The camera goes round the ring from high up, the level's number stands over it in big letters, a
// short tune plays, and then the camera drops to the opponent. The last level gets the full show.
// `pre` is how long the turn lasts before Blood's own introduction, three seconds more, takes over.
const SHOWS = {
  2: { n: 1, pre: 2.2, hue: [0.05, 0.42, 0.12], name: "The Elves", kick: "Easy" },
  4: { n: 2, pre: 2.2, hue: [1.0, 0.27, 0.01], name: "The Reindeer", kick: "Medium" },
  1: { n: 3, pre: 4.3, hue: [0.78, 0.03, 0.04], name: "The Kids", kick: "Extremely hard", last: true },
};
const SLAM = 4.05; // when the last level says who it is, on a downbeat
let show = null, blind = false, tuneOf = null;
const ramp = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t, chance = (k) => { const s = Math.sin(k * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

function present(foe) {
  const s = SHOWS[foe]; hushTune(); if (!s) return;
  show = { ...s, foe, t: 0, since: 0, told: 0 };
  document.body.classList.add("show"); document.body.classList.toggle("finale", !!s.last);
  score(s.n);
}
function curtain() { show = null; document.body.classList.remove("show", "finale"); $("intro").className = ""; for (const l of layers[4]) if (l) l.n = 0; }
// Straight to the bell: Blood's introduction runs on without being drawn.
function skip() {
  if (!show || show.t < 0.5) return;
  hushTune(); curtain(); blind = true;
  for (let i = 0; i < 80 && last[0] === INTRO; i++) X.sr_frame(H, 0.05, innerWidth / innerHeight);
  blind = false; taps.length = 0;
}
// Called once a frame, before Blood's.
function direct(dt) {
  if (!show) return;
  show.t += dt; show.since += dt;
  // Blood's introduction is three seconds long; starting it again keeps it waiting.
  if (show.t < show.pre ? show.since > 2.6 : !show.told) { show.since = 0; if (show.t >= show.pre) show.told = 1; X.sr_tell(H, 0); }
  if (show.told && last[0] !== INTRO && show.since > 0.2) return curtain();
  const e = $("intro"), first = show.last && show.t < SLAM;
  text("kick", first ? "" : show.kick); text("name", first ? show.kick : show.name);
  const c = show.t < 0.35 ? "" : first ? "on" : show.last ? "on slam" : "on up"; if (e.className !== c) e.className = c;
  deco(show);
}

// Takes the camera Blood chose and puts ours in its place, handing it back at the end.
function film(x) {
  if (!show) return;
  const { t, pre, last: big } = show, tall = x[39] < 1, eye = [x[32], x[33], x[34]], f = [x[44], x[45], x[46]];
  const back = ramp(pre - 0.1, pre + 1.15, t); if (back >= 1) return;
  const u = Math.min(t / (pre + 0.6), 1), r = (big ? lerp(14.5, 10.4, ramp(0, 0.9, u)) : 11.2) * (tall ? 1.12 : 1), y = big ? lerp(7.6, 4.4, ramp(0, 0.9, u)) : lerp(5.6, 4.6, u);
  const a = -2.72 - (1 - u) * (big ? 3.0 : 2.3);
  const from = [r * Math.sin(a), y, r * Math.cos(a)], at = [0, big ? 3.0 : 2.5, 0];
  for (let k = 0; k < 3; k++) { from[k] = lerp(from[k], eye[k], back); at[k] = lerp(at[k], eye[k] + f[k] * 2.6, back); }
  if (big) { const q = Math.max(0, 1 - Math.abs(t - SLAM - 0.18) / 0.35) * 0.07; at[0] += q * Math.sin(t * 90); at[1] += q * Math.sin(t * 71); }
  const F = aim(x, from, at, x[43], x[39]); show.R = [...x.subarray(36, 39)]; show.B = F.map((k) => -k);
}
// Points the camera in `x` from one place at another; `h` is how wide it sees, up and down.
function aim(x, from, at, h, aspect) {
  const unit = (v) => { const l = Math.hypot(...v); return v.map((k) => k / l); }, cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const F = unit(at.map((k, i) => k - from[i])), R = unit(cross(F, [0, 1, 0])), U = cross(R, F), N = 0.1, Z = 420, A = (Z + N) / (Z - N), D = 2 * Z * N / (Z - N);
  const rows = [R.map((k) => k / (h * aspect)), U.map((k) => k / h), F.map((k) => k * A), F];
  rows.forEach((v, i) => { for (let k = 0; k < 3; k++) x[k * 4 + i] = v[k]; x[12 + i] = -dot(v, from) - (i === 2 ? D : 0); });
  x.set(from, 32); x.set(R, 36); x.set(U, 40); x.set(F, 44); x[39] = aspect; x[43] = h; return F;
}

// ---- what stands and flies over the ring
const GLYPH = { L: [[0, 1, 0, 0], [0, 0, 0.62, 0]], V: [[0, 1, 0.36, 0], [0.72, 1, 0.36, 0]], 1: [[0.3, 1, 0.3, 0], [0.04, 0.78, 0.3, 1], [0, 0, 0.6, 0]], 2: [[0, 1, 0.62, 1], [0.62, 1, 0.62, 0.5], [0.62, 0.5, 0, 0.5], [0, 0.5, 0, 0], [0, 0, 0.62, 0]], 3: [[0, 1, 0.62, 1], [0.12, 0.5, 0.62, 0.5], [0, 0, 0.62, 0], [0.62, 1, 0.62, 0]] };
const S_BOX = 0, S_BLOB = 6, PLAIN = 0, SNOWY = 1, GLOW = 5;
const BRIGHT = [[1.0, 0.12, 0.08], [1.0, 0.66, 0.14], [0.12, 0.85, 0.25], [0.25, 0.5, 1.0], [1.0, 0.35, 0.7]];
function deco({ t, pre, n, hue, last: big, R = [1, 0, 0], B = [0, 0, 1] }) {
  const out = {}, put = (s, p, X, Y, Z, half, bevel, c, m) => (out[s] ??= []).push(...p, ...X, ...Y, ...Z, ...half, bevel, ...c, m);
  const turn = (a, b) => { const c = Math.cos(a), s = Math.sin(a), d = Math.cos(b), e = Math.sin(b); return [[c, 0, -s], [s * e, d, c * e], [s * d, -e, c * d]]; };
  // Letters, always facing the camera, upright.
  const l = Math.hypot(R[0], R[2]) || 1, X = [R[0] / l, 0, R[2] / l], Z = [-X[2], 0, X[0]], Y = [0, 1, 0];
  if (Z[0] * B[0] + Z[2] * B[2] < 0) Z.forEach((k, i) => { Z[i] = -k; });
  const narrow = innerWidth < innerHeight, size = (big ? 2.7 : 2.0) * (narrow ? 0.72 : 1), word = ["L", "V", "L", "" + n], wide = [0.62, 0.72, 0.62, 0.62], gaps = [0.36, 0.36, 0.66];
  let at = -(wide.reduce((a, b) => a + b) + gaps.reduce((a, b) => a + b)) / 2;
  const gone = ramp(pre - 0.15, pre + 0.45, t);
  word.forEach((g, i) => {
    const s = t - 0.25 - i * (big ? 0.27 : 0.16), q = Math.max(0, Math.min(1, s / 0.42)), land = q < 1 ? (1 - q * q) * 9 : Math.abs(Math.sin((s - 0.42) * 9)) * 0.35 * Math.exp(-(s - 0.42) * 5);
    const k = size * (1 - gone) * (i === 3 ? 1.12 : 1);
    if (s > 0 && k > 0.02) for (const [x0, y0, x1, y1] of GLYPH[g]) {
      const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, mx = (at + (x0 + x1) / 2) * size, my = (y0 + y1) / 2 * k + (big ? 3.0 : 2.9) + land + gone * 3;
      const P = [X[0] * mx, my, X[2] * mx], along = [X[0] * ux, uy, X[2] * ux], over = [-X[0] * uy, ux, -X[2] * uy];
      put(S_BOX, P, along, over, Z, [(len / 2 + 0.12) * k, 0.135 * k, 0.17 * k], 0.06 * k, hue, PLAIN);
      // Snow has settled wherever a stroke lies flat, or ends at the top.
      if (Math.abs(uy) < 0.1) put(S_BOX, [P[0], P[1] + 0.15 * k, P[2]], X, Y, Z, [(len / 2 + 0.09) * k, 0.04 * k, 0.17 * k], 0.04 * k, [0.93, 0.95, 1], SNOWY);
      else if (Math.max(y0, y1) === 1 && g !== "2" && g !== "3") { const tx = (at + (y0 > y1 ? x0 : x1)) * size; put(S_BOX, [X[0] * tx, P[1] + (len * Math.abs(uy) / 2 + 0.13) * k, X[2] * tx], X, Y, Z, [0.15 * k, 0.04 * k, 0.17 * k], 0.04 * k, [0.93, 0.95, 1], SNOWY); }
    }
    at += wide[i] + (gaps[i] ?? 0);
  });
  const out_ = 1 - ramp(pre, pre + 0.6, t);
  if (out_ > 0) {
    if (n === 1) for (let i = 0; i < 90; i++) {
      // Confetti.
      const s = t - 0.2 - chance(i) * 0.9; if (s < 0) continue;
      const a = chance(i + 200) * 6.283, r = 1.5 + 5 * chance(i + 400), y = 7.5 - s * (1.3 + chance(i + 600)); if (y < 0.05) continue;
      put(S_BOX, [r * Math.sin(a + s * 0.3), y, r * Math.cos(a + s * 0.3)], ...turn(s * 5 + i, s * 4 + i), [0.085 * out_, 0.012, 0.055 * out_], 0.005, BRIGHT[i % 5], PLAIN);
    }
    if (big) {
      // Fireworks, in time with the tune.
      for (let j = 0; j < 4; j++) {
        const s = t - SLAM + 0.81 - j * 0.405; if (s < 0 || s > 1.1) continue;
        const side = (j % 2 ? 1 : -1) * (4.5 + 3 * chance(j)), deep = 7 + 3 * chance(j + 9), c = [R[0] * side - B[0] * deep, 5.2 + 1.8 * chance(j + 4), R[2] * side - B[2] * deep], far = 3.4 * (1 - Math.exp(-s * 4)), k = 0.21 * (1 - s / 1.1);
        for (let i = 0; i < 22; i++) { const v = 1 - 2 * (i + 0.5) / 22, w = Math.sqrt(1 - v * v), b = i * 2.39996; put(S_BLOB, [c[0] + far * w * Math.cos(b), c[1] + far * v - 1.2 * s * s, c[2] + far * w * Math.sin(b)], [1, 0, 0], [0, 1, 0], [0, 0, 1], [k, k, k], 0, BRIGHT[(j + i % 2) % 5], GLOW); }
      }
    }
  }
  for (const s of [S_BOX, S_BLOB]) rowsOf(4, s, new Float32Array(out[s] ?? []));
}

// ---- the tunes: Deck the Halls, God Rest Ye Merry, Gentlemen, and Carol of the Bells
function hushTune() { if (!tuneOf) return; const g = tuneOf; tuneOf = null; g.gain.cancelScheduledValues(ac.currentTime); g.gain.setTargetAtTime(0, ac.currentTime, 0.06); setTimeout(() => g.disconnect(), 500); }
function score(n) {
  if (!ac) return;
  const g = tuneOf = ac.createGain(), t0 = ac.currentTime + 0.12; g.gain.value = n === 3 ? 0.8 : 1.5;
  // Everything at once must not crackle.
  const lid = ac.createDynamicsCompressor(); lid.threshold.value = -12; lid.ratio.value = 12; lid.attack.value = 0.002; lid.release.value = 0.12; const under = ac.createGain(); under.gain.value = 0.7; g.connect(lid).connect(under).connect(out);
  const hz = (m) => 440 * 2 ** ((m - 69) / 12);
  const tone = (type, f, at, long, gain, { rise = 0.004, cut = 0, bend = 0 } = {}) => {
    const o = ac.createOscillator(), v = ac.createGain(), t = t0 + at; o.type = type; o.frequency.setValueAtTime(f, t); if (bend) o.frequency.exponentialRampToValueAtTime(bend, t + long * 0.6);
    v.gain.setValueAtTime(0.0001, t); v.gain.linearRampToValueAtTime(gain, t + rise); v.gain.exponentialRampToValueAtTime(0.0005, t + long);
    let from = o; if (cut) { const q = ac.createBiquadFilter(); q.type = "lowpass"; q.frequency.value = cut; o.connect(q); from = q; }
    from.connect(v).connect(g); o.start(t); o.stop(t + long + 0.02);
  };
  const bell = (m, at, gain = 0.2, long = 0.9) => { tone("sine", hz(m), at, long, gain); tone("sine", hz(m) * 2.76, at, long * 0.4, gain * 0.35); tone("triangle", hz(m) * 2, at, long * 0.3, gain * 0.3); };
  const horn = (m, at, long, gain = 0.1, cut = 1300) => { for (const d of [0.996, 1.004]) tone("sawtooth", hz(m) * d, at, long, gain, { rise: 0.03, cut }); };
  const drum = (at, gain = 0.6, f = 95) => tone("sine", f, at, 0.55, gain, { bend: f * 0.45 });
  const hiss = (at, long, gain, high = 6000, swell = false) => {
    const b = ac.createBuffer(1, Math.ceil(ac.sampleRate * long), ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) { const k = i / d.length; d[i] = (Math.random() * 2 - 1) * (swell ? k * k * k : (1 - k) ** 3); }
    const s = ac.createBufferSource(), q = ac.createBiquadFilter(), v = ac.createGain(); s.buffer = b; q.type = "highpass"; q.frequency.value = high; v.gain.value = gain; s.connect(q).connect(v).connect(g); s.start(t0 + at);
  };
  if (n === 1) {
    const e = 0.15; let at = 0;
    for (const [m, k] of [[79, 3], [77, 1], [76, 2], [74, 2], [72, 2], [74, 2], [76, 2], [72, 2], [74, 1], [76, 1], [77, 1], [74, 1], [76, 3], [74, 1], [72, 2], [71, 2], [72, 4]]) { bell(m, at * e, 0.24, 0.7); tone("triangle", hz(m - 12), at * e, 0.25, 0.16); at += k; }
    [48, 55, 48, 55, 48, 55, 48, 55, 53, 55, 48, 48, 55, 55, 48].forEach((m, i) => tone("triangle", hz(m), i * e * 2, 0.24, 0.3));
    for (let i = 0; i < 16; i++) hiss(i * e * 2, 0.09, i % 2 ? 0.16 : 0.09);
  } else if (n === 2) {
    const q = 0.3; let at = 0;
    for (const [m, k] of [[64, 1], [64, 1], [71, 1], [71, 1], [69, 1], [67, 1], [66, 1], [64, 1], [62, 1], [64, 1], [66, 1], [67, 1], [69, 1], [71, 3]]) { horn(m, at * q, k * q * 1.05, 0.13, 1700); horn(m - 12, at * q, k * q, 0.09, 900); at += k; }
    [40, 40, 47, 40, 45, 43, 42, 40].forEach((m, i) => horn(m, i * q * 2, q * 1.8, 0.15, 500));
    for (let i = 0; i < 16; i++) { drum(i * q, i % 2 ? 0.28 : 0.6, 85); hiss(i * q + q * 0.5, 0.08, 0.10); hiss(i * q + q * 0.75, 0.08, 0.07); }
  } else {
    const q = 0.27, bar = q * 3; // the slam falls on the sixth bar
    const four = (at, up, gain) => { bell(70 + up, at, gain); bell(69 + up, at + q, gain * 0.8, 0.5); bell(70 + up, at + q * 1.5, gain * 0.8, 0.5); bell(67 + up, at + q * 2, gain * 0.9); };
    for (let b = 0; b < 8; b++) {
      four(b * bar, 0, 0.12 + 0.012 * b); if (b >= 2) four(b * bar, 12, 0.05 + 0.012 * b);
      const low = [43, 43, 43, 41, 39, 38, 43, 39, 38][b];
      if (b >= 1) { horn(low, b * bar, bar, 0.05 + 0.010 * b, 420 + 50 * b); }
      if (b >= 3) for (const m of [low + 12, low + 19, low + 24]) horn(m, b * bar, bar * 1.05, 0.015 + 0.005 * b, 700 + 130 * b);
      if (b >= 2) { drum(b * bar, 0.28 + 0.03 * b, 82); }
      for (const k of [0, 1, 2]) hiss((b * 3 + k) * q, 0.08, 0.05 + 0.008 * b);
    }
    hiss(SLAM - 1.2, 1.2, 0.28, 3000, true); hiss(SLAM, 1.4, 0.28, 4000); drum(SLAM, 0.9, 62);
    const end = 8 * bar; for (const m of [31, 43, 55, 58, 62, 67, 70, 74]) horn(m, end, 1.3, 0.055, 2000); bell(91, end, 0.2, 1.6); bell(79, end, 0.2, 1.6); drum(end, 0.7, 62);
  }
}
