/* Jarvis Biomech Lab — analysis engine. Pure functions, no DOM (testable in Node).
   2D video kinematics from MediaPipe Pose landmarks. Coaching aid: values are estimates, not lab-grade.
   Methods: zero-lag 4th-order Butterworth (Winter 2009), segment masses de Leva (1996),
   flight-time jump height (h = g·t²/8), spring-mass model (Morin et al. 2005), power (Sayers et al. 1999). */
(function (root) {
"use strict";
const G = 9.81, R2D = 180 / Math.PI;
const SIDES = { L: { sh: 11, el: 13, wr: 15, idx: 19, hip: 23, kn: 25, an: 27, heel: 29, toe: 31 },
                R: { sh: 12, el: 14, wr: 16, idx: 20, hip: 24, kn: 26, an: 28, heel: 30, toe: 32 } };
const SEG = { male:   { head: .0694, trunk: .4346, ua: .0271, fa: .0162, hand: .0061, thigh: .1416, shank: .0433, foot: .0137 },
              female: { head: .0668, trunk: .4257, ua: .0255, fa: .0138, hand: .0056, thigh: .1478, shank: .0481, foot: .0129 } };
const SEGPOS = { ua: .5772, fa: .4574, hand: .5, thigh: .4095, shank: .4459, foot: .4415, trunk: .5 };
const LEG_FRAC = 0.491;      // thigh + shank ≈ 0.245H + 0.246H (Winter anthropometry)
const LEG_L0 = 0.53;         // leg length for spring-mass model (Morin 2005: 0.53 × stature)

/* ---------- maths helpers ---------- */
const isNum = v => typeof v === "number" && isFinite(v);
const mean = a => { const b = a.filter(isNum); return b.length ? b.reduce((s, v) => s + v, 0) / b.length : NaN; };
const sd = a => { const b = a.filter(isNum), m = mean(b); return b.length > 1 ? Math.sqrt(b.reduce((s, v) => s + (v - m) ** 2, 0) / (b.length - 1)) : NaN; };
const pct = (a, p) => { const b = a.filter(isNum).sort((x, y) => x - y); if (!b.length) return NaN; const i = (b.length - 1) * p, lo = Math.floor(i); return b[lo] + (b[Math.min(lo + 1, b.length - 1)] - b[lo]) * (i - lo); };
const median = a => pct(a, .5);
const maxOf = a => Math.max(...a.filter(isNum)), minOf = a => Math.min(...a.filter(isNum));
const symIdx = (l, r) => isNum(l) && isNum(r) && (l + r) ? Math.abs(l - r) / (Math.abs(l + r) / 2) * 100 : NaN;

function fillGaps(x, maxGap = 8) {
  const y = x.slice(), n = y.length; let i = 0;
  while (i < n) {
    if (isNum(y[i])) { i++; continue; }
    let j = i; while (j < n && !isNum(y[j])) j++;
    const a = i - 1, b = j;
    if (a >= 0 && b < n && b - a - 1 <= maxGap) for (let k = i; k < j; k++) y[k] = y[a] + (y[b] - y[a]) * (k - a) / (b - a);
    else if (a < 0 && b < n && b <= maxGap) for (let k = 0; k < b; k++) y[k] = y[b];
    else if (b >= n && a >= 0 && n - 1 - a <= maxGap) for (let k = i; k < n; k++) y[k] = y[a];
    i = j;
  }
  return y;
}
/* 2nd-order Butterworth run forwards and backwards = 4th-order zero-lag; cutoff corrected for the double pass (÷0.802). */
function lowpass(x, fc, fs) {
  const n = x.length; if (n < 8 || !(fc > 0)) return x.slice();
  const f = Math.min(fc / 0.802, fs * 0.45); if (f >= fs * 0.45 && fc >= fs * 0.4) return x.slice();
  const K = Math.tan(Math.PI * f / fs), nm = 1 / (1 + Math.SQRT2 * K + K * K);
  const a0 = K * K * nm, a1 = 2 * a0, a2 = a0, b1 = 2 * (K * K - 1) * nm, b2 = (1 - Math.SQRT2 * K + K * K) * nm;
  const pad = Math.min(n - 1, 24), ext = [];
  for (let i = pad; i > 0; i--) ext.push(2 * x[0] - x[i]);
  for (const v of x) ext.push(v);
  for (let i = n - 2; i >= n - 1 - pad; i--) ext.push(2 * x[n - 1] - x[i]);
  const run = a => { const y = new Array(a.length); let x1 = a[0], x2 = a[0], y1 = a[0], y2 = a[0];
    for (let i = 0; i < a.length; i++) { const v = a0 * a[i] + a1 * x1 + a2 * x2 - b1 * y1 - b2 * y2; x2 = x1; x1 = a[i]; y2 = y1; y1 = v; y[i] = v; } return y; };
  const y = run(run(ext).reverse()).reverse();
  return y.slice(pad, pad + n);
}
function smooth(x, fc, fs) { const f = fillGaps(x); if (!f.some(isNum)) return f; if (f.some(v => !isNum(v))) { // filter finite runs only
    const out = f.slice(); let i = 0; while (i < f.length) { if (!isNum(f[i])) { i++; continue; } let j = i; while (j < f.length && isNum(f[j])) j++;
      const seg = lowpass(f.slice(i, j), fc, fs); for (let k = i; k < j; k++) out[k] = seg[k - i]; i = j; } return out; }
  return lowpass(f, fc, fs); }
const deriv = (x, fs) => x.map((v, i) => { const a = x[Math.max(0, i - 1)], b = x[Math.min(x.length - 1, i + 1)], d = Math.min(x.length - 1, i + 1) - Math.max(0, i - 1); return d ? (b - a) * fs / d : NaN; });
function unwrapDeg(a) { const o = a.slice(); for (let i = 1; i < o.length; i++) { if (!isNum(o[i]) || !isNum(o[i - 1])) continue; let d = o[i] - o[i - 1]; while (d > 180) { o[i] -= 360; d -= 360; } while (d < -180) { o[i] += 360; d += 360; } } return o; }
function runs(bool) { const r = []; let s = -1; for (let i = 0; i <= bool.length; i++) { if (i < bool.length && bool[i]) { if (s < 0) s = i; } else if (s >= 0) { r.push([s, i - 1]); s = -1; } } return r; }

/* ---------- reference bands (defaults; coach-editable in the app) ---------- */
const REF = {
  sprint_maxv: {
    tc: { lo: .08, hi: .11, unit: "s", better: "lower", note: "Trained sprinters at top speed" },
    tf: { lo: .11, hi: .14, unit: "s" },
    sf: { lo: 4.2, hi: 5.0, unit: "Hz" },
    tdd: { lo: 0, hi: .35, unit: "m", better: "lower", note: "Foot ahead of CoM at touchdown — elite sprinters minimise it" },
    kneeYield: { lo: 0, hi: 25, unit: "°", better: "lower", note: "Extra knee bend after touchdown — elite sprinters minimise it" },
    trunkTD: { lo: -2, hi: 12, unit: "°" },
    shinTD: { lo: -12, hi: 6, unit: "°", note: "Shin forward lean at touchdown (− = ankle ahead of knee)" },
    comOsc: { lo: .03, hi: .08, unit: "m" }
  },
  sprint_accel: {
    tc: { lo: .12, hi: .20, unit: "s", better: "lower" },
    tdd: { lo: -.15, hi: .05, unit: "m", better: "lower", note: "Foot further behind CoM at touchdown links to a better ratio of forces (early acceleration)" },
    shinTD: { lo: 25, hi: 60, unit: "°", better: "higher", note: "Shin forward lean at touchdown, first steps" },
    trunkTO: { lo: 30, hi: 60, unit: "°", better: "higher", note: "Forward trunk at toe-off — explains much of first-step power in world-class men" },
    sepTO: { lo: 70, hi: 130, unit: "°", better: "higher", note: "Thigh separation at toe-off — larger = better first-step power" },
    trunkShin: { lo: -10, hi: 10, unit: "°", note: "Trunk vs shin at touchdown (0 = parallel)" }
  },
  distance: {
    cadence: { lo: 165, hi: 200, unit: "spm" },
    comOsc: { lo: .04, hi: .10, unit: "m", better: "lower" },
    vratio: { lo: 4, hi: 9, unit: "%", better: "lower" },
    tdd: { lo: 0, hi: .30, unit: "m", better: "lower", note: "Overstride check" },
    kneeTD: { lo: 12, hi: 35, unit: "°", note: "Knee bend at touchdown — very straight knee = harsh landing" },
    tcSym: { lo: 0, hi: 5, unit: "%", better: "lower" }
  },
  sprint_block: { rearKneeSet: { lo: 90, hi: 135, unit: "°", note: "Elite range is wide; ~90° rear knee gave the highest block velocity in one study" }, frontKneeSet: { lo: 85, hi: 115, unit: "°" }, btime: { lo: .30, hi: .40, unit: "s" },
    frontHipSet: { lo: 35, hi: 60, unit: "°", guide: true, note: "Guide range only — elite sprinters use a wide range of set positions and no single best one exists" }, rearHipSet: { lo: 70, hi: 100, unit: "°", guide: true, note: "Guide range only — elite sprinters use a wide range of set positions and no single best one exists" },
    trunkSet: { lo: 0, hi: 25, unit: "°", guide: true, note: "Guide range only — elite sprinters use a wide range of set positions and no single best one exists. Hips a little above the shoulders is typical" },
    pushAng: { lo: 38, hi: 55, unit: "°", guide: true, note: "Low push-off angle = force directed forward. Guide range" },
    trunkExit: { lo: 30, hi: 55, unit: "°", guide: true, note: "Trunk stays inclined after the blocks (no popping up). Guide range" },
    frontKneeExit: { lo: 155, hi: 180, unit: "°", guide: true, note: "Front leg close to full extension at block exit. Guide range" } },
  jump: { kvr: { lo: .8, hi: 2, unit: "ratio", better: "higher", note: "Knee/ankle width ratio (front view) — below ~0.8 = knees caving in (screening only)" } },
  lift: { vloss: { lo: 0, hi: 20, unit: "%", better: "lower", note: "Velocity loss across the set" } },
  general: { sym: { lo: 0, hi: 10, unit: "%", better: "lower", note: "Left/right difference" } }
};
function grade(v, r) { if (!r || !isNum(v)) return "info"; if (v >= r.lo && v <= r.hi) return "ok"; if (r.guide) return "warn";   // guide bands never say "work on"

  const span = Math.max(r.hi - r.lo, 1e-6), off = v < r.lo ? (r.lo - v) / span : (v - r.hi) / span;
  if (r.better === "lower" && v < r.lo) return "ok"; if (r.better === "higher" && v > r.hi) return "ok";
  return off > .5 ? "bad" : "warn"; }

/* ---------- core pipeline ---------- */
/* raw: { W, H, frames: [ { lm: [[x,y,vis]×33] | null, wl: [[x,y,z]×33] | null } ] }  (lm normalised 0–1)
   opt: { fps (real capture rate), mode, view ('side'|'front'|'back'), camera ('fixed'|'pan'), height (cm), mass (kg), sex, cutoff (Hz), speed (m/s, optional), ref } */
function analyse(raw, opt) {
  const o = Object.assign({ fps: 60, mode: "any", view: "side", camera: "fixed", height: 175, mass: 70, sex: "male", cutoff: 0, speed: 0, liftTrack: "auto", exercise: "back_squat", load: 0, action: "R", limb: "arm" }, opt || {});
  const REFS = mergeRef(REF, o.ref);
  const n = raw.frames.length, fs = o.fps, W = raw.W, H = raw.H, warn = [];
  if (n < 10) throw new Error("Too few frames with a person detected.");
  const fc = o.cutoff > 0 ? o.cutoff : { hurdle: 12, takeoff: 12, racewalk: 10, sprint_block: 14, cod: 10, sprint_maxv: 14, sprint_accel: 12, distance: 10, jump: 10, dropjump: 14, lift: 6, throw: 16, kick: 16, any: 10 }[o.mode] || 10;
  const fcU = Math.min(fc, fs * 0.4);
  if (fc > fs * 0.4) warn.push(`Frame rate ${fs} fps limits smoothing to ${fcU.toFixed(1)} Hz — use slow-motion (120–240 fps) for running and jumps.`);
  // landmark tracks in pixels, smoothed
  const X = [], Y = [], V = [];
  for (let j = 0; j < 33; j++) {
    const xs = [], ys = [], vs = [];
    for (const f of raw.frames) { const p = f && f.lm && f.lm[j]; const ok = p && (p[2] == null || p[2] > .15); xs.push(ok ? p[0] * W : NaN); ys.push(ok ? p[1] * H : NaN); vs.push(p ? (p[2] ?? 1) : 0); }
    X.push(smooth(xs, fcU, fs)); Y.push(smooth(ys, fcU, fs)); V.push(vs);
  }
  const missing = raw.frames.filter(f => !f || !f.lm).length; if (missing > n * .2) warn.push(`No person detected in ${missing} of ${n} frames — results may be patchy.`);
  // scale from leg length
  const legPx = [];
  for (let i = 0; i < n; i++) for (const s of ["L", "R"]) { const S = SIDES[s]; legPx.push(Math.hypot(X[S.hip][i] - X[S.kn][i], Y[S.hip][i] - Y[S.kn][i]) + Math.hypot(X[S.kn][i] - X[S.an][i], Y[S.kn][i] - Y[S.an][i])); }
  const Hm = (o.height || 175) / 100, legLen = LEG_FRAC * Hm, legP = pct(legPx, .9), mpp = legLen / legP;
  // direction: travel, else facing
  const hipMidX = X[23].map((v, i) => (v + X[24][i]) / 2);
  const firstX = median(hipMidX.slice(0, Math.max(3, n * .1 | 0))), lastX = median(hipMidX.slice(-Math.max(3, n * .1 | 0)));
  let dir = Math.abs(lastX - firstX) > legP * .5 ? Math.sign(lastX - firstX) : Math.sign(median(X[0].map((v, i) => v - (X[7][i] + X[8][i]) / 2))) || 1;
  const travel = Math.abs(lastX - firstX) * mpp;
  // near side (side view)
  const vis = s => mean(["hip", "kn", "an"].flatMap(k => V[SIDES[s][k]]));
  const near = vis("L") >= vis("R") ? "L" : "R";
  // metric coordinates: f = forward (m), u = up (m)
  const F = (j, i) => X[j][i] * mpp * dir, U = (j, i) => (H - Y[j][i]) * mpp;
  const pt = (j, i) => ({ f: F(j, i), u: U(j, i) });
  const midp = (a, b) => ({ f: (a.f + b.f) / 2, u: (a.u + b.u) / 2 }), lerp = (a, b, t) => ({ f: a.f + (b.f - a.f) * t, u: a.u + (b.u - a.u) * t });
  const down = (a, b) => Math.atan2(b.f - a.f, -(b.u - a.u)) * R2D;     // segment from a to b vs downward vertical, forward +
  const incl = (a, b, c) => { const v1 = [a.f - b.f, a.u - b.u], v2 = [c.f - b.f, c.u - b.u]; return Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2))))) * R2D; };
  // angle series
  const A = { trunk: [], L: {}, R: {}, sep: [] };
  for (const s of ["L", "R"]) for (const k of ["thigh", "shank", "hip", "knee", "ankle", "elbow", "shoulder", "shin"]) A[s][k] = [];
  const com = { f: [], u: [], x: [], y: [] }, seg = SEG[o.sex] || SEG.male;
  for (let i = 0; i < n; i++) {
    const shM = midp(pt(11, i), pt(12, i)), hipM = midp(pt(23, i), pt(24, i));
    const lean = Math.atan2(shM.f - hipM.f, shM.u - hipM.u) * R2D; A.trunk.push(lean);
    let cf = 0, cu = 0; const add = (p, m) => { cf += p.f * m; cu += p.u * m; };
    const head = isNum(X[7][i]) && isNum(X[8][i]) ? midp(pt(7, i), pt(8, i)) : pt(0, i);
    add(head, seg.head); add(lerp(shM, hipM, SEGPOS.trunk), seg.trunk);
    for (const s of ["L", "R"]) {
      const S = SIDES[s], hip = pt(S.hip, i), kn = pt(S.kn, i), an = pt(S.an, i), heel = pt(S.heel, i), toe = pt(S.toe, i), sh = pt(S.sh, i), el = pt(S.el, i), wr = pt(S.wr, i), idx = pt(S.idx, i);
      const th = down(hip, kn), sk = down(kn, an), foot = Math.atan2(toe.u - heel.u, toe.f - heel.f) * R2D;
      A[s].thigh.push(th); A[s].shank.push(sk); A[s].shin.push(-sk);
      A[s].hip.push(th + lean); A[s].knee.push(th - sk); A[s].ankle.push(foot - sk);
      A[s].elbow.push(180 - incl(sh, el, wr)); A[s].shoulder.push(down(sh, el) + lean);
      add(lerp(sh, el, SEGPOS.ua), seg.ua); add(lerp(el, wr, SEGPOS.fa), seg.fa); add(lerp(wr, idx, SEGPOS.hand), seg.hand);
      add(lerp(hip, kn, SEGPOS.thigh), seg.thigh); add(lerp(kn, an, SEGPOS.shank), seg.shank); add(lerp(heel, toe, SEGPOS.foot), seg.foot);
    }
    A.sep.push(A.R.thigh[i] - A.L.thigh[i]);
    com.f.push(cf); com.u.push(cu); com.x.push(cf / mpp / dir); com.y.push(H - cu / mpp);
  }
  com.vf = deriv(com.f, fs); com.vu = deriv(com.u, fs);
  const ctx = { o, REFS, n, fs, W, H, X, Y, V, mpp, dir, legLen, Hm, near, F, U, pt, A, com, warn, travel, raw };
  const out = { n, fps: fs, cutoff: fcU, mpp, dir, legLen, near, travel, angles: A, com, X, Y, warnings: warn, metrics: [], steps: [], events: [], cues: [], series: {} };
  const mode = o.mode; CURMODE = mode;
  if (mode === "sprint_maxv" || mode === "sprint_accel" || mode === "distance") running(ctx, out);
  else if (mode === "sprint_block") blockStart(ctx, out);
  else if (mode === "cod") cod(ctx, out);
  else if (mode === "hurdle") hurdle(ctx, out);
  else if (mode === "takeoff") takeoff(ctx, out);
  else if (mode === "racewalk") racewalk(ctx, out);
  else if (mode === "jump" || mode === "dropjump") jump(ctx, out);
  else if (mode === "lift") lift(ctx, out);
  else if (mode === "throw" || mode === "kick") sequence(ctx, out);
  general(ctx, out);
  applyEventRefs(ctx, out);
  quality(ctx, out);
  out.plan = out.quality.unusable ? [] : buildPlan(out, mode); if (out.quality.lowConf) out.plan.forEach(p => p.lowConf = true);
  if (o.view !== "side" && /sprint|distance|lift/.test(mode)) warn.push("Running and lifting metrics need a side-on camera (90° to the direction of travel).");
  if (o.camera === "pan" && /sprint|distance/.test(mode)) warn.push("Panning camera: speed and step length come from the known speed you entered; all angles and timings are still valid.");
  return out;
}
function mergeRef(base, over) { const r = JSON.parse(JSON.stringify(base)); if (over) for (const m in over) for (const k in over[m]) { r[m] = r[m] || {}; r[m][k] = Object.assign({}, r[m][k] || {}, over[m][k]); } return r; }
/* Physically possible ranges. A value outside them is a measurement error (wrong person, missing frames, wrong scale), not technique:
   it is shown as "Check", never graded, never used for cues, score or training advice. */
