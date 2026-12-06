// bean/back — web version of the TouchDesigner prototype (Siyu Yang, Design Beyond Mediums, 2026).
// Camera -> MediaPipe (faces + selfie segmentation) -> pixel mirror + beans that answer each face.
// Phases: idle (smile to start) -> live -> summary (locked) -> idle.
import { loadConfig, saveConfig, resetConfig, PANEL } from './config.js';

// ---------- where the libraries come from ----------
// Served over http(s): use the bundled offline copies in lib/ and models/.
// Opened straight from the file (file://): browsers block local modules, so fall back to the CDN.
const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const LOCAL = location.protocol !== 'file:';
const SRC = LOCAL
  ? { lib: './lib/vision_bundle.mjs', wasm: './lib/wasm',
      face: './models/face_landmarker.task', seg: './models/selfie_multiclass_256x256.tflite' }
  : { lib: `${CDN}/vision_bundle.mjs`, wasm: `${CDN}/wasm`,
      face: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
      seg: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite' };

// ---------- constants ----------
const TYPES = ['smile', 'surprise', 'wink', 'kiss', 'angry', 'blank', 'talk'];
const FILES = { smile: '01_smile', surprise: '02_surprise', wink: '03_wink', kiss: '04_kiss', angry: '05_angry', blank: '06_blank', talk: '07_talk' };
const W = 1280, H = 720, BAR = 44, TICK = 46;
const C = { bg: '#e6e7e8', grid: '#dbdcdd', lime: '#d5fd00', gray: '#969798', ink: '#000' };
const SANS = "Jost, Futura, 'Avenir Next', sans-serif", MONO = "'IBM Plex Mono', ui-monospace, monospace";

const $ = id => document.getElementById(id);
const cv = $('c'), g = cv.getContext('2d'); g.imageSmoothingEnabled = false;
const video = $('v'), msg = $('msg'), doneBtn = $('done'), panel = $('panel');
const img = {}; for (const k of TYPES) { img[k] = new Image(); img[k].src = `beans/bean_${FILES[k]}.png`; }
const small = document.createElement('canvas'); const sg = small.getContext('2d', { willReadFrequently: true });

let cfg = loadConfig();
let face, seg, analyser, abuf;

// ---------- start ----------
$('go').addEventListener('click', async () => {
  try {
    msg.textContent = 'starting camera…';
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, facingMode: 'user' }, audio: true });
    video.srcObject = stream; await video.play();
    try {
      const ac = new AudioContext(); const src = ac.createMediaStreamSource(stream);
      analyser = ac.createAnalyser(); analyser.fftSize = 1024; abuf = new Float32Array(analyser.fftSize); src.connect(analyser);
    } catch (e) { analyser = null; }
    msg.textContent = 'loading face model…';
    const { FaceLandmarker, ImageSegmenter, FilesetResolver } = await import(SRC.lib);
    const files = await FilesetResolver.forVisionTasks(SRC.wasm);
    face = await FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: SRC.face, delegate: 'GPU' },
      runningMode: 'VIDEO', numFaces: cfg.maxFaces, outputFaceBlendshapes: true });
    msg.textContent = 'loading segmentation model…';
    seg = await ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: SRC.seg, delegate: 'GPU' },
      runningMode: 'VIDEO', outputCategoryMask: true, outputConfidenceMasks: false });
    $('start').remove();
    requestAnimationFrame(loop);
  } catch (e) {
    msg.textContent = `Could not start: ${e.message}. Allow camera access; if you opened the file directly, double-click start.command instead.`;
  }
});

// ---------- keys, done button, cursor ----------
function toggleFullscreen() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.();
}
document.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (e.key === 'f' || e.key === 'F') toggleFullscreen();
  else if (e.key === 'd' || e.key === 'D') { panel.hidden = !panel.hidden; if (!panel.hidden) buildPanel(); }
  else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); endRound(); }
});
doneBtn.addEventListener('click', endRound);
let cursorTimer;
document.addEventListener('mousemove', () => {
  document.body.classList.remove('hide-cursor'); clearTimeout(cursorTimer);
  cursorTimer = setTimeout(() => document.body.classList.add('hide-cursor'), 2500);
});

