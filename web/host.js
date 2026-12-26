// What the browser must do itself: WebGL calls, sound playback, keys and touches.
// The game, its models, its physics, its minds and its sounds are the Blood module.
const $ = (id) => document.getElementById(id);
const canvas = $("view"), ask = new URLSearchParams(location.search);
const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, powerPreference: "high-performance", preserveDrawingBuffer: ask.has("grab") });
let X, H = 0n;
const f32 = (p, n) => new Float32Array(X.memory.buffer, p >>> 0, Number(n));
const u32 = (p, n) => new Uint32Array(X.memory.buffer, p >>> 0, Number(n));

// ---- drawing ---------------------------------------------------------------
const SH = 2048, ROW = 20;
const P = {}, meshes = [], layers = [[], [], [], [], []];
let T = null, shadow = null, noise = null, scale = 1, W = 0, Ht = 0;
function program(vs, fs) {
  const p = gl.createProgram();
  for (const [k, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(k); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const at = {}; return { p, u: (n) => (at[n] ??= gl.getUniformLocation(p, n)) };
}
function texture(int, w, h, fmt, ty, data, filter, wrap) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, int, w, h, 0, fmt, ty, data);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, filter);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, wrap);
  return t;
}
function target(w, h) {
  const t = texture(gl.RGBA16F, w, h, gl.RGBA, gl.HALF_FLOAT, null, gl.LINEAR, gl.CLAMP_TO_EDGE), f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  return { t, f, w, h };
}
function prepare() {
  gl.getExtension("EXT_color_buffer_float"); gl.getExtension("EXT_color_buffer_half_float");
  const G = GLSL, c = G.common + "\n";
  P.solid = program(G.solid_vs, c + G.solid_fs); P.depth = program(G.solid_vs, G.depth_fs);
  P.sky = program(G.full_vs, c + G.sky_fs);
  P.down = program(G.full_vs, G.down_fs); P.up = program(G.full_vs, G.up_fs); P.last = program(G.full_vs, G.last_fs);
  const t = texture(gl.DEPTH_COMPONENT24, SH, SH, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null, gl.LINEAR, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
  shadow = { t, f };
}
function resize() {
  const r = Math.min(devicePixelRatio || 1, 2), sw = Math.round(innerWidth * r), sh = Math.round(innerHeight * r);
  const w = Math.max(2, Math.round(sw * scale)), h = Math.max(2, Math.round(sh * scale));
  // While clips are being made the canvas has room for one, whatever the window.
  const cw = filming() ? Math.max(sw, CLIP[0]) : sw, ch = filming() ? Math.max(sh, CLIP[1]) : sh;
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  if (w === W && h === Ht) return;
  W = w; Ht = h; drop(T); T = targets(w, h, 4);
}
function drop(T) {
  if (T) { gl.deleteFramebuffer(T.ms); T.rb.forEach((x) => gl.deleteRenderbuffer(x)); for (const x of [T.hdr, ...T.d, ...T.u]) { gl.deleteFramebuffer(x.f); gl.deleteTexture(x.t); } }
}
function targets(w, h, most) {
  const n = Math.min(most, gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)[0] ?? 0), ms = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, ms);
  const rb = [[gl.RGBA16F, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].map(([fmt, at]) => {
    const b = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, b);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, fmt, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, b);
    return b;
  });
  const d = [], u = [];
  for (let k = 1; k <= 5; k++) { const a = Math.max(1, w >> k), b = Math.max(1, h >> k); d.push(target(a, b)); if (k < 5) u.push(target(a, b)); }
  return { ms, rb, hdr: target(w, h), d, u };
}
// The crowd casts no shadow, which halves what it costs.
function solids(prog, all) {
  for (const layer of all ? [0, 1, 2, 3, 4] : [0, 2]) layers[layer].forEach((b, s) => {
    if (!b?.n) return;
    gl.uniform1f(prog.u("uRound"), s === 0 || s === 5 || s === 7 ? 1 : 0);
    gl.bindVertexArray(b.vao); gl.drawElementsInstanced(gl.TRIANGLES, meshes[s].n, gl.UNSIGNED_INT, 0, b.n);
  });
}
const bind = (prog, name, unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(prog.u(name), unit); };
function pass(prog, to, w, h) { gl.useProgram(prog.p); gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.viewport(0, 0, w, h); }
const full = () => { gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3); };
function world(prog, x) {
  gl.uniform3fv(prog.u("uEye"), x.subarray(32, 35)); gl.uniform1f(prog.u("uTime"), x[35]); gl.uniform1f(prog.u("uMood"), x[51]); gl.uniform3fv(prog.u("uSun"), x.subarray(48, 51));
  bind(prog, "uNoise", 0, noise);
}
// `cw` and `ch`: how much of the canvas the picture takes, from its lower left corner.
function draw(x, cw = canvas.width, ch = canvas.height) {
  gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND);
  pass(P.depth, shadow.f, SH, SH); gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.disable(gl.CULL_FACE); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
  gl.uniformMatrix4fv(P.depth.u("uVP"), false, x.subarray(16, 32)); solids(P.depth, false);
  gl.disable(gl.POLYGON_OFFSET_FILL);

  pass(P.solid, T.ms, W, Ht); gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.uniformMatrix4fv(P.solid.u("uVP"), false, x.subarray(0, 16)); gl.uniformMatrix4fv(P.solid.u("uLight"), false, x.subarray(16, 32));
  world(P.solid, x); bind(P.solid, "uShadow", 1, shadow.t);
  solids(P.solid, true);
  gl.useProgram(P.sky.p); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); world(P.sky, x);
  gl.uniform3fv(P.sky.u("uRight"), x.subarray(36, 39)); gl.uniform3fv(P.sky.u("uUp"), x.subarray(40, 43)); gl.uniform3fv(P.sky.u("uFwd"), x.subarray(44, 47));
  gl.uniform2f(P.sky.u("uLens"), x[43] * x[39], x[43]); full();
  gl.disable(gl.DEPTH_TEST);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.hdr.f);
  gl.blitFramebuffer(0, 0, W, Ht, 0, 0, W, Ht, gl.COLOR_BUFFER_BIT, gl.NEAREST);

  let from = T.hdr;
  T.d.forEach((t, i) => { pass(P.down, t.f, t.w, t.h); bind(P.down, "uTex", 0, from.t); gl.uniform2f(P.down.u("uPx"), 1 / from.w, 1 / from.h); gl.uniform1f(P.down.u("uFirst"), i ? 0 : 1); full(); from = t; });
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  for (let i = 3; i >= 0; i--) { const t = T.d[i]; pass(P.up, t.f, t.w, t.h); bind(P.up, "uTex", 0, from.t); gl.uniform2f(P.up.u("uPx"), 1 / from.w, 1 / from.h); full(); from = t; }
  gl.disable(gl.BLEND);
  pass(P.last, null, cw, ch);
  bind(P.last, "uTex", 0, T.hdr.t); bind(P.last, "uBloom", 1, from.t);
  gl.uniform1f(P.last.u("uHit"), x[47]); gl.uniform1f(P.last.u("uTime"), x[35] % 10); full();
}