let CURMODE = "any";
const PLAUS = {
  tc: [.06, .45], tf: [0, .3], sf: [1.2, 6], sl: [.3, 3.2], v: [.5, 12.8], cadence: [90, 300], vratio: [1, 25], duty: [15, 80], tdd: [-.6, .9],
  shinTD: [-45, 85], kneeTD: [-5, 120], kneeYield: [-5, 60], hipTO: [-80, 140], trunkTD: [-25, 95], trunkTO: [-25, 95], sepTD: [0, 160], sepTO: [0, 160],
  trunkShin: [-90, 90], footBack: [-15, 15], thighW: [-2500, 2500], osc: [.005, .25], fAvg: [1, 8], fmaxBW: [1.5, 8], kvert: [5, 200], kleg: [2, 60],
  bvel: [.8, 5.5], btime: [.18, .7], rtime: [.05, .5], bpow: [1, 40], rearKneeSet: [60, 175], frontKneeSet: [50, 160], frontHipSet: [20, 140], rearHipSet: [40, 180],
  trunkSet: [-45, 45], shHands: [-40, 40], comSet: [.3, 1.2], pushAng: [15, 85], trunkExit: [5, 80], frontKneeExit: [100, 180],
  vin: [.5, 10], tdec: [.1, 3], adec: [.5, 15], apk: [1, 40], vout: [.5, 10], codT: [.8, 6], pfctc: [.06, 1.2], ffctc: [.06, 1.2], pfcknee: [0, 140], ffcknee: [0, 140],
  pfctrunk: [-60, 60], ffctrunk: [-60, 60], kvrPlant: [.2, 3], latLean: [0, 60], kvr: [.2, 3], kvrLand: [.2, 3],
  h: [1, 110], hcom: [1, 120], depth: [-60, 80], ttt: [.2, 2], tprop: [.1, 1], rsimod: [.05, 1.2], rsi: [.2, 4.5], v0: [.3, 4.6], ppo: [300, 12000],
  kneeBot: [0, 160], hipBot: [0, 170], trunkBot: [-30, 90], kneeLand: [0, 160], kneeMax: [0, 160],
  mcvBest: [.05, 3.5], mcvFirst: [.05, 3.5], mcv: [.05, 3.5], pcv: [.05, 5], vloss: [0, 90], rom: [5, 200], pct1rm: [20, 110], sway: [0, 40], tecc: [.1, 6], trunk: [-30, 90], shin: [-30, 70],
  xfactor: [0, 120], ankleTD: [-40, 60], iktd: [0, 1.2], thighFlex: [0, 130], thighExt: [-90, 30], frontSide: [20, 90],
  F0kgV: [3, 13], V0V: [5, 13.5], PmaxkgV: [8, 35],
  toDist: [.8, 3.2], landDist: [.4, 2.4], toShare: [35, 80], hFlight: [.15, .6], hRise: [-.1, .6], hTrunk: [-10, 70], hStep: [1.5, 4.5],
  appV: [3, 12], lastStep: [.8, 3.2], penStep: [.8, 3.2], lowering: [-.25, .35], toTc: [.06, .35], toKneeTD: [-5, 60], toKneeMin: [0, 90], toTrunkTD: [-45, 40],
  vxTO: [2, 12], vzTO: [.3, 6], toAngle: [3, 60], vxLoss: [-1, 4.5], peakRise: [.05, 1.6], hopPct: [20, 50], stepPct: [15, 45], jumpPct: [20, 50],
  rwFlight: [0, .2], rwKneeTD: [100, 190], rwKneeVert: [100, 190], rwLegal: [0, 100],
  relAngle: [-10, 80], relSpeed: [2, 35], relHeight: [.5, 3.2]
};
const PLAUS_MODE = { sprint_block: { tc: [.09, .35], tdd: [-.35, .35], tf: [0, .2] }, sprint_accel: { tc: [.08, .3], tdd: [-.35, .35] }, jump: { tf: [.05, .95], depth: [2, 80] }, dropjump: { tc: [.1, .8], tf: [.05, .95] }, lift: { depth: [-60, 40] } };
function plausible(key, value, unit) { if (!isNum(value)) return false; const r = (PLAUS_MODE[CURMODE] || {})[key] || PLAUS[key] || PLAUS[String(key).replace(/Late$/, "")];
  if (r) return value >= r[0] && value <= r[1]; if (/^pk\d/.test(key)) return value > 5 && value < 6000; if (unit === "°") return value > -185 && value < 185; return true; }
function metric(out, key, label, value, unit, extra) { const m = Object.assign({ key, label, value, unit }, extra || {});
  if (!m.text && (isNum(value) ? !plausible(key, value, unit) : true)) { m.status = "implaus"; m.implausible = true; }
  out.metrics.push(m); }
const okm = (out, k) => { const m = out.metrics.find(x => x.key === k); return !!m && !m.implausible; };

/* ---------- running: contacts, steps, spring-mass ---------- */
function footLow(c, s, i) { const S = SIDES[s]; const h = c.U(S.heel, i), t = c.U(S.toe, i);
  const lo = Math.min(h, t), f = Math.abs(h - t) < .02 ? (c.F(S.heel, i) + c.F(S.toe, i)) / 2 : (t < h ? c.F(S.toe, i) : c.F(S.heel, i));
  return { u: lo, f, toe: t, mid: (c.F(S.heel, i) + c.F(S.toe, i)) / 2 }; }
function groundLine(c, sides) { const pts = []; for (let i = 0; i < c.n; i++) for (const s of sides) { const p = footLow(c, s, i); if (isNum(p.u) && isNum(p.f)) pts.push(p); }
  const lowCut = pct(pts.map(p => p.u), .2), low = pts.filter(p => p.u <= lowCut);
  if (c.o.camera === "pan" || low.length < 6) { const g = median(low.map(p => p.u)); return () => g; }
  const mf = mean(low.map(p => p.f)), mu = mean(low.map(p => p.u)); let sxy = 0, sxx = 0; for (const p of low) { sxy += (p.f - mf) * (p.u - mu); sxx += (p.f - mf) ** 2; }
  const b = sxx > 1e-9 ? sxy / sxx : 0; const b2 = Math.abs(b) > .15 ? 0 : b; return f => mu + b2 * (f - mf); }
function contacts(c, ground, thr) {
  const res = [], vRef = Math.max(Math.abs(median(c.com.vf)), .5), tight = .02 * c.legLen / .86;
  for (const s of ["L", "R"]) {
    const P = [...Array(c.n).keys()].map(i => footLow(c, s, i)), vf = deriv(P.map(p => p.mid), c.fs);
    const h = P.map(p => p.u - ground(p.f)), ht = P.map(p => p.toe - ground(p.f));
    const on = [];
    for (let i = 0; i < c.n; i++) { let ok = isNum(h[i]) && h[i] < thr;
      if (ok && c.o.camera !== "pan") ok = Math.abs(vf[i]) < Math.max(.35 * vRef, .6);
      on.push(ok); }
    for (let k = 0; k < 2; k++) for (let i = 1; i < c.n - 1; i++) if (!on[i] && on[i - 1] && (on[i + 1] || on[Math.min(c.n - 1, i + 2)])) on[i] = true;  // fill 1–2 frame holes
    for (let [a, b] of runs(on)) { if (b - a + 1 < 2) continue;
      // the speed gate finds the contact; its edges come from foot height only (smoothing blurs foot speed at landing/toe-off)
      while (a > 0 && !on[a - 1] && isNum(h[a - 1]) && h[a - 1] < thr) a--; while (b < c.n - 1 && !on[b + 1] && isNum(h[b + 1]) && h[b + 1] < thr) b++;
      // refine: touchdown = foot has settled (within 2 cm of this contact's lowest point); toe-off = toe leaves its lowest level
      const mh = minOf(h.slice(a, b + 1)), mt = minOf(ht.slice(a, b + 1));
      let td = a; while (td < b && h[td] > mh + tight) td++;
      let to = b; while (to > td && ht[to] > mt + tight) to--;
      if (to - td + 1 >= 2) res.push({ side: s, td, to, edge: a === 0 || b === c.n - 1 }); }
  }
  return res.sort((p, q) => p.td - q.td);
}
function running(c, out) {
  const { o, A, com, fs, REFS } = c, ref = REFS[o.mode] || {};
  const ground = groundLine(c, ["L", "R"]), thr = .055 * c.legLen;
  const manual = Array.isArray(o.events) && o.events.length;
  const all = manual ? o.events.filter(e => e.side === "L" || e.side === "R").map(e => ({ side: e.side, td: Math.min(e.td, e.to), to: Math.max(e.td, e.to), edge: false })).sort((p, q) => p.td - q.td) : contacts(c, ground, thr);
  const cs = all.filter(x => !x.edge);
  out.events = all.map(x => ({ side: x.side, td: x.td, to: x.to, auto: !manual }));
  out.ground = ground;
  if (c.fs < 100) c.warn.push(`At ${c.fs} fps each frame is ${(1000 / c.fs).toFixed(0)} ms — contact and flight times are ±1 frame. Slow-motion (240 fps) is strongly recommended.`);
  if (cs.length < 2) { c.warn.push("Fewer than two complete ground contacts were found. Film more steps, side-on, with the feet visible, or mark contacts manually in the Viewer."); return; }
  return runningFromEvents(c, out, cs, ref);
}
function runningFromEvents(c, out, cs, ref) {
  const { o, A, com, fs } = c, mass = o.mass || 70, BW = mass * G;
  ref = ref || (c.REFS[o.mode] || {});
  const vfFixed = o.camera !== "pan";
  out.steps = [];
  for (let k = 0; k < cs.length; k++) {
    const x = cs[k], nx = cs[k + 1], s = x.side, S = SIDES[s], other = s === "L" ? "R" : "L";
    const tc = (x.to - x.td + 1) / fs;
    const tdPt = footLow(c, s, x.td);
    const tdd = tdPt.f - com.f[x.td];
    let kneeMax = -Infinity; for (let i = x.td; i <= x.to; i++) kneeMax = Math.max(kneeMax, A[s].knee[i]);
    const st = { side: s, td: x.td, to: x.to, tc, tdd, kneeTD: A[s].knee[x.td], kneeMax, kneeYield: kneeMax - A[s].knee[x.td], kneeTO: A[s].knee[x.to],
      hipTO: A[s].hip[x.to], shinTD: A[s].shin[x.td], trunkTD: A.trunk[x.td], trunkTO: A.trunk[x.to],
      sepTD: Math.abs(A[other].thigh[x.td] - A[s].thigh[x.td]), sepTO: Math.abs(A[other].thigh[x.to] - A[s].thigh[x.to]),
      trunkShin: A.trunk[x.td] - A[s].shin[x.td] };
    // foot speed relative to CoM and thigh angular velocity just before touchdown (retraction)
    // measured over the last ~12 ms before contact (window ends the frame before touchdown)
    const w = Math.max(1, Math.round(fs * .012)), i1 = Math.max(1, x.td - 1), i0 = Math.max(0, i1 - w); const ff = j => footLow(c, s, j).mid;
    st.footBack = -((ff(i1) - com.f[i1]) - (ff(i0) - com.f[i0])) * fs / Math.max(1, i1 - i0);
    st.thighW = (A[s].thigh[i1] - A[s].thigh[i0]) * fs / Math.max(1, i1 - i0);
    st.ankleTD = A[s].ankle[x.td]; st.iktd = Math.abs(c.F(25, x.td) - c.F(26, x.td));
    if (nx && nx.side !== s && nx.td > x.to) {
      st.tf = (nx.td - x.to - 1) / fs; st.tstep = (nx.td - x.td) / fs; st.sf = 1 / st.tstep;
      if (vfFixed) st.sl = Math.abs(footLow(c, nx.side, nx.td).f - tdPt.f);
      st.v = vfFixed ? mean(com.vf.slice(x.td, nx.td + 1)) : (o.speed || NaN);
      if (!vfFixed && st.v) st.sl = st.v * st.tstep;
      let hi = -Infinity, lo = Infinity; for (let i = x.td; i <= nx.td; i++) { hi = Math.max(hi, com.u[i]); lo = Math.min(lo, com.u[i]); } st.osc = hi - lo;
      st.fAvg = st.tstep / tc;                                // mean vertical force in stance (× BW): impulse balance over a step
      Object.assign(st, springMass(mass, st.v, tc, st.tf, LEG_L0 * c.Hm));
    }
    out.steps.push(st);
  }
  if (out.steps.some(x => x.tc < .06)) c.warn.push("A ground contact under 60 ms was found — not physically realistic. Check the contacts in the Viewer and correct them.");
  const S = out.steps, by = (k, side) => mean(S.filter(x => !side || x.side === side).map(x => x[k]));
  const addM = (key, label, unit, refKey, fmt, sym) => { const v = by(key), L = by(key, "L"), R = by(key, "R");
    metric(out, key, label, v, unit, { L, R, sym: sym ? symIdx(L, R) : NaN, ref: ref[refKey || key], status: grade(v, ref[refKey || key]), dp: fmt }); };
  addM("v", "Speed", "m/s", null, 2); addM("tc", "Ground contact time", "s", null, 3, true); addM("tf", "Flight time", "s", null, 3, true);
  addM("sf", "Step frequency", "Hz", null, 2); addM("sl", "Step length", "m", null, 2, true);
  if (o.mode === "distance") { const cad = by("sf") * 60; metric(out, "cadence", "Cadence", cad, "spm", { ref: ref.cadence, status: grade(cad, ref.cadence), dp: 0 });
    const vr = by("osc") / by("sl") * 100; metric(out, "vratio", "Vertical ratio (oscillation ÷ step length)", vr, "%", { ref: ref.vratio, status: grade(vr, ref.vratio), dp: 1 });
    const df = by("tc") / (2 * by("tstep")) * 100; metric(out, "duty", "Duty factor (stance share of stride)", df, "%", { dp: 0 }); }
  addM("tdd", "Touchdown distance (foot ahead of CoM)", "m", null, 2, true);
  addM("shinTD", "Shin forward lean at touchdown", "°", null, 0); addM("kneeTD", "Knee bend at touchdown", "°", null, 0);
  addM("kneeYield", "Knee yield in stance (extra bend after touchdown)", "°", null, 0, true);
  addM("hipTO", "Hip angle at toe-off (− = extension)", "°", null, 0); addM("trunkTD", "Trunk lean at touchdown", "°", null, 0); addM("trunkTO", "Trunk lean at toe-off", "°", null, 0);
  addM("sepTD", "Thigh separation at touchdown", "°", null, 0); addM("sepTO", "Thigh separation at toe-off", "°", null, 0);
  if (o.mode === "sprint_accel" || o.mode === "sprint_block") addM("trunkShin", "Trunk minus shin angle at touchdown (0 = parallel)", "°", null, 0);
  addM("footBack", "Foot backward speed vs CoM just before touchdown", "m/s", null, 2); addM("thighW", "Thigh angular velocity at touchdown (− = retracting)", "°/s", null, 0);
  addM("ankleTD", "Ankle dorsiflexion at touchdown (+ = toes up)", "°", null, 0);
  addM("iktd", "Knee-to-knee distance at touchdown (low impact on speed)", "m", null, 2);
  { // front-side vs back-side (Mann; Clark): peak thigh flexion in front vs extension behind, over the clip
    const fl = ["L", "R"].map(sd => pct(A[sd].thigh, .97)), ex = ["L", "R"].map(sd => pct(A[sd].thigh, .03));
    const F = mean(fl), E = mean(ex), share = F / (F + Math.abs(E)) * 100;
    metric(out, "thighFlex", "Peak thigh flexion in front (swing)", F, "°", { dp: 0, L: fl[0], R: fl[1], sym: symIdx(fl[0], fl[1]) });
    metric(out, "thighExt", "Peak thigh extension behind (− = behind)", E, "°", { dp: 0, L: ex[0], R: ex[1] });
    const lab = share > 62 ? "front-side" : share < 52 ? "ground-based" : "neutral";
    metric(out, "frontSide", "Front-side share of thigh motion", share, "%", { dp: 0, extra: `Strategy: ${lab} (Jarvis heuristic). Fast athletes can be front-side or ground-based — compare with the athlete's own best runs.` });
    out.strategy = lab; }
  addM("osc", "CoM vertical oscillation", "m", "comOsc", 3);
  addM("fAvg", "Mean vertical force in stance (impulse balance)", "× BW", null, 2); addM("fmaxBW", "Peak vertical force (spring-mass estimate)", "× BW", null, 2);
  addM("kvert", "Vertical stiffness", "kN/m", null, 1); addM("kleg", "Leg stiffness", "kN/m", null, 1);
  if (o.mode === "distance") { const t = out.metrics.find(m => m.key === "tc"); if (t) { t.ref = ref.tcSym; } }
  cuesRunning(c, out);
}
function springMass(m, v, tc, tf, L) { // Morin et al. 2005
  if (!(m > 0 && tc > 0 && tf >= 0)) return {};
  const Fmax = m * G * Math.PI / 2 * (tf / tc + 1), dy = Fmax * tc * tc / (m * Math.PI ** 2) + G * tc * tc / 8;
  const r = { fmaxBW: Fmax / (m * G), dyc: dy, kvert: Fmax / dy / 1000 };
  if (v > 0 && L > v * tc / 2) { const dL = L - Math.sqrt(L * L - (v * tc / 2) ** 2) + dy; r.kleg = Fmax / dL / 1000; }
  return r;
}