// ---------- tuning panel ----------
function buildPanel() {
  const box = $('sliders'); box.innerHTML = '';
  for (const [key, label, min, max, step] of PANEL) {
    const row = document.createElement('label');
    const name = document.createElement('span'); name.textContent = label;
    const out = document.createElement('output'); out.textContent = cfg[key];
    const input = document.createElement('input');
    Object.assign(input, { type: 'range', min, max, step, value: cfg[key] });
    input.addEventListener('input', () => { cfg[key] = Number(input.value); out.textContent = input.value; saveConfig(cfg); });
    row.append(name, out, input); box.append(row);
  }
}
$('reset').addEventListener('click', () => { cfg = resetConfig(); buildPanel(); });

// ---------- state ----------
const zero = () => Object.fromEntries(TYPES.map(k => [k, 0]));
const S = {
  phase: 'idle', session: 0, beans: [], counts: zero(), total: 0, byFace: {}, talkt: 0,
  noface: 0, sumt: 0, startt: 0, acc: {}, vol: 0, floor: 0.01, tracks: [],
};
const R = (a, b) => a + Math.random() * (b - a);
window.beanback = S;   // handy for debugging in the console

function newTrack(det) {
  const used = new Set(S.tracks.map(t => t.id)); let id = 1; while (used.has(id)) id++;
  return { id, cx: det.cx, cy: det.cy, lm: det.lm, F: {}, seen: 0,
           jawt: 0, popped: false, blankt: 0, mood: 'none', val: 0, acc: {} };
}
function startRound() {
  S.phase = 'live'; S.session++; S.counts = zero(); S.total = 0; S.byFace = {}; S.talkt = 0; S.noface = 0;
  for (const t of S.tracks) S.byFace[t.id] = 0;
}
function endRound() {
  if (S.phase !== 'live') return;
  S.phase = 'summary'; S.sumt = 0;
  const tot = Math.max(1, S.total);                 // rain this round's beans into a pile
  for (const k of TYPES) {
    const n = Math.floor(Math.min(140, S.total) * S.counts[k] / tot);
    if (n) spawn(null, n, k, () => R(40, W - 40), () => R(-500, 0), () => 0, () => R(0, 60), () => R(55, 75), cfg.summarySec, 1400, false);
  }
}
function spawn(track, n, t, x, y, vx, vy, size, life, grav, count = true) {
  for (let i = 0; i < n; i++) {
    if (S.beans.length >= cfg.maxBeans) S.beans.shift();
    S.beans.push({ t, x: x(), y: y(), vx: vx(), vy: vy(), s: size(), age: 0, life, grav });
  }
  if (!count) return;
  S.counts[t] += n; S.total += n;
  if (track) S.byFace[track.id] = (S.byFace[track.id] || 0) + n;
}
function emit(acc, key, rate, dt) { const a = (acc[key] || 0) + rate * dt; const n = Math.floor(a); acc[key] = a - n; return n; }