// ---- sound -----------------------------------------------------------------
const pcm = [], MUSIC = 8, SOUNDS = 15;
const kept = (k) => { try { return localStorage.getItem(k) === "off"; } catch { return false; } }, keep = (k, off) => { try { localStorage.setItem(k, off ? "off" : "on"); } catch {} };
// Music belongs to the lobby and to the screen after a fight; a fight has only its own sounds.
let hush = kept("tune"), tune = null;
function dj() {
  if (!tune) return;
  const want = !hush && !show && (!playing || ended) ? 0.32 : 0;
  if (tune.want !== want) { tune.want = want; tune.gain.setTargetAtTime(want, ac.currentTime, want ? 0.35 : 0.08); }
}
let ac = null, out = null, muted = kept("sound"), track = null;
function wake() {
  if (ac) { if (ac.state !== "running") ac.resume().catch(() => {}); return; }
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return;
  // An iPhone with its silent switch on mutes a page unless it says it is playing something.
  try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {}
  ac = new C(); out = ac.createGain(); out.gain.value = muted ? 0 : 0.8; out.connect(ac.destination); decode(); music();
}
// Phones allow sound when a finger lifts, not when it lands: ask at every chance until it runs.
for (const k of ["touchend", "pointerup", "click", "keydown"]) addEventListener(k, () => { if (ac?.state !== "running") wake(); }, { capture: true, passive: true });
const buffer = (s) => { const b = ac.createBuffer(1, s.length, 32000); b.copyToChannel(s, 0); return b; };
function music() {
  if (!ac || track || !pcm[MUSIC]) return;
  track = ac.createBufferSource(); track.buffer = buffer(pcm[MUSIC]); track.loop = true;
  const g = tune = ac.createGain(); g.gain.value = 0; track.connect(g).connect(out); track.start(); dj();
}
// Recorded voices, dry. Whoever speaks stops speaking first: nothing piles up into an echo.
// Everybody Santa fights has the same two grunts, in turn: a loud oooh two or three times, then a
// lighter ahhh once or twice, and round again. Every bout starts with the oooh.
let round = [];
function turnOf() {
  if (!round.length) round = [..."o".repeat(2 + (Math.random() < 0.5)), ..."a".repeat(1 + (Math.random() < 0.5))];
  return round.shift();
}
const WHO = ["santa", "foe", "foe", "foe", "foe"], clips = {}, talking = {};
async function decode() {
  for (const [name, b64] of Object.entries(VOICES)) {
    const b = await ac.decodeAudioData(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer).catch(() => null);
    if (b) (clips[name.slice(0, -1)] ??= []).push(b);
  }
}
function cutoff(who) {
  const t = talking[who]; if (!t || t.over) return;
  t.g.gain.setTargetAtTime(0, ac.currentTime, 0.012); t.s.stop(ac.currentTime + 0.06);
}
function speak(who, what, gain, rate) {
  if (who === "foe") { const t = turnOf(); what = t; gain *= t === "o" ? 1.5 : 0.6; }
  const set = clips[who + "_" + what]; if (!set) return;
  const was = talking[who], now = ac.currentTime;
  cutoff(who);
  let k = Math.floor(Math.random() * set.length); if (set.length > 1 && was?.b === set[k]) k = (k + 1) % set.length;
  const s = ac.createBufferSource(), g = ac.createGain();
  played(set[k], gain, rate); s.buffer = set[k]; s.playbackRate.value = rate; g.gain.value = gain; s.connect(g).connect(out); s.start();
  const t = talking[who] = { s, g, b: set[k], at: now }; s.onended = () => { t.over = true; };
}
function cue(id, gain, rate) {
  if (!ac || ac.state !== "running") return;
  // The fight behind the home screen is silent: there is only music there.
  if (!playing || blind || (show && !show.told)) return;
  // The crowd is seen, not heard.
  if (id === 13) return;
  if (id >= 20) {
    // Nobody makes a sound while being introduced: no one has been hit yet.
    if (show || last[0] === INTRO || (last[0] !== FIGHT && (id - 20) % 3 === 2)) return;
    // p goes with a punch, h with being hit. Whoever has no h grunts lower.
    const who = WHO[Math.floor((id - 20) / 3)], hit = (id - 20) % 3 < 2, h = hit && clips[who + "_h"];
    return speak(who, h ? "h" : "p", gain, hit && !h ? rate * 0.86 : rate);
  }
  const ring = id === 17; if (ring) id = 4;
  if (!pcm[id]) return;
  const s = ac.createBufferSource(), g = ac.createGain();
  s.buffer = pcm[id].b ??= buffer(pcm[id]); if (!ring) played(s.buffer, gain, rate); s.playbackRate.value = rate; g.gain.value = gain; s.connect(g).connect(out); s.start();
  // The sparkle of a power is a sparkle, not a church.
  if (ring) g.gain.setTargetAtTime(0, ac.currentTime + 0.22, 0.05);
}