/* ---------- block start (side-on, fixed camera) ---------- */
/* Set position → movement onset → rear foot and front foot leave the blocks → first steps.
   Block velocity (CoM horizontal speed at block exit) is the usual measure of start performance (Bezodis et al. 2019). */
function blockStart(c, out) {
  const { o, A, com, fs, n } = c, ref = c.REFS.sprint_block || {}, mass = o.mass || 70;
  // Start detection that survives a panning camera and an "on your marks → set" rise:
  // CoM motion is measured relative to the front block foot (which stays put until block exit).
  const q0 = Math.max(3, Math.round(fs * .3)), fm = s => median([...Array(Math.min(n, q0)).keys()].map(i => footLow(c, s, i).mid));
  const front = fm("L") > fm("R") ? "L" : "R", rear = front === "L" ? "R" : "L";
  // Missing frames (athlete hidden, blurred, other people) are bridged by interpolation for *detection* only;
  // every angle is then read from the nearest frame where the athlete was really seen.
  const fillAll = x => { const y = fillGaps(x, 1e9); let f = y.findIndex(isNum); if (f < 0) return y.map(() => 0); for (let i = 0; i < f; i++) y[i] = y[f];
    for (let i = 1; i < y.length; i++) if (!isNum(y[i])) y[i] = y[i - 1]; return y; };
  const seen = i => i >= 0 && i < n && isNum(com.f[i]) && isNum(A[front].knee[i]) && isNum(A[rear].knee[i]);
  const snap = (i, back = true) => { if (seen(i)) return i; const lim = Math.round(fs * .2); for (let d = 1; d <= lim; d++) { const p = back ? [i - d, i + d] : [i + d, i - d]; for (const j of p) if (seen(j)) return j; } return i; };
  const rel = lowpass(fillAll(com.f.map((f, i) => f - footLow(c, front, i).mid)), 6, fs), relV = deriv(rel, fs), vu = lowpass(fillAll(com.vu.slice()), 6, fs);
  const w1 = Math.max(2, Math.round(fs * .08)), w3 = Math.max(3, Math.round(fs * .12));
  const pan = o.camera === "pan", toeUs = {}, toeFs = {};
  for (const s of ["L", "R"]) { toeUs[s] = fillAll([...Array(n).keys()].map(i => c.U(SIDES[s].toe, i))); toeFs[s] = fillAll([...Array(n).keys()].map(i => c.F(SIDES[s].toe, i))); }
  // a real start = forward drive that keeps going AND a foot leaving its block soon after (rules out the rise from 'marks' to 'set')
  const realStart = i => { const e45 = Math.min(n - 1, i + Math.round(fs * .45)), e70 = Math.min(n - 1, i + Math.round(fs * .7));
    let gain = -Infinity; for (let k = i; k <= e45; k++) gain = Math.max(gain, rel[k] - rel[i]); if (gain < .12) return false;
    for (const s of ["L", "R"]) { const u0 = toeUs[s][i], f0 = toeFs[s][i]; let run = 0;
      for (let k = i + 1; k <= e70; k++) { const d = Math.hypot(pan ? 0 : toeFs[s][k] - f0, toeUs[s][k] - u0); run = d > .06 ? run + 1 : 0; if (run >= 2) return true; } }
    return false; };
  let drive = -1, how = "sustained";
  for (let i = 1; i < n - w1; i++) { let ok = true; for (let k = 0; k <= w1; k++) if (!(relV[i + k] > .5)) { ok = false; break; }
    if (ok && rel[Math.min(n - 1, i + w3)] - rel[i] > .06 && realStart(i)) { drive = i; break; } }
  if (drive < 0) { // fallback: the hips move clearly ahead of the front block foot and stay ahead
    const base = median(rel.slice(0, q0)); for (let i = 1; i < n - 2; i++) if (rel[i] - base > .12 && rel[i + 1] - base > .12 && rel[i + 2] - base > .12) { let d0 = i; while (d0 > 1 && rel[d0 - 1] - base > .03) d0--; if (realStart(d0)) { drive = d0; how = "displacement"; break; } } }
  // Partial report when the block exit isn't in the data: 'set' = the last still frame, 'marks' = an earlier still with a lower CoM
  const still0 = i => seen(i) && Math.abs(relV[i]) < .15 && Math.abs(vu[i]) < .15;
  const partial = (upto, msg) => { c.warn.push(msg); let st = -1; for (let i = Math.min(n - 1, upto); i >= 0; i--) if (still0(i)) { st = i; break; }
    if (st < 0) { const f0 = [...Array(n).keys()].find(seen); out.block = { marks: -1, set: -1, first: f0 ?? -1, onset: -1, drive: -1, rearOff: -1, frontOff: -1, front, rear, partial: true };
      c.warn.push("No still 'set' position could be identified (landmarks too unsteady while crouched) — the first frame where the athlete was detected is shown instead, without set targets."); return; }
    if (st < 0) return; let mk = -1; { let j = st; while (j > 0 && (still0(j) || !seen(j))) j--; let lo = Infinity, li = -1; for (let i = 0; i <= j; i++) if (seen(i) && com.u[i] < lo) { lo = com.u[i]; li = i; } if (li >= 0 && com.u[st] - lo > .05) mk = li; }
    out.block = { marks: mk, set: st, onset: -1, drive: -1, rearOff: -1, frontOff: -1, front, rear, partial: true };
    const inc = (s, k, i) => 180 - A[s][k][i], M0 = (k, l, v, u, dp) => metric(out, k, l, v, u, { dp, ref: ref[k], status: grade(v, ref[k]) });
    M0("rearKneeSet", "Rear knee angle in 'set' (180 = straight)", inc(rear, "knee", st), "°", 0); M0("frontKneeSet", "Front knee angle in 'set'", inc(front, "knee", st), "°", 0);
    M0("frontHipSet", "Front hip angle in 'set' (trunk–thigh)", inc(front, "hip", st), "°", 0); M0("rearHipSet", "Rear hip angle in 'set'", inc(rear, "hip", st), "°", 0);
    M0("trunkSet", "Trunk to horizontal in 'set' (+ = hips above shoulders)", A.trunk[st] - 90, "°", 0); };
  if (drive < 0) { partial(n - 1, "No start out of the blocks was found in the analysed frames — the athlete stays in the blocks, or was lost when he started moving. 'Set' angles are shown; block times and steps need the drive to be in the clip (see the tracking note above)."); return; }
  if (how !== "sustained") c.warn.push("Start found from hip movement (frames missing around the gun) — block timings are approximate.");
  // walk back from the drive to the first movement, but never past the still 'set' hold (max 0.25 s)
  let onset = drive; const still = i => Math.hypot(relV[i], vu[i]) < .12;
  { const cu = lowpass(fillAll(com.u.slice()), 6, fs), w0 = Math.max(0, drive - Math.round(fs * .5)), w9 = Math.max(1, drive - Math.round(fs * .3));
    const b0 = median(rel.slice(w0, w9)), bu = median(cu.slice(w0, w9));   // 'set' baseline; first movement can be backward or upward
    const dev = i => Math.hypot(rel[i] - b0, cu[i] - bu), nz = median(rel.slice(w0, w9).map((_, k) => dev(w0 + k)));
    const thr = Math.max(.004, 3 * (nz || 0));                            // above this clip's own jitter in 'set'
    while (onset > 1 && drive - onset < fs * .3 && dev(onset - 1) > thr) onset--; }
  const set0 = Math.max(0, onset - 1);
  const pre = relV.slice(Math.max(0, onset - Math.round(fs * .3)), onset).map(Math.abs);
  if (onset < Math.max(2, fs * .08) || !pre.length || median(pre) > .25) {   // no still 'set' before the drive: the clip began after the gun
    c.warn.push("The clip starts after the athlete was already moving, so the 'set' position and block phase can't be measured. Start recording in 'set' (before the gun). The steps below are still analysed.");
    { const f0 = [...Array(n).keys()].find(seen); out.block = { marks: -1, set: -1, first: f0 ?? -1, onset: -1, drive: -1, rearOff: -1, frontOff: -1, front, rear, partial: true, late: true }; }
    const ground = groundLine(c, ["L", "R"]); out.ground = ground; const cs = contacts(c, ground, .055 * c.legLen).filter(x => !x.edge && x.td >= drive && (x.to - x.td + 1) / fs >= .05 && (x.to - x.td + 1) / fs <= .35);
    out.events = cs.map(x => ({ side: x.side, td: x.td, to: x.to, auto: true }));
    if (cs.length) { runningFromEvents(c, out, cs, c.REFS.sprint_accel || {}); out.steps.forEach((x, k) => x.phase = k < 4 ? "first" : "later"); }
    return; }
  const set = snap(set0, true);
  // 'On your marks': an earlier still position with the CoM clearly lower than in 'set'
  const comU = fillAll(com.u.slice());
  let marks = -1; { let j = set0; while (j > 0 && Math.abs(relV[j]) < .25 && Math.abs(vu[j]) < .25) j--;               // skip the set hold
    if (j > 2) { let lo = Infinity, li = -1; for (let i = 0; i <= j; i++) if (seen(i) && com.u[i] < lo) { lo = com.u[i]; li = i; } if (li >= 0 && comU[set] - lo > .05) { marks = li; for (let i = li; i <= j; i++) if (seen(i) && com.u[i] < lo + .01) marks = i; } } }
  const leave = s => { const u0 = toeUs[s][set0], f0s = toeFs[s][set0], hold = Math.max(2, Math.round(fs * .02)), thr = pan ? .04 : .05;
    const moved = i => { const du = toeUs[s][i] - u0, df = pan ? 0 : toeFs[s][i] - f0s; return Math.hypot(df, du) > thr; };
    for (let i = onset; i < n - hold; i++) { let ok = true; for (let k = 0; k <= hold; k++) if (!moved(i + k)) { ok = false; break; } if (ok) return Math.max(onset, i - 1); } return -1; };
  const rearOff = leave(rear), frontOff = leave(front);
  if (frontOff >= 0 && frontOff - onset < Math.max(2, fs * .1)) { partial(onset - 1, "The block phase (first movement → front foot off) was too short to be real — the athlete was missing or mis-detected at the start, so block times, block exit and the first steps aren't shown. 'Set' angles are shown if they could be measured."); return; }
  if (frontOff < 0) { partial(onset - 1, "The front foot never left the block in the analysed frames — the clip ends (or the athlete was lost) during the push. 'Set' angles are shown; film a little longer after the start."); return; }
  const exitA = snap(frontOff, true);
  const inc = (s, k, i) => 180 - A[s][k][i];                // included angle (180 = straight), as reported in start research
  const shM = i => (c.F(11, i) + c.F(12, i)) / 2, wrM = i => (c.F(15, i) + c.F(16, i)) / 2;
  const bt = (frontOff - onset) / fs, vb = pan ? Math.max(...deriv(lowpass(fillGaps(com.f.map((f, i) => f - footLow(c, front, i).mid)), 12, fs), fs).slice(onset, frontOff + 1).filter(isNum)) : com.vf[frontOff];
  const toe = { f: c.F(SIDES[front].toe, exitA), u: c.U(SIDES[front].toe, exitA) }, push = Math.atan2(com.u[exitA] - toe.u, com.f[exitA] - toe.f) * R2D;
  out.block = { marks, set, onset, drive, rearOff, frontOff, exitA, front, rear };
  const M = (k, l, v, u, dp, extra) => metric(out, k, l, v, u, Object.assign({ dp, ref: ref[k], status: grade(v, ref[k]) }, extra || {}));
  M("bvel", "Block velocity (CoM speed leaving the blocks)", vb, "m/s", 2, { extra: pan ? "Panning camera: measured against the front block foot — indicative; use a fixed camera for testing" : "Main measure of start performance — compare with the athlete's own best" });
  M("btime", "Block time (first movement → front foot off)", bt, "s", 3);
  if (rearOff >= 0 && frontOff > onset) M("rtime", "Rear-foot push time", (rearOff - onset) / fs, "s", 3, { extra: `${((rearOff - onset) / (frontOff - onset) * 100).toFixed(0)}% of block time` });
  M("bpow", "Block power (average horizontal, per kg)", .5 * vb * vb / bt, "W/kg", 1, { extra: "½·v² ÷ block time" });
  M("rearKneeSet", "Rear knee angle in 'set' (180 = straight)", inc(rear, "knee", set), "°", 0);
  M("frontKneeSet", "Front knee angle in 'set'", inc(front, "knee", set), "°", 0);
  M("frontHipSet", "Front hip angle in 'set' (trunk–thigh)", inc(front, "hip", set), "°", 0);
  M("rearHipSet", "Rear hip angle in 'set'", inc(rear, "hip", set), "°", 0);
  M("trunkSet", "Trunk to horizontal in 'set' (+ = hips above shoulders)", A.trunk[set] - 90, "°", 0);
  M("shHands", "Shoulders ahead of hands in 'set'", (shM(set) - wrM(set)) * 100, "cm", 0);
  { const gU = Math.min(...["L", "R"].flatMap(q => [c.U(SIDES[q].toe, set), c.U(SIDES[q].heel, set)]).filter(isNum));
    if (isFinite(gU)) M("comSet", "Centre of mass height above the feet in 'set'", com.u[set] - gU, "m", 2); }
  M("pushAng", "Push-off angle at block exit (toe → CoM vs ground)", push, "°", 0);
  M("trunkExit", "Trunk angle to horizontal at block exit", 90 - A.trunk[exitA], "°", 0);
  M("frontKneeExit", "Front knee angle at block exit", inc(front, "knee", exitA), "°", 0);
  const ri = inc(rear, "knee", set);
  if (okm(out, "rearKneeSet") && ri > (ref.rearKneeSet ? ref.rearKneeSet.hi : 135)) out.cues.push({ s: "info", t: `Rear knee is ${ri.toFixed(0)}° in 'set'. Elite sprinters use a wide range, but one study found a more bent rear knee (~90°) gave higher block velocity than 115–135°. Try moving the rear block closer and compare block velocity.`, d: ["Block spacing trials (medium spacing, ~45% of leg length)", "Rear-leg push drills (single-leg block starts)"] });
  if (okm(out, "rtime") && okm(out, "btime") && (rearOff - onset) / (frontOff - onset) < .35) out.cues.push({ s: "warn", t: "Rear leg leaves very early — little push from the rear block. Cue 'push both blocks, rear leg finishes the push'.", d: ["Banded rear-leg drives from blocks", "Med-ball start throws"] });
  if (okm(out, "trunkExit") && 90 - A.trunk[exitA] > 60) out.cues.push({ s: "warn", t: "Trunk pops up at block exit. Cue 'stay long through the front leg'.", d: ["Push-up starts", "Sled starts"] });
  // force–velocity profile from the video itself (Samozino method on CoM distance–time), fixed camera only
  if (o.camera !== "pan") { const dmax = com.f[n - 1] - com.f[onset];
    if (dmax >= 4) { const sp = []; for (let d = 1; d <= Math.floor(dmax); d++) { let i = onset; while (i < n - 1 && com.f[i] - com.f[onset] < d) i++; sp.push({ d, t: (i - onset) / fs }); }
      try { const fv = sprintFV(sp, { mass, height: o.height }); const ex = `From ${dmax.toFixed(1)} m of video — V0 is extrapolated, so use gates over 30 m for testing`;
        metric(out, "F0kgV", "F0 from video (max horizontal force)", fv.F0kg, "N/kg", { dp: 2, extra: ex }); metric(out, "V0V", "V0 from video", fv.V0, "m/s", { dp: 2, extra: "Short clips under-estimate V0" });
        metric(out, "PmaxkgV", "Pmax from video", fv.Pmaxkg, "W/kg", { dp: 1 }); out.fvVideo = fv; } catch (e) { } } }
  // first steps after block exit, reusing the running engine
  const ground = groundLine(c, ["L", "R"]); out.ground = ground;
  const csAll = contacts(c, ground, .055 * c.legLen).filter(x => x.td > frontOff + 1 && !x.edge && (x.to - x.td + 1) / fs <= .35), cs = csAll.slice(0, 4);
  out.events = csAll.map(x => ({ side: x.side, td: x.td, to: x.to, auto: true })).concat([{ side: "B", td: onset, to: frontOff, auto: true, label: "Block phase" }]);
  if (cs.length >= 1) runningFromEvents(c, out, cs, c.REFS.sprint_accel || {});
  else { c.warn.push("First steps weren't found — keep the first 2–3 steps in frame for touchdown and contact analysis."); return; }
  if (csAll.length > cs.length) {   // every later step in the clip: step table + 'later steps' summary
    const nw = c.warn.length, tmp = { metrics: [], cues: [], steps: [], events: [], series: {}, warnings: [] };
    runningFromEvents(c, tmp, csAll, {}); c.warn.length = nw;
    out.steps = tmp.steps; const late = tmp.steps.slice(4), av = k => mean(late.map(x => x[k]).filter(isNum));
    const L = (k, l, u, dp) => { const v = av(k); if (isNum(v)) metric(out, k + "Late", `Later steps (5–${tmp.steps.length}): ${l}`, v, u, { dp, extra: "Transition phase — trend toward upright running: shorter contacts, smaller shin angle" }); };
    L("tc", "contact time", "s", 3); L("tf", "flight time", "s", 3); L("sf", "step frequency", "Hz", 2); if (!pan) L("sl", "step length", "m", 2);
    L("shinTD", "shin lean at touchdown", "°", 0); L("trunkTD", "trunk lean at touchdown", "°", 0); L("tdd", "touchdown distance", "m", 2); L("kneeYield", "knee yield", "°", 0);
    if (!pan) L("v", "speed", "m/s", 2); }
  out.steps.forEach((x, k) => x.phase = k < 4 ? "first" : "later");
}

