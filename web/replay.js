// ---- the best moments -------------------------------------------------------
// Nothing is filmed during a fight: that would cost frames. The page only keeps what it was told to
// draw and play over the last few seconds, thirty times a second. On the screen after the fight the
// knockout and the longest combination are drawn again from that, small, in a card each, and the
// first showing is what the video is made of.
const HELD = 4.6, STEP_T = 1 / 30.5, SITE = "santa-vs-everybody.vercel.app";
let tape = [], clock = 0, due = 0, cur = null, stainsNow = {}, heard = [], picks = {}, chase = null, fell = 0, bestRun = 0;
// Upright, as phones show them.
const CLIP = [720, 1280], filming = () => !!(reel || reels.length || fresh.length);
let fresh = [], small = null, reel = null, reels = [], urls = [], queued = 0;
const canFilm = typeof MediaRecorder !== "undefined" && !!HTMLCanvasElement.prototype.captureStream;

function blank() {
  if (reel) { const r = reel; reel = null; r.dead = true; if (r.rec.state !== "inactive") r.rec.stop(); }
  tape = []; heard = []; picks = {}; chase = null; fell = 0; bestRun = 0; cur = null; queued = 0; reels = []; fresh = [];
  for (const u of urls) URL.revokeObjectURL(u); urls = [];
  $("clips").textContent = ""; drop(small?.T); small = null;
}
// Before Blood draws a frame: is this one kept?
function roll(dt) {
  cur = null; clock += dt;
  if (!canFilm || !playing || show || reel || (last[0] !== FIGHT && last[0] !== KO)) return;
  if (clock < due) return;
  due = Math.max(due + STEP_T, clock); cur = { t: clock, rows: [], stains: null, lens: null, heard: null };
}
// What Blood sends passes through here.
function keepRows(layer, shape, p, n) {
  if (layer === 1) { if (shape === 0) stainsNow = {}; stainsNow[shape] = f32(p, n).slice(); }
  else if (layer === 2 && cur) cur.rows[shape] = f32(p, n).slice();
}
function keepLens(x) {
  if (!cur) return;
  cur.lens = x.slice(); cur.stains = stainsNow; cur.heard = heard; heard = [];
  tape.push(cur); while (tape[0].t < clock - HELD) tape.shift();
}
const cut = (a, b) => tape.filter((f) => f.t >= a && f.t <= b);
// After each frame's numbers: is there something worth keeping?
function watch() {
  if (!canFilm || !playing || show) return;
  const [phase, , , , , , hits, , , , , , , timeup] = last;
  if (phase === FIGHT && hits > bestRun) { bestRun = hits; chase = { hits, at: clock }; }
  if (chase && (clock > chase.at + 0.55 || phase !== FIGHT)) { picks.run = { frames: cut(chase.at - 3, clock), label: chase.hits > 1 ? `${chase.hits} hits` : "1 hit" }; chase = null; }
  if (phase === KO && !timeup && !fell) fell = clock;
  if (fell > 0 && (clock > fell + 2.4 || phase > KO)) { picks.ko = { frames: cut(fell - 1.3, clock), label: "K.O." }; fell = -1; }
  if (cur) cur.words = { big: $("say").className ? $("big").textContent : "", low: $("say").classList.contains("low"), run: $("combo").classList.contains("on") ? $("combo").textContent : "" };
  if (phase >= WON && !queued) { queued = 1; reels = [picks.ko, picks.run].filter((p) => p?.frames.length > 20).map(card); }
  if (queued && !reel && !paused && reels.length) shoot(reels.shift());
}
function played(s, gain, rate) { if (cur || playing) heard.push([s, gain, rate]); if (heard.length > 40) heard.shift(); }