// ---------- per-frame detection ----------
let lastVideoTime = -1, mask = null, mw = 0, mh = 0, last = performance.now();
function detect(now) {
  if (video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;
  const fr = face.detectForVideo(video, now);
  const dets = (fr.faceLandmarks || []).map((lm, i) => {
    let sx = 0, sy = 0; for (const p of lm) { sx += p.x; sy += p.y; }
    return { lm, bs: fr.faceBlendshapes?.[i]?.categories || [], cx: sx / lm.length, cy: sy / lm.length };
  });
  // match detections to existing tracks by nearest centre, so each person keeps an id
  const free = new Set(S.tracks);
  for (const d of dets) {
    let best = null, bd = 0.2;
    for (const t of free) { const dd = Math.hypot(t.cx - d.cx, t.cy - d.cy); if (dd < bd) { bd = dd; best = t; } }
    if (!best) { best = newTrack(d); S.tracks.push(best); if (S.phase === 'live') S.byFace[best.id] = 0; }
    free.delete(best);
    best.cx = d.cx; best.cy = d.cy; best.lm = d.lm; best.seen = 0;
    for (const c of d.bs) best.F[c.categoryName] = (best.F[c.categoryName] ?? c.score) * 0.7 + c.score * 0.3;
  }
  for (const t of free) { t.lm = null; }                // not seen this frame
  seg.segmentForVideo(video, now, r => {
    const m = r.categoryMask;
    if (m) { mask = m.getAsUint8Array().slice(); mw = m.width; mh = m.height; m.close(); }
  });
}

// ---------- update ----------
function update(dt) {
  for (const t of S.tracks) if (!t.lm) t.seen += dt;
  S.tracks = S.tracks.filter(t => t.seen < 1.0);       // forget a face after 1 s out of view
  const present = S.tracks.filter(t => t.lm);
  const f = (t, n) => t.F[n] || 0;

  // voice (shared by everyone in the room)
  if (analyser) {
    analyser.getFloatTimeDomainData(abuf); let s = 0; for (const v of abuf) s += v * v;
    const rms = Math.sqrt(s / abuf.length);
    S.vol = S.vol * 0.8 + rms * 0.2;
    S.floor = Math.min(S.floor * 1.0005 + 0.00001, Math.max(S.vol, 0.002));
  }
  const talking = S.vol > Math.max(cfg.talkMin, S.floor * cfg.talkFloorX);

  // phases
  if (S.phase === 'idle') {
    const bigSmile = present.some(t => (f(t, 'mouthSmileLeft') + f(t, 'mouthSmileRight')) / 2 > cfg.startSmile);
    S.startt = bigSmile ? S.startt + dt : 0;
    if (S.startt > 0.5) { S.startt = 0; startRound(); }
    const sleepers = S.beans.filter(b => b.t === 'blank').length;
    if (sleepers < 12 && emit(S.acc, 'sleep', 0.8, dt)) spawn(null, 1, 'blank', () => R(60, W - 60), () => H - 160, () => 0, () => 0, () => R(70, 110), 14, 900, false);
  } else if (S.phase === 'live') {
    S.noface = present.length ? 0 : S.noface + dt;
    if (S.noface > cfg.leaveSec) endRound();
  } else if (S.phase === 'summary') {
    S.sumt += dt; if (S.sumt > cfg.summarySec) S.phase = 'idle';
  }

  // each face gets its own response
  for (const t of S.tracks) {
    t.mood = 'none';
    if (S.phase !== 'live' || !t.lm) { t.blankt = 0; continue; }
    const sm = (f(t, 'mouthSmileLeft') + f(t, 'mouthSmileRight')) / 2, jaw = f(t, 'jawOpen'), puck = f(t, 'mouthPucker');
    const bl = f(t, 'eyeBlinkLeft'), br = f(t, 'eyeBlinkRight'), brow = (f(t, 'browDownLeft') + f(t, 'browDownRight')) / 2;
    const hx = (1 - t.lm[10].x) * W, hy = t.lm[10].y * H;          // forehead, mirrored
    t.jawt = jaw > cfg.surpriseJaw ? t.jawt + dt : 0;
    let mood = 'none';
    if (talking && jaw > 0.08) mood = 'talk';
    else if (t.jawt > cfg.surpriseHold) mood = 'surprise';
    else if (puck > cfg.kiss && jaw < 0.2 && sm < 0.2) mood = 'kiss';
    else if (Math.abs(bl - br) > cfg.wink && Math.max(bl, br) > 0.4 && sm < 0.35) mood = 'wink';
    else if (brow > cfg.angry && sm < 0.3) mood = 'angry';
    else if (sm > cfg.smile) mood = 'smile';
    t.blankt = mood === 'none' ? t.blankt + dt : 0;
    if (t.blankt > cfg.blankSec) mood = 'blank';
    t.mood = mood; t.val = { smile: sm, surprise: jaw, kiss: puck, wink: Math.abs(bl - br), angry: brow }[mood] || 0;

    if (mood === 'smile') {
      const k = Math.min(1, (sm - cfg.smile) / (1 - cfg.smile)); const n = emit(t.acc, 'smile', 3 + 24 * k * k, dt);
      if (n) spawn(t, n, 'smile', () => hx + R(-40, 40), () => hy - R(0, 30), () => R(-1, 1) * (80 + 260 * k), () => -R(250, 420 + 200 * k), () => R(40, 60 + 110 * k), 4.5, 900);
    } else if (mood === 'wink') {
      const side = bl > br ? -1 : 1; const n = emit(t.acc, 'wink', 7, dt);
      if (n) spawn(t, n, 'wink', () => hx + side * 90, () => hy + 60, () => side * R(60, 220), () => -R(200, 350), () => R(50, 90), 5, 900);
    } else if (mood === 'kiss') {
      const n = emit(t.acc, 'kiss', 9, dt);
      if (n) spawn(t, n, 'kiss', () => hx + R(-30, 30), () => hy + 160, () => R(-60, 60), () => -R(40, 120), () => R(40, 80), 7, -60);
    } else if (mood === 'angry') {
      const n = emit(t.acc, 'angry', 6 + 20 * Math.min(1, (brow - cfg.angry) / 0.3), dt);
      if (n) spawn(t, n, 'angry', () => hx + R(-260, 260), () => -60, () => 0, () => R(80, 200), () => R(60, 110), 5, 2200);
    } else if (mood === 'surprise' && !t.popped) {
      spawn(t, 1, 'surprise', () => hx, () => hy - 40, () => 0, () => -520, () => 220, 5, 900); t.popped = true;
    } else if (mood === 'blank') {
      const n = emit(t.acc, 'blank', 1.2, dt);
      if (n) spawn(t, n, 'blank', () => hx + R(-200, 200), () => -40, () => R(-20, 20), () => R(30, 60), () => R(60, 90), 9, 15);
    } else if (mood === 'talk') {
      S.talkt += dt; const k = Math.min(1, (S.vol - cfg.talkMin) / 0.06); const n = emit(t.acc, 'talk', 3 + 12 * k, dt);
      if (n) spawn(t, n, 'talk', () => W + 60, () => R(BAR + 50, H - TICK - 50), () => -R(260, 420 + 500 * k), () => R(-10, 10), () => R(50, 70 + 70 * k), 6, 0);
    }
    if (jaw < 0.2) t.popped = false;
  }

  for (const b of S.beans) {
    b.vy += b.grav * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.age += dt;
    const fl = H - TICK - b.s * 0.6; if (b.y > fl && b.vy > 0) { b.y = fl; b.vy *= -0.35; b.vx *= 0.6; }
  }
  S.beans = S.beans.filter(b => b.age < b.life && b.x > -W * 0.6 && b.x < W * 1.6 && b.y > -H);
  doneBtn.hidden = S.phase !== 'live';
}

// ---------- drawing ----------
function cellSize() {
  const present = S.tracks.filter(t => t.lm);
  if (S.phase !== 'live' || !present.length) return cfg.cell;
  const calm = Math.min(...present.map(t => t.blankt));            // melts only when everyone is blank
  return cfg.cell + Math.min(36, Math.max(0, calm - cfg.blankSec) * 7);
}
function pixelMirror(cell) {
  const gw = Math.ceil(W / cell), gh = Math.ceil(H / cell);
  small.width = gw; small.height = gh;
  sg.imageSmoothingEnabled = true; sg.imageSmoothingQuality = 'high';   // average each cell, not one pixel
  sg.save(); sg.translate(gw, 0); sg.scale(-1, 1); sg.drawImage(video, 0, 0, gw, gh); sg.restore();
  const px = sg.getImageData(0, 0, gw, gh).data;
  // pass 1: class and brightness of every cell, plus the average brightness of skin and of clothes
  const cls = new Uint8Array(gw * gh), lum = new Float32Array(gw * gh);
  let skin = 0, ns = 0, cloth = 0, nc = 0;
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const u = 1 - (i + 0.5) / gw, v = (j + 0.5) / gh, k = j * gw + i, o = k * 4;
    const c = mask[Math.min(mh - 1, Math.floor(v * mh)) * mw + Math.min(mw - 1, Math.floor(u * mw))];
    const l = (0.299 * px[o] + 0.587 * px[o + 1] + 0.114 * px[o + 2]) / 255;
    cls[k] = c; lum[k] = l;
    if (c === 2 || c === 3) { skin += l; ns++; } else if (c === 4) { cloth += l; nc++; }
  }
  // thresholds follow the light: "dark" means darker than a share of this person's own average
  const skinDark = (ns ? skin / ns : 0.5) * cfg.faceDark, clothDark = (nc ? cloth / nc : 0.4) * cfg.clothesDark;
  for (let k = 0; k < gw * gh; k++) {
    const c = cls[k]; if (c === 0) continue;                       // background
    const l = lum[k];
    g.fillStyle = c === 1 ? C.ink : c === 4 ? (l < clothDark ? C.ink : C.gray) : (l < skinDark ? C.ink : C.lime);
    g.fillRect((k % gw) * cell, Math.floor(k / gw) * cell, cell, cell);
  }
}
function draw() {
  const cell = cellSize();
  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
  g.fillStyle = C.grid; for (let x = 0; x < W; x += cell) g.fillRect(x, 0, 1, H); for (let y = 0; y < H; y += cell) g.fillRect(0, y, W, 1);
  if (S.phase === 'live' && mask && video.videoWidth) pixelMirror(cell);
  for (const b of S.beans) {
    g.globalAlpha = Math.max(0, Math.min(1, b.life - b.age));
    g.drawImage(img[b.t], b.x - b.s / 2, b.y - b.s * 19 / 32, b.s, b.s * 19 / 16);
  }
  g.globalAlpha = 1; ui(cell);
}
const mono = (s, w = 400) => { g.font = `${w} ${s}px ${MONO}`; };
const pad = n => String(n).padStart(2, '0');
function ui() {
  const live = S.phase === 'live', present = S.tracks.filter(t => t.lm);
  g.textBaseline = 'middle';
  // top bar
  g.fillStyle = C.ink; g.fillRect(0, 0, W, BAR);
  mono(17, 600); g.fillStyle = C.lime; g.fillText('bean/back    ● LIVE', 24, BAR / 2);
  mono(15); g.fillStyle = C.bg; g.fillText(status(present), 230, BAR / 2);
  const lead = present.slice().sort((a, b) => (b.F.mouthSmileLeft || 0) - (a.F.mouthSmileLeft || 0))[0];
  const f = n => (lead && live ? lead.F[n] || 0 : 0);
  const m = [(f('mouthSmileLeft') + f('mouthSmileRight')) / 2, f('jawOpen'), Math.max(f('eyeBlinkLeft'), f('eyeBlinkRight')), (f('browDownLeft') + f('browDownRight')) / 2];
  ['smile', 'jaw', 'blink', 'brow'].forEach((n, i) => {
    const x = 768 + i * 128; mono(12); g.fillStyle = C.gray; g.fillText(n, x, BAR / 2);
    g.strokeStyle = C.gray; g.strokeRect(x + 48.5, 15.5, 60, 12); g.fillStyle = C.lime; g.fillRect(x + 51, 18, 56 * Math.min(1, m[i]), 8);
  });
  // a bracket and label on every face
  if (live) for (const t of present) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const p of t.lm) { const x = (1 - p.x) * W, y = p.y * H; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    x0 -= 24; x1 += 24; y0 -= 24; y1 += 24; g.fillStyle = C.ink; const L = 34, th = 5;
    for (const [ax, ay, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
      g.fillRect(Math.min(ax, ax + sx * L), Math.min(ay, ay + sy * th), L, th); g.fillRect(Math.min(ax, ax + sx * th), Math.min(ay, ay + sy * L), th, L);
    }
    const lab = `face ${pad(t.id)} · ${t.mood === 'none' ? 'hi' : t.mood === 'blank' ? `blank ${t.blankt.toFixed(1)}s` : `${t.mood} ${t.val.toFixed(2)}`}`;
    mono(15); const tw = g.measureText(lab).width + 20;
    g.fillStyle = C.ink; g.fillRect(x0, y0 - 32, tw, 26); g.fillStyle = C.lime; g.fillText(lab, x0 + 10, y0 - 19);
  }
  // big text for idle and summary
  if (!live) {
    g.textAlign = 'center'; g.fillStyle = C.ink; g.font = `700 112px ${SANS}`;
    g.fillText(S.phase === 'idle' ? 'smile at me' : `you made ${S.total} beans`, W / 2, H / 2 - 60);
    mono(22); g.fillStyle = '#555';
    if (S.phase === 'idle') {
      g.fillText(S.startt > 0 ? `> keep smiling… ${Math.max(0, 0.5 - S.startt).toFixed(1)}s_` : '> smile to start a round_', W / 2, H / 2 + 30);
    } else {
      const people = Object.entries(S.byFace).filter(([, n]) => n > 0);
      if (people.length > 1) g.fillText(people.map(([id, n]) => `face ${pad(id)} · ${n}`).join('     '), W / 2, H / 2 + 30);
      mono(18); g.fillStyle = '#777';
      g.fillText(['smile', 'wink', 'kiss', 'surprise', 'angry'].map(k => `${k.toUpperCase()} ${S.counts[k]}`).join('   ') + `   TALK ${Math.round(S.talkt)}s`, W / 2, H / 2 + (people.length > 1 ? 70 : 30));
      g.fillText(`new round in ${Math.ceil(cfg.summarySec - S.sumt)}s`, W / 2, H / 2 + (people.length > 1 ? 105 : 65));
    }
    g.textAlign = 'left';
  }
  // ticker
  g.fillStyle = C.lime; g.fillRect(0, H - TICK, W, TICK); mono(20, 600); g.fillStyle = C.ink;
  const unit = '   ·   ' + ticker(present), uw = g.measureText(unit).width, off = (performance.now() * 0.12) % uw;
  for (let x = -off; x < W; x += uw) g.fillText(unit, x, H - TICK / 2);
}
function status(present) {
  if (S.phase === 'idle') return present.length ? `00 · IDLE — ${present.length} face${present.length > 1 ? 's' : ''} here, smile to start` : '00 · IDLE — waiting for a face';
  if (S.phase === 'summary') return `05 · ROUND OVER — session ${String(S.session).padStart(3, '0')}`;
  if (!present.length) return `01 · NOBODY IN VIEW — ending in ${Math.max(0, cfg.leaveSec - S.noface).toFixed(1)}s`;
  const moods = present.map(t => t.mood).filter(m => m !== 'none');
  return `02 · ${present.length} FACE${present.length > 1 ? 'S' : ''}` + (moods.length ? ' — ' + [...new Set(moods)].join(', ').toUpperCase() : '');
}
function ticker(present) {
  if (S.phase === 'idle') return 'COME CLOSER · SMILE AT THE SCREEN TO START';
  if (S.phase === 'summary') return `THANKS FOR RESPONDING · SESSION ${String(S.session).padStart(3, '0')}`;
  if (present.length && present.every(t => t.mood === 'blank')) return '…ARE YOU STILL THERE?';
  return ['smile', 'wink', 'kiss', 'surprise', 'angry'].map(k => `${k.toUpperCase()} × ${S.counts[k]}`).join('  ·  ') + '  ·  PRESS SPACE OR DONE TO FINISH';
}

// ---------- tuning panel live readout ----------
function liveReadout() {
  if (panel.hidden) return;
  const lines = [`phase ${S.phase}   faces ${S.tracks.filter(t => t.lm).length}   voice ${S.vol.toFixed(3)} (floor ${S.floor.toFixed(3)})`];
  for (const t of S.tracks.filter(t => t.lm)) {
    const f = n => (t.F[n] || 0).toFixed(2);
    lines.push(`face ${pad(t.id)}  smile ${f('mouthSmileLeft')}  jaw ${f('jawOpen')}  pout ${f('mouthPucker')}`,
               `         blink ${f('eyeBlinkLeft')}/${f('eyeBlinkRight')}  brow ${f('browDownLeft')}  → ${t.mood}`);
  }
  $('live').textContent = lines.join('\n');
}

// ---------- loop ----------
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  detect(now); update(dt); draw(); liveReadout();
  requestAnimationFrame(loop);
}