/* ---------- team sport: change of direction / deceleration ---------- */
/* Side-on: approach speed, braking, turn, re-acceleration, video COD time; penultimate (PFC) and final foot contact (FFC).
   Front view: knee alignment and lateral trunk lean at the plant. Faster 180° turners show deeper PFC hip/knee/ankle flexion (Dos'Santos et al. 2020). */
function cod(c, out) {
  const { o, A, com, fs, n } = c, side = o.view === "side";
  const vx = com.vf.map(v => v * c.dir);
  let pk = 0; for (let i = 0; i < n * .65; i++) if (Math.abs(vx[i]) > Math.abs(vx[pk])) pk = i;
  const sg = Math.sign(vx[pk]) || 1, v = vx.map(x => x * sg), x = com.f.map(f => f * c.dir * sg);
  let turn = -1; for (let i = pk; i < n; i++) if (v[i] <= 0) { turn = i; break; }
  const ground = groundLine(c, ["L", "R"]); out.ground = ground;
  const cs = contacts(c, ground, .055 * c.legLen).filter(q => !q.edge);
  out.events = cs.map(q => ({ side: q.side, td: q.td, to: q.to, auto: true }));
  if (side) {
    metric(out, "vin", "Approach speed (peak)", v[pk], "m/s", { dp: 2 });
    const end = turn >= 0 ? turn : n - 1, acc = deriv(lowpass(v, Math.min(5, fs * .2), fs), fs);   // 5 Hz on speed before differentiating
    metric(out, "tdec", turn >= 0 ? "Braking time (peak speed → stopped)" : "Braking time (peak → lowest speed)", (end - pk) / fs, "s", { dp: 2 });
    metric(out, "adec", "Average deceleration", (v[pk] - v[end]) / ((end - pk) / fs || 1), "m/s²", { dp: 1 });
    metric(out, "apk", "Peak deceleration", -minOf(acc.slice(pk, end + 1)), "m/s²", { dp: 1 });
    if (turn >= 0) { const after = v.slice(turn, Math.min(n, turn + Math.round(fs * 1.5))).map(q => -q), ex = maxOf(after);
      metric(out, "vout", "Exit speed (within 1.5 s of the turn)", ex, "m/s", { dp: 2 });
      if (o.camera !== "pan") { const d = o.codDist || 2.5, tx = x[turn]; let a = -1, b = -1;
        for (let i = turn; i >= 0; i--) if (x[i] <= tx - d) { a = i; break; } for (let i = turn; i < n; i++) if (x[i] <= tx - d) { b = i; break; }
        if (a >= 0 && b >= 0) metric(out, "codT", `COD time (${d} m in and out, video)`, (b - a) / fs, "s", { dp: 2, extra: "Approximate — use gates for testing" }); } }
  }
  // final and penultimate foot contacts
  let ffcI = -1; if (turn >= 0) ffcI = cs.findIndex(q => q.td <= turn + 1 && q.to >= turn - 1);
  if (ffcI < 0 && turn >= 0) { let bd = Infinity; cs.forEach((q, i) => { const d = Math.abs(q.td - turn); if (q.td <= turn && d < bd) { bd = d; ffcI = i; } }); }
  if (ffcI < 0 && !side) { let bd = -1; cs.forEach((q, i) => { const d = q.to - q.td; if (d > bd) { bd = d; ffcI = i; } }); }   // front view: longest contact = plant
  if (ffcI < 0) { c.warn.push("The plant (final foot contact) wasn't found — keep both feet in view through the turn."); return; }
  const ffc = cs[ffcI], pfc = cs.slice(0, ffcI).reverse().find(q => q.side !== ffc.side);
  const lean = i => A.trunk[i] * c.dir * sg;
  const desc = (q, tag, name) => { let km = -Infinity; for (let i = q.td; i <= q.to; i++) km = Math.max(km, A[q.side].knee[i]);
    metric(out, tag + "tc", `${name} contact time (${q.side})`, (q.to - q.td + 1) / fs, "s", { dp: 3 });
    metric(out, tag + "knee", `${name} max knee bend`, km, "°", { dp: 0 });
    if (side) metric(out, tag + "trunk", `${name} trunk lean (− = leaning back)`, lean(q.td), "°", { dp: 0 }); return km; };
  const pk1 = pfc ? desc(pfc, "pfc", "Penultimate step") : NaN, fk = desc(ffc, "ffc", "Plant step");
  out.cod = { pk, turn, ffc, pfc };
  if (!side) { const ratio = i => Math.abs(c.X[25][i] - c.X[26][i]) / Math.max(1, Math.abs(c.X[27][i] - c.X[28][i]));
    let r = Infinity, lat = 0; for (let i = ffc.td; i <= ffc.to; i++) { r = Math.min(r, ratio(i));
      const sx = (c.X[11][i] + c.X[12][i]) / 2, hx = (c.X[23][i] + c.X[24][i]) / 2, sy = (c.Y[11][i] + c.Y[12][i]) / 2, hy = (c.Y[23][i] + c.Y[24][i]) / 2;
      lat = Math.max(lat, Math.abs(Math.atan2(sx - hx, hy - sy) * R2D)); }
    const kref = c.REFS.jump.kvr; metric(out, "kvrPlant", "Knee/ankle width ratio on the plant", r, "", { dp: 2, ref: kref, status: grade(r, kref) });
    metric(out, "latLean", "Max sideways trunk lean on the plant", lat, "°", { dp: 0 });
    if (r < kref.lo) out.cues.push({ s: "warn", t: "Knee caves in on the plant — a known knee-load risk pattern when cutting. Screen and coach the plant position.", d: ["Deceleration drills: 3-step stop with knee over toes", "Lateral band walks / hip abductor strength", "Single-leg landing holds"] });
    if (lat > 20) out.cues.push({ s: "info", t: `Trunk leans ${lat.toFixed(0)}° sideways on the plant. Leaning toward the new direction helps the turn; leaning away over the plant leg raises knee load.`, d: [] }); }
  if (pfc && okm(out, "pfcknee") && okm(out, "ffcknee") && fk > 0 && pk1 < fk * .8) out.cues.push({ s: "warn", t: "Most of the braking happens on the plant step. Faster turners sink lower on the penultimate step — cue 'brake early, get low on the step before'.", d: ["Penultimate-step deceleration drills", "Eccentric squats / drop-and-stick", "505 with emphasis on the preparatory step"] });
  if (side && turn < 0) c.warn.push("No full reversal found — scored as a deceleration (stop) only.");
  if (!out.cues.length) out.cues.push({ s: "ok", t: "No red flags against the current bands — track these numbers over time and compare left vs right turns.", d: [] });
}

/* ---------- data quality: can this clip be trusted? ---------- */
function quality(c, out) {
  const { o, n, fs, raw } = c, mode = o.mode, reasons = [];
  const det = raw.frames.filter(f => f && f.lm).length / Math.max(1, n);
  const fast = /sprint|distance|jump|dropjump|cod|throw|kick/.test(mode);
  let fpsF = 1; if (fast) fpsF = fs >= 200 ? 1 : fs >= 100 ? .85 : fs >= 50 ? .6 : .35;
  const camF = /sprint_block|cod/.test(mode) && o.camera === "pan" ? .55 : 1;
  const imp = out.metrics.filter(m => m.implausible && !m.minor && isNum(m.value)).length, impF = 1 - Math.min(.6, imp * .1);
  const lostF = (o.lostFrac != null) ? Math.max(.3, 1 - o.lostFrac) : 1;
  const score = Math.round(100 * Math.min(1, det) * fpsF * camF * impF * lostF);
  if (det < .9) reasons.push(`Athlete detected in only ${Math.round(det * 100)}% of frames`);
  if (o.lostFrac > .1) reasons.push(`Athlete hidden or unclear in ${Math.round(o.lostFrac * 100)}% of the clip`);
  if (fast && fs < 100) reasons.push(`${Math.round(fs)} fps is too slow for this movement (use slow motion, 120–240 fps)`);
  if (camF < 1) reasons.push("Panning camera — block starts and turns need a fixed tripod");
  if (o.crowd > 0) reasons.push("Other people in the video");
  if (imp) reasons.push(`${imp} value${imp > 1 ? "s" : ""} outside what is physically possible`);
  const level = score >= 75 ? "good" : score >= 50 ? "fair" : "poor", reliable = level !== "poor" && imp <= 2 && det >= .6;
  out.quality = { score, level, reliable, reasons, det, fps: fs, implausible: imp };
  out.quality.lowConf = !reliable;
  const broken = imp >= 5 || det < .45 || (out.block && out.block.partial && out.block.set < 0);   // landmarks clearly damaged, or the key position never found
  if (isNum(score) && score < 25 && broken) {   // far too poor to coach from: values shown, nothing graded
    out.quality.unusable = true;
    out.metrics.forEach(m => { if (!m.implausible) { m.status = "info"; m.lowConf = false; } });
    out.cues = [{ s: "bad", t: `Data quality ${score}/100 — this clip is too poor to grade or coach from. The measured values are listed for reference only; no score, colours or training plan.`, d: ["Fixed tripod, side-on (90° to the lane), at hip height", "Slow motion (120–240 fps), bright light", "Only the athlete in frame, whole body and feet visible", "Heavy pose model; tap 👤 Pick the athlete", "Start recording in 'set' and keep filming 6–8 steps after the blocks"] }];
  }
  if (!reliable) {   // keep the full report, but say clearly how far to trust it
    out.cues.unshift({ s: "bad", t: "Low-confidence clip: every value, colour and training suggestion below comes from poor video. Use it as a first look and confirm with a re-film before changing training.", d: ["Fixed tripod, side-on (90° to the lane), at hip height", "Slow motion (120–240 fps), bright light", "Only the athlete in frame, whole body and feet visible", "Start recording in 'set' and keep filming 6–8 steps after the blocks"] });
    out.metrics.forEach(m => { if (/ok|warn|bad/.test(m.status || "")) m.lowConf = true; });
  }
}

/* ---------- training plan: weakness → sessions ---------- */
/* Prescriptions are starting points for the coach. Fit them around the athlete's week: 48 h between high-intensity sprint
   sessions, drills as warm-up/primers on sprint days, re-test in the recovery/test week (3 + 1 model). */
const PLANLIB = {
  tdd: { modes: /sprint_accel|sprint_block/, weakness: "Foot lands in front of the centre of mass in the first steps (braking)",
    why: "Early acceleration needs force pointed backwards. Landing under or behind the hips gives a better ratio of forces.",
    sessions: [["Wall drill: marches → single switches → triple switches", "3 × (3 × 5 s each leg), 60 s rest", "Push the wall away; foot strikes under the hip"],
      ["Heavy sled sprint (speed-strength)", "4 × 15 m, 3 min rest, load set by your sled-time rule", "Long push, eyes down, no reaching"],
      ["Falling starts", "4 × 10 m, walk-back recovery", "Fall until you must step — step lands behind the hips"]], freq: "2 × per week on acceleration days", retest: "Touchdown distance of steps 1–3" },
  shinTD: { modes: /sprint_accel|sprint_block/, weakness: "Shin too upright at touchdown in the first steps",
    why: "A forward-leaning shin at touchdown lets force go backwards instead of up.",
    sessions: [["Wall drill marches", "3 × 20 contacts", "Knee drives forward, ankle stays under the knee"], ["Resisted marches (band or light sled)", "3 × 15 m", "Shin and trunk lean together"],
      ["Hill sprints 5–8% slope", "6 × 15 m, full walk-back", "Push the hill away"]], freq: "2 × per week", retest: "Shin angle at touchdown, steps 1–3" },
  trunkTO: { modes: /sprint_accel|sprint_block/, weakness: "Trunk rises too early (popping up)",
    why: "A forward trunk at toe-off explains much of first-step power; rising early points force upwards.",
    sessions: [["Push-up starts", "4 × 10 m, 90 s rest", "Stay long through the push leg for 3 steps"], ["Sled push (prowler)", "4 × 15 m, 2 min rest", "Hands high, body at 45°"],
      ["Med-ball forward scoop throw into sprint", "4 × (throw + 10 m)", "Chase the ball out low"]], freq: "2 × per week", retest: "Trunk angle at toe-off, steps 1–3" },
  sepTO: { modes: /sprint_accel|sprint_block/, weakness: "Small thigh split at toe-off",
    why: "Driving the swing knee while the back leg finishes the push is linked to first-step power.",
    sessions: [["A-march → A-skip with full split", "3 × 20 m each", "Big knee, big push at the same moment"], ["Single-leg bounds", "3 × 6 each leg, full rest", "Drive the free knee hard"],
      ["Hip-flexor strength: banded knee drives / hanging knee raises", "3 × 8 each, 2 × per week in gym", "Fast up, slow down"]], freq: "2 × per week", retest: "Thigh separation at toe-off" },
  kneeYield: { modes: /sprint_maxv/, weakness: "Leg too soft at touchdown (knee collapses)",
    why: "Extra knee bend after touchdown lengthens contact. Faster sprinters keep the leg stiff.",
    sessions: [["Pogo jumps (stiff ankles)", "3 × 15, 90 s rest", "Bounce off the ground, heels never touch"], ["Hurdle hops (low)", "4 × 5, 2 min rest", "Minimal ground time"],
      ["Isometric quarter-squat / mid-thigh pull", "4 × 5 s maximal, 2 min rest", "Push as hard as possible"], ["Heavy calf raises + bent-knee (soleus) raises", "3 × 10 each, gym days", "Pause at the top"]], freq: "2 × per week, 48 h before max-velocity days", retest: "Knee yield and contact time at max velocity" },
  tc: { modes: /sprint_maxv/, weakness: "Ground contact long for top speed",
    why: "To run faster the same force has to go in faster (see Reverse-engineer).",
    sessions: [["Drop jumps from a low box (20–30 cm)", "3 × 6, full rest", "Contact under 0.20 s — 'floor is hot'"], ["Flying sprints", "3 × 20 m fly (20–30 m build-up), full recovery", "Relaxed, tall, fast"],
      ["Max-strength block (squat / trap-bar)", "4 × 3 at ~85–90% 1RM", "Force reserve for shorter contacts"]], freq: "1–2 × per week", retest: "Contact time at max velocity" },
  rtime: { modes: /sprint_block/, weakness: "Little push from the rear block",
    why: "The rear leg adds impulse early. Leaving it too soon lowers block velocity.",
    sessions: [["Single-leg block push (rear foot only)", "5 × 5 m", "Feel the rear block push through"], ["Block starts with 'push both blocks' cue", "6 × 10 m, 2–3 min rest", "Rear leg finishes the push"],
      ["Split-stance med-ball start throws", "4 × 3", "Explode off both feet"]], freq: "1–2 × per week on acceleration days", retest: "Rear push share and block velocity" },
  btime: { modes: /sprint_block/, weakness: "Block time outside the usual range",
    why: "Too short = not enough impulse; too long = slow out of the blocks.",
    sessions: [["Block starts at medium spacing", "6 × 10 m, 3 min rest", "Compare block velocity between spacings"], ["Push-up starts", "4 × 10 m", "Long, strong first push"]], freq: "1–2 × per week", retest: "Block time and block velocity" },
  rearKneeSet: { modes: /sprint_block/, weakness: "Rear knee angle in 'set' outside the chosen band",
    why: "A more bent rear knee (~90°) gave higher block velocity in one study, but the elite range is wide.",
    sessions: [["Block-spacing trials", "3 spacings × 2 starts × 10 m, full rest", "Keep the setting with the best block velocity"]], freq: "Once, then re-check monthly", retest: "Block velocity at each spacing" },
  frontKneeSet: { modes: /sprint_block/, weakness: "Front knee angle in 'set' outside the chosen band",
    why: "Front block distance changes the front knee and hip angle and how well the front leg can push.",
    sessions: [["Front-block distance trials", "2 distances × 3 starts × 10 m", "Keep the one with the best block velocity"]], freq: "Once, then re-check monthly", retest: "Front knee angle and block velocity" },
  cadence: { modes: /distance/, weakness: "Cadence outside the target range",
    why: "For overstriders a 5–10% higher cadence usually reduces braking and impact.",
    sessions: [["Metronome runs (+5% cadence)", "3 × 3 min within easy runs", "Short, quick steps"], ["Strides", "6 × 80 m, walk back", "Quick and relaxed"]], freq: "2–3 × per week", retest: "Cadence at race pace" },
  osc: { modes: /distance/, weakness: "Too much bounce", why: "Energy going up instead of forward costs economy.",
    sessions: [["Strides with a 'level head' cue", "6 × 80 m", "Run under a low ceiling"], ["Pogo jumps", "3 × 15", "Stiff ankles"]], freq: "2 × per week", retest: "Vertical oscillation and vertical ratio" },
  kvr: { modes: /jump/, weakness: "Knees cave in at the bottom of the jump", why: "A knee-valgus pattern increases knee load (screening indicator only).",
    sessions: [["Banded squats (band above knees)", "3 × 10", "Knees track over toes"], ["Single-leg landing holds", "3 × 5 each, 3 s hold", "Knee over second toe"], ["Lateral band walks", "3 × 12 each way", "Hips level"]], freq: "2–3 × per week", retest: "Knee/ankle width ratio" },
  kvrLand: { modes: /jump/, weakness: "Knees cave in on landing", why: "A knee-valgus pattern on landing increases knee load (screening indicator only).",
    sessions: [["Drop-and-stick landings", "3 × 5, 3 s hold", "Soft, knees out"], ["Single-leg landing holds", "3 × 5 each", "Knee over second toe"], ["Hip abductor / external rotator strength", "3 × 12", "Slow and controlled"]], freq: "2–3 × per week", retest: "Lowest knee/ankle width ratio on landing" },
  kvrPlant: { modes: /cod/, weakness: "Knee caves in on the plant step", why: "A known knee-load risk pattern when cutting.",
    sessions: [["3-step deceleration to stick", "4 × 3 each side", "Knee over toes, chest over knee"], ["Lateral band walks", "3 × 12 each way", "Hips level"], ["Single-leg landing holds", "3 × 5 each", "Knee over second toe"]], freq: "2 × per week", retest: "Knee/ankle width ratio on the plant" },
  vloss: { modes: /lift/, weakness: "Velocity dropped past the cut-off in the set", why: "For speed and power work, ending the set at ~20% velocity loss keeps quality high and recovery short.",
    sessions: [["Cap sets by velocity", "End each set at 20% velocity loss; add sets instead of reps", "Every rep 'as fast as possible'"]], freq: "Every speed/power session", retest: "Velocity loss per set" }
};
const IMPACT = { tdd: "High", tc: "High", kneeYield: "High", trunkTO: "Medium", shinTD: "Medium", sepTO: "Medium", rtime: "Medium", btime: "Medium", rearKneeSet: "Individual", frontKneeSet: "Individual", cadence: "Medium", osc: "Medium",
  toShare: "High", hRise: "High", toAngle: "High", vxLoss: "High", stepPct: "Medium", rwFlight: "Rule", rwKneeVert: "Rule", relAngle: "Medium", kvr: "Injury risk", kvrLand: "Injury risk", kvrPlant: "Injury risk", vloss: "Session quality" };