const SHAPES = 9;
function shoot(r) {
  const stream = r.c.captureStream(30), bits = [];
  if (ac?.state === "running") { r.ear = ac.createMediaStreamDestination(); stream.addTrack(r.ear.stream.getAudioTracks()[0]); }
  const type = ["video/mp4;codecs=avc1.4D401F,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
  try { r.rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 }); } catch { return; }
  r.rec.ondataavailable = (e) => e.data.size && bits.push(e.data);
  r.rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); if (!r.dead) ready(r, new Blob(bits, { type: r.rec.mimeType || type })); };
  r.rec.start(); r.i = -1; r.t = 0; reel = r;
}
// One frame of a replay, drawn where the fight is drawn and copied to its card. Blood's own frame is
// drawn over it before anybody sees it.
function still(r, i) {
  const f = r.frames[i], { g, c } = r;
  for (let s = 0; s < SHAPES; s++) { rowsOf(2, s, f.rows[s] ?? new Float32Array(0)); if (f.stains !== stainsNow) rowsOf(1, s, f.stains[s] ?? new Float32Array(0)); }
  // Drawn at the size of the video, not of the screen: a fraction of the work.
  const was = [T, W, Ht], w0 = c.width, h0 = c.height;
  if (small?.w !== w0 || small?.h !== h0) { drop(small?.T); small = { w: w0, h: h0, T: targets(w0, h0, 4) }; }
  const x = f.lens.slice(), eye = [...x.subarray(32, 35)];
  // A wide window's camera sees too little upright, so it opens up as Blood's does on a phone.
  aim(x, eye, eye.map((k, j) => k + x[44 + j]), x[43] * (x[39] < 1 ? 1 : 1.42), w0 / h0);
  T = small.T; W = w0; Ht = h0; draw(x, w0, h0); [T, W, Ht] = was;
  g.drawImage(canvas, 0, canvas.height - h0, w0, h0, 0, 0, w0, h0);
  if (f.stains !== stainsNow) for (let s = 0; s < SHAPES; s++) rowsOf(1, s, stainsNow[s] ?? new Float32Array(0));
  // The game's own words, where the game had them.
  const w = f.words ?? {}, since = (k) => { let j = i; while (j > 0 && r.frames[j - 1].words?.[k] === w[k]) j--; return f.t - r.frames[j].t; };
  const write = (words, size, x, y, turn, pop) => { g.save(); g.translate(x, y); g.rotate(turn); g.scale(pop, pop); g.font = `800 ${size}px ${getComputedStyle(document.body).fontFamily}`; g.fillStyle = "#fff"; g.shadowColor = "#14214abb"; g.shadowBlur = size * 0.2; g.fillText(words, 0, 0); g.restore(); };
  if (w.run) { g.textAlign = "left"; write(w.run, c.width * 0.1, c.width * 0.06, c.height * 0.2, -0.087, 1); }
  if (w.big) { g.textAlign = "center"; write(w.big, c.width * 0.19, c.width / 2, c.height * (w.low ? 0.8 : 0.27), 0, 1 + 0.7 * Math.max(0, 1 - since("big") / 0.2) ** 2); }
}
function project(dt) {
  for (const r of fresh.splice(0)) still(r, Math.floor(r.frames.length * 0.55));
  const r = reel; if (!r) return;
  r.t += dt; const t0 = r.frames[0].t; let i = Math.max(r.i, 0);
  while (i + 1 < r.frames.length && r.frames[i + 1].t - t0 <= r.t) i++;
  if (i !== r.i) {
    // Heard in the video only.
    if (r.ear) for (let j = r.i + 1; j <= i; j++) for (const [b, gain, rate] of r.frames[j].heard) { const s = ac.createBufferSource(), v = ac.createGain(); s.buffer = b; s.playbackRate.value = rate; v.gain.value = gain * 0.7; s.connect(v).connect(r.ear); s.start(); }
    r.i = i; still(r, i);
  }
  if (r.t > r.frames.at(-1).t - t0 + 0.25) { reel = null; r.rec.stop(); }
}

const SHARE = '<svg viewBox="0 0 24 24"><path d="M12 15V4M7.500 8 12 3.500 16.500 8M5 13v6.500h14V13" fill="none" stroke="currentColor" stroke-width="2.800" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function card({ frames, label }) {
  const d = document.createElement("div"), c = document.createElement("canvas"), b = document.createElement("button");
  [c.width, c.height] = CLIP; b.innerHTML = `${SHARE}<span>${label}</span>`; b.disabled = true;
  d.append(c, b); $("clips").append(d);
  const r = { frames, label, c, b, d, g: c.getContext("2d", { alpha: false }) }; fresh.push(r); return r;
}
function ready({ c, b, d, label }, blob) {
  const url = URL.createObjectURL(blob); urls.push(url);
  const name = `santa-vs-everybody-${label === "K.O." ? "ko" : "hits"}.${/mp4/.test(blob.type) ? "mp4" : "webm"}`, file = new File([blob], name, { type: blob.type.split(";")[0] });
  const hand = touchy && navigator.canShare?.({ files: [file] }), v = document.createElement("video");
  Object.assign(v, { src: url, muted: true, loop: true, autoplay: true, playsInline: true }); v.style.aspectRatio = `${c.width} / ${c.height}`;
  v.onplaying = () => { if (c.isConnected) c.replaceWith(v); }; v.play().catch(() => {});
  b.disabled = false; b.setAttribute("aria-label", `${hand ? "Share" : "Save"} the ${label} video`);
  b.onclick = () => {
    if (hand) return navigator.share({ files: [file], text: `Santa vs Everybody https://${SITE}` }).catch(() => {});
    const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  };
}