// ---- the page --------------------------------------------------------------
const FOES = [["", ""],
  ["The Kids", "Extremely hard", "Lvl 3. The Kids"],
  ["The Elves", "Easy", "Lvl 1. The Elves"],
  ["", ""],
  ["The Reindeer", "Medium", "Lvl 2. The Reindeer"],
];
const INTRO = 1, READY = 2, FIGHT = 3, KO = 4, POSE = 5, WON = 6, LOST = 7, NEXT = 8;
let last = [], said = "", ended = false, combo = 0, lit = 0;
const time = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const text = (id, v) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
function say(big, small = "", kind = "") {
  const key = big + "|" + small + "|" + kind;
  if (key === said) return;
  said = key; const e = $("say");
  e.className = big ? "on " + kind : ""; if (!big) return;
  $("big").textContent = big; $("small").textContent = small;
  $("big").style.animation = "none"; void $("big").offsetWidth; $("big").style.animation = "";
}
// Every other punch or so comes with a grunt.
const did = ["", ""];
function grunts() {
  [["santa", 18, 20], [WHO[last[2]], 19, 21]].forEach(([who, doing, mv], i) => {
    const now = last[0] === FIGHT && last[doing] === 3 ? "m" + last[mv] : "";
    if (now && now !== did[i] && Math.random() < 0.55) speak(who, "p", 0.55, 0.95 + 0.1 * Math.random());
    did[i] = now;
  });
}
function hud(x) {
  last = [...x];
  const [phase, since, foe, a, b, juice, hits, clock, down, , , demo, winner, timeup, spent, lost, best, , , doing, , theirs, , , gap, wind] = last;
  if (demo) return say("");
  if (ac?.state === "running") grunts();
  text("foe", FOES[foe][2]);
  $("hpa").style.transform = `scaleX(${a})`; $("hpb").style.transform = `scaleX(${b})`;
  $("losta").style.transform = `scaleX(${a})`; $("lostb").style.transform = `scaleX(${b})`;
  $("juice").style.transform = `scaleX(${juice})`; $("meter").classList.toggle("full", juice >= 0.6);
  coach({ phase, down, juice, theirs, wind });
  if (hits !== combo) { combo = hits; if (hits > 1) { text("combo", `${hits} hits`); $("combo").classList.add("on"); lit = performance.now() + 1100; } }
  if (lit && performance.now() > lit) { lit = 0; $("combo").classList.remove("on"); }
  if (phase === INTRO) round = [];
  if (phase === INTRO) show ? say("") : say(FOES[foe][2], FOES[foe][1], "name");
  else if (phase === READY) say("Ready?");
  else if (phase === FIGHT && down) say("Down!");
  else if (phase === FIGHT) since < 0.8 ? say("Fight!") : say("");
  else if (phase === KO) say(timeup ? "Time!" : "K.O.", "", "low");
  else if (phase === POSE) say(winner ? `${FOES[foe][0]} ${foe < 3 ? "win" : "wins"}` : "Santa wins", foe === 1 && !winner ? "Nobody was hurt. Somebody is sulking." : "", "low");
  else say("");
  if ((phase >= WON) !== ended) {
    ended = phase >= WON; $("end").classList.toggle("on", ended); document.body.classList.toggle("over", ended);
    if (ended) {
      const won = phase === WON;
const on = phase === NEXT;
      text("verdict", won ? "Merry Christmas." : on ? `Lvl ${ORDER.indexOf(foe) + 1} done!` : "Down and out."); text("againt", won || on ? "Play again" : "Try again");
      $("next").style.display = on ? "" : "none"; $("again").classList.toggle("plain", on); 
      text("score", on ? `${best === 1 ? "1 hit" : best + " hits"} in a row at best.` : won ? `Everybody beaten in ${time(spent)}, best run ${best === 1 ? "1 hit" : best + " hits"}, ${lost === 1 ? "1 defeat" : lost + " defeats"}.` : `${FOES[foe][0]} ${foe < 3 ? "were" : "was"} too much. This time.`);
    }
  }
}
// `layer` 4 is what the page itself adds before a level.
function rowsOf(layer, shape, xs) {
  let b = layers[layer][shape];
  if (!b) {
    b = layers[layer][shape] = { vao: gl.createVertexArray(), buf: gl.createBuffer(), n: 0 };
    gl.bindVertexArray(b.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, meshes[shape].i); gl.bindBuffer(gl.ARRAY_BUFFER, meshes[shape].v);
    for (const k of [0, 1]) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 3, gl.FLOAT, false, 24, k * 12); }
    gl.bindBuffer(gl.ARRAY_BUFFER, b.buf);
    [3, 3, 3, 3, 4, 4].reduce((at, size, k) => { gl.enableVertexAttribArray(k + 2); gl.vertexAttribPointer(k + 2, size, gl.FLOAT, false, ROW * 4, at); gl.vertexAttribDivisor(k + 2, 1); return at + size * 4; }, 0);
  }
  b.n = xs.length / ROW;
  if (!b.n) return;
  gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, b.buf); gl.bufferData(gl.ARRAY_BUFFER, xs, layer >= 2 ? gl.STREAM_DRAW : gl.DYNAMIC_DRAW);
}
const env = {
  page_mesh(shape, vp, vn, ip, inn) {
    const v = gl.createBuffer(), i = gl.createBuffer();
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, v); gl.bufferData(gl.ARRAY_BUFFER, f32(vp, vn), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, u32(ip, inn), gl.STATIC_DRAW);
    meshes[shape] = { v, i, n: Number(inn) };
  },
  page_rows: (layer, shape, p, n) => { keepRows(layer, shape, p, n); if (!blind || layer < 2) rowsOf(layer, shape, f32(p, n)); },
  page_draw: (p, n) => { if (blind) return; const x = f32(p, n); keepLens(x); film(x); draw(x); },
  page_hud: (p, n) => hud(f32(p, n)),
  page_cue: cue,
  page_pcm: (id, p, n) => { pcm[id] = f32(p, n).slice(); },
};