const MUSCLES = { tdd: "Hamstrings and hip extensors (active pawback), hip flexors", shinTD: "Plantarflexors (soleus, gastrocnemius), hip extensors", trunkTO: "Gluteals, hamstrings, trunk stiffness", sepTO: "Hip flexors (iliopsoas, rectus femoris), gluteals",
  kneeYield: "Quadriceps, soleus/calf (leg stiffness)", tc: "Soleus and calf, quadriceps — rate of force development", rtime: "Rear-leg hip and knee extensors", btime: "Hip and knee extensors", toShare: "Hip flexors (lead leg drive), take-off leg extensors",
  hRise: "Lead-leg hip flexors, trunk flexors", toAngle: "Take-off leg extensors, hip flexors of the free leg", vxLoss: "Quadriceps and calf (stiff plant)", rwFlight: "Hip flexors and calves (quick, low turnover)", rwKneeVert: "Quadriceps at full extension, hamstring flexibility",
  relAngle: "Block-leg extensors, trunk", kvr: "Hip abductors and external rotators", kvrLand: "Hip abductors and external rotators", kvrPlant: "Hip abductors and external rotators" };
Object.assign(PLANLIB, {
  toShare: { modes: /hurdle/, weakness: "Taking off too close to the hurdle", why: "A long take-off (≈60% of the hurdle step) gives a flatter clearance and keeps horizontal speed.",
    sessions: [["Hurdle walk-overs and lead-leg drills", "3 × 5 hurdles", "Attack from far, knee then foot"], ["Low-hurdle rhythm runs (reduced spacing)", "4 × 5 hurdles, full rest", "Take off early, run off the hurdle"], ["Marker on the take-off spot", "6 runs over 2 hurdles", "Hit the mark 2.0–2.2 m out (men)"]], freq: "2 × per week", retest: "Take-off share and take-off distance" },
  hRise: { modes: /hurdle/, weakness: "Jumping over the hurdle (CoM rises too much)", why: "Every centimetre of extra rise costs flight time and speed.",
    sessions: [["Fast lead-leg drills (wall and walking)", "3 × 10 each leg", "Snap the lead foot down"], ["Hurdles at reduced height", "4 × 5 hurdles", "Run over, don't jump"], ["Trunk-lean drills over the hurdle", "3 × 5", "Chest to knee"]], freq: "2 × per week", retest: "CoM rise and flight time" },
  toAngle: { modes: /takeoff/, weakness: "Flat take-off angle", why: "Distance needs both horizontal and vertical take-off velocity.",
    sessions: [["Short-approach jumps (6–8 steps)", "6–8 jumps", "Lower on the penultimate, tall at the board"], ["Penultimate-step drills (lowering)", "4 × 20 m", "Long-short rhythm"], ["Pop-ups over a low barrier", "3 × 6", "Drive the free knee up"]], freq: "2 × per week", retest: "Take-off angle and vertical velocity" },
  vxLoss: { modes: /takeoff/, weakness: "Too much horizontal speed lost at take-off", why: "Braking too hard on the plant wastes approach speed.",
    sessions: [["Bounding and continuous jumps", "4 × 5 contacts", "Stiff, active plant"], ["Short-approach jumps with 'run off the board' cue", "6 jumps", "Foot under hips, not reaching"], ["Max-strength + isometrics for stiffness", "4 × 3 + 4 × 5 s", "Strong plant leg"]], freq: "2 × per week", retest: "Horizontal velocity loss" },
  stepPct: { modes: /takeoff/, weakness: "Triple jump step phase outside ~30%", why: "The best distances come with a step about 30% of the total.",
    sessions: [["Short-approach hop–step–jump with marks", "6 × reduced approach", "Hit the step mark"], ["Single-leg bounds for the step", "4 × 5 each", "Long, flat step"]], freq: "1–2 × per week", retest: "Hop / step / jump percentages" },
  rwFlight: { modes: /racewalk/, weakness: "Visible loss of contact risk", why: "Flight above ~0.03–0.06 s is likely to be seen by judges.",
    sessions: [["Race-pace technique walks with video", "4 × 400 m", "Quick, low hips; shorter stride"], ["Cadence drills (+3–5%)", "3 × 3 min", "Fast feet, stay grounded"]], freq: "2 × per week", retest: "Longest flight time per step" },
  rwKneeVert: { modes: /racewalk/, weakness: "Knee not straight from contact to vertical", why: "The advancing leg must be straight until the vertical upright position.",
    sessions: [["Straight-leg walking drills", "4 × 50 m", "Heel strike, knee locked"], ["Hamstring and calf flexibility", "Daily, 10 min", "Hold 30 s"], ["Terminal knee extension strength", "3 × 15", "Full lockout"]], freq: "3 × per week", retest: "Lowest knee angle contact → vertical" },
  relAngle: { modes: /throw/, weakness: "Release angle outside the event range", why: "Release speed matters most, but the angle must suit the implement and the thrower.",
    sessions: [["Standing throws with a target line", "10 throws", "Feel the release angle"], ["Medicine-ball throws at the event angle", "3 × 6", "Block, then release up and through"]], freq: "2 × per week", retest: "Release angle and hand speed" }
});
function buildPlan(out, mode) {
  const items = [];
  for (const m of out.metrics) { if (m.implausible || !(m.status === "warn" || m.status === "bad")) continue; const L = PLANLIB[m.key];
    if (!L || (L.modes && !L.modes.test(mode)) || items.some(x => x.key === m.key)) continue;
    items.push({ key: m.key, impact: IMPACT[m.key] || "Medium", muscles: MUSCLES[m.key] || "", priority: m.status === "bad" ? 1 : 2, weakness: L.weakness, now: m.value, unit: m.unit, dp: m.dp, ref: m.ref, why: L.why,
      sessions: L.sessions.map(([name, dose, cue]) => ({ name, dose, cue })), freq: L.freq, retest: L.retest }); }
  return items.sort((a, b) => a.priority - b.priority).slice(0, 4);
}

/* ---------- hurdles (100mH, 110mH, 400mH, steeplechase barrier) ---------- */
/* Side-on, fixed camera. The hurdle step is the longest flight in the clip; the hurdle is taken as the CoM's horizontal
   position at the top of that flight (approximation — the bar is usually just after the apex). */
function hurdle(c, out) {
  const { o, A, com, fs, n } = c, ground = groundLine(c, ["L", "R"]); out.ground = ground;
  const cs = contacts(c, ground, .055 * c.legLen).filter(q => !q.edge); out.events = cs.map(q => ({ side: q.side, td: q.td, to: q.to, auto: true }));
  if (cs.length < 2) { c.warn.push("Need the take-off step and the landing step in view (side-on, fixed camera)."); return; }
  let k = 0, best = -1; for (let i = 0; i < cs.length - 1; i++) { const fl = cs[i + 1].td - cs[i].to; if (fl > best) { best = fl; k = i; } }
  const tk = cs[k], ld = cs[k + 1];
  let apex = tk.to; for (let i = tk.to; i <= ld.td; i++) if (com.u[i] > com.u[apex]) apex = i;
  const hx = com.f[apex], toe = footLow(c, tk.side, tk.to), land = footLow(c, ld.side, ld.td);
  const toD = hx - toe.f, lD = land.f - hx, fl = (ld.td - tk.to - 1) / fs;
  const runU = mean(cs.slice(0, k).map(q => com.u[q.td])), rise = com.u[apex] - (isNum(runU) ? runU : com.u[tk.td]);
  const S = SIDES[ld.side === "L" ? "R" : "L"];  // lead leg = the one that lands
  metric(out, "toDist", "Take-off distance (foot to hurdle)", toD, "m", { dp: 2, extra: "Hurdle position estimated from the top of the flight" });
  metric(out, "landDist", "Landing distance (hurdle to foot)", lD, "m", { dp: 2 });
  metric(out, "toShare", "Take-off share of the hurdle step", toD / (toD + lD) * 100, "%", { dp: 0, extra: "≈60:40 take-off:landing is the usual model" });
  metric(out, "hStep", "Hurdle step length", toD + lD, "m", { dp: 2 });
  metric(out, "hFlight", "Flight time over the hurdle", fl, "s", { dp: 3 });
  metric(out, "hRise", "Centre of mass rise over the hurdle", rise, "m", { dp: 2, extra: "Lower = flatter clearance, less speed lost" });
  metric(out, "hTrunk", "Trunk lean at take-off", A.trunk[tk.to], "°", { dp: 0 });
  metric(out, "toTc", "Take-off contact time", (tk.to - tk.td + 1) / fs, "s", { dp: 3 });
  metric(out, "ldTc", "Landing contact time", (ld.to - ld.td + 1) / fs, "s", { dp: 3 });
  const after = cs.slice(k + 1, k + 5); if (after.length >= 2) { const sl = []; for (let i = 0; i < after.length - 1; i++) sl.push(Math.abs(footLow(c, after[i + 1].side, after[i + 1].td).f - footLow(c, after[i].side, after[i].td).f));
    out.hurdleSteps = sl; metric(out, "interSteps", "Steps after landing (landing → recovery → preparatory)", sl[0], "m", { dp: 2, text: sl.map(v => v.toFixed(2)).join(" · ") + " m" }); }
  out.hurdle = { tk, ld, apex };
  if (rise > .3) out.cues.push({ s: "warn", t: `Centre of mass rises ${(rise * 100).toFixed(0)} cm over the hurdle — 'run over it, don't jump it'.`, d: [] });
  const sh = toD / (toD + lD) * 100; if (sh < 55) out.cues.push({ s: "warn", t: "Taking off too close to the hurdle (short take-off distance) forces a higher, slower clearance.", d: [] });
}

/* ---------- jump take-offs: long jump, triple jump, high jump, pole vault ---------- */
function takeoff(c, out) {
  const { o, A, com, fs, n } = c, ev = o.event || "LJ", ground = groundLine(c, ["L", "R"]); out.ground = ground;
  const cs = contacts(c, ground, .055 * c.legLen).filter(q => !q.edge || q.td > 0); out.events = cs.map(q => ({ side: q.side, td: q.td, to: q.to, auto: true }));
  if (cs.length < 2) { c.warn.push("Need the last approach steps and the take-off in view (side-on, fixed camera)."); return; }
  const flight = i => (i < cs.length - 1 ? cs[i + 1].td - cs[i].to : n - 1 - cs[i].to);
  const medF = median(cs.slice(0, -1).map((q, i) => flight(i)));
  // take-off = contact followed by the longest flight (for triple jump: the FIRST of the long flights = hop)
  let ti = 0; for (let i = 0; i < cs.length; i++) if (flight(i) > flight(ti)) ti = i;
  let longs = cs.map((q, i) => i).filter(i => flight(i) > Math.max(1.6 * medF, fs * .25));
  if (ev === "TJ" && longs.length >= 2) ti = longs[0];
  const tk = cs[ti], S = SIDES[tk.side], vx = com.vf, vz = com.vu;
  const pre = Math.max(0, tk.td - Math.round(fs * .15)), appV = mean(vx.slice(pre, tk.td));
  // take-off velocity from the flight parabola (robust to smoothing): u(t) + g t²/2 = u0 + vz·t ; x(t) = x0 + vx·t
  const a0 = Math.min(n - 1, tk.to + 1), a1 = Math.min(n - 1, tk.to + Math.max(4, Math.round(fs * .2)));
  let vxTO, vzTO; { const T = [], Uz = [], Xf = []; for (let i = a0; i <= a1; i++) { const t = (i - a0) / fs; T.push(t); Uz.push(com.u[i] + G * t * t / 2); Xf.push(com.f[i]); }
    const fit = (X, Y) => { const mx = mean(X), my = mean(Y); let sxy = 0, sxx = 0; for (let k = 0; k < X.length; k++) { sxy += (X[k] - mx) * (Y[k] - my); sxx += (X[k] - mx) ** 2; } return sxx > 0 ? sxy / sxx : NaN; };
    vzTO = T.length >= 4 ? fit(T, Uz) : vz[a0]; vxTO = T.length >= 4 ? fit(T, Xf) : vx[a0]; }
  const ang = Math.atan2(vzTO, vxTO) * R2D;
  const fpos = q => footLow(c, q.side, q.td).f;
  if (ti >= 2) { metric(out, "lastStep", "Last step length", fpos(cs[ti]) - fpos(cs[ti - 1]), "m", { dp: 2 }); metric(out, "penStep", "Penultimate step length", fpos(cs[ti - 1]) - fpos(cs[ti - 2]), "m", { dp: 2 }); }
  const runU = mean(cs.slice(Math.max(0, ti - 4), Math.max(1, ti - 1)).map(q => com.u[Math.round((q.td + q.to) / 2)]));
  metric(out, "appV", "Approach speed (last 0.15 s)", appV, "m/s", { dp: 2 });
  if (isNum(runU)) metric(out, "lowering", "Centre of mass lowering into take-off", runU - com.u[tk.td], "m", { dp: 2, extra: "Positive = CoM lower at plant than in the run" });
  metric(out, "toTc", "Take-off contact time", (tk.to - tk.td + 1) / fs, "s", { dp: 3 });
  metric(out, "toKneeTD", "Take-off knee bend at plant", A[tk.side].knee[tk.td], "°", { dp: 0 });
  let km = -Infinity; for (let i = tk.td; i <= tk.to; i++) km = Math.max(km, A[tk.side].knee[i]);
  metric(out, "toKneeMin", "Max knee bend during take-off (amortisation)", km, "°", { dp: 0 });
  metric(out, "toTrunkTD", "Trunk lean at plant (− = leaning back)", A.trunk[tk.td], "°", { dp: 0 });
  metric(out, "vxTO", "Horizontal velocity at take-off", vxTO, "m/s", { dp: 2 });
  metric(out, "vzTO", "Vertical velocity at take-off", vzTO, "m/s", { dp: 2 });
  metric(out, "toAngle", "Take-off angle", ang, "°", { dp: 1 });
  metric(out, "vxLoss", "Horizontal velocity lost in take-off", appV - vxTO, "m/s", { dp: 2 });
  if (ev === "HJ" || ev === "PV") metric(out, "peakRise", "Predicted CoM rise after take-off (v²/2g)", vzTO * vzTO / (2 * G), "m", { dp: 2 });
  if (ev === "TJ" && longs.length >= 2) { const p = longs.slice(0, 3).map(i => cs[i]), nxt = longs.slice(0, 3).map(i => cs[i + 1]).filter(Boolean);
    const dist = p.map((q, j) => nxt[j] ? fpos(nxt[j]) - footLow(c, q.side, q.to).f : NaN); const hop = dist[0], step = dist[1];
    let jump = dist[2]; if (!isNum(jump)) { const last = cs[longs[1] + 1]; if (last) { let lo = last.to; for (let i = last.to; i < n; i++) if (com.u[i] < com.u[lo]) lo = i; jump = com.f[lo] - footLow(c, last.side, last.to).f; } }
    const tot = (hop || 0) + (step || 0) + (isNum(jump) ? jump : 0);
    if (isNum(hop) && isNum(step) && isNum(jump) && tot > 0) { metric(out, "hopPct", "Hop % of total", hop / tot * 100, "%", { dp: 0 }); metric(out, "stepPct", "Step % of total", step / tot * 100, "%", { dp: 0 }); metric(out, "jumpPct", "Jump % of total", jump / tot * 100, "%", { dp: 0 }); }
    else c.warn.push("Keep the hop, step and jump landings in view to calculate the phase ratio."); }
  out.takeoff = { tk, ti };
  if (ev === "LJ" && isNum(ang) && ang < 17 && okm(out, "toAngle")) out.cues.push({ s: "warn", t: `Take-off angle ${ang.toFixed(0)}° is flat — more vertical velocity needed at take-off (lower the CoM on the penultimate step, active plant).`, d: [] });
  if (A.trunk[tk.td] > 15 && okm(out, "toTrunkTD")) out.cues.push({ s: "warn", t: "Trunk is leaning forward at the plant — the take-off leg can't create vertical lift. Cue 'tall and slightly back at the board'.", d: [] });
}

