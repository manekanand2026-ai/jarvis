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

function setView(v) { view = v; $("vFront").classList.toggle("on", v === "front"); $("vBack").classList.toggle("on", v === "back"); }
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
  const cm = dist(sL, sR) / 39;                          // biacromial breadth ≈ 39 cm as a scale proxy
  const crestY = hip.y + (sh.y - hip.y) * 0.13;
  const sites = [];
  if (view === "front") {
    sites.push(["Biceps", 3, mid(sh, el)]);
    sites.push(["Iliac crest", 4, { x: hip.x + out * 3 * cm, y: crestY }]);
    sites.push(["Supraspinale", 5, { x: hip.x - out * 2 * cm, y: crestY - 2 * cm }]);
    const navel = lerp(midHip, midSh, 0.22);
    sites.push(["Abdominal", 6, { x: navel.x + out * 5 * cm, y: navel.y }]);
    sites.push(["Front thigh", 7, lerp(hip, { x: kn.x, y: kn.y - 4 * cm }, 0.5)]);
    const calf = lerp(kn, an, 0.3);
    sites.push(["Medial calf", 8, { x: calf.x - out * 4 * cm, y: calf.y }]);
  } else {
    sites.push(["Triceps", 1, mid(sh, el)]);
    const spineX = midSh.x, angle = { x: spineX + (sh.x - spineX) * 0.6, y: sh.y + (hip.y - sh.y) * 0.33 };
    sites.push(["Subscapular", 2, { x: angle.x + out * 1.4 * cm, y: angle.y + 1.4 * cm }]);
  }
  return { vis, sites, sh, el, hip, kn, an };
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