// A tiling noise picture for snow, wood, fur and cloud: two independent fields.
function makeNoise() {
  const N = 512, px = new Uint8Array(N * N * 4);
  for (let c = 0; c < 2; c++) {
    const sum = new Float32Array(N * N); let amp = 1, all = 0, seed = 91 + c * 57;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let cell = 8; cell <= 128; cell *= 2, amp *= 0.52) {
      const g = Float32Array.from({ length: cell * cell }, rnd), k = cell / N; all += amp;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const a = x * k, b = y * k, i = a | 0, j = b | 0; let u = a - i, v = b - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
        const i1 = (i + 1) % cell, j1 = (j + 1) % cell;
        sum[y * N + x] += amp * ((g[j * cell + i] * (1 - u) + g[j * cell + i1] * u) * (1 - v) + (g[j1 * cell + i] * (1 - u) + g[j1 * cell + i1] * u) * v);
      }
    }
    for (let i = 0; i < N * N; i++) px[i * 4 + c] = Math.max(0, Math.min(255, ((sum[i] / all - 0.5) * 1.9 + 0.5) * 255));
  }
  // Third channel: inverted distance to the nearest of one point per cell, three sizes deep.
  const sum = new Float32Array(N * N); let seed = 4242; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const [cell, amp] of [[7, 0.58], [15, 0.28], [31, 0.14]]) {
    const g = Float32Array.from({ length: cell * cell * 2 }, rnd), k = cell / N;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const a = x * k, b = y * k, i = a | 0, j = b | 0; let best = 9;
      for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const o = (((j + v + cell) % cell) * cell + (i + u + cell) % cell) * 2, dx = i + u + g[o] - a, dy = j + v + g[o + 1] - b, d = dx * dx + dy * dy; if (d < best) best = d; }
      sum[y * N + x] += amp * Math.max(0, 1 - best);
    }
  }
  for (let i = 0; i < N * N; i++) px[i * 4 + 2] = 255 * sum[i];
  noise = texture(gl.RGBA8, N, N, gl.RGBA, gl.UNSIGNED_BYTE, px, gl.LINEAR, gl.REPEAT);
  gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
}