/* ---------- race walking: legality (World Athletics rule) ---------- */
/* Two rules: no visible loss of contact, and the advancing knee straight from first contact to the vertical upright position.
   Flight < 0.033 s was rarely seen by judges; ≥ 0.060 s by nearly all; judges treat > 177° as straight (Hanley, Tucker & Bissas 2019). */
function racewalk(c, out) {
  const { o, A, com, fs, n } = c, ground = groundLine(c, ["L", "R"]); out.ground = ground;
  const cs = contacts(c, ground, .045 * c.legLen).filter(q => !q.edge); out.events = cs.map(q => ({ side: q.side, td: q.td, to: q.to, auto: true }));
  if (cs.length < 2) { c.warn.push("Need at least two steps in view, side-on, fixed camera, 120+ fps."); return; }
  if (fs < 100) c.warn.push(`At ${Math.round(fs)} fps one frame is ${(1000 / fs).toFixed(0)} ms — too coarse to judge loss of contact. Use 240 fps.`);
  const steps = [];
  for (let k = 0; k < cs.length; k++) { const q = cs[k], nx = cs[k + 1], S = SIDES[q.side];
    let vert = q.td; for (let i = q.td; i <= q.to; i++) if (Math.abs(c.F(S.hip, i) - c.F(S.an, i)) < Math.abs(c.F(S.hip, vert) - c.F(S.an, vert))) vert = i;
    let kmin = 999; for (let i = q.td; i <= vert; i++) kmin = Math.min(kmin, 180 - A[q.side].knee[i]);
    steps.push({ side: q.side, td: q.td, to: q.to, flight: nx ? Math.max(0, (nx.td - q.to - 1) / fs) : NaN, kneeTD: 180 - A[q.side].knee[q.td], kneeVert: kmin }); }
  out.steps = steps.map(x => Object.assign({ tc: (x.to - x.td + 1) / fs }, x));
  const fl = steps.map(x => x.flight).filter(isNum), worst = maxOf(fl);
  metric(out, "rwFlight", "Longest flight (loss of contact)", worst, "s", { dp: 3, extra: "< 0.033 s rarely seen by judges · ≥ 0.060 s seen by nearly all" });
  metric(out, "rwKneeTD", "Knee at first contact (180 = straight, median of steps)", median(steps.map(x => x.kneeTD)), "°", { dp: 0, extra: `Most bent step: ${minOf(steps.map(x => x.kneeTD)).toFixed(0)}°` });
  metric(out, "rwKneeVert", "Lowest knee angle contact → vertical (median of steps)", median(steps.map(x => x.kneeVert)), "°", { dp: 0, extra: `Most bent step: ${minOf(steps.map(x => x.kneeVert)).toFixed(0)}° — check that step in the Viewer` });
  const vx = mean(com.vf.slice(cs[0].td, cs[cs.length - 1].to)); if (o.camera !== "pan") metric(out, "v", "Speed", vx, "m/s", { dp: 2, extra: `${(vx * 3.6).toFixed(1)} km/h` });
  metric(out, "cadence", "Cadence", 60 / mean(steps.slice(0, -1).map((x, i) => (steps[i + 1].td - x.td) / fs)), "spm", { dp: 0 });
  const red = worst >= .06 || minOf(steps.map(x => x.kneeVert)) < 170, amber = worst >= .033 || minOf(steps.map(x => x.kneeVert)) < 177;
  metric(out, "rwLegal", "Legality check", red ? 0 : amber ? 50 : 100, "", { text: red ? "Likely red card" : amber ? "Borderline — judges may call it" : "Looks legal", status: red ? "bad" : amber ? "warn" : "ok" });
  if (worst >= .033) out.cues.push({ s: worst >= .06 ? "bad" : "warn", t: `Flight of ${(worst * 1000).toFixed(0)} ms — risk of a loss-of-contact call. Shorten the stride slightly and keep the hips low and quick.`, d: ["Technique walks at race pace with video every 4 weeks", "Hip-mobility drills", "Cadence work (+3–5%)"] });
  if (minOf(steps.map(x => x.kneeVert)) < 177) out.cues.push({ s: "warn", t: "Knee not fully straight from contact to vertical — bent-knee risk. Land on the heel with the knee locked.", d: ["Straight-leg walking drills", "Hamstring and calf flexibility", "Quad strength at full extension"] });
}

/* ---------- event-specific reference bands ---------- */
const EVREF = {
  "110H": { toDist: { lo: 1.95, hi: 2.30, unit: "m", note: "Elite men ~2.0–2.2 m" }, landDist: { lo: 1.30, hi: 1.70, unit: "m" }, toShare: { lo: 55, hi: 65, unit: "%", note: "≈60:40 take-off:landing" }, hFlight: { lo: .30, hi: .40, unit: "s" } },
  "100H": { toShare: { lo: 55, hi: 65, unit: "%", note: "≈60:40 take-off:landing" }, hFlight: { lo: .25, hi: .38, unit: "s" } },
  "400H": { toShare: { lo: 55, hi: 68, unit: "%" } },
  "3000SC": { toShare: { lo: 50, hi: 70, unit: "%" } },
  LJ: { toAngle: { lo: 18, hi: 25, unit: "°", note: "Elite long jumpers ~20–24°" } },
  TJ: { stepPct: { lo: 28, hi: 32, unit: "%", note: "Best distances come with a step ≈30% of the total" } },
  RW: { rwFlight: { lo: 0, hi: .033, unit: "s", better: "lower" }, rwKneeTD: { lo: 177, hi: 182, unit: "°" }, rwKneeVert: { lo: 177, hi: 182, unit: "°" } },
  SP: { relAngle: { lo: 34, hi: 40, unit: "°", note: "Top shot putters ~37–38°" } }, DT: { relAngle: { lo: 32, hi: 40, unit: "°" } },
  HT: { relAngle: { lo: 37, hi: 44, unit: "°" } }, JT: { relAngle: { lo: 30, hi: 38, unit: "°", note: "World-class javelin release ~35–38° (implement)" } }
};
function applyEventRefs(c, out) { const ev = c.o.event, R = Object.assign({}, EVREF[ev] || {}, (c.o.ref && c.o.ref["ev_" + ev]) || {});
  for (const m of out.metrics) { const r = R[m.key]; if (!r || m.implausible || m.text) continue; m.ref = r; m.status = grade(m.value, r); } }

/* ---------- jumps ---------- */
function jump(c, out) {
  const { o, A, com, fs, REFS } = c, n = c.n, mass = o.mass || 70;
  const lows = i => Math.max(footLow(c, "L", i).u, footLow(c, "R", i).u);   // higher of the two feet = both off ground when above thr
  const thr = .035 * c.legLen / .86 + .01;
  let ground;
  if (o.mode === "dropjump") ground = pct([...Array(n).keys()].map(i => Math.min(footLow(c, "L", i).u, footLow(c, "R", i).u)), .05);
  else ground = median([...Array(Math.max(5, n * .12 | 0)).keys()].map(i => Math.min(footLow(c, "L", i).u, footLow(c, "R", i).u)));
  const air = [...Array(n).keys()].map(i => lows(i) - ground > thr && Math.min(footLow(c, "L", i).u, footLow(c, "R", i).u) - ground > thr * .6);
  const tight = .012, lowBoth = i => Math.min(footLow(c, "L", i).u, footLow(c, "R", i).u) - ground;
  let flights = runs(air).filter(([a, b]) => a > 0 && b < n - 1 && b - a >= 2).map(([a, b]) => {   // refine to the moment feet leave / return to floor level
    while (a > 1 && lowBoth(a - 1) > tight) a--; while (b < n - 2 && lowBoth(b + 1) > tight) b++; return [a, b]; });
  out.events = flights.map(([a, b]) => ({ side: "B", td: b + 1, to: a, auto: true }));
  if (!flights.length) { c.warn.push("No flight phase found. Keep the feet and floor in view for the whole jump."); return; }
  if (o.mode === "dropjump") {
    // contact = ground run immediately before the main flight
    const [fa, fb] = flights.reduce((p, q) => (q[1] - q[0] > p[1] - p[0] ? q : p));
    let cb = fa - 1, ca = cb; while (ca > 0 && !air[ca - 1]) ca--;
    const tc = (cb - ca + 1) / fs, tf = (fb - fa + 1) / fs, h = G * tf * tf / 8;
    metric(out, "tc", "Ground contact time", tc, "s", { dp: 3 }); metric(out, "tf", "Flight time", tf, "s", { dp: 3 });
    metric(out, "h", "Jump height (flight time)", h * 100, "cm", { dp: 1 }); metric(out, "rsi", "Reactive strength index (height ÷ contact)", h / tc, "m/s", { dp: 2 });
    let km = -Infinity; for (let i = ca; i <= cb; i++) km = Math.max(km, (A.L.knee[i] + A.R.knee[i]) / 2);
    metric(out, "kneeMax", "Max knee bend in contact", km, "°", { dp: 0 });
    out.jump = { contact: [ca, cb], flight: [fa, fb] };
    if (tc > .25) out.cues.push({ s: "warn", t: "Contact over 0.25 s — this is a 'slow' drop jump. Cue: 'floor is hot', drop from a lower box." , d: ["Pogo hops", "Lower box drop jumps (20–30 cm)", "Hurdle hops"] });
  } else {
    const [fa, fb] = flights.reduce((p, q) => (q[1] - q[0] > p[1] - p[0] ? q : p));
    const tf = (fb - fa + 1) / fs, h = G * tf * tf / 8;
    const stand = median(com.u.slice(0, Math.max(5, n * .12 | 0)));
    let bottom = 0, bu = Infinity; for (let i = 0; i < fa; i++) if (com.u[i] < bu) { bu = com.u[i]; bottom = i; }
    let onset = bottom; while (onset > 0 && com.u[onset - 1] < stand - .01) onset--;
    const ttt = (fa - onset) / fs, depth = stand - bu, peak = maxOf(com.u.slice(fa, fb + 1)) - com.u[fa];
    metric(out, "h", "Jump height (flight time)", h * 100, "cm", { dp: 1 });
    metric(out, "hcom", "CoM rise after take-off (video check)", peak * 100, "cm", { dp: 1 });
    metric(out, "tf", "Flight time", tf, "s", { dp: 3 });
    metric(out, "depth", "Countermovement depth (CoM)", depth * 100, "cm", { dp: 1 });
    metric(out, "ttt", "Time to take-off", ttt, "s", { dp: 3 });
    metric(out, "tprop", "Propulsive phase time", (fa - bottom) / fs, "s", { dp: 3 });
    metric(out, "rsimod", "RSI-modified (height ÷ time to take-off)", h / ttt, "m/s", { dp: 2 });
    metric(out, "v0", "Take-off velocity", G * tf / 2, "m/s", { dp: 2 });
    if (mass) metric(out, "ppo", "Peak power (Sayers equation)", 60.7 * h * 100 + 45.3 * mass - 2055, "W", { dp: 0 });
    metric(out, "kneeBot", "Knee bend at bottom", (A.L.knee[bottom] + A.R.knee[bottom]) / 2, "°", { dp: 0 });
    metric(out, "hipBot", "Hip bend at bottom", (A.L.hip[bottom] + A.R.hip[bottom]) / 2, "°", { dp: 0 });
    metric(out, "trunkBot", "Trunk lean at bottom", A.trunk[bottom], "°", { dp: 0 });
    let land = Math.min(n - 1, fb + 1), km = -Infinity; for (let i = land; i < Math.min(n, land + fs * .5); i++) km = Math.max(km, (A.L.knee[i] + A.R.knee[i]) / 2);
    metric(out, "kneeLand", "Max knee bend on landing", km, "°", { dp: 0 });
    out.jump = { onset, bottom, flight: [fa, fb], stand };
    if (Math.abs(peak - h) / Math.max(h, .01) > .35) c.warn.push("Flight-time height and video CoM rise disagree by >35% — check the frame rate setting and that the feet are visible.");
  }
  if (o.view === "front" || o.view === "back") {
    const ratio = i => Math.abs(c.X[25][i] - c.X[26][i]) / Math.max(1, Math.abs(c.X[27][i] - c.X[28][i]));
    const idx = out.jump.bottom ?? out.jump.contact?.[0]; const fb = out.jump.flight[1];
    const r1 = isNum(idx) ? ratio(idx) : NaN; let r2 = Infinity; for (let i = fb + 1; i < Math.min(n, fb + 1 + fs * .4); i++) r2 = Math.min(r2, ratio(i));
    const ref = c.REFS.jump.kvr;
    metric(out, "kvr", "Knee/ankle width ratio at bottom", r1, "", { dp: 2, ref, status: grade(r1, ref) });
    metric(out, "kvrLand", "Lowest knee/ankle width ratio on landing", r2, "", { dp: 2, ref, status: grade(r2, ref) });
    if (r2 < ref.lo) out.cues.push({ s: "warn", t: "Knees move inwards on landing (dynamic valgus indicator). Screen properly before loading plyometrics.", d: ["Banded squats and landings", "Single-leg landing holds", "Lateral band walks", "Hip abductor / external rotator strength"] });
  } else c.warn.push("Film from the front to also check knee alignment (valgus).");
}

/* ---------- lifting (VBT from video) ---------- */
/* Exercise library. v1RM = group-average mean concentric velocity at 1RM and table = velocity at %1RM
   (Fahs, Blumkaitis & Rossow 2019; squat, bench, deadlift, overhead press). Group values only — an athlete's own
   load–velocity profile is better. Track: where the bar sits on the body (shoulders = bar on back/front rack, hands = bar in hands). */
const EX = {
  back_squat:  { name: "Back squat", track: "shoulder", v1rm: .26, table: [[65, .66], [75, .60], [85, .47], [95, .35], [100, .26]] },
  front_squat: { name: "Front squat", track: "shoulder", v1rm: .30, note: "Uses back-squat velocities as a rough guide" , table: [[65, .66], [75, .60], [85, .47], [95, .35], [100, .26]] },
  deadlift:    { name: "Deadlift / trap-bar", track: "hand", concFirst: true, v1rm: .22, table: [[65, .57], [75, .47], [85, .38], [95, .27], [100, .22]] },
  bench:       { name: "Bench press", track: "hand", v1rm: .18, table: [[65, .62], [75, .56], [85, .42], [95, .25], [100, .18]] },
  ohp:         { name: "Overhead press", track: "hand", v1rm: .24, table: [[65, .77], [75, .65], [85, .50], [95, .36], [100, .24]] },
  split_squat: { name: "Split squat / lunge", track: "shoulder" },
  hip_thrust:  { name: "Hip thrust", track: "hip", concFirst: true },
  jump_squat:  { name: "Jump squat (loaded)", track: "shoulder", ballistic: true },
  clean:       { name: "Power clean / hang clean", track: "hand", concFirst: true, ballistic: true },
  snatch:      { name: "Snatch / hang snatch", track: "hand", concFirst: true, ballistic: true },
  other:       { name: "Other exercise", track: "hip" }
};
const ZONES = [ // Mann (NCAA / Developing Explosive Athletes) — mean velocity zones, not exercise-specific
  [0, .5, "Absolute strength"], [.5, .75, "Accelerative strength"], [.75, 1.0, "Strength-speed"], [1.0, 1.3, "Speed-strength"], [1.3, 9, "Starting strength"]];
const zoneOf = v => (ZONES.find(z => v >= z[0] && v < z[1]) || [0, 0, ""])[2];
function pct1rm(ex, v) { const t = ex && ex.table; if (!t || !isFinite(v)) return NaN; // interpolate (velocity falls as %1RM rises)
  if (v >= t[0][1]) return t[0][0] - (v - t[0][1]) / (t[0][1] - t[1][1]) * (t[1][0] - t[0][0]);
  for (let k = 0; k < t.length - 1; k++) { const [p1, v1] = t[k], [p2, v2] = t[k + 1]; if (v <= v1 && v >= v2) return p1 + (v1 - v) / (v1 - v2) * (p2 - p1); }
  return 100; }
/* Load–velocity profile: linear fit of load (kg) on mean velocity; 1RM = load at the velocity-at-1RM (needs ≥2 loads, ideally far apart). */
function lvProfile(points, v1rm) { const p = points.filter(q => q.load > 0 && q.v > 0); if (p.length < 2 || new Set(p.map(q => q.load)).size < 2) return null;
  const mx = mean(p.map(q => q.v)), my = mean(p.map(q => q.load)); let sxy = 0, sxx = 0, syy = 0;
  for (const q of p) { sxy += (q.v - mx) * (q.load - my); sxx += (q.v - mx) ** 2; syy += (q.load - my) ** 2; }
  if (sxx < 1e-9) return null; const slope = sxy / sxx, icpt = my - slope * mx, r2 = sxy * sxy / (sxx * syy || 1);
  return { slope, icpt, r2, e1rm: icpt + slope * v1rm, l0: icpt, v0: -icpt / slope, n: p.length, spread: Math.max(...p.map(q => q.load)) - Math.min(...p.map(q => q.load)) }; }

