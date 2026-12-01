/* Jarvis camera site guide — MediaPipe Pose Landmarker running on-device.
   Estimates ISAK skinfold sites from body landmarks. Coaching aid only: ISAK landmarking by the tester is the reference. */
const MP_VER = "0.10.34";
const MP_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}`;
const MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const $ = id => document.getElementById(id);
const vid = $("vid"), cv = $("cv"), ctx = cv.getContext("2d");
let landmarker = null, stream = null, raf = 0, view = "front", lastT = -1;

const SIDE = { L: { sh: 11, el: 13, hip: 23, kn: 25, an: 27 }, R: { sh: 12, el: 14, hip: 24, kn: 26, an: 28 } };
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const mid = (a, b) => lerp(a, b, 0.5);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function setView(v) { view = v; $("vFront").classList.toggle("on", v === "front"); $("vBack").classList.toggle("on", v === "back"); fillSites(); }
/* ---- Check-my-mark mode ---- */
let mode = "guide", frame = 0, ema = null, lastSeen = 0;
const SITE_OPTS = { front: [["bic","Biceps"],["ili","Iliac crest"],["sup","Supraspinale"],["abd","Abdominal"],["thi","Front thigh (check standing)"],["calf","Medial calf (check standing)"]], back: [["tri","Triceps"],["sub","Subscapular"]] };
function fillSites() { const keep = $("chkSite").value; $("chkSite").innerHTML = SITE_OPTS[view].map(([k, n]) => `<option value="${k}">${n}</option>`).join(""); if (SITE_OPTS[view].some(o => o[0] === keep)) $("chkSite").value = keep; ema = null; }
function setMode(m) { mode = m; $("mGuide").classList.toggle("on", m === "guide"); $("mCheck").classList.toggle("on", m === "check"); $("checkBar").hidden = m !== "check"; $("verdict").hidden = m !== "check"; ema = null; if (m === "check") verdict("", "Start the camera and point it at the athlete.", ""); }
$("mGuide").addEventListener("click", () => setMode("guide")); $("mCheck").addEventListener("click", () => setMode("check"));
$("chkSite").addEventListener("change", () => ema = null); $("chkCol").addEventListener("change", () => ema = null);
fillSites();
function verdict(cls, big, small) { const v = $("verdict"); v.className = "verdict " + cls; v.innerHTML = ""; const b = document.createElement("b"); b.textContent = big; v.append(b); if (small) v.append(document.createTextNode(small)); }
const COLS = { green: [75, 178], blue: [190, 250], pink: [285, 345] };
function isCol(r, g, b, col) { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (mx < 60 || d / mx < 0.42) return false;
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; const [lo, hi] = COLS[col]; return h >= lo && h <= hi; }
const off = document.createElement("canvas"), octx = off.getContext("2d", { willReadFrequently: true });
/* Find the largest blob of the chosen colour within radius R (normalised units) of point p. Returns normalised centroid or null. */
function findMark(p, R, col) { const W = 320, H = Math.round(W * vid.videoHeight / vid.videoWidth); if (off.width !== W) { off.width = W; off.height = H; }
  octx.drawImage(vid, 0, 0, W, H);
  const x0 = Math.max(0, Math.floor((p.x - R) * W)), x1 = Math.min(W - 1, Math.ceil((p.x + R) * W)), y0 = Math.max(0, Math.floor((p.y - R * W / H) * H)), y1 = Math.min(H - 1, Math.ceil((p.y + R * W / H) * H));
  if (x1 <= x0 || y1 <= y0) return null;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, d = octx.getImageData(x0, y0, bw, bh).data, m = new Uint8Array(bw * bh);
  for (let i = 0; i < bw * bh; i++) m[i] = isCol(d[i * 4], d[i * 4 + 1], d[i * 4 + 2], col) ? 1 : 0;
  let best = null; const st = [];
  for (let i = 0; i < m.length; i++) { if (m[i] !== 1) continue; let n = 0, sx = 0, sy = 0; st.push(i); m[i] = 2;
    while (st.length) { const j = st.pop(), x = j % bw, y = (j / bw) | 0; n++; sx += x; sy += y;
      for (const q of [j - 1, j + 1, j - bw, j + bw]) if (q >= 0 && q < m.length && m[q] === 1 && Math.abs((q % bw) - x) <= 1) { m[q] = 2; st.push(q); } }
    if (n >= 3 && (!best || n > best.n)) best = { n, x: (x0 + sx / n + .5) / W, y: (y0 + sy / n + .5) / H }; }
  return best; }
function checkMark(est, P) {
  const key = $("chkSite").value, s = est.sites.find(x => x[3] === key); if (!s) return;
  const p = s[2], cm = est.cm, Wd = cv.width, Hd = cv.height, ar = Wd / Hd;
  // draw the target with 2.5 cm and 5 cm tolerance rings
  const [tx, ty] = P(p), cmPx = cm * Wd;
  ctx.setLineDash([6, 5]); ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(75,227,154,.9)"; ctx.beginPath(); ctx.arc(tx, ty, 2.5 * cmPx, 0, 7); ctx.stroke();
  ctx.strokeStyle = "rgba(255,196,107,.9)"; ctx.beginPath(); ctx.arc(tx, ty, 5 * cmPx, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  if (frame++ % 3) return;                                  // detect every 3rd frame
  const mk = findMark(p, 12 * cm, $("chkCol").value);
  if (!mk) { if (performance.now() - lastSeen > 1500) verdict("", `Looking for a ${$("chkCol").value} mark near ${s[0]}…`, " Move closer, improve the light, or check the colour setting."); return; }
  lastSeen = performance.now();
  const dxN = (mk.x - p.x), dyN = (mk.y - p.y) / ar;        // normalised to image width
  const dx = dxN / cm, dy = dyN / cm, dist = Math.hypot(dx, dy);
  ema = ema == null ? { d: dist, x: dx, y: dy } : { d: ema.d * .7 + dist * .3, x: ema.x * .7 + dx * .3, y: ema.y * .7 + dy * .3 };
  const [mx, my] = P(mk);
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(mx, my); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(mx - 14, my); ctx.lineTo(mx + 14, my); ctx.moveTo(mx, my - 14); ctx.lineTo(mx, my + 14); ctx.stroke();
  const dirs = []; if (Math.abs(ema.y) > 1.5) dirs.push(ema.y > 0 ? `${ema.y.toFixed(1)} cm too low` : `${(-ema.y).toFixed(1)} cm too high`);
  const side = ema.x * est.out; if (Math.abs(ema.x) > 1.5) dirs.push(side > 0 ? `${Math.abs(ema.x).toFixed(1)} cm towards the side` : `${Math.abs(ema.x).toFixed(1)} cm towards the midline`);
  const d = ema.d.toFixed(1);
  if (ema.d <= 2.5) verdict("ok", `${s[0]}: ${d} cm from expected — OK`, " Within the camera's accuracy. Confirm by palpation.");
  else if (ema.d <= 5) verdict("warn", `${s[0]}: ${d} cm from expected — check`, " " + (dirs.join(", ") || "Re-palpate the landmarks.") + ". Camera estimates can be off by 2–5 cm, so re-palpate before changing the mark.");
  else verdict("bad", `${s[0]}: ${d} cm from expected — re-mark`, " " + (dirs.join(", ") || "Mark is well away from the expected area.") + ". Re-check the landmarks for this site.");
}
$("vFront").addEventListener("click", () => setView("front"));
$("vBack").addEventListener("click", () => setView("back"));

async function load() {
  if (landmarker) return landmarker;
  $("camStatus").textContent = "Loading pose model (first time needs internet)…";
  const { FilesetResolver, PoseLandmarker } = await import(`${MP_URL}/vision_bundle.mjs`);
  const fileset = await FilesetResolver.forVisionTasks(`${MP_URL}/wasm`);
  const opts = d => ({ baseOptions: { modelAssetPath: MODEL, delegate: d }, runningMode: "VIDEO", numPoses: 1 });
  try { landmarker = await PoseLandmarker.createFromOptions(fileset, opts("GPU")); }
  catch { landmarker = await PoseLandmarker.createFromOptions(fileset, opts("CPU")); }
  return landmarker;
}

async function start() {
  try {
    await load();
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
    vid.srcObject = stream; await vid.play();
    $("camBtn").textContent = "Stop camera"; $("camStatus").textContent = "Looking for the athlete…";
    loop();
  } catch (e) {
    $("camStatus").textContent = e?.name === "NotAllowedError" ? "Camera permission blocked — allow it in browser settings."
      : /fetch|import/i.test(e?.message || "") ? "Couldn't download the pose model — connect to the internet once; after that it works offline."
      : "Couldn't start: " + (e?.message || e);
    stop();
  }
}
function stop() {
  cancelAnimationFrame(raf); raf = 0;
  stream?.getTracks().forEach(t => t.stop()); stream = null; vid.srcObject = null;
  ctx.clearRect(0, 0, cv.width, cv.height); $("camBtn").textContent = "Start camera";
}
$("camBtn").addEventListener("click", () => stream ? (stop(), $("camStatus").textContent = "Camera off.") : start());
document.addEventListener("jarvis-tab", e => { if (e.detail !== "camera" && stream) { stop(); $("camStatus").textContent = "Camera off."; } });
document.addEventListener("visibilitychange", () => { if (document.hidden && stream) stop(); });

/* Site estimates in normalised image coords. "side" is the athlete's RIGHT side as seen in the image. */
function estimate(lm) {
  const sL = lm[11], sR = lm[12];
  // Front view: athlete's right appears on the image left. Back view: on the image right.
  const leftInImage = sL.x < sR.x ? "L" : "R", rightInImage = leftInImage === "L" ? "R" : "L";
  const k = SIDE[view === "front" ? leftInImage : rightInImage];
  const sh = lm[k.sh], el = lm[k.el], hip = lm[k.hip], kn = lm[k.kn], an = lm[k.an];
  const vis = [sh, el, hip, kn, an].every(p => (p.visibility ?? 1) > 0.5);
  const midSh = mid(sL, sR), midHip = mid(lm[23], lm[24]);
  const out = Math.sign(sh.x - midSh.x) || 1;           // direction away from the midline, toward the athlete's right side
  const cm = Math.hypot(sL.x - sR.x, (sL.y - sR.y) * vid.videoHeight / vid.videoWidth) / 39; // biacromial ≈ 39 cm; cm in image-width units
  const cmY = cm * vid.videoWidth / vid.videoHeight;      // the same centimetre expressed in image-height units
  const crestY = hip.y + (sh.y - hip.y) * 0.13;
  const sites = [];
  if (view === "front") {
    sites.push(["Biceps", 3, mid(sh, el), "bic"]);
    sites.push(["Iliac crest", 4, { x: hip.x + out * 3 * cm, y: crestY }, "ili"]);
    sites.push(["Supraspinale", 5, { x: hip.x - out * 2 * cm, y: crestY - 2 * cmY }, "sup"]);
    const navel = lerp(midHip, midSh, 0.22);
    sites.push(["Abdominal", 6, { x: navel.x + out * 5 * cm, y: navel.y }, "abd"]);
    sites.push(["Front thigh", 7, lerp(hip, { x: kn.x, y: kn.y - 4 * cmY }, 0.5), "thi"]);
    const calf = lerp(kn, an, 0.3);
    sites.push(["Medial calf", 8, { x: calf.x - out * 4 * cm, y: calf.y }, "calf"]);
  } else {
    sites.push(["Triceps", 1, mid(sh, el), "tri"]);
    const spineX = midSh.x, angle = { x: spineX + (sh.x - spineX) * 0.6, y: sh.y + (hip.y - sh.y) * 0.33 };
    sites.push(["Subscapular", 2, { x: angle.x + out * 1.4 * cm, y: angle.y + 1.4 * cmY }, "sub"]);
  }
  return { vis, sites, sh, el, hip, kn, an, cm, out };
}

function loop() {
  raf = requestAnimationFrame(loop);
  if (!vid.videoWidth || vid.currentTime === lastT) return;
  lastT = vid.currentTime;
  if (cv.width !== vid.videoWidth) { cv.width = vid.videoWidth; cv.height = vid.videoHeight; }
  const res = landmarker.detectForVideo(vid, performance.now());
  const W = cv.width, H = cv.height, P = p => [p.x * W, p.y * H];
  ctx.clearRect(0, 0, W, H);
  const lm = res.landmarks?.[0];
  if (!lm) { $("camStatus").textContent = "No athlete detected — get the full body in frame."; return; }
  // skeleton
  ctx.strokeStyle = "rgba(63,220,255,.45)"; ctx.lineWidth = Math.max(2, W / 400);
  [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28]].forEach(([a, b]) => {
    ctx.beginPath(); ctx.moveTo(...P(lm[a])); ctx.lineTo(...P(lm[b])); ctx.stroke(); });
  const est = estimate(lm);
  const r = Math.max(10, W / 70), fs = Math.max(14, W / 50);
  ctx.font = `700 ${fs}px system-ui,sans-serif`; ctx.textBaseline = "middle";
  if (mode === "check") { if (est.vis) checkMark(est, P); else verdict("", "Partly hidden", " — get shoulders, elbows, hips, knees and ankles in frame."); return; }
  est.sites.forEach(([name, n, p]) => {
    const [x, y] = P(p);
    ctx.beginPath(); ctx.arc(x, y, r * 1.8, 0, 7); ctx.strokeStyle = "rgba(255,122,92,.9)"; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = "#3fdcff"; ctx.fill();
    ctx.fillStyle = "#04121c"; ctx.textAlign = "center"; ctx.fillText(String(n), x, y + 1);
    ctx.textAlign = "left"; ctx.lineWidth = 4; ctx.strokeStyle = "rgba(0,0,0,.75)"; ctx.strokeText(name, x + r * 2.2, y); ctx.fillStyle = "#fff"; ctx.fillText(name, x + r * 2.2, y);
  });
  $("camStatus").textContent = est.vis
    ? `${view === "front" ? "Front" : "Back"} view: ${est.sites.length} site estimate(s) on the athlete's right side. Compare the dashed rings with your pen marks.`
    : "Partly hidden — step back so shoulders, elbows, hips, knees and ankles are all visible.";
}