// Letters are shown as they are on the player's own keyboard.
const touchy = matchMedia("(pointer: coarse)").matches;
let names = null;
const cap = (code) => (names?.get(code) ?? code.slice(3)).toUpperCase();
navigator.keyboard?.getLayoutMap?.().then((m) => { names = m; relabel(); }).catch(() => {});
function relabel() { for (const el of document.querySelectorAll("[data-cap]")) el.textContent = cap(el.dataset.cap); }
relabel();
// The keys, small, and what to do about the big one on its way.
let blow = 0;
const POWERS = { 9: "Present storm!", 10: "Charge!", 11: "Snow quake!" };
function coach({ phase, down, juice, theirs, wind }) {
  const on = phase === FIGHT;
  document.body.classList.toggle("fighting", on);
  if (!on) { blow = 0; return; }
  const power = wind > 0 && POWERS[theirs] ? theirs : 0;
  if (power && blow !== power) shout(power === 10 && last[2] === 2 ? "Elf spin!" : POWERS[power]);
  blow = power;
  $("goD").classList.toggle("now", power === 10); $("goB").classList.toggle("now", power > 0);
  $("goX").classList.toggle("off", juice < 0.6);
  for (const [id, ...k] of [["goL", "KeyJ", "Mouse0", "TouchL", ...(touchy ? ["TouchR"] : [])], ["goR", "KeyK", "Mouse2", "TouchR"], ["goX", "KeyI", "TouchX"], ["goD", "Space", "TouchD"]]) $(id).classList.toggle("down", any(...k));
  $("goB").classList.toggle("down", guard); $("goB").setAttribute("aria-pressed", guard);
  text("tip", down || !power ? "" : power === 10 && !touchy ? "Block or dodge!" : touchy ? "Protect!" : "Block!");
}
function shout(words) { text("combo", words); $("combo").classList.add("on"); lit = performance.now() + 900; }