function lift(c, out) {
  const { o, A, com, fs, REFS } = c, n = c.n, ex = EX[o.exercise] || EX.other;
  const tp = o.liftTrack && o.liftTrack !== "auto" ? (o.liftTrack === "bar" ? "hand" : o.liftTrack) : ex.track;
  const J = { shoulder: [11, 12], hand: [15, 16], hip: [23, 24] }[tp] || [23, 24];
  const track = i => (c.U(J[0], i) + c.U(J[1], i)) / 2, trackF = i => (c.F(J[0], i) + c.F(J[1], i)) / 2;
  const s = [...Array(n).keys()].map(track), v = deriv(s, fs), win = Math.max(2, Math.round(fs * .35));
  const mins = [];
  for (let i = 0; i < n - 1; i++) { let isMin = true; for (let k = Math.max(0, i - win); k <= Math.min(n - 1, i + win); k++) if (s[k] < s[i] - 1e-6) { isMin = false; break; }
    if (!isMin) continue; const before = maxOf(s.slice(Math.max(0, i - fs * 3), i + 1)), after = maxOf(s.slice(i, Math.min(n, i + fs * 3)));
    const rise = after - s[i], drop = before - s[i];
    if (rise > .08 && (drop > .08 || ex.concFirst || i < win) && (!mins.length || i - mins[mins.length - 1] > win)) mins.push(i); }
  if (!mins.length) { c.warn.push("No repetitions found (need at least 8 cm of up-and-down movement of the tracked point). Film side-on with the whole body and bar in view."); return; }
  const reps = [];
  for (const b of mins) {
    let b0 = b; while (b0 < Math.min(n - 1, b + fs * 2) && v[b0] < .03) b0++;     // start of the upward drive
    let e = b0; while (e < n - 1 && v[e + 1] > .03) e++;                            // follow it to the top
    let a = b; while (a > 0 && b - a < fs && v[a - 1] >= -.03) a--; while (a > 0 && v[a - 1] < -.03) a--;   // skip the still moment at the bottom, then follow the lowering back
    const rom = s[e] - s[b], tcon = (e - b0 + 1) / fs; if (tcon <= 0 || rom < .05) continue;
    let fmin = Infinity, fmax = -Infinity; for (let i = b; i <= e; i++) { const f = trackF(i); fmin = Math.min(fmin, f); fmax = Math.max(fmax, f); }
    const depth = ((c.U(25, b) + c.U(26, b)) / 2) - ((c.U(23, b) + c.U(24, b)) / 2);
    const mcv = rom / tcon;
    reps.push({ bottom: b, top: e, start: a, mcv, pcv: maxOf(v.slice(b, e + 1)), rom, tcon, tecc: (b - a) / fs, sway: fmax - fmin, zone: zoneOf(mcv), pct: pct1rm(ex, mcv),
      depth, trunk: A.trunk[b], shin: (A.L.shin[b] + A.R.shin[b]) / 2, knee: (A.L.knee[b] + A.R.knee[b]) / 2, hip: (A.L.hip[b] + A.R.hip[b]) / 2 });
  }
  if (!reps.length) { c.warn.push("Movement found but no clean upward phase — check the exercise and track point."); return; }
  out.reps = reps; out.events = reps.map(r => ({ side: "B", td: r.bottom, to: r.top, auto: true }));
  const best = maxOf(reps.map(r => r.mcv)), first = reps[0].mcv, last = reps[reps.length - 1].mcv, vloss = (best - last) / best * 100;
  const tpName = { shoulder: "shoulders ≈ bar on back", hand: "hands ≈ bar", hip: "hip" }[tp];
  out.lift = { exercise: o.exercise || "other", exName: ex.name, track: tp, best, first, last, load: o.load || null, v1rm: (REFS.liftEx && REFS.liftEx[o.exercise] && REFS.liftEx[o.exercise].v1rm) || ex.v1rm || null };
  metric(out, "reps", `Repetitions found — ${ex.name}`, reps.length, "", { dp: 0, extra: `Tracking ${tpName}` });
  metric(out, "mcvBest", "Best mean concentric velocity", best, "m/s", { dp: 2, extra: zoneOf(best) + " zone" });
  metric(out, "mcvFirst", "First-rep mean velocity", first, "m/s", { dp: 2 });
  metric(out, "mcv", "Average mean concentric velocity", mean(reps.map(r => r.mcv)), "m/s", { dp: 2 });
  metric(out, "pcv", ex.ballistic ? "Average peak velocity (key measure for this lift)" : "Average peak concentric velocity", mean(reps.map(r => r.pcv)), "m/s", { dp: 2 });
  metric(out, "vloss", "Velocity loss (best → last rep)", vloss, "%", { dp: 0, ref: REFS.lift.vloss, status: grade(vloss, REFS.lift.vloss) });
  if (ex.table) { const p = pct1rm(ex, first); metric(out, "pct1rm", "Estimated load (% of 1RM) from first-rep velocity", p, "%", { dp: 0, extra: "Group-average table — rough guide only" + (ex.note ? "; " + ex.note.toLowerCase() : "") });
    if (o.load > 0 && isFinite(p) && p > 40) metric(out, "e1rmSingle", "Rough 1RM from this one set", o.load / (p / 100), "kg", { dp: 0, extra: "Save sets at 2+ loads for a proper load–velocity 1RM (History tab)" }); }
  if (out.lift.v1rm) metric(out, "lastVsV1rm", "Last rep velocity vs velocity at 1RM", last, "m/s", { dp: 2, extra: `1RM is usually around ${out.lift.v1rm} m/s for this lift` });
  metric(out, "rom", "Range of motion (tracked point)", mean(reps.map(r => r.rom)) * 100, "cm", { dp: 0 });
  if (/squat/.test(o.exercise || "") || o.exercise === "other") metric(out, "depth", "Hip below knee at bottom (+ = below parallel)", mean(reps.map(r => r.depth)) * 100, "cm", { dp: 0 });
  metric(out, "trunk", "Trunk lean at bottom", mean(reps.map(r => r.trunk)), "°", { dp: 0 });
  metric(out, "shin", "Shin forward lean at bottom", mean(reps.map(r => r.shin)), "°", { dp: 0 });
  metric(out, "sway", "Forward/back drift of tracked point", mean(reps.map(r => r.sway)) * 100, "cm", { dp: 1 });
  if (!ex.concFirst) metric(out, "tecc", "Lowering time", mean(reps.map(r => r.tecc)), "s", { dp: 2 });
  if (vloss > REFS.lift.vloss.hi) out.cues.push({ s: "warn", t: `Velocity dropped ${vloss.toFixed(0)}% — past your ${REFS.lift.vloss.hi}% cut-off. For speed/power work end the set here; for hypertrophy work higher loss is acceptable.`, d: [] });
  if (out.lift.v1rm && last < out.lift.v1rm + .07) out.cues.push({ s: "warn", t: `Last rep (${last.toFixed(2)} m/s) is close to the 1RM velocity for this lift (~${out.lift.v1rm} m/s) — the athlete was near failure.`, d: [] });
  out.cues.push({ s: "info", t: `Training zone of the best rep: ${zoneOf(best)} (${best.toFixed(2)} m/s). Zones are general guides, not exercise-specific — compare each athlete with their own numbers.`, d: [] });
  if (/squat/.test(o.exercise || "")) { const ts = mean(reps.map(r => r.trunk - r.shin));
    if (isNum(ts) && ts > 15) out.cues.push({ s: "info", t: `Trunk leans ${ts.toFixed(0)}° more than the shin at the bottom — hip-dominant. Fine for low-bar; for a quad-focused squat cue 'chest up, knees forward'.`, d: ["Heel-raised goblet squat", "Tempo front squat", "Ankle dorsiflexion mobility"] }); }
  if (mean(reps.map(r => r.sway)) > .08) out.cues.push({ s: "warn", t: "Tracked point drifts more than 8 cm forward/back — check balance over mid-foot and bar path.", d: ["Pause reps", "Tempo eccentrics"] });
  if (o.exercise === "bench") c.warn.push("Bench press: film side-on at bench height. The pose model is less reliable lying down — check the Viewer skeleton follows the arms.");
  c.warn.push("Velocity comes from body landmarks, not a sensor on the bar. Smartphone camera methods measure less accurately than linear transducers, so compare the same athlete, exercise and camera set-up over time.");
}