// Keys: held ones, and every one that went down since the last frame, so that no tap is lost.
const keys = new Set(), taps = [];
let playing = false, stick = null, wander = [0, 0];
function letGo() { stick = null; wander = [0, 0]; $("knob").style.transform = ""; }
const TAP = { KeyJ: 1, KeyK: 2, KeyI: 3, KeyE: 3, Space: 4, Mouse0: 1, Mouse2: 2, Mouse1: 3, TouchL: 1, TouchR: 2, TouchX: 3, TouchD: 4 };
const any = (...k) => k.some((x) => keys.has(x));
// Protecting is one tap: the arms stay up until the next tap, or until a blow lands on him, on the arms or not.
const GUARD = new Set(["KeyL", "ShiftLeft", "ShiftRight", "TouchB"]);
let guard = false, well = [0, 0];
function watch() {
  const [life, arms] = [last[3], last[23]]; if (last[0] !== FIGHT || life < well[0] || arms < well[1]) guard = false;
  well = [life, arms];
}
// One key, one thing: J and K only ever punch, the arrows only ever move, space only ever dodges.
let other = false;
function press(code) {
  // One punch button on a phone: left, right, left.
  if (touchy && code === "TouchL") { other = !other; if (!other) code = "TouchR"; }
  keys.add(code);
  if (GUARD.has(code)) { if (last[0] === FIGHT) guard = !guard; return; }
  // On a phone there is no button for the present: once it is loaded, some punches throw it.
  const gift = /^Touch[LR]$/.test(code) && last[5] >= 0.6 && Math.random() < 0.4;
  if (gift) taps.push(3); else if (TAP[code]) taps.push(TAP[code]);
}
function hands() {
  const x = (any("ArrowRight", "KeyD") ? 1 : 0) - (any("ArrowLeft", "KeyA") ? 1 : 0) + wander[0];
  const y = (any("ArrowUp", "KeyW") ? 1 : 0) - (any("ArrowDown", "KeyS") ? 1 : 0) + wander[1];
  // Stepping back keeps the arms up.
  watch(); const block = guard ? 1 : 0;
  X.sr_hands(H, Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y)), block | (any("KeyJ", "Mouse0", "TouchL") ? 2 : 0) | (any("KeyK", "Mouse2", "TouchR") ? 4 : 0), taps.shift() ?? 0);
}
// Pressed before everything is loaded: it starts as soon as it is.
let early = 0;
function begin(foe = ORDER[0]) { if (!H) { early = foe; return; } menu(false); wake(); playing = true; ended = false; $("end").classList.remove("on"); document.body.classList.remove("over"); document.body.classList.add("play"); blank(); taps.length = 0; X.sr_tell(H, foe); present(foe); }
function again() { wake(); blank(); const won = last[0] === WON; taps.length = 0; X.sr_tell(H, won ? ORDER[0] : 0); if (won) present(ORDER[0]); }
addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("a")) return;
  if (/^(Arrow|Space|Enter)/.test(e.code)) e.preventDefault();
  if (e.repeat) return;
  if (e.code === "Escape" || e.key === "p" || e.key === "P") return menu(!paused);
  if (e.key === "m" || e.key === "M") return mute();
  if (e.key === "n" || e.key === "N") return quiet();
  if (paused) { if (e.key === "r" || e.key === "R") refight(); return; }
  if (!playing) { if (/^(Space|Enter|Arrow\w+|Key[JKLIWASD])$/.test(e.code)) begin(); else if (/^Digit[1-3]$/.test(e.code)) begin(ORDER[e.code[5] - 1]); return; }
  if (ended) { if (/^(Space|Enter)$/.test(e.code)) last[0] === NEXT ? onward() : again(); return; }
  if (e.key === "r" || e.key === "R") return refight();
  if (show) return skip();
  press(e.code);
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => { keys.clear(); letGo(); });
const ORDER = [2, 4, 1];
let paused = false;
function menu(on) { paused = on; keys.clear(); taps.length = 0; letGo(); document.body.classList.toggle("paused", on); if (ac) on && playing ? ac.suspend() : ac.resume(); }
// The same opponent from the first bell; the whole evening when that is over.
function onward() { wake(); blank(); taps.length = 0; const next = ORDER[ORDER.indexOf(last[2]) + 1]; X.sr_tell(H, 5); present(next); }
function refight() { if (!playing) return begin(); menu(false); const over = ended && last[0] === WON; blank(); taps.length = 0; hushTune(); curtain(); X.sr_tell(H, over ? ORDER[0] : 0); last[0] = INTRO; }

canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("pointerdown", (e) => {
  if (paused) return;
  // Anywhere on the home screen starts the first level.
  if (!playing) { e.preventDefault(); return begin(); }
  wake();
  if (show) { e.preventDefault(); return skip(); }
  if (e.pointerType === "mouse") { e.preventDefault(); return press("Mouse" + e.button); }
});
// The stick walks.
$("joy").addEventListener("pointerdown", (e) => { e.preventDefault(); wake(); if (stick) return; $("joy").setPointerCapture(e.pointerId); stick = { id: e.pointerId }; lean(e); });
$("joy").addEventListener("pointermove", (e) => { if (stick?.id === e.pointerId) lean(e); });
for (const k of ["pointerup", "pointercancel"]) $("joy").addEventListener(k, (e) => { if (stick?.id === e.pointerId) letGo(); });
function lean(e) {
  const b = $("joy").getBoundingClientRect(), R = 44; let x = (e.clientX - b.x - b.width / 2) / R, y = (b.y + b.height / 2 - e.clientY) / R;
  const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  $("knob").style.transform = `translate(${x * R}px, ${-y * R}px)`;
  wander = [x, y];
}
for (const k of ["pointerup", "pointercancel"]) addEventListener(k, (e) => { if (e.pointerType === "mouse") for (const b of [0, 1, 2]) keys.delete("Mouse" + b); });
for (const b of document.querySelectorAll("#act button")) {
  b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); wake(); press(b.dataset.k); });
  for (const k of ["pointerup", "pointercancel"]) b.addEventListener(k, () => { keys.delete(b.dataset.k); if (touchy && b.id === "goL") keys.delete("TouchR"); });
}
$("again").onclick = again; $("next").onclick = onward;
[...$("foes2").children].forEach((b, i) => { b.onclick = () => { begin(ORDER[i]); b.blur(); }; });
function labels() { text("sounds", `Sound: ${muted ? "off" : "on"}`); text("music", `Music: ${hush ? "off" : "on"}`); }
function mute() { muted = !muted; keep("sound", muted); if (out) out.gain.value = muted ? 0 : 0.8; labels(); }
function quiet() { hush = !hush; keep("tune", hush); dj(); labels(); }
for (const [id, f] of [["open", () => menu(!paused)], ["resume", () => menu(false)], ["restart", refight], ["home", () => location.reload()], ["sounds", mute], ["music", quiet]]) $(id).onclick = () => { f(); $(id).blur(); };
labels();