/* ---------- throws, strikes and kicks: kinematic sequence (3D world landmarks) ---------- */
function sequence(c, out) {
  const { o, fs, n, raw } = c, s = o.action === "L" ? "L" : "R", S = SIDES[s];
  const has = raw.frames.filter(f => f && f.wl).length > n * .6;
  if (!has) { c.warn.push("3D landmarks are missing — kinematic sequence needs MediaPipe world landmarks."); return; }
  const W = j => ({ x: smooth(raw.frames.map(f => f && f.wl ? f.wl[j][0] : NaN), Math.min(16, fs * .4), fs), y: smooth(raw.frames.map(f => f && f.wl ? f.wl[j][1] : NaN), Math.min(16, fs * .4), fs), z: smooth(raw.frames.map(f => f && f.wl ? f.wl[j][2] : NaN), Math.min(16, fs * .4), fs) });
  const P = {}; for (const j of [11, 12, 23, 24, S.el, S.wr, S.idx, S.kn, S.an, S.heel, S.toe]) P[j] = W(j);
  const yaw = (a, b) => unwrapDeg([...Array(n).keys()].map(i => Math.atan2(P[b].z[i] - P[a].z[i], P[b].x[i] - P[a].x[i]) * R2D));
  const segW = (a, b) => [...Array(n).keys()].map(i => { if (i === 0 || i === n - 1) return NaN;
    const v1 = [P[b].x[i - 1] - P[a].x[i - 1], P[b].y[i - 1] - P[a].y[i - 1], P[b].z[i - 1] - P[a].z[i - 1]], v2 = [P[b].x[i + 1] - P[a].x[i + 1], P[b].y[i + 1] - P[a].y[i + 1], P[b].z[i + 1] - P[a].z[i + 1]];
    const d = (v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / (Math.hypot(...v1) * Math.hypot(...v2)); return Math.acos(Math.max(-1, Math.min(1, d))) * R2D * fs / 2; });
  const pel = yaw(23, 24), tr = yaw(11, 12);
  const segs = [["Pelvis", deriv(pel, fs).map(Math.abs)], ["Trunk", deriv(tr, fs).map(Math.abs)]];
  if (o.mode === "throw") segs.push(["Upper arm", segW(S.sh, S.el)], ["Forearm", segW(S.el, S.wr)], ["Hand", segW(S.wr, S.idx)]);
  else segs.push(["Thigh", segW(S.hip, S.kn)], ["Shank", segW(S.kn, S.an)], ["Foot", segW(S.heel, S.toe)]);
  const dist = segs[segs.length - 1][1]; let pk = 0; for (let i = 0; i < n; i++) if (isNum(dist[i]) && (!isNum(dist[pk]) || dist[i] > dist[pk])) pk = i;
  const a = Math.max(0, pk - Math.round(fs * .6)), b = Math.min(n - 1, pk + Math.round(fs * .15));
  const peaks = segs.map(([name, w]) => { let m = a; for (let i = a; i <= b; i++) if (isNum(w[i]) && (!isNum(w[m]) || w[i] > w[m])) m = i; return { name, i: m, w: w[m], series: w }; });
  out.sequence = peaks; out.series.seq = peaks.map(p => ({ name: p.name, y: p.series }));
  if (o.mode === "throw" && o.view === "side") { // release estimate from the throwing hand (2D, side-on)
    const wr = S.wr, hx = [...Array(n).keys()].map(i => c.F(wr, i)), hu = [...Array(n).keys()].map(i => c.U(wr, i)), vxh = deriv(hx, fs), vuh = deriv(hu, fs);
    let ri = 0; for (let i = 0; i < n; i++) if (Math.hypot(vxh[i], vuh[i]) > Math.hypot(vxh[ri] || 0, vuh[ri] || 0)) ri = i;
    metric(out, "relSpeed", "Hand speed at release (estimate)", Math.hypot(vxh[ri], vuh[ri]), "m/s", { dp: 1, extra: "Hand path, not the implement — compare trends" });
    metric(out, "relAngle", "Release angle (hand path)", Math.atan2(vuh[ri], Math.abs(vxh[ri])) * R2D, "°", { dp: 0 });
    metric(out, "relHeight", "Release height", hu[ri], "m", { dp: 2, extra: `${(hu[ri] / (c.Hm) * 100).toFixed(0)}% of standing height` }); out.release = ri; }
  let ordered = true, rising = true; for (let k = 1; k < peaks.length; k++) { if (peaks[k].i < peaks[k - 1].i) ordered = false; if (peaks[k].w < peaks[k - 1].w * .9) rising = false; }
  peaks.forEach((p, k) => metric(out, "pk" + k, `${p.name} peak angular velocity`, p.w, "°/s", { dp: 0, extra: k ? `${((p.i - peaks[k - 1].i) / fs * 1000).toFixed(0)} ms after ${peaks[k - 1].name.toLowerCase()}` : "" }));
  let sep = 0; const off = tr[a] - pel[a]; for (let i = a; i <= pk; i++) sep = Math.max(sep, Math.abs(tr[i] - pel[i] - off));
  metric(out, "xfactor", "Max pelvis–trunk separation (X-factor stretch)", sep, "°", { dp: 0 });
  metric(out, "order", "Proximal-to-distal timing", ordered ? 1 : 0, "", { text: ordered ? "In order ✓" : "Out of order", status: ordered ? "ok" : "warn" });
  out.events = peaks.map(p => ({ side: "B", td: p.i, to: p.i, auto: true, label: p.name }));
  if (!ordered) out.cues.push({ s: "warn", t: "Segments don't peak in order (proximal → distal). Energy leaks when an outer segment fires before the one inside it.", d: o.mode === "throw" ? ["Med-ball rotational throws (hips lead)", "Step-behind throws", "Pause-at-foot-plant drills"] : ["Hip-lead swing drills", "Step-and-kick progression", "Resisted hip-flexion swings"] });
  if (!rising) out.cues.push({ s: "info", t: "Peak speeds don't build outwards segment to segment — look for a 'braking' link (lead leg block, trunk deceleration).", d: [] });
  c.warn.push("Rotation comes from the pose model's 3D estimate — compare trends for the same athlete and camera position, not single numbers.");
}

/* ---------- general joint summary + symmetry ---------- */
function general(c, out) {
  const { A, fs } = c, rows = [];
  for (const k of ["hip", "knee", "ankle", "shoulder", "elbow"]) for (const s of ["L", "R"]) { const a = A[s][k], w = deriv(a, fs).map(Math.abs);
    rows.push({ joint: k, side: s, min: minOf(a), max: maxOf(a), rom: maxOf(a) - minOf(a), wmax: maxOf(w) }); }
  out.joints = rows;
  for (const k of ["hip", "knee", "elbow"]) { const l = rows.find(r => r.joint === k && r.side === "L"), r = rows.find(r => r.joint === k && r.side === "R");
    const si = symIdx(l.rom, r.rom), ref = c.REFS.general.sym; out.jointSym = out.jointSym || {}; out.jointSym[k] = si;
    if (c.o.mode === "any") metric(out, "sym_" + k, `${k[0].toUpperCase() + k.slice(1)} range L ${l.rom.toFixed(0)}° / R ${r.rom.toFixed(0)}°  — difference`, si, "%", { dp: 0, ref, status: grade(si, ref) }); }
  out.metrics.push({ key: "trunkRange", label: "Trunk lean range", value: maxOf(A.trunk) - minOf(A.trunk), unit: "°", dp: 0, minor: true });
}

/* ---------- coaching cues (running) ---------- */
function cuesRunning(c, out) {
  const m = k => (out.metrics.find(x => x.key === k) || {}), mode = c.o.mode, cues = out.cues;
  const push = (s, t, d) => cues.push({ s, t, d: d || [] });
  const tdd = m("tdd"), ky = m("kneeYield"), tc = m("tc"), shin = m("shinTD"), tr = m("trunkTO"), sep = m("sepTO"), osc = m("osc"), cad = m("cadence"), ktd = m("kneeTD"), ts = m("trunkShin");
  if (mode === "sprint_maxv") {
    if (tdd.status === "warn" || tdd.status === "bad") push(tdd.status, `Foot lands ${(tdd.value * 100).toFixed(0)} cm ahead of the centre of mass — braking every step. Cue: 'step down under the hips', 'cycle, don't reach'.`, ["Wicket runs (spacing to current step length)", "A-skip → A-run", "Straight-leg bounds with active pawback", "Fast-leg drills"]);
    if (ky.status === "warn" || ky.status === "bad") push(ky.status, `Knee bends ${ky.value.toFixed(0)}° after touchdown — the leg is soft on contact, so contact gets longer. Build stiffness.`, ["Pogo jumps (stiff ankles)", "Hurdle hops", "Isometric mid-thigh / quarter-squat holds", "Heavy calf raises + soleus work"]);
    if (tc.status === "warn" || tc.status === "bad") push(tc.status, `Contact ${(tc.value * 1000).toFixed(0)} ms is long for top speed. Shorter contact needs more force in less time (see Reverse-engineer).`, ["Drop jumps from a low box (RSI focus)", "Max-velocity flys with full recovery", "Max-strength block for force reserve"]);
    if (shin.status === "bad" && shin.ref && shin.value > shin.ref.hi) push("warn", "Shin leans well forward at touchdown at top speed — foot may be striking late/behind. Check that the athlete isn't still accelerating in this clip.", []);
    const ft = m("thighW"); if (isNum(ft.value) && !ft.implausible && ft.value > 0) push("warn", "Thigh is still swinging forward at touchdown (no retraction). Cue: 'pull the foot back down' just before contact.", ["Ankle-pop scissors", "Wicket runs", "Straight-leg bounds"]);
  }
  if (mode === "sprint_accel" || mode === "sprint_block") {
    if (tdd.status === "warn" || tdd.status === "bad") push(tdd.status, `Foot lands ${(tdd.value * 100).toFixed(0)} cm in front of the centre of mass in early acceleration. Cue: 'push the ground back', 'land under/behind the hips'.`, ["Wall drill (marching → switches)", "Heavy sled pushes/pulls (>50% BM for speed-strength)", "Falling starts", "Hill sprints 10–20 m"]);
    if (shin.status === "warn" || shin.status === "bad") push(shin.status, `Shin is fairly upright at touchdown (${shin.value.toFixed(0)}°). Early steps want a forward-leaning shin so force points backwards.`, ["Wall drill", "Resisted marches", "Sled sprints"]);
    if (tr.status === "warn" || tr.status === "bad") push(tr.status, `Trunk is upright at toe-off (${tr.value.toFixed(0)}°) — popping up early. Cue: 'stay low, push long'.`, ["Push-up starts", "Sled sprints", "Med-ball forward throws into sprint"]);
    if (sep.status === "warn" || sep.status === "bad") push(sep.status, `Thigh separation at toe-off is ${sep.value.toFixed(0)}° — drive the swing knee forward harder as the back leg pushes.`, ["A-march / A-skip with full split", "Single-leg bounds", "Hip flexor strength (banded knee drives)"]);
    if (ts.status === "warn" || ts.status === "bad") push("info", `Trunk and shin are ${Math.abs(ts.value).toFixed(0)}° from parallel at touchdown.`, []);
  }
  if (mode === "distance") {
    if (cad.status === "warn" || cad.status === "bad") push(cad.status, `Cadence ${cad.value.toFixed(0)} steps/min. For overstriders a 5–10% cadence increase usually reduces braking and loading.`, ["Metronome runs (+5%)", "Quick-feet strides"]);
    if (tdd.status === "warn" || tdd.status === "bad") push(tdd.status, `Overstriding: foot lands ${(tdd.value * 100).toFixed(0)} cm ahead of the CoM.`, ["Cadence +5%", "Hill strides", "A-skips"]);
    if (osc.status === "warn" || osc.status === "bad") push(osc.status, `Bouncing ${(osc.value * 100).toFixed(1)} cm per step — energy going up instead of forward. Cue: 'run tall, quiet feet, push back'.`, ["Strides focusing on 'level head'", "Plyometric stiffness work (pogos)"]);
    if (ktd.status === "warn" && ktd.value < ktd.ref.lo) push("warn", "Very straight knee at touchdown — harsh landing.", ["Cadence +5%", "Barefoot drills on grass (gradual)"]);
  }
  const t = m("tc"); if (isNum(t.sym) && !t.implausible && t.sym > 8 && t.sym < 60) push("warn", `Left/right contact time differs by ${t.sym.toFixed(0)}% — screen both legs (strength, ROM, injury history) before progressing load.`, ["Single-leg hops for distance/RSI L vs R", "Single-leg calf raise endurance"]);
  if (!cues.length) push("ok", "No technical red flags against the current reference bands. Track these numbers over time to see trends.");
}

/* ---------- reverse engineering (physics) ---------- */
/* Sprint: target speed → step length/frequency options → contact time and force needed. */
function reverseSprint(cur, target) {
  const v = target.v, m = cur.mass || 70, out = [], Lc = cur.v * cur.tc;   // contact length (distance CoM travels in stance) kept as now
  const options = [
    { name: "Keep step frequency, lengthen steps", sf: cur.sf, sl: v / cur.sf },
    { name: "Keep step length, quicken steps", sl: cur.sl, sf: v / cur.sl },
    { name: "Share it (both up equally)", sf: cur.sf * Math.sqrt(v / cur.v), sl: cur.sl * Math.sqrt(v / cur.v) }
  ];
  for (const op of options) {
    const tstep = 1 / op.sf, tc = Lc / v, tf = tstep - tc;
    const sm = tf > 0 ? springMass(m, v, tc, tf, LEG_L0 * (cur.height || 175) / 100) : {};
    out.push(Object.assign(op, { tstep, tc, tf, possible: tf > 0, fAvg: tstep / tc, fmaxBW: sm.fmaxBW, kleg: sm.kleg, kvert: sm.kvert, contactLen: Lc,
      dSL: (op.sl / cur.sl - 1) * 100, dSF: (op.sf / cur.sf - 1) * 100, dTc: (tc / cur.tc - 1) * 100, dF: ((tstep / tc) / (cur.fAvg || (1 / cur.sf) / cur.tc) - 1) * 100 }));
  }
  return out;
}
/* Jump: target height → take-off velocity → impulse → mean net force over current propulsion time. */
function reverseJump(cur, targetCm) {
  const h = targetCm / 100, v0 = Math.sqrt(2 * G * h), m = cur.mass || 70, tp = cur.tprop || .25;
  const imp = m * v0, Fnet = imp / tp, Fmean = Fnet + m * G;
  const vNow = Math.sqrt(2 * G * (cur.h || 0) / 100);
  return { v0, impulse: imp, impulseNow: m * vNow, dImpulse: (v0 / vNow - 1) * 100, Fmean, FmeanBW: Fmean / (m * G), tf: 2 * v0 / G,
    power: 60.7 * targetCm + 45.3 * m - 2055, tpSame: tp, tpIfForceSame: vNow > 0 ? imp / (m * vNow / tp) : NaN, FmeanNowBW: (m * vNow / tp + m * G) / (m * G) };
}
/* Running pace: target race time over a distance → speed → cadence or step length needed. */
function reversePace(cur, distM, timeS) {
  const v = distM / timeS; return { v, slAtCad: v / (cur.sf || 3), cadAtSl: v / (cur.sl || 1.5) * 60, pacePerKm: 1000 / v };
}


/* ---------- sprint force–velocity profile from split times (Samozino et al. 2016 field method) ---------- */
/* Mono-exponential speed model v(t) = Vmax(1 − e^(−t/τ)); horizontal force = m·a + air drag; linear F–v fit → F0, V0, Pmax; RF and DRF. */
const posAt = (t, vm, tau) => vm * (t + tau * Math.exp(-t / tau) - tau);
function timeAt(d, vm, tau) { let t = Math.max(.3, d / vm + tau); for (let k = 0; k < 30; k++) { const f = posAt(t, vm, tau) - d, df = vm * (1 - Math.exp(-t / tau)); if (df <= 1e-9) break; const nt = t - f / df; if (Math.abs(nt - t) < 1e-7) { t = nt; break; } t = Math.max(1e-3, nt); } return t; }
function fitSplits(splits) {
  const sse = (vm, tau) => splits.reduce((a, q) => a + (timeAt(q.d, vm, tau) - q.t) ** 2, 0);
  let best = { e: Infinity };
  for (let vm = 4; vm <= 13.5; vm += .1) for (let tau = .3; tau <= 3; tau += .02) { const e = sse(vm, tau); if (e < best.e) best = { e, vm, tau }; }
  let st = { vm: .1, tau: .02 };
  for (let it = 0; it < 6; it++) { const c = { ...best }; for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) { const vm = c.vm + i * st.vm / 10, tau = c.tau + j * st.tau / 10; if (tau <= .05 || vm <= 1) continue; const e = sse(vm, tau); if (e < best.e) best = { e, vm, tau }; } st = { vm: st.vm / 10, tau: st.tau / 10 }; }
  return { vmax: best.vm, tau: best.tau, rmse: Math.sqrt(best.e / splits.length) };
}
function sprintFV(splits, o) {
  o = Object.assign({ mass: 70, height: 175, temp: 25, pressure: 760, wind: 0 }, o || {});
  const sp = splits.filter(q => q.d > 0 && q.t > 0).sort((a, b) => a.d - b.d); if (sp.length < 3) throw new Error("Enter at least 3 split times");
  const m = o.mass, h = o.height / 100, f = fitSplits(sp), { vmax, tau } = f;
  const Af = 0.2025 * Math.pow(h, .725) * Math.pow(m, .425) * .266, rho = 1.293 * (o.pressure / 760) * (273 / (273 + o.temp)), k = .5 * rho * Af * .9;
  const T = sp[sp.length - 1].t, pts = [];
  for (let t = 0; t <= Math.max(T, 4 * tau); t += .01) { const v = vmax * (1 - Math.exp(-t / tau)), a = vmax / tau * Math.exp(-t / tau), Fh = m * a + k * (v - o.wind) ** 2, Fv = m * G;
    pts.push({ t, v, a, Fh, RF: Fh / Math.hypot(Fh, Fv), P: Fh * v }); }
  const fitPts = pts.filter(q => q.v < .99 * vmax);
  const mv = mean(fitPts.map(q => q.v)), mF = mean(fitPts.map(q => q.Fh)); let sxy = 0, sxx = 0; for (const q of fitPts) { sxy += (q.v - mv) * (q.Fh - mF); sxx += (q.v - mv) ** 2; }
  const S = sxy / sxx, F0 = mF - S * mv, V0 = -F0 / S, Pmax = F0 * V0 / 4;
  const rfp = pts.filter(q => q.t >= .3 && q.v < .99 * vmax); let rx = 0, rxx = 0; const rv = mean(rfp.map(q => q.v)), rr = mean(rfp.map(q => q.RF));
  for (const q of rfp) { rx += (q.v - rv) * (q.RF - rr); rxx += (q.v - rv) ** 2; }
  const DRF = rx / rxx * 100, RFmax = maxOf(rfp.map(q => q.RF)) * 100;
  return { vmax, tau, rmse: f.rmse, F0, F0kg: F0 / m, V0, Pmax, Pmaxkg: Pmax / m, SFV: S / m, RFmax, DRF, k, mass: m, accMax: vmax / tau, splits: sp,
    pred: sp.map(q => ({ d: q.d, t: q.t, tp: timeAt(q.d, vmax, tau) })), curve: pts.filter((q, i) => i % 5 === 0) };
}
/* Time over a distance for a given horizontal F0 (N) and V0 (m/s), ignoring air drag (for "what-if" comparisons). */
function simTime(F0, V0, m, d) { const tau = m * V0 / F0; return timeAt(d, V0, tau); }
function reverseFV(fv, distance, targetReal, actualReal) {
  const m = fv.mass, now = simTime(fv.F0, fv.V0, m, distance);
  const real = isFinite(actualReal) ? actualReal : timeAt(distance, fv.vmax, fv.tau), targetT = now + (targetReal - real);   // work in changes, so air drag cancels
  const solve = (fn) => { let lo = .3, hi = 3; for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (fn(mid) > targetT) lo = mid; else hi = mid; } return (lo + hi) / 2; };
  const fF = solve(x => simTime(fv.F0 * x, fv.V0, m, distance)), fV = solve(x => simTime(fv.F0, fv.V0 * x, m, distance)), fB = solve(x => simTime(fv.F0 * x, fv.V0 * x, m, distance));
  return { now: real, target: targetReal, distance,
    forceRoute: { F0: fv.F0 * fF, F0kg: fv.F0 * fF / m, pct: (fF - 1) * 100, ok: fF < 2.9 },
    speedRoute: { V0: fv.V0 * fV, pct: (fV - 1) * 100, ok: fV < 2.9 },
    bothRoute: { F0kg: fv.F0kg * fB, V0: fv.V0 * fB, pct: (fB - 1) * 100, Pmaxkg: fv.Pmaxkg * fB * fB },
    sensitivity: { f10: simTime(fv.F0 * 1.1, fv.V0, m, distance) - now, v10: simTime(fv.F0, fv.V0 * 1.1, m, distance) - now } };
}


/* ---------- multi-person: pick and follow one athlete ---------- */
/* box(): body box from visible landmarks (normalised coords; ar = width / height of the video). */
function box(lm, ar = 1) { const v = lm.filter(q => (q.visibility ?? q[2] ?? 1) > .3).map(q => Array.isArray(q) ? q : [q.x, q.y]);
  const pts = v.length >= 6 ? v : lm.map(q => Array.isArray(q) ? q : [q.x, q.y]);
  const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), g = j => Array.isArray(lm[j]) ? lm[j] : [lm[j].x, lm[j].y];
  const hip = [(g(23)[0] + g(24)[0]) / 2, (g(23)[1] + g(24)[1]) / 2];
  return { cx: hip[0], cy: hip[1], x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), h: Math.max(.02, Math.max(...ys) - Math.min(...ys)), ar }; }
/* Choose the pose in `list` that continues `target` ({cx, cy, h}). Distance is in body heights (x scaled by aspect ratio).
   Returns { i, cost } or { i: -1 } when nobody is close enough — better a missing frame than a different person. */
function pickPerson(list, target, gap = 0, ar = 1) {
  let best = { i: -1, cost: Infinity };
  list.forEach((lm, i) => { const b = box(lm, ar), dx = (b.cx - target.cx) * ar, dy = b.cy - target.cy;
    const cost = Math.hypot(dx, dy) / target.h + .7 * Math.abs(Math.log(b.h / target.h));
    if (cost < best.cost) best = { i, cost, b }; });
  const limit = Math.min(.6 + .12 * gap, 1.6);
  return best.cost <= limit ? best : { i: -1, cost: best.cost };
}
/* Default athlete when the coach doesn't tap: the tallest person in frame (usually closest to the camera). */
function largestPerson(list, ar = 1) { let bi = -1, bh = 0; list.forEach((lm, i) => { const b = box(lm, ar); if (b.h > bh) { bh = b.h; bi = i; } }); return bi; }
/* Which person contains / is nearest to a tap at (x, y) normalised. */
function personAt(list, x, y, ar = 1) { let bi = -1, bd = Infinity; list.forEach((lm, i) => { const b = box(lm, ar);
  const inside = x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1, d = inside ? 0 : Math.hypot((x - b.cx) * ar, y - b.cy); if (d < bd) { bd = d; bi = i; } }); return bi; }

/* Multi-person tracker: every person keeps an identity (position + velocity prediction), detections are assigned greedily by cost,
   so a passer-by keeps their own track and cannot take over the athlete's. step() returns the detection index of the athlete or -1. */
function Tracker(ar = 1) { this.ar = ar; this.tracks = []; this.next = 1; this.target = null; }
Tracker.prototype.cost = function (t, b) { const g = t.gap + 1, px = t.b.cx + t.v.x * g, py = t.b.cy + t.v.y * g;
  return Math.hypot((b.cx - px) * this.ar, b.cy - py) / t.b.h + .7 * Math.abs(Math.log(b.h / t.b.h)); };
Tracker.prototype.step = function (list) {
  const dets = list.map(lm => box(lm, this.ar)), pairs = [];
  this.tracks.forEach((t, ti) => dets.forEach((b, di) => { const c = this.cost(t, b); if (c <= Math.min(.6 + .12 * t.gap, 1.6)) pairs.push([c, ti, di]); }));
  pairs.sort((a, b) => a[0] - b[0]); const usedT = new Set(), usedD = new Set();
  for (const [c, ti, di] of pairs) { if (usedT.has(ti) || usedD.has(di)) continue; usedT.add(ti); usedD.add(di);
    const t = this.tracks[ti], b = dets[di], g = t.gap + 1, vx = (b.cx - t.b.cx) / g, vy = (b.cy - t.b.cy) / g;
    t.v = t.seen ? { x: .6 * t.v.x + .4 * vx, y: .6 * t.v.y + .4 * vy } : { x: vx, y: vy }; t.b = b; t.gap = 0; t.seen = true; t.det = di; }
  this.tracks.forEach((t, ti) => { if (!usedT.has(ti)) { t.gap++; t.det = -1; } });
  dets.forEach((b, di) => { if (!usedD.has(di)) this.tracks.push({ id: this.next++, b, v: { x: 0, y: 0 }, gap: 0, seen: false, det: di }); });
  this.tracks.forEach(t => { if (t.det >= 0) t.age = (t.age || 0) + 1; });
  this.tracks = this.tracks.filter(t => t.gap < (t.id === this.target ? 90 : 20));
  let tt = this.tracks.find(t => t.id === this.target);
  if (tt && tt.det >= 0) { this.last = tt.b; this.lostFor = 0; return tt.det; }
  // Re-acquire: the athlete was lost (blur, crouch → upright, panning). Take the detection most like the last
  // known athlete box that isn't another person we've been following for a while.
  this.lostFor = (this.lostFor || 0) + 1;
  if (this.last && this.lostFor >= 3) { const L = this.last; let best = null, bc = Infinity;
    for (const t of this.tracks) { if (t.det < 0 || t.id === this.target || (t.age || 0) > Math.max(12, this.lostFor + 2)) continue;   // established other people are skipped
      const b = t.b, sz = Math.abs(Math.log(b.h / L.h)); if (sz > Math.log(3)) continue;
      const c = .5 * Math.abs(b.cx - L.cx) * this.ar / L.h + .3 * Math.abs(b.cy - L.cy) / L.h + .6 * sz; if (c < bc) { bc = c; best = t; } }
    if (best && bc < 3) { if (tt) this.tracks = this.tracks.filter(q => q !== tt); this.target = best.id; this.last = best.b; this.lostFor = 0; this.reacq = (this.reacq || 0) + 1; return best.det; } }
  return tt ? tt.det : -1;
};
/* Start by choosing the athlete: by tap position, else the tallest person. */
Tracker.prototype.start = function (list, tap) { this.tracks = []; this.step(list);
  const di = tap ? personAt(list, tap.x, tap.y, this.ar) : largestPerson(list, this.ar); const t = this.tracks.find(q => q.det === di);
  this.target = t ? t.id : null; this.last = t ? t.b : null; this.lostFor = 0; return di; };

const API = { plausible, EVREF, Tracker, box, pickPerson, largestPerson, personAt, sprintFV, simTime, reverseFV, timeAt, analyse, REF, EX, ZONES, zoneOf, pct1rm, lvProfile, grade, springMass, reverseSprint, reverseJump, reversePace, lowpass, fillGaps, SIDES, symIdx, mean, median };
if (typeof module !== "undefined" && module.exports) module.exports = API; else root.BIO = API;
})(typeof self !== "undefined" ? self : this);