// Fewer pixels when the machine cannot keep up. Now and then it tries a few more, and waits longer
// before the next try if that was too much.
let prev = 0, slow = 16.7, frames = 0, calm = 240, rose = false;
function pace(ms) {
  if (ask.has("scale") || document.hidden || ms > 250) return;
  slow += (ms - slow) * 0.06;
  if (++frames < 45) return;
  let s = scale;
  if (slow > 20) { s = Math.max(touchy ? 0.45 : 0.65, scale * 0.86); if (rose) calm = Math.min(calm * 2, 3600); rose = false; }
  else if (slow < 17.8 && frames > calm && scale < 1) { s = Math.min(1, scale * 1.12); rose = true; }
  if (s !== scale) { scale = s; frames = 0; slow = 16.7; }
}
function tick(now) {
  requestAnimationFrame(tick);
  const ms = now - prev; prev = now;
  if (window.held || paused) return;
  pace(ms); resize(); hands();
  const dt = Math.min(ms / 1000, 0.06); dj();
  direct(dt); roll(dt); project(Math.min(ms / 1000, 0.25)); X.sr_frame(H, dt, innerWidth / innerHeight); watch();
}
(async () => {
  if (!gl) { $("note").textContent = "This needs a browser with WebGL 2."; return; }
  scale = +(ask.get("scale") ?? 0.75);
  prepare(); makeNoise();
  const { instance } = await WebAssembly.instantiate(Uint8Array.from(atob(WASM), (c) => c.charCodeAt(0)), { env });
  X = instance.exports; X.__wasm_call_ctors?.();
  H = X.sr_open(ask.has("still") ? 0 : 1);
  window.santa = { X, H, last: () => last, begin, draw: (dt) => { resize(); X.sr_frame(H, dt, innerWidth / innerHeight); } };
  document.body.classList.add("ready");
  // Most browsers hold sound back until the first press; the ones that do not have music right away.
  wake();
  if (early) begin(early);
  requestAnimationFrame((t) => { prev = t; tick(t); });
  // Sounds after the first pictures, one at a time.
  for (let i = 0; i < SOUNDS; i++) { if (i === 6 || i === 11 || i === 13) continue; await new Promise((r) => setTimeout(r, 40)); X.sr_sound(i); if (i === MUSIC) music(); }
})().catch((e) => { $("note").textContent = "It broke: " + e.message; console.error(e); });
