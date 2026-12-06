/* Jarvis Biomech Lab — UI. Video → MediaPipe Pose (frame by frame, on device) → BIO.analyse → viewer, report, reverse-engineering, history. */
const BIO = window.BIO;
const MP_VER = "0.10.34", MP_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}`;
const MODELS = { lite: "pose_landmarker_lite", full: "pose_landmarker_full", heavy: "pose_landmarker_heavy" };
const modelUrl = k => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/${MODELS[k]}/float16/1/${MODELS[k]}.task`;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = v => { const x = parseFloat(String(v).replace(",", ".")); return isFinite(x) ? x : NaN; };
const fmt = (v, dp = 2) => (typeof v === "number" && isFinite(v)) ? v.toFixed(dp) : "–";
const toast = m => { document.querySelectorAll(".toast").forEach(x => x.remove()); const t = document.createElement("div"); t.className = "toast"; t.textContent = m; document.body.append(t); setTimeout(() => t.remove(), 2600); };
const MODE_NAME = { hurdle: "Hurdle clearance", takeoff: "Jump take-off", racewalk: "Race-walk legality", sprint_block: "Block start", cod: "Change of direction", fvp: "Sprint F–v profile", sprint_accel: "Sprint acceleration", sprint_maxv: "Sprint max velocity", distance: "Running economy", jump: "Countermovement jump", dropjump: "Drop jump", lift: "Lift (VBT)", throw: "Throw / strike", kick: "Kick", any: "Joint angles" };

/* ---------- storage: shares athletes with the Jarvis app (jarvis.v1), keeps its own data ---------- */
const BKEY = "jarvis.bio.v1";
let B; try { B = JSON.parse(localStorage.getItem(BKEY)) } catch { B = null }
if (!B) B = { profiles: {}, sessions: [], refs: {}, last: {} };
const persist = () => { try { localStorage.setItem(BKEY, JSON.stringify(B)) } catch { toast("Storage full — export and delete old analyses") } };
function athletes() { let S; try { S = JSON.parse(localStorage.getItem("jarvis.v1")) } catch { } return [{ id: "me", name: "Me / demo" }, ...((S && S.athletes) || [])]; }
function fillAth() { const list = athletes(), sel = $("ath"), keep = sel.value || B.last.ath;
  sel.innerHTML = list.map(a => `<option value="${esc(a.id)}">${esc(a.name)}${a.junior ? " (junior)" : ""}</option>`).join("");
  if (keep && list.some(a => a.id === keep)) sel.value = keep; loadProfile(); }
const curAth = () => athletes().find(a => a.id === $("ath").value) || { id: "me", name: "Me / demo" };
function loadProfile() { const p = B.profiles[$("ath").value] || {};
  if (p.height) $("height").value = p.height; if (p.mass) $("mass").value = p.mass; if (p.sex) $("sex").value = p.sex;
  $("consent").checked = !!p.videoConsent; B.last.ath = $("ath").value; persist(); gate(); renderHistory(); }
function saveProfile() { const id = $("ath").value; B.profiles[id] = Object.assign(B.profiles[id] || {}, { height: num($("height").value), mass: num($("mass").value), sex: $("sex").value, videoConsent: $("consent").checked }); persist(); }
$("ath").addEventListener("change", loadProfile);
["height", "mass", "sex", "consent"].forEach(k => $(k).addEventListener("change", () => { saveProfile(); gate(); }));

/* ---------- tabs ---------- */
function show(t) { document.querySelectorAll("main>section").forEach(s => s.hidden = s.id !== "tab-" + t);
  document.querySelectorAll("nav button").forEach(b => b.classList.toggle("on", b.dataset.tab === t)); window.scrollTo(0, 0);
  if (t === "viewer") { sizeOv(); draw(); } if (t === "report") drawChart(); if (t === "history") { renderTrend(); calcLV(); } if (t === "bands") renderBands(); }
document.querySelectorAll("nav button").forEach(b => b.addEventListener("click", () => show(b.dataset.tab)));

/* ---------- filming guide ---------- */
const GUIDE = {
  hurdle: "<b>Filming:</b> side-on, level with the hurdle, camera at hip height on a tripod 8–12 m away so the last step before, the clearance and 2–3 steps after are in frame. Slow motion 240 fps. Only the athlete in lane.",
  takeoff: "<b>Filming:</b> side-on, level with the take-off board (long/triple jump) or take-off spot (high jump: square to the final direction of the run-up; pole vault: level with the box). Tripod 8–12 m away, slow motion 240 fps, last 3 steps and the take-off in frame.",
  racewalk: "<b>Filming:</b> side-on, tripod at hip height, 6–8 m away, slow motion 240 fps, at race pace, at least 3–4 steps in frame. Judges look for visible loss of contact and a straight knee from contact to vertical.",
  sprint_block: "<b>Filming:</b> side-on at hip height, 90° to the lane, level with the blocks, 5–8 m away so the set position and the first 2–3 steps fit in frame. Tripod, slow-motion 240 fps. Start recording in 'set' and hold still before the gun/clap.",
  cod: "<b>Filming:</b> for a 505 or turn, camera side-on to the lane level with the turn line, 6–10 m away, so the last 3 steps in and first 2 out are in frame (speed, braking, penultimate and plant step). Or film from the front to check knee alignment and trunk lean on the plant. 120–240 fps.",
  sprint_accel: "<b>Filming:</b> camera side-on at hip height, 90° to the lane, 6–10 m away so the first 3–5 steps fit in frame. Tripod, slow-motion 240 fps, bright light, tight clothing. Start in frame (blocks or 3-point).",
  sprint_maxv: "<b>Filming:</b> side-on at hip height, 90° to the lane at the 30–40 m mark of a 20 m fly (or 50–60 m of a 60 m). Tripod 10–15 m away so 2–3 full steps cross the frame. 240 fps. If you must pan, enter the timing-gate speed.",
  distance: "<b>Filming:</b> side-on at hip height, 90° to the line of running, at race pace. Tripod, 120–240 fps, 3–4 steps in frame. Treadmill works too (side-on, fixed).",
  jump: "<b>Filming:</b> side-on (or front to check knees), whole body + floor in frame, 3–5 m away, at hip height. Stand still 1 s before jumping. 120–240 fps; mass entered for power.",
  dropjump: "<b>Filming:</b> side-on, box and landing area in frame, camera at hip height. 240 fps. Step off (don't jump off) the box.",
  lift: "<b>Filming:</b> side-on at hip height, whole body and bar in frame, 3–4 m away. 60 fps is fine. Hip tracking ≈ squat velocity; hands ≈ bar velocity for cleans/presses. Not a replacement for a linear encoder.",
  throw: "<b>Filming:</b> 45° front-side view works best for 3D rotation, whole body in frame, 240 fps. Pick the throwing/striking side.",
  kick: "<b>Filming:</b> 45° front-side view, whole body and ball in frame, 240 fps. Pick the kicking leg.",
  any: "<b>Filming:</b> keep the whole body in frame and the camera still. Side-on for sagittal angles (hip/knee/ankle), front for alignment."
};
function modeUI() { { const ok = EVT_TILES[$("event").value] || ALLMODES; if (!ok.includes($("mode").value)) $("mode").value = ok[0]; } const m = $("mode").value; renderTiles();
  $("filmGuide").innerHTML = GUIDE[m];
  $("wAction").hidden = !/throw|kick/.test(m); $("wTrack").hidden = $("wEx").hidden = $("wLoad").hidden = m !== "lift";
  if (m === "lift") $("filmGuide").innerHTML = EXGUIDE[$("exercise").value] || GUIDE.lift;
  $("wSpeed").hidden = !(/sprint|distance/.test(m) && $("camera").value === "pan");
  if (/sprint|distance|lift|dropjump|cod|hurdle|takeoff|racewalk/.test(m) && !(m === "cod" && $("view").value === "front")) $("view").value = "side"; if (m === "throw" && /SP|DT|HT|JT/.test($("event").value)) $("view").value = "side"; if (/throw|kick/.test(m)) $("view").value = "front"; }
$("mode").addEventListener("change", modeUI); $("exercise").addEventListener("change", modeUI);
const EXGUIDE = {
  back_squat: "<b>Back squat:</b> camera side-on at hip height, 3–4 m away, whole body and bar in view. Speed is read at the shoulders (the bar sits there). 60 fps is fine. Enter the load so Jarvis can build the load–velocity profile.",
  front_squat: "<b>Front squat:</b> side-on at hip height, 3–4 m away. Speed is read at the shoulders (front rack). Enter the load.",
  deadlift: "<b>Deadlift / trap-bar:</b> side-on, bar and whole body in view, camera at hip height. Speed is read at the hands. Each rep starts from the floor — that's handled.",
  bench: "<b>Bench press:</b> camera side-on at bench height, 2–3 m away, so the arms and bar path are clear. Speed is read at the hands. Check the skeleton in the Viewer — lying down is harder for the pose model.",
  ohp: "<b>Overhead press:</b> side-on, include the bar at lockout overhead. Speed is read at the hands.",
  split_squat: "<b>Split squat / lunge:</b> side-on, front leg nearest the camera. Speed is read at the shoulders.",
  hip_thrust: "<b>Hip thrust:</b> side-on at bench height. Speed is read at the hips.",
  jump_squat: "<b>Loaded jump squat:</b> side-on, whole body and floor in view. Peak velocity is the key number. 120–240 fps if possible.",
  clean: "<b>Clean:</b> side-on, full body and bar in view. Peak velocity of the hands ≈ peak bar speed in the pull. 120–240 fps if possible.",
  snatch: "<b>Snatch:</b> side-on, include the bar overhead at the catch. Peak velocity of the hands ≈ peak bar speed. 120–240 fps if possible.",
  other: "<b>Any lift:</b> side-on, whole body in view, camera still. Choose where to measure speed (shoulders, hands or hips)."
}; $("camera").addEventListener("change", modeUI);
$("fpsPreset").addEventListener("change", () => { const v = $("fpsPreset").value, c = v === "custom"; $("wRec").hidden = $("wPlay").hidden = !c; if (!c) { const [r, p] = v.split("/"); $("rec").value = r; $("play").value = p; } });


/* ---------- movement tiles (line-art athletes) ---------- */
const ICON = {
  sprint_block: '<line x1="3" y1="32" x2="41" y2="32"/><circle class="hd" cx="34" cy="16" r="3.2"/><path d="M31 18 L19 13 M30 18 L31 31 M19 13 L13 22 L9 31 M19 13 L25 22 L20 31"/>',
  sprint_accel: '<line x1="3" y1="33" x2="41" y2="33"/><circle class="hd" cx="33" cy="7" r="3.2"/><path d="M30 10 L19 20 M27 13 L33 19 M25 15 L19 11 M19 20 L27 25 L31 32 M19 20 L12 25 L7 21"/>',
  sprint_maxv: '<line x1="3" y1="33" x2="41" y2="33"/><circle class="hd" cx="24" cy="5" r="3.2"/><path d="M24 8 L22 19 M23 11 L30 16 M23 11 L16 15 M22 19 L31 19 L30 27 M22 19 L17 26 L11 24"/>',
  distance: '<path d="M3 33 Q22 27 41 33" opacity=".6"/><circle class="hd" cx="23" cy="5" r="3.2"/><path d="M23 8 L22 19 M22.5 11 L28 16 M22.5 11 L17 15 M22 19 L27 25 L25 32 M22 19 L17 25 L13 27"/>',
  jump: '<line x1="3" y1="34" x2="41" y2="34"/><circle class="hd" cx="22" cy="9" r="3.2"/><path d="M22 12 L22 23 M22 14 L16 5 M22 14 L28 5 M22 23 L18 30 M22 23 L26 30 M35 24 L35 12 M32 15 L35 12 L38 15"/>',
  dropjump: '<rect x="3" y="20" width="10" height="13"/><line x1="3" y1="33" x2="41" y2="33"/><circle class="hd" cx="28" cy="7" r="3.2"/><path d="M28 10 L28 20 M28 13 L23 8 M28 13 L33 8 M28 20 L25 27 L27 32 M28 20 L31 27 L30 32"/>',
  lift: '<line x1="3" y1="33" x2="41" y2="33"/><line x1="6" y1="12" x2="38" y2="12"/><rect x="5" y="7" width="3" height="10" class="hd"/><rect x="36" y="7" width="3" height="10" class="hd"/><circle class="hd" cx="22" cy="7" r="3"/><path d="M22 10 L20 20 M17 12 L20 15 M27 12 L24 15 M20 20 L28 24 L24 32 M20 20 L13 25 L17 32"/>',
  throw: '<line x1="3" y1="33" x2="41" y2="33"/><circle class="hd" cx="18" cy="8" r="3.2"/><circle cx="34" cy="4" r="2.6"/><path d="M19 11 L21 21 M20 13 L28 9 L33 6 M20 13 L13 17 M21 21 L28 27 L30 32 M21 21 L14 27 L10 32"/>',
  kick: '<line x1="3" y1="33" x2="41" y2="33"/><circle class="hd" cx="14" cy="5" r="3.2"/><circle cx="37" cy="24" r="3"/><path d="M15 8 L17 18 M16 11 L22 14 M16 11 L9 14 M17 18 L16 26 L15 32 M17 18 L26 20 L33 23"/>',
  cod: '<line x1="3" y1="33" x2="41" y2="33"/><circle class="hd" cx="17" cy="8" r="3.2"/><path d="M18 11 L21 20 M19 13 L25 16 M19 13 L13 15 M21 20 L28 25 L30 32 M21 20 L15 27 L11 26 M33 6 Q41 10 35 16 M35 16 L37 12 M35 16 L31 14"/>',
  any: '<circle class="hd" cx="22" cy="5" r="3"/><path d="M22 8 L22 20 M22 11 L14 16 L10 22 M22 11 L30 16 L34 22 M22 20 L16 27 L14 34 M22 20 L28 27 L30 34"/><circle cx="14" cy="16" r="1.6" class="hd"/><circle cx="30" cy="16" r="1.6" class="hd"/><circle cx="16" cy="27" r="1.6" class="hd"/><circle cx="28" cy="27" r="1.6" class="hd"/>'
};
const TILESET = [
  ["Sprint", [["sprint_block", "Block start", "Set position, block exit, first steps"], ["sprint_accel", "Acceleration", "0–20 m: shin, trunk, push"], ["sprint_maxv", "Max velocity", "Flying: contact, stiffness, front-side"]]],
  ["Event technique", [["hurdle", "Hurdle clearance", "Take-off, landing, 60:40, rise"], ["takeoff", "Jump take-off", "Approach, plant, take-off angle"], ["racewalk", "Race-walk legality", "Loss of contact, straight knee"]]],
  ["Run & team sport", [["distance", "Running economy", "400 m → marathon"], ["cod", "Change of direction", "505, cuts, deceleration"]]],
  ["Jump & gym", [["jump", "Jump (CMJ)", "Height, RSI-mod, power"], ["dropjump", "Drop jump", "Reactive strength"], ["lift", "Lift (VBT)", "Bar speed, 1RM profile"]]],
  ["Skill & other", [["throw", "Throw — sequence & release", "Kinematic sequence, release angle"], ["kick", "Kick", "Kinematic sequence"], ["any", "Any sport", "Joint angle explorer"]]]
];
ICON.hurdle = '<line x1="3" y1="33" x2="41" y2="33"/><path d="M27 33 L27 22 M35 33 L35 22 M25 22 L37 22"/><circle class="hd" cx="16" cy="7" r="3"/><path d="M17 10 L19 19 M18 12 L25 14 M18 12 L12 15 M19 19 L30 18 L34 19 M19 19 L12 22 L8 19"/>';
ICON.takeoff = '<line x1="3" y1="33" x2="41" y2="33"/><rect x="20" y="31" width="7" height="2" class="hd"/><circle class="hd" cx="26" cy="5" r="3"/><path d="M26 8 L24 18 M25 10 L31 7 M25 10 L19 13 M24 18 L23 26 L24 32 M24 18 L31 21 L33 15 M35 8 L39 4"/>';
ICON.racewalk = '<line x1="3" y1="33" x2="41" y2="33"/><circle class="hd" cx="22" cy="5" r="3"/><path d="M22 8 L22 19 M22 11 L27 16 L30 14 M22 11 L17 16 L14 15 M22 19 L28 32 M22 19 L16 32"/>';
const EVENTS = [
  ["Sprints", [["100", "100 m"], ["200", "200 m"], ["400", "400 m"]]],
  ["Hurdles", [["100H", "100 m hurdles"], ["110H", "110 m hurdles"], ["400H", "400 m hurdles"]]],
  ["Middle & long distance", [["800", "800 m"], ["1500", "1500 m"], ["3000SC", "3000 m steeplechase"], ["5000", "5000 m"], ["10000", "10,000 m"], ["MAR", "Marathon"]]],
  ["Race walk", [["RW", "Race walk (20 km / 35 km)"]]],
  ["Jumps", [["LJ", "Long jump"], ["TJ", "Triple jump"], ["HJ", "High jump"], ["PV", "Pole vault"]]],
  ["Throws", [["SP", "Shot put"], ["DT", "Discus"], ["HT", "Hammer"], ["JT", "Javelin"]]],
  ["Combined events", [["DEC", "Decathlon"], ["HEP", "Heptathlon"]]],
  ["Other", [["GEN", "Team sport / gym / any movement"]]]
];
const EVNAME = Object.fromEntries(EVENTS.flatMap(([, l]) => l));
const ALLMODES = TILESET.flatMap(([, l]) => l.map(x => x[0]));
const EVT_TILES = {
  "100": ["sprint_block", "sprint_accel", "sprint_maxv", "jump", "dropjump", "lift"], "200": ["sprint_block", "sprint_accel", "sprint_maxv", "jump", "dropjump", "lift"],
  "400": ["sprint_block", "sprint_accel", "sprint_maxv", "distance", "jump", "lift"],
  "100H": ["sprint_block", "hurdle", "sprint_accel", "jump", "dropjump", "lift"], "110H": ["sprint_block", "hurdle", "sprint_accel", "jump", "dropjump", "lift"], "400H": ["hurdle", "sprint_block", "distance", "jump", "lift"],
  "800": ["distance", "sprint_accel", "jump", "lift"], "1500": ["distance", "jump", "lift"], "3000SC": ["distance", "hurdle", "lift"], "5000": ["distance", "lift"], "10000": ["distance", "lift"], "MAR": ["distance", "lift"],
  RW: ["racewalk", "lift"], LJ: ["takeoff", "sprint_accel", "sprint_maxv", "jump", "dropjump", "lift"], TJ: ["takeoff", "sprint_accel", "sprint_maxv", "jump", "dropjump", "lift"],
  HJ: ["takeoff", "sprint_accel", "jump", "dropjump", "lift"], PV: ["takeoff", "sprint_accel", "sprint_maxv", "lift"],
  SP: ["throw", "jump", "lift"], DT: ["throw", "jump", "lift"], HT: ["throw", "jump", "lift"], JT: ["throw", "sprint_accel", "jump", "lift"],
  DEC: ["sprint_block", "sprint_accel", "sprint_maxv", "hurdle", "takeoff", "distance", "jump", "dropjump", "lift", "throw"],
  HEP: ["sprint_block", "sprint_accel", "sprint_maxv", "hurdle", "takeoff", "distance", "jump", "dropjump", "lift", "throw"], GEN: ALLMODES };
const EVNOTE = { "100": "Block start → acceleration → max velocity.", "200": "As 100 m; film the bend from the inside for curve running.", "400": "Sprint phases plus running economy late in the race.",
  "100H": "Block start (8 steps to H1) and hurdle clearance: 60:40 take-off:landing, low CoM rise.", "110H": "Block start (7–8 steps to H1) and hurdle clearance: take-off ~2.0–2.2 m, low CoM rise.", "400H": "Hurdle clearance on both legs and the stride pattern between hurdles.",
  "3000SC": "Running economy plus barrier clearance (use Hurdle clearance).", RW: "Legality first: no visible loss of contact, straight knee from contact to vertical.",
  LJ: "Approach speed, penultimate lowering, take-off angle and speed kept.", TJ: "Hop–step–jump: speed kept in each contact, step ≈30% of the total.", HJ: "Last steps, plant and vertical take-off velocity (film side-on to the take-off).",
  PV: "Approach speed and take-off (film side-on to the box).", SP: "Kinematic sequence and release (film side-on to the throw).", DT: "Kinematic sequence and release.", HT: "Kinematic sequence and release.", JT: "Approach, block and release.",
  DEC: "Decathlon: 100 m, 400 m, 110 mH, long jump, high jump, pole vault, shot, discus, javelin, 1500 m.", HEP: "Heptathlon: 100 mH, 200 m, 800 m, long jump, high jump, shot, javelin.", GEN: "All movements available." };
$("event").innerHTML = EVENTS.map(([g, l]) => `<optgroup label="${g}">${l.map(([k, t]) => `<option value="${k}">${t}</option>`).join("")}</optgroup>`).join("");
$("event").value = B.last.event || "100";
$("event").addEventListener("change", () => { B.last.event = $("event").value; persist(); const ok = EVT_TILES[$("event").value] || ALLMODES; if (!ok.includes($("mode").value)) $("mode").value = ok[0]; modeUI(); });
function renderTiles() { const m = $("mode").value, ok = EVT_TILES[$("event").value] || ALLMODES;
  $("eventNote").textContent = EVNOTE[$("event").value] || "";
  $("tiles").innerHTML = TILESET.map(([cat, list]) => [cat, list.filter(x => ok.includes(x[0]))]).filter(([, l]) => l.length).map(([cat, list]) => `<div class="cat">${cat}</div><div class="tiles">${list.map(([k, t, s]) => `<button type="button" class="tile${k === m ? " on" : ""}" data-mode="${k}" aria-pressed="${k === m}"><svg viewBox="0 0 44 36" aria-hidden="true">${ICON[k]}</svg><b>${t}</b><span>${s}</span></button>`).join("")}</div>`).join(""); }
$("tiles").addEventListener("click", e => { const t = e.target.closest(".tile"); if (!t) return; $("mode").value = t.dataset.mode; $("mode").dispatchEvent(new Event("change")); });

/* ---------- video load ---------- */
const prev = $("prev"); let file = null, url = null, trim = [0, 0];
$("recBtn").onclick = () => $("fileRec").click(); $("pickBtn").onclick = () => $("filePick").click();
for (const id of ["fileRec", "filePick"]) $(id).addEventListener("change", e => { const f = e.target.files[0]; if (f) loadVideo(f); e.target.value = ""; });
function loadVideo(f) { file = f; if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(f); prev.src = url; $("vid").src = url;
  $("prevStage").hidden = false; $("trimRow").hidden = false; $("pickRow").hidden = false; PICK = null; pickTxt();
  prev.onloadedmetadata = () => { trim = [0, prev.duration]; $("vidInfo").textContent = `${f.name || "Video"} · ${prev.videoWidth}×${prev.videoHeight} · ${prev.duration.toFixed(2)} s of file time`; trimTxt(); gate(); }; }
function trimTxt() { const p = num($("play").value) || 30, r = num($("rec").value) || p; $("trimInfo").textContent = `Analyse ${trim[0].toFixed(2)}–${trim[1].toFixed(2)} s (≈${Math.round((trim[1] - trim[0]) * p)} frames, ${((trim[1] - trim[0]) * p / r).toFixed(2)} s real time)`; }
$("setStart").onclick = () => { trim[0] = Math.min(prev.currentTime, trim[1] - .05); trimTxt(); if (PICK) { PICK = null; pickTxt("Start changed — pick the athlete again."); } };
$("setEnd").onclick = () => { trim[1] = Math.max(prev.currentTime, trim[0] + .05); trimTxt(); };
function gate() { const need = $("ath").value !== "me" && !$("consent").checked;
  $("consentNote").className = need ? "note" : "note"; $("consentNote").style.color = need ? "var(--co)" : "";
  $("goBtn").disabled = !file || need; }


/* ---------- pick the athlete (multi-person videos) ---------- */
let PICK = null, pickList = null;
async function peopleAtStart() { try { const lm = await load($("model").value); prev.pause(); await seek(prev, trim[0] + .001); tsBase += 50; const r = lm.detectForVideo(prev, tsBase); return (r.landmarks || []).map(p => p.map(q => [q.x, q.y, q.visibility ?? 1])); } catch (e) { return []; } }
function pickTxt(msg) { $("pickInfo").textContent = msg || (PICK ? "✓ Athlete selected — Jarvis will follow only this person." : "If other people are in the video, tap the athlete so Jarvis follows only them. (Otherwise the tallest person is used.)"); $("athBtn").textContent = PICK ? "👤 Change athlete" : "👤 Pick the athlete"; }
function prevMap() { const r = prev.getBoundingClientRect(), W = prev.videoWidth, H = prev.videoHeight, s = Math.min(r.width / W, r.height / H); return { r, W, H, s, ox: (r.width - W * s) / 2, oy: (r.height - H * s) / 2 }; }
$("athBtn").onclick = async () => {
  try { pickTxt("Finding people…"); const lm = await load($("model").value); prev.pause(); await seek(prev, trim[0] + .001);
    tsBase += 50; const r = lm.detectForVideo(prev, tsBase); pickList = (r.landmarks || []).map(p => p.map(q => [q.x, q.y, q.visibility ?? 1]));
    if (!pickList.length) { pickTxt("Nobody found at the start frame — move 'Start here' to a frame where the athlete is visible."); return; }
    if (pickList.length === 1) { const b = BIO.box(pickList[0]); PICK = { x: b.cx, y: b.cy }; pickTxt("✓ Only one person at the start — selected."); drawPick(0); setTimeout(() => $("pickCv").hidden = true, 1500); return; }
    drawPick(-1); $("pickCv").hidden = false; prev.controls = false; pickTxt(`${pickList.length} people found — tap the athlete.`);
  } catch (e) { pickTxt(/fetch|import/i.test(e?.message || "") ? "Couldn't load the pose model — connect to the internet." : "Couldn't detect people: " + (e?.message || e)); }
};
function drawPick(sel) { const cv = $("pickCv"), d = devicePixelRatio || 1, m = prevMap(), x = cv.getContext("2d"); cv.width = m.r.width * d; cv.height = m.r.height * d; x.clearRect(0, 0, cv.width, cv.height);
  pickList.forEach((lm, i) => { const b = BIO.box(lm), X = v => (m.ox + v * m.W * m.s) * d, Y = v => (m.oy + v * m.H * m.s) * d;
    x.strokeStyle = i === sel ? "#4be39a" : "#3fdcff"; x.lineWidth = (i === sel ? 4 : 2) * d; x.strokeRect(X(b.x0), Y(b.y0), X(b.x1) - X(b.x0), Y(b.y1) - Y(b.y0));
    x.fillStyle = x.strokeStyle; x.font = `bold ${16 * d}px system-ui`; x.fillText(String(i + 1), X(b.x0) + 4 * d, Y(b.y0) + 18 * d); }); }
$("pickCv").addEventListener("click", e => { if (!pickList) return; const m = prevMap(), x = (e.clientX - m.r.left - m.ox) / (m.W * m.s), y = (e.clientY - m.r.top - m.oy) / (m.H * m.s);
  const i = BIO.personAt(pickList, x, y, m.W / m.H); if (i < 0) return; const b = BIO.box(pickList[i]); PICK = { x: b.cx, y: b.cy }; drawPick(i); pickTxt();
  setTimeout(() => { $("pickCv").hidden = true; prev.controls = true; }, 900); });

/* ---------- pose model ---------- */
let landmarker = null, landmarkerKey = "", tsBase = 0;
async function load(key) {
  if (landmarker && landmarkerKey === key) return landmarker;
  if (landmarker) { try { landmarker.close() } catch { } landmarker = null; }
  $("progTxt").textContent = "Loading pose model (first time needs internet)…";
  const { FilesetResolver, PoseLandmarker } = await import(`${MP_URL}/vision_bundle.mjs`);
  const fileset = await FilesetResolver.forVisionTasks(`${MP_URL}/wasm`);
  const opts = d => ({ baseOptions: { modelAssetPath: modelUrl(key), delegate: d }, runningMode: "VIDEO", numPoses: 5, minPoseDetectionConfidence: .4, minTrackingConfidence: .4 });
  try { landmarker = await PoseLandmarker.createFromOptions(fileset, opts("GPU")); } catch { landmarker = await PoseLandmarker.createFromOptions(fileset, opts("CPU")); }
  landmarkerKey = key; return landmarker;
}
const seek = (v, t) => new Promise(res => { let done = false; const fin = () => { if (!done) { done = true; v.removeEventListener("seeked", fin); res(); } };
  v.addEventListener("seeked", fin); v.currentTime = t; setTimeout(fin, 2000); });

/* ---------- analysis run ---------- */
let RAW = null, OPT = null, OUT = null, MAP = null, stop = false;
$("stopBtn").onclick = () => stop = true;
$("goBtn").onclick = async () => {
  const rec = num($("rec").value), play = num($("play").value);
  if (!(rec > 0 && play > 0)) return toast("Check the frame rate settings");
  saveProfile(); stop = false; $("goBtn").disabled = true; $("stopBtn").hidden = false; $("progWrap").hidden = false;
  try {
    if (!PICK) {   // several people at the start and nobody picked → ask, never guess (the tallest person is often an official)
      const pl = await peopleAtStart();
      if (pl.length > 1) { toast(`${pl.length} people at the start — tap the athlete, then press Analyse again.`); $("athBtn").click(); return; }
      if (pl.length === 1) { const b = BIO.box(pl[0]); PICK = { x: b.cx, y: b.cy }; pickTxt("✓ Only one person at the start — selected."); } }
    const lm = await load($("model").value), v = $("vid");
    if (v.readyState < 1) await new Promise(r => v.onloadedmetadata = r);
    const total = Math.max(1, Math.floor((trim[1] - trim[0]) * play)), maxF = Math.max(30, num($("maxF").value) || 600);
    const stride = Math.ceil(total / maxF), nF = Math.floor(total / stride), frames = [], times = [];
    const t0 = performance.now(), trk = new BIO.Tracker(v.videoWidth / v.videoHeight); let crowd = 0, lost = 0;
    for (let k = 0; k < nF; k++) {
      if (stop) break;
      const ft = trim[0] + (k * stride + .5) / play; await seek(v, Math.min(ft, v.duration - .001));
      tsBase += Math.max(1, Math.round(1000 * stride / rec));
      const r = lm.detectForVideo(v, tsBase), list = r.landmarks || [];
      let di;
      if (k === 0 || trk.target == null) { di = list.length ? trk.start(list.map(p => p.map(q => [q.x, q.y, q.visibility ?? 1])), PICK) : -1; }
      else di = trk.step(list.map(p => p.map(q => [q.x, q.y, q.visibility ?? 1])));
      if (list.length > 1) crowd++; if (di < 0) lost++;
      const p = di >= 0 ? list[di] : null, w = di >= 0 && r.worldLandmarks ? r.worldLandmarks[di] : null;
      frames.push(p ? { lm: p.map(q => [+q.x.toFixed(5), +q.y.toFixed(5), +(q.visibility ?? 1).toFixed(2)]), wl: w ? w.map(q => [+q.x.toFixed(4), +q.y.toFixed(4), +q.z.toFixed(4)]) : null } : { lm: null, wl: null });
      times.push(ft);
      if (k % 5 === 0) { const el = (performance.now() - t0) / 1000, eta = el / (k + 1) * (nF - k - 1);
        $("prog").style.width = ((k + 1) / nF * 100).toFixed(1) + "%"; $("progTxt").textContent = `Frame ${k + 1} of ${nF} · about ${Math.ceil(eta)} s left`; }
    }
    if (frames.length < 10) throw new Error("Too few frames analysed.");
    // drop leading/trailing frames with no person
    let a = 0, b = frames.length - 1; while (a < b && !frames[a].lm) a++; while (b > a && !frames[b].lm) b--;
    RAW = { W: v.videoWidth, H: v.videoHeight, frames: frames.slice(a, b + 1) }; MAP = times.slice(a, b + 1);
    OPT = currentOpt(rec / stride); OPT.crowd = crowd; OPT.lostFrac = nF ? lost / nF : 0;
    if (stride > 1) toast(`Clip was long — analysed every ${stride}th frame (${(rec / stride).toFixed(0)} fps). Trim the clip for full detail.`);
    run();
    const tailLost = (frames.length - 1 - b) / (rec / stride), headLost = a / (rec / stride);
    if (tailLost > .4) OUT.warnings.unshift(`Jarvis lost the athlete ${(times[b] - trim[0]).toFixed(1)} s into the clip — the last ${tailLost.toFixed(1)} s weren't analysed${OUT.opt.mode === "sprint_block" ? ", so the drive out of the blocks and the first steps may be missing" : ""}. Use the Heavy pose model, film at 120–240 fps, keep the athlete large in frame, and tap 👤 Pick the athlete.`);
    if (headLost > .4) OUT.warnings.unshift(`The athlete wasn't found for the first ${headLost.toFixed(1)} s of the clip.`);
    if (crowd) OUT.warnings.unshift(`${crowd} frames had more than one person — Jarvis followed ${PICK ? "the athlete you picked" : "the tallest person (tap 👤 Pick the athlete to choose)"}${lost ? `; the athlete was hidden or unclear in ${lost} of ${nF} analysed frames (short gaps filled, long gaps left out)` : ""}.`);
    renderReport();
    $("progTxt").textContent = `Done: ${RAW.frames.length} frames in ${((performance.now() - t0) / 1000).toFixed(0)} s.`;
    show("report");
  } catch (e) {
    console.error(e);
    $("progTxt").textContent = /fetch|import|Failed/i.test(e?.message || "") ? "Couldn't download the pose model — connect to the internet once; after that it works offline." : "Analysis failed: " + (e?.message || e);
  } finally { $("goBtn").disabled = false; $("stopBtn").hidden = true; gate(); }
};
function currentOpt(fps) {
  return { fps, mode: $("mode").value, view: $("view").value, camera: $("camera").value, height: num($("height").value) || 175, mass: num($("mass").value) || 70,
    sex: $("sex").value, cutoff: num($("cutoff").value) || 0, speed: num($("speed").value) || 0, liftTrack: $("liftTrack").value, exercise: $("exercise").value, load: num($("load").value) || 0, event: $("event").value, action: $("action").value,
    limb: $("mode").value === "kick" ? "leg" : "arm", ref: B.refs };
}
function run(events) {
  const o = Object.assign({}, OPT, { ref: B.refs }); if (events) o.events = events;
  OUT = BIO.analyse(RAW, o); OUT.opt = o; OUT.date = new Date().toISOString(); OUT.ath = curAth();
  manual = OUT.events.map(e => ({ ...e })); cur = 0;
  $("scrub").max = OUT.n - 1; $("scrub").value = 0; vid.style.aspectRatio = `${RAW.W} / ${RAW.H}`;
  renderReport(); renderEvents(); fillReverse(); goFrame(0); keyframes();
}

/* ---------- viewer ---------- */
const vid = $("vid"), ov = $("ov"), octx = ov.getContext("2d"); let cur = 0, playing = 0, manual = [];
const BONES = [[11, 12], [11, 23], [12, 24], [23, 24], [11, 13], [13, 15], [15, 19], [12, 14], [14, 16], [16, 20], [23, 25], [25, 27], [27, 29], [29, 31], [27, 31], [24, 26], [26, 28], [28, 30], [30, 32], [28, 32], [7, 8]];
function sizeOv() { const r = vid.getBoundingClientRect(), d = devicePixelRatio || 1; ov.width = r.width * d; ov.height = r.height * d; }
addEventListener("resize", () => { sizeOv(); draw(); });
async function goFrame(i) { if (!OUT) return; cur = Math.max(0, Math.min(OUT.n - 1, i)); $("scrub").value = cur;
  if (vid.src && MAP) await seek(vid, MAP[cur]); draw(); readout(); }
function project() { // video is object-fit: contain inside the stage
  const r = vid.getBoundingClientRect(), d = devicePixelRatio || 1, W = OUT ? RAW.W : vid.videoWidth, H = OUT ? RAW.H : vid.videoHeight;
  const s = Math.min(r.width / W, r.height / H), ox = (r.width - W * s) / 2, oy = (r.height - H * s) / 2;
  return (x, y) => [(ox + x * s) * d, (oy + y * s) * d]; }
function stanceAt(i) { return (manual || []).filter(e => (e.side === "L" || e.side === "R") && i >= e.td && i <= e.to).map(e => e.side); }
function draw() {
  octx.clearRect(0, 0, ov.width, ov.height); if (!OUT) return;
  const P = project(), X = OUT.X, Y = OUT.Y, i = cur, d = devicePixelRatio || 1, near = OUT.near, far = near === "L" ? "R" : "L";
  const sideOf = j => (j % 2 ? "L" : "R"), showFar = $("oFar").checked, st = stanceAt(i);
  octx.lineCap = "round";
  for (const [a, b] of BONES) { const sa = a > 10 ? sideOf(a) : null, sb = b > 10 ? sideOf(b) : null;
    const isFar = (sa === far && sb === far); if (isFar && !showFar) continue;
    const [x1, y1] = P(X[a][i], Y[a][i]), [x2, y2] = P(X[b][i], Y[b][i]); if (![x1, y1, x2, y2].every(isFinite)) continue;
    octx.strokeStyle = sa === "L" && sb === "L" ? "rgba(63,220,255,.95)" : sa === "R" && sb === "R" ? "rgba(255,122,92,.95)" : "rgba(230,241,255,.85)";
    octx.globalAlpha = isFar ? .55 : 1; octx.lineWidth = 4 * d; octx.beginPath(); octx.moveTo(x1, y1); octx.lineTo(x2, y2); octx.stroke(); }
  octx.globalAlpha = 1;
  for (const s of st) { const J = BIO.SIDES[s]; for (const j of [J.heel, J.toe]) { const [x, y] = P(X[j][i], Y[j][i]); octx.fillStyle = "#4be39a"; octx.beginPath(); octx.arc(x, y, 7 * d, 0, 7); octx.fill(); } }
  if (OUT.ground && OUT.opt.camera !== "pan") { // ground line
    const g = OUT.ground, f2x = f => f / OUT.mpp / OUT.dir, u2y = u => RAW.H - u / OUT.mpp; const fA = 0, fB = RAW.W * OUT.mpp * OUT.dir;
    const [x1, y1] = P(f2x(fA), u2y(g(fA))), [x2, y2] = P(f2x(fB), u2y(g(fB))); octx.strokeStyle = "rgba(75,227,154,.5)"; octx.setLineDash([8 * d, 6 * d]); octx.lineWidth = 2 * d;
    octx.beginPath(); octx.moveTo(x1, y1); octx.lineTo(x2, y2); octx.stroke(); octx.setLineDash([]); }
  if ($("oCom").checked) {
    if ($("oTrail").checked) { octx.strokeStyle = "rgba(255,196,107,.8)"; octx.lineWidth = 2 * d; octx.beginPath();
      for (let k = Math.max(0, i - 60); k <= i; k++) { const [x, y] = P(OUT.com.x[k], OUT.com.y[k]); k === Math.max(0, i - 60) ? octx.moveTo(x, y) : octx.lineTo(x, y); } octx.stroke(); }
    const [cx, cy] = P(OUT.com.x[i], OUT.com.y[i]); octx.fillStyle = "#ffc46b"; octx.strokeStyle = "#000"; octx.lineWidth = 2 * d;
    octx.beginPath(); octx.arc(cx, cy, 8 * d, 0, 7); octx.fill(); octx.stroke();
    octx.strokeStyle = "rgba(255,196,107,.5)"; octx.setLineDash([4 * d, 4 * d]); octx.beginPath(); octx.moveTo(cx, cy); octx.lineTo(cx, ov.height); octx.stroke(); octx.setLineDash([]); }
  if ($("oAngles").checked) {
    const A = OUT.angles, lab = (j, txt, col) => { const [x, y] = P(X[j][i], Y[j][i]); if (!isFinite(x)) return; octx.font = `${13 * d}px system-ui`;
      const w = octx.measureText(txt).width + 10 * d; octx.fillStyle = "rgba(6,11,22,.8)"; octx.fillRect(x + 8 * d, y - 10 * d, w, 20 * d); octx.fillStyle = col; octx.fillText(txt, x + 13 * d, y + 5 * d); };
    for (const s of showFar ? ["L", "R"] : [near]) { const J = BIO.SIDES[s], col = s === "L" ? "#3fdcff" : "#ff7a5c";
      lab(J.kn, `${s} knee ${fmt(A[s].knee[i], 0)}°`, col); lab(J.hip, `${s} hip ${fmt(A[s].hip[i], 0)}°`, col); }
    const [sx, sy] = P((X[11][i] + X[12][i]) / 2, (Y[11][i] + Y[12][i]) / 2); octx.fillStyle = "#e6f1ff"; octx.font = `${13 * d}px system-ui`; octx.fillText(`trunk ${fmt(A.trunk[i], 0)}°`, sx + 10 * d, sy - 10 * d); }
}
function readout() {
  if (!OUT) return; const i = cur, A = OUT.angles, st = stanceAt(i), ms = i / OUT.fps * 1000;
  $("frameHd").textContent = `Frame ${i + 1} / ${OUT.n} · ${ms.toFixed(0)} ms · ${st.length ? st.join("+") + " stance" : /sprint|distance|jump/.test(OUT.opt.mode) ? "flight / swing" : ""}`;
  const rows = [["Hip", "hip"], ["Knee", "knee"], ["Ankle (dorsiflexion)", "ankle"], ["Thigh vs vertical", "thigh"], ["Shin forward lean", "shin"], ["Shoulder", "shoulder"], ["Elbow", "elbow"]];
  $("readout").innerHTML = `<span class="note"></span><b class="note" style="color:var(--cy)">Left</b><b class="note" style="color:var(--co)">Right</b>` +
    rows.map(([n, k]) => `<span>${n}</span><b>${fmt(A.L[k][i], 0)}°</b><b>${fmt(A.R[k][i], 0)}°</b>`).join("") +
    `<span>Trunk lean</span><b>${fmt(A.trunk[i], 0)}°</b><b></b><span>Thigh separation</span><b>${fmt(Math.abs(A.sep[i]), 0)}°</b><b></b>` +
    `<span>CoM height</span><b>${fmt(OUT.com.u[i], 2)} m</b><b></b><span>CoM speed (fwd / up)</span><b>${fmt(OUT.com.vf[i], 2)}</b><b>${fmt(OUT.com.vu[i], 2)} m/s</b>`;
}
$("scrub").addEventListener("input", e => goFrame(+e.target.value));
$("bBack").onclick = () => goFrame(cur - 1); $("bFwd").onclick = () => goFrame(cur + 1); $("bBack10").onclick = () => goFrame(cur - 10); $("bFwd10").onclick = () => goFrame(cur + 10);
$("bPlay").onclick = async () => { if (playing) { playing = 0; $("bPlay").textContent = "▶ Play"; return; } playing = 1; $("bPlay").textContent = "❚❚ Pause";
  while (playing && OUT) { if (cur >= OUT.n - 1) await goFrame(0); else await goFrame(cur + 1); await new Promise(r => setTimeout(r, 40)); } };
["oAngles", "oCom", "oTrail", "oFar"].forEach(k => $(k).addEventListener("change", draw));
$("bShot").onclick = () => { if (!OUT) return; const c = document.createElement("canvas"); c.width = ov.width; c.height = ov.height; const x = c.getContext("2d");
  const r = vid.getBoundingClientRect(), d = devicePixelRatio || 1, s = Math.min(r.width / RAW.W, r.height / RAW.H);
  x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height); x.drawImage(vid, (r.width - RAW.W * s) / 2 * d, (r.height - RAW.H * s) / 2 * d, RAW.W * s * d, RAW.H * s * d); x.drawImage(ov, 0, 0);
  c.toBlob(b => dl(b, `${curAth().name}-${OUT.opt.mode}-frame${cur + 1}.png`)); };

/* events editor */
let pending = {};
document.querySelectorAll("[data-ev]").forEach(b => b.addEventListener("click", () => { if (!OUT) return; const [s, k] = b.dataset.ev.split("-");
  if (k === "td") { pending[s] = cur; toast(`${s} touchdown at frame ${cur + 1} — now mark toe-off`); }
  else { if (pending[s] == null) return toast(`Mark ${s} touchdown first`); manual.push({ side: s, td: pending[s], to: cur, auto: false }); pending[s] = null; manual.sort((a, b) => a.td - b.td); renderEvents(); draw(); } }));
function renderEvents() { const tb = $("evTbl").tBodies[0]; if (!OUT) return;
  tb.innerHTML = manual.map((e, k) => `<tr><td>${esc(e.label || e.side)}${e.auto ? "" : " ✎"}</td><td class="n"><button data-go="${e.td}">${e.td + 1}</button></td><td class="n"><button data-go="${e.to}">${e.to + 1}</button></td><td class="n">${e.side === "L" || e.side === "R" ? ((e.to - e.td + 1) / OUT.fps * 1000).toFixed(0) + " ms" : ""}</td><td><button data-del="${k}" aria-label="Delete">✕</button></td></tr>`).join("") || `<tr><td colspan="5" class="note">None found.</td></tr>`; }
$("evTbl").addEventListener("click", e => { const g = e.target.dataset.go, d = e.target.dataset.del; if (g != null) goFrame(+g); if (d != null) { manual.splice(+d, 1); renderEvents(); draw(); } });
$("reCalc").onclick = () => { if (!OUT) return; if (!/sprint|distance/.test(OUT.opt.mode)) return toast("Manual contacts apply to running and sprint analyses"); const keep = cur; run(manual.filter(e => e.side === "L" || e.side === "R")); goFrame(keep); toast("Recalculated with your contacts"); };
$("evReset").onclick = () => { if (!OUT) return; run(); toast("Back to automatic detection"); };

/* ---------- report ---------- */
function refTxt(r) { if (!r) return ""; return `${r.lo}–${r.hi}${r.unit && r.unit !== "ratio" ? " " + r.unit : ""}`; }
/* reference scale: red = work on, amber = watch, green = target band, marker = this athlete */
function scaleBar(m, wide) { const r = m && m.ref, v = m && m.value; if (!r || !isFinite(v) || !isFinite(r.lo) || !isFinite(r.hi) || m.status === "implaus") return "";
  const sp = Math.max(r.hi - r.lo, 1e-6); let a = r.lo - sp, b = r.hi + sp; a = Math.min(a, v - sp * .1); b = Math.max(b, v + sp * .1);
  const P = x => Math.max(0, Math.min(100, (x - a) / (b - a) * 100)), seg = (x0, x1, c) => `<i class="sz ${c}" style="left:${P(x0).toFixed(1)}%;width:${(P(x1) - P(x0)).toFixed(1)}%"></i>`;
  const lo = r.better === "lower" ? "ok" : r.guide ? "warn" : null, hi = r.better === "higher" ? "ok" : r.guide ? "warn" : null, dp = m.dp ?? 2, f = x => fmt(x, Math.abs(x) >= 20 ? 0 : dp);
  return `<div class="scale${wide ? " wide" : ""}" role="img" aria-label="${esc(m.label)}: ${f(v)} against target ${refTxt(r)}">
    ${seg(a, r.lo - sp * .5, lo || "bad")}${seg(r.lo - sp * .5, r.lo, lo || "warn")}${seg(r.lo, r.hi, "ok")}${seg(r.hi, r.hi + sp * .5, hi || "warn")}${seg(r.hi + sp * .5, b, hi || "bad")}
    <b class="sm ${m.status || "info"}" style="left:${P(v).toFixed(1)}%"><em>${f(v)}</em></b><span class="st" style="left:${P(r.lo).toFixed(1)}%">${f(r.lo)}</span><span class="st" style="left:${P(r.hi).toFixed(1)}%">${f(r.hi)}</span></div>`; }
function renderReport() {
  const o = OUT.opt, a = OUT.ath, cnt = { ok: 0, warn: 0, bad: 0 }; OUT.metrics.forEach(m => cnt[m.status] != null && cnt[m.status]++);
  const graded = OUT.metrics.filter(m => m.status === "ok" || m.status === "warn" || m.status === "bad"), score = graded.length ? Math.round(graded.reduce((s, m) => s + (m.status === "ok" ? 1 : m.status === "warn" ? .5 : 0), 0) / graded.length * 100) : null;
  const KP = { sprint_block: ["bvel", "btime", "bpow", "rearKneeSet"], sprint_accel: ["v", "tc", "tdd", "trunkTO"], sprint_maxv: ["v", "tc", "sf", "tdd"], distance: ["cadence", "tc", "osc", "vratio"],
    jump: ["h", "rsimod", "depth", "ppo"], dropjump: ["rsi", "tc", "h", "kneeMax"], lift: ["mcvBest", "vloss", "pct1rm", "reps"], throw: o.view === "side" && /SP|DT|HT|JT/.test(o.event || "") ? ["relSpeed", "relAngle", "xfactor", "order"] : ["pk4", "xfactor", "pk1", "order"], kick: ["pk4", "xfactor", "pk1", "order"],
    hurdle: ["toDist", "landDist", "toShare", "hFlight"], takeoff: o.event === "HJ" || o.event === "PV" ? ["appV", "vzTO", "peakRise", "toTc"] : o.event === "TJ" ? ["appV", "stepPct", "vxLoss", "toAngle"] : ["appV", "toAngle", "vxLoss", "toTc"],
    racewalk: ["rwLegal", "rwFlight", "rwKneeVert", "cadence"],
    cod: o.view === "side" ? ["vin", "adec", "vout", "codT"] : ["kvrPlant", "latLean", "ffctc", "ffcknee"], any: [] }[o.mode] || [];
  let kp = KP.map(k => OUT.metrics.find(m => m.key === k)).filter(Boolean); if (kp.length < 2) kp = OUT.metrics.filter(m => isFinite(m.value) && !m.minor).slice(0, 4);
  const Q = OUT.quality || { score: null, level: "good", reliable: true, reasons: [] }, unrel = !Q.reliable;
  const lever = (OUT.quality && OUT.quality.unusable) ? null : OUT.cues.filter(c => !/^Low-confidence clip/.test(c.t)).find(c => c.s === "bad") || OUT.cues.find(c => c.s === "warn" && !/^Low-confidence clip/.test(c.t));
  const qcol = { good: "ok", fair: "warn", poor: "bad" }[Q.level];
  const C = 2 * Math.PI * 52, dash = score == null ? 0 : C * score / 100, col = score == null ? "#3fdcff" : score >= 75 ? "#4be39a" : score >= 50 ? "#ffc46b" : "#ff6f5c";
  const hero = `<div class="hero"><div class="ring" role="img" aria-label="Technique index ${score ?? "not graded"}"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" stroke="rgba(120,160,210,.15)" stroke-width="10" fill="none"/><circle cx="60" cy="60" r="52" stroke="${col}" stroke-width="10" fill="none" stroke-linecap="round" stroke-dasharray="${dash} ${C}" style="filter:drop-shadow(0 0 6px ${col})"/></svg><div class="v"><b>${Q.unusable ? "—" : score ?? "—"}</b><span>${Q.unusable ? "Too poor to grade" : score == null ? "No bands" : unrel ? "Low confidence" : "Technique index"}</span></div></div>
    <div><div class="note" style="letter-spacing:.14em;text-transform:uppercase">${esc(o.event && EVNAME[o.event] && o.event !== "GEN" ? EVNAME[o.event] + " · " : "")}${esc(MODE_NAME[o.mode])}</div><div style="font-size:24px;font-weight:800;line-height:1.2">${esc(a.name)}</div>
    <div class="note">${new Date(OUT.date).toLocaleString("en-AU")} · ${OUT.n} frames @ ${fmt(OUT.fps, 0)} fps</div>
    <div class="chips"><span class="tag ${qcol}">Data quality ${Q.score ?? "–"}/100 · ${Q.level}</span></div></div></div>
    ${unrel ? `<div class="unrel"><b>${Q.unusable ? "Clip too poor to grade — values listed for reference only, no colours, score or plan." : "Low-confidence clip — full report shown, marked ≈. Confirm with a re-film before changing training."}</b><ul>${Q.reasons.map(r => `<li>${esc(r)}</li>`).join("")}</ul><span>Re-film: fixed tripod, side-on at hip height, slow motion 120–240 fps, only the athlete in frame, start in 'set', keep filming 6–8 steps.</span></div>` : ""}
    <div class="kpis">${kp.map(m => `<div class="kpi ${m.implausible ? "implaus" : m.status || ""}"><small>${esc(m.label.split(" (")[0])}</small><b>${m.implausible ? "Check" : m.text ? esc(m.text) : fmt(m.value, m.dp ?? 2)}<i>${m.implausible || m.text ? "" : esc(m.unit || "")}</i></b>${m.implausible ? `<small>not measurable in this clip</small>` : ""}</div>`).join("")}</div>
    ${lever ? `<div class="lever"><b>Biggest lever:</b> ${esc(lever.t)}</div>` : ""}`;
  $("repHead").innerHTML = hero + `<h2 style="margin-top:16px">Details</h2><div class="note">${new Date(OUT.date).toLocaleString("en-AU")} · ${OUT.n} frames at ${fmt(OUT.fps, 0)} fps · smoothing ${fmt(OUT.cutoff, 1)} Hz · ${o.view} view, ${o.camera === "pan" ? "panning" : "fixed"} camera · height ${o.height} cm, mass ${o.mass} kg</div>
    <div class="chips"><span class="tag ok">${cnt.ok} on target</span><span class="tag warn">${cnt.warn} watch</span><span class="tag bad">${cnt.bad} work-on</span><span class="tag">${OUT.near === "L" ? "Left" : "Right"} side nearest camera</span></div>`;
  $("repWarn").innerHTML = OUT.warnings.map(w => `<div class="warnbox">⚠ ${esc(w)}</div>`).join("");
  const small = matchMedia("(max-width:520px)").matches;
  $("mTbl").tBodies[0].innerHTML = OUT.metrics.filter(m => (!m.minor || o.mode === "any") && (isFinite(m.value) || m.text)).map(m => {
    const lbl = `${esc(m.label)}${m.extra ? `<br><span class="note">${esc(m.extra)}</span>` : ""}${m.ref && m.ref.note ? `<br><span class="note">${esc(m.ref.note)}</span>` : ""}`;
    const val = `<b>${m.text ? esc(m.text) : fmt(m.value, m.dp ?? 2)}</b> ${m.text ? "" : esc(m.unit || "")}`, tag = m.status && m.status !== "info" ? `<span class="tag ${m.status}">${{ ok: "OK", warn: "Watch", bad: "Work on", implaus: "Check" }[m.status]}${m.lowConf ? " ≈" : ""}</span>` : "";
    if (small) return `<tr><td class="ml">${lbl}</td><td class="mv n">${val}</td><td class="mx"><span>${isFinite(m.L) ? "L " + fmt(m.L, m.dp ?? 2) : ""}</span><span>${isFinite(m.R) ? "R " + fmt(m.R, m.dp ?? 2) : ""}</span><span>${isFinite(m.sym) ? "diff " + fmt(m.sym, 0) + "%" : ""}</span><span>${m.ref ? "ref " + refTxt(m.ref) : ""}</span>${scaleBar(m, true)}</td><td class="ms">${tag}</td></tr>`;
    return `<tr><td>${lbl}</td><td class="n">${val}</td><td class="n">${fmt(m.L, m.dp ?? 2)}</td><td class="n">${fmt(m.R, m.dp ?? 2)}</td><td class="n">${isFinite(m.sym) ? fmt(m.sym, 0) + "%" : ""}</td><td class="note refc">${refTxt(m.ref)}${scaleBar(m)}</td><td>${tag}</td></tr>`; }).join("");
  $("cues").innerHTML = (OUT.cues.length ? OUT.cues : [{ s: "info", t: "No automatic cues for this movement — use the curves and joint table." }]).map(c => `<div class="cue ${c.s}">${esc(c.t)}${c.d && c.d.length ? `<ul>${c.d.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</div>`).join("")
    + (OUT.joints ? `<h2 style="margin-top:14px">Joint ranges</h2><div class="scroll"><table><tr><th>Joint</th><th class="n">L min–max</th><th class="n">R min–max</th><th class="n">Peak speed L/R (°/s)</th></tr>${["hip", "knee", "ankle", "shoulder", "elbow"].map(j => { const l = OUT.joints.find(r => r.joint === j && r.side === "L"), r = OUT.joints.find(r => r.joint === j && r.side === "R"); const rg = q => q && isFinite(q.min) && q.min >= -180 && q.max <= 180 && q.max - q.min <= 200 ? `${fmt(q.min, 0)}–${fmt(q.max, 0)}°` : `<span class="tag implaus">Check</span>`, sp = q => q && isFinite(q.wmax) && q.wmax <= 3000 ? fmt(q.wmax, 0) : "Check"; return `<tr><td>${j}</td><td class="n">${rg(l)}</td><td class="n">${rg(r)}</td><td class="n">${sp(l)} / ${sp(r)}</td></tr>`; }).join("")}</table></div>` : "");
  renderPlan(); kfShow();
  // step / rep table
  const sc = $("stepCard"), t = $("stepTbl");
  if (OUT.steps && OUT.steps.length) { sc.hidden = false; const cols = [["side", "Side", 0], ["tc", "Contact s", 3], ["tf", "Flight s", 3], ["sl", "Step m", 2], ["sf", "Freq Hz", 2], ["v", "Speed m/s", 2], ["tdd", "TD dist m", 2], ["shinTD", "Shin TD °", 0], ["kneeYield", "Knee yield °", 0], ["trunkTO", "Trunk TO °", 0], ["sepTO", "Sep TO °", 0], ["fmaxBW", "Fpeak ×BW", 2]];
    t.innerHTML = `<tr><th>#</th>${cols.map(c => `<th class="n">${c[1]}</th>`).join("")}</tr>` + OUT.steps.map((s, k) => `<tr><td><button data-go="${s.td}">${k + 1}</button></td>${cols.map(c => `<td class="n">${c[0] === "side" ? s.side : fmt(s[c[0]], c[2])}</td>`).join("")}</tr>`).join(""); }
  else if (OUT.reps && OUT.reps.length) { sc.hidden = false; t.innerHTML = `<tr><th>Rep</th><th class="n">Mean vel m/s</th><th class="n">Peak vel</th><th class="n">ROM cm</th><th class="n">Up s</th><th class="n">Down s</th><th class="n">Hip below knee cm</th><th>Zone</th><th class="n">≈ %1RM</th></tr>` + OUT.reps.map((r, k) => `<tr><td><button data-go="${r.bottom}">${k + 1}</button></td><td class="n">${fmt(r.mcv)}</td><td class="n">${fmt(r.pcv)}</td><td class="n">${fmt(r.rom * 100, 0)}</td><td class="n">${fmt(r.tcon)}</td><td class="n">${fmt(r.tecc)}</td><td class="n">${fmt(r.depth * 100, 0)}</td><td class="note">${esc(r.zone)}</td><td class="n">${fmt(r.pct, 0)}</td></tr>`).join(""); }
  else sc.hidden = true;
  // chart choices
  const ch = [["knee", "Knee angle L/R"], ["hip", "Hip angle L/R"], ["thigh", "Thigh angle L/R (swing / retraction)"], ["ankle", "Ankle L/R"], ["trunk", "Trunk lean"], ["com", "Centre of mass height"], ["comv", "Centre of mass speed"], ["elbow", "Elbow L/R"]];
  if (OUT.series.seq) ch.unshift(["seq", "Kinematic sequence (angular velocity)"]);
  $("chartSel").innerHTML = ch.map(c => `<option value="${c[0]}">${c[1]}</option>`).join(""); drawChart();
}
$("stepTbl").addEventListener("click", e => { const g = e.target.dataset.go; if (g != null) { show("viewer"); goFrame(+g); } });
$("chartSel").addEventListener("change", drawChart);
function lineChart(cv, series, opts = {}) {
  const d = devicePixelRatio || 1, r = cv.getBoundingClientRect(); cv.width = r.width * d; cv.height = r.height * d; const x = cv.getContext("2d"); x.clearRect(0, 0, cv.width, cv.height);
  const pad = { l: 46 * d, r: 12 * d, t: 14 * d, b: 24 * d }, W = cv.width - pad.l - pad.r, H = cv.height - pad.t - pad.b;
  const all = series.flatMap(s => s.y.filter(isFinite)); if (!all.length) return; let lo = Math.min(...all), hi = Math.max(...all); if (hi - lo < 1e-6) { hi += 1; lo -= 1; } const m = (hi - lo) * .08; lo -= m; hi += m;
  const n = Math.max(...series.map(s => s.y.length)), X = i => pad.l + (opts.x ? (opts.x[i] - opts.x[0]) / (opts.x[opts.x.length - 1] - opts.x[0] || 1) : i / Math.max(1, n - 1)) * W, Y = v => pad.t + (1 - (v - lo) / (hi - lo)) * H;
  for (const [a, b, col] of opts.bands || []) { x.fillStyle = col; x.fillRect(X(a), pad.t, Math.max(1, X(b) - X(a)), H); }
  x.strokeStyle = "#1c2a44"; x.fillStyle = "#8aa0bf"; x.font = `${11 * d}px system-ui`; x.lineWidth = 1;
  for (let k = 0; k <= 4; k++) { const v = lo + (hi - lo) * k / 4, y = Y(v); x.beginPath(); x.moveTo(pad.l, y); x.lineTo(pad.l + W, y); x.stroke(); x.fillText(v.toFixed(Math.abs(hi - lo) < 5 ? 2 : 0), 4 * d, y + 4 * d); }
  if (opts.xlab) x.fillText(opts.xlab, pad.l, cv.height - 6 * d);
  if (opts.mark != null) { x.strokeStyle = "#e6f1ff55"; x.beginPath(); x.moveTo(X(opts.mark), pad.t); x.lineTo(X(opts.mark), pad.t + H); x.stroke(); }
  let lx = pad.l + 8 * d;
  series.forEach(s => { x.strokeStyle = s.c; x.fillStyle = s.c; x.lineWidth = 2 * d;
    if (s.dots) s.y.forEach((v, i) => { if (isFinite(v)) { x.beginPath(); x.arc(X(i), Y(v), 5 * d, 0, 7); x.fill(); } });
    else { x.beginPath(); let st = false; s.y.forEach((v, i) => { if (!isFinite(v)) { st = false; return; } st ? x.lineTo(X(i), Y(v)) : x.moveTo(X(i), Y(v)); st = true; }); x.stroke(); }
    x.fillText(s.name, lx, pad.t + 12 * d); lx += x.measureText(s.name).width + 16 * d; });
}
function drawChart() {
  if (!OUT || $("tab-report").hidden) return; const k = $("chartSel").value, A = OUT.angles, cv = $("chart");
  const bands = (OUT.events || []).filter(e => e.side === "L" || e.side === "R").map(e => [e.td, e.to, e.side === "L" ? "rgba(63,220,255,.10)" : "rgba(255,122,92,.10)"]);
  const L = "#3fdcff", R = "#ff7a5c", xlab = `frames (${fmt(OUT.fps, 0)} fps) · shaded = ground contact`;
  let s;
  if (k === "seq") { const cols = ["#8aa0bf", "#e6f1ff", "#3fdcff", "#ffc46b", "#ff7a5c"]; s = OUT.series.seq.map((q, i) => ({ name: q.name, y: q.y, c: cols[i % cols.length] })); }
  else if (k === "trunk") s = [{ name: "Trunk °", y: A.trunk, c: "#ffc46b" }];
  else if (k === "com") s = [{ name: "CoM height m", y: OUT.com.u, c: "#4be39a" }];
  else if (k === "comv") s = [{ name: "Forward m/s", y: OUT.com.vf, c: "#4be39a" }, { name: "Vertical m/s", y: OUT.com.vu, c: "#ffc46b" }];
  else s = [{ name: "Left", y: A.L[k], c: L }, { name: "Right", y: A.R[k], c: R }];
  lineChart(cv, s, { bands, xlab, mark: cur });
  $("chartNote").textContent = { knee: "Knee flexion (0 = straight). Watch the bend right after touchdown — less yield = stiffer, faster contact.", thigh: "Thigh vs vertical (+ = forward). The fall just before touchdown is the retraction ('pawback').", com: "Centre-of-mass height — the step-to-step bounce.", seq: "Each segment should peak a little later and faster than the one inside it (proximal → distal)." }[k] || "";
}


/* ---------- training plan ---------- */
function renderPlan() { const card = $("planCard"), P = OUT.plan || [];
  if (!P.length) { card.hidden = false; $("plan").innerHTML = `<p class="note">No weaknesses against the current bands for this movement. Keep the current programme and re-test in the recovery/test week.</p>`; return; }
  card.hidden = false; const low = OUT.quality && OUT.quality.lowConf;
  $("plan").innerHTML = (low ? `<div class="warnbox">⚠ Based on a low-confidence clip — use as a starting point and confirm with a re-film.</div>` : "") + P.map((p, k) => `<div class="pl">
    <div class="plh"><span class="pn">${k + 1}</span><div><b>${esc(p.weakness)}</b><div class="note">Now ${fmt(p.now, p.dp ?? 2)}${esc(p.unit || "")}${p.ref ? ` · target ${refTxt(p.ref)}` : ""} · <span class="tag ${p.priority === 1 ? "bad" : "warn"}">${p.priority === 1 ? "Priority" : "Next"}</span></div></div></div>
    ${scaleBar({ value: p.now, ref: p.ref, dp: p.dp, status: p.priority === 1 ? "bad" : "warn", label: p.weakness }, true)}<p class="note" style="margin:6px 0 8px">${esc(p.why)}</p>
    <div class="chips"><span class="tag">Impact: ${esc(p.impact || "Medium")}</span>${p.muscles ? `<span class="tag">💪 ${esc(p.muscles)}</span>` : ""}</div>
    <div class="scroll"><table class="pt"><tr><th>Session</th><th>Dose</th><th>Cue</th></tr>${p.sessions.map(s => `<tr><td><b>${esc(s.name)}</b></td><td>${esc(s.dose)}</td><td class="note">${esc(s.cue)}</td></tr>`).join("")}</table></div>
    <div class="note" style="margin-top:6px">📅 ${esc(p.freq)} · 🎯 Re-test: ${esc(p.retest)}</div></div>`).join("") +
    `<div class="guide"><b>Fitting it in:</b> keep at least 48 h between high-intensity sprint sessions; use drills as warm-up/primers on sprint days; sled loads follow your time-based rule (heavy = speed-strength, light = speed); re-film in the recovery/test week of the block (3 + 1) and compare.</div>`; }

/* ---------- key positions: annotated stills ---------- */
let KF = [], kfToken = 0;
const KCOL = { bad: "#ff6f5c", warn: "#ffc46b", ok: "#4be39a", info: "#3fdcff", implaus: "#9aa6b8" };
function kfSpecs() {
  const o = OUT.opt, mode = o.mode, M = k => OUT.metrics.find(m => m.key === k), S = BIO.SIDES, specs = [];
  const ang = (k, a, b, c, label) => { const m = M(k); return m && isFinite(m.value) ? { t: "ang", a, b, c, m, label } : null; };
  const seg = (k, a, b, ref, label) => { const m = M(k); return m && isFinite(m.value) ? { t: "seg", a, b, ref, m, label } : null; };
  const dist = (k, a, b, label) => { const m = M(k); return m && isFinite(m.value) ? { t: "dist", a, b, m, label } : null; };
  const add = (i, title, items, phase) => { if (i != null && i >= 0 && i < OUT.n) specs.push({ i, title, phase: phase || "", items: items.filter(Boolean) }); };
  const RA = (() => { const r = JSON.parse(JSON.stringify(BIO.REF || {})); for (const k in B.refs || {}) Object.assign(r[k] = r[k] || {}, B.refs[k]); return r; })();
  // still values: impossible numbers (lost/swapped landmarks) are shown as "Check", never graded
  const RNG = { trunk: [-30, 100], incKnee: [20, 181], bend: [-5, 165], sep: [-10, 170], yield: [-5, 60] };
  const sv = (value, unit, ref, dp, key) => { if (!isFinite(value)) return null; const r = RNG[key], bad = r ? (value < r[0] || value > r[1]) : key ? !BIO.plausible(key, value, unit) : false;
    return { value, unit, dp: dp ?? (unit === "m" ? 2 : 0), ref: bad ? null : ref, status: bad ? "implaus" : ref && !(OUT.quality && OUT.quality.unusable) ? BIO.grade(value, ref) : "info", implausible: bad }; };
  const I = (t, a, b, x, m, label) => !m ? null : t === "ang" ? { t, a, b, c: x, m, label } : t === "seg" ? { t, a, b, ref: x, m, label } : { t, a, b, m, label };
  const AN = OUT.angles, incK = (s, i) => 180 - AN[s].knee[i], side = s => s === "L" ? "left" : "right";
  const UNV = !!(OUT.quality && (OUT.quality.unusable || OUT.quality.lowConf));
  // one step: touchdown, (mid-stance), toe-off, (flight = biggest thigh split before the next touchdown)
  const stepFrames = (st, k, RF, phase, full) => { const T = S[st.side], nx = (OUT.steps || [])[k + 1];
    add(st.td, `Step ${k + 1} · touchdown (${side(st.side)} foot)`, [I("seg", T.kn, T.an, "v", sv(st.shinTD, "°", RF.shinTD, 0, "shinTD"), "Shin"), I("ang", T.hip, T.kn, T.an, sv(st.kneeTD, "°", RF.kneeTD, 0, "kneeTD"), "Knee bend"),
      I("seg", "hipM", "shM", "v", sv(st.trunkTD, "°", RF.trunkTD, 0, "trunk"), "Trunk lean"), I("dist", T.toe, "com", null, sv(st.tdd, "m", RF.tdd, 2, "tdd"), "Foot vs CoM")], phase);
    if (full) add(Math.round((st.td + st.to) / 2), `Step ${k + 1} · mid-stance`, [I("ang", T.hip, T.kn, T.an, sv(st.kneeYield, "°", RF.kneeYield, 0, "yield"), "Knee yield"), I("seg", "hipM", "shM", "v", sv(AN.trunk[Math.round((st.td + st.to) / 2)], "°", null, 0, "trunk"), "Trunk lean")], phase);
    add(st.to, `Step ${k + 1} · toe-off`, [I("seg", "hipM", "shM", "v", sv(st.trunkTO, "°", RF.trunkTO, 0, "trunk"), "Trunk lean"), I("ang", "knL", "hipM", "knR", sv(st.sepTO, "°", RF.sepTO, 0, "sep"), "Thigh split"), I("ang", T.hip, T.kn, T.an, sv(AN[st.side].knee[st.to], "°", null, 0, "bend"), "Push-knee bend")], phase);
    if (full && nx && nx.td > st.to + 1) { let fi = st.to + 1, best = -1; for (let i = st.to + 1; i < nx.td; i++) { const v = Math.abs(AN.sep[i]); if (v > best) { best = v; fi = i; } }
      const o2 = st.side === "L" ? "R" : "L", O = S[o2];
      add(fi, `Step ${k + 1} · flight (knee lift)`, [I("ang", "knL", "hipM", "knR", sv(best, "°", null, 0, "sep"), "Thigh split"), I("ang", O.hip, O.kn, O.an, sv(AN[o2].knee[fi], "°", null, 0, "bend"), "Swing-knee bend")], phase); } };
  const stepsSeq = (RF, firstN, firstFull, phase1) => { const ST = OUT.steps || [];
    ST.slice(0, firstN).forEach((st, k) => stepFrames(st, k, RF, phase1, firstFull));
    const rest = ST.slice(firstN), last = rest.filter(x => isFinite(x.tf)).slice(-1)[0] || rest.slice(-1)[0];
    if (last) { const k = ST.indexOf(last); stepFrames(last, k, mode === "sprint_block" ? {} : RF, `Later running — step ${k + 1} of ${ST.length}`, true); } };
  if (mode === "sprint_block" && OUT.block) { const b = OUT.block, F = S[b.front], R = S[b.rear], ph = "Block phase";
    if (b.marks >= 0) add(b.marks, "Starting block position ('On your marks')", [I("ang", R.hip, R.kn, R.an, sv(incK(b.rear, b.marks), "°", null, 0, "incKnee"), "Rear knee"), I("ang", F.hip, F.kn, F.an, sv(incK(b.front, b.marks), "°", null, 0, "incKnee"), "Front knee"), I("seg", "hipM", "shM", "h", sv(AN.trunk[b.marks] - 90, "°", null, 0, "trunkSet"), "Trunk vs ground")], ph);
    if (b.set < 0 && b.first >= 0) add(b.first, b.late ? "First frame with the athlete detected (already moving)" : "First frame with the athlete detected", [I("ang", R.hip, R.kn, R.an, sv(incK(b.rear, b.first), "°", null, 0, "incKnee"), "Rear knee"), I("ang", F.hip, F.kn, F.an, sv(incK(b.front, b.first), "°", null, 0, "incKnee"), "Front knee"), I("seg", "hipM", "shM", "h", sv(AN.trunk[b.first] - 90, "°", null, 0, "trunkSet"), "Trunk vs ground")], ph);
    if (b.set >= 0) add(b.set, "'Set' position", [ang("rearKneeSet", R.hip, R.kn, R.an, "Rear knee"), ang("frontKneeSet", F.hip, F.kn, F.an, "Front knee"), ang("frontHipSet", "shM", F.hip, F.kn, "Front hip"), seg("trunkSet", "hipM", "shM", "h", "Trunk vs ground")], ph);
    if (b.rearOff >= 0) add(b.rearOff, "Rear foot leaves the block", [I("ang", F.hip, F.kn, F.an, sv(incK(b.front, b.rearOff), "°", null, 0, "incKnee"), "Front knee"), I("seg", "hipM", "shM", "h", sv(90 - AN.trunk[b.rearOff], "°", null, 0, "trunk"), "Trunk vs ground"), I("ang", "knL", "hipM", "knR", sv(Math.abs(AN.sep[b.rearOff]), "°", null, 0, "sep"), "Thigh split")], ph);
    add(b.frontOff, "Block exit (front foot off)", [seg("pushAng", F.toe, "com", "h", "Push-off"), seg("trunkExit", "hipM", "shM", "h", "Trunk vs ground"), ang("frontKneeExit", F.hip, F.kn, F.an, "Front knee")], ph);
    stepsSeq(RA.sprint_accel || {}, 3, true, UNV ? "First 3 steps — unverified (poor clip)" : "First 3 steps — acceleration"); }
  else if (/sprint_block|sprint_accel|sprint_maxv|distance/.test(mode) && OUT.steps && OUT.steps.length) stepsSeq(RA[mode === "sprint_block" ? "sprint_accel" : mode] || {}, mode === "sprint_block" ? 4 : 2, mode !== "sprint_block", /sprint_accel|sprint_block/.test(mode) ? "Acceleration steps" : mode === "sprint_maxv" ? "Max-velocity steps" : "Running steps");
  else if (mode === "jump" && OUT.jump) { const N = S[OUT.near];
    add(OUT.jump.bottom, "Bottom of countermovement", [ang("kneeBot", N.hip, N.kn, N.an, "Knee"), ang("hipBot", N.sh, N.hip, N.kn, "Hip"), seg("trunkBot", "hipM", "shM", "v", "Trunk"), o.view !== "side" ? ang("kvr", "knL", "hipM", "knR", "Knees") : null]);
    add(OUT.jump.flight[0], "Take-off", []); add(Math.min(OUT.n - 1, OUT.jump.flight[1] + 1), "Landing", [ang("kneeLand", N.hip, N.kn, N.an, "Knee")]); }
  else if (mode === "dropjump" && OUT.jump) { const N = S[OUT.near]; add(OUT.jump.contact[0], "Ground contact", [ang("kneeMax", N.hip, N.kn, N.an, "Knee")]); add(OUT.jump.flight[0], "Take-off", []); }
  else if (mode === "lift" && OUT.reps && OUT.reps.length) { const r = OUT.reps[0], N = S[OUT.near];
    add(r.bottom, "Bottom of rep 1", [seg("trunk", "hipM", "shM", "v", "Trunk"), seg("shin", N.kn, N.an, "v", "Shin")]); add(r.top, "Top of rep 1", []); }
  else if (mode === "cod" && OUT.cod) { const { pfc, ffc } = OUT.cod;
    if (pfc) { const T = S[pfc.side]; add(pfc.td, "Penultimate step", [seg("pfctrunk", "hipM", "shM", "v", "Trunk")]); }
    const T = S[ffc.side]; add(ffc.td, "Plant step", [seg("ffctrunk", "hipM", "shM", "v", "Trunk"), o.view !== "side" ? ang("kvrPlant", "knL", "hipM", "knR", "Knees") : null]); }
  else if (mode === "hurdle" && OUT.hurdle) { const { tk, ld, apex } = OUT.hurdle; add(tk.to, "Take-off", [seg("hTrunk", "hipM", "shM", "v", "Trunk")]); add(apex, "Over the hurdle", []); add(ld.td, "Landing", []); }
  else if (mode === "takeoff" && OUT.takeoff) { const tk = OUT.takeoff.tk, T = S[tk.side]; add(tk.td, "Plant", [ang("toKneeTD", T.hip, T.kn, T.an, "Knee"), seg("toTrunkTD", "hipM", "shM", "v", "Trunk")]); add(tk.to, "Take-off", []); }
  else if (mode === "racewalk" && OUT.steps && OUT.steps.length) { const st = OUT.steps[0], T = S[st.side]; add(st.td, "First contact", [ang("rwKneeTD", T.hip, T.kn, T.an, "Knee")]); }
  else if (mode === "throw" && OUT.release != null) { add(OUT.release, "Release", []); }
  else { const ev = (OUT.events || []).slice(-1)[0]; add(ev ? ev.td : Math.round(OUT.n / 2), "Key moment", []); }
  // Frame-by-frame sequence: real frames at even time steps across the whole analysed clip
  if (/sprint|distance|hurdle|takeoff|racewalk|cod/.test(mode)) { const seen = [...Array(OUT.n).keys()].filter(i => isFinite(AN.L.knee[i]) && isFinite(AN.R.knee[i]) && isFinite(AN.trunk[i]));
    if (seen.length) { const N = Math.min(16, seen.length), b = OUT.block || {}, fr = b.front || "L", rr = fr === "L" ? "R" : "L", F = S[fr], Rr = S[rr], taken = new Set(specs.map(x => x.i));
      const ph = `Frame-by-frame sequence — ${N} real frames, ${fmt((seen[seen.length - 1] - seen[0]) / OUT.fps / Math.max(1, N - 1), 2)} s apart`;
      for (let k = 0; k < N; k++) { const i = seen[Math.round(k * (seen.length - 1) / Math.max(1, N - 1))]; if (taken.has(i)) continue; taken.add(i);
        add(i, `${fmt(i / OUT.fps, 2)} s`, [I("ang", F.hip, F.kn, F.an, sv(AN[fr].knee[i], "°", null, 0, "bend"), `${mode === "sprint_block" ? "Front" : fr === "L" ? "Left" : "Right"} knee bend`),
          I("ang", Rr.hip, Rr.kn, Rr.an, sv(AN[rr].knee[i], "°", null, 0, "bend"), `${mode === "sprint_block" ? "Rear" : rr === "L" ? "Left" : "Right"} knee bend`),
          I("seg", "hipM", "shM", "v", sv(AN.trunk[i], "°", null, 0, "trunk"), "Trunk lean"), I("ang", "knL", "hipM", "knR", sv(Math.abs(AN.sep[i]), "°", null, 0, "sep"), "Thigh split")], ph); } } }
  return specs.slice(0, 44);
}
function ptOf(id, i) { const X = OUT.X, Y = OUT.Y, mid = (a, b) => [(X[a][i] + X[b][i]) / 2, (Y[a][i] + Y[b][i]) / 2];
  if (id === "hipM") return mid(23, 24); if (id === "shM") return mid(11, 12); if (id === "com") return [OUT.com.x[i], OUT.com.y[i]];
  if (id === "knL") return [X[25][i], Y[25][i]]; if (id === "knR") return [X[26][i], Y[26][i]]; return [X[id][i], Y[id][i]]; }
/* Draws marked-up still: real image (video frame or photo) cropped around the athlete, skeleton, angle arcs, reference lines, labelled targets. */
function renderStill(src, W, H, raw, items, title) {
  const Wd = 720;
    // crop around the athlete (all landmarks + CoM), 4:3, with room for labels
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const j of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]) { const q = raw(j), px = q[0], py = q[1]; if (isFinite(px) && isFinite(py)) { x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); } }
    if (!isFinite(x0)) { x0 = 0; y0 = 0; x1 = W; y1 = H; }
    let bw = (x1 - x0) * 1.9 + 40, bh = (y1 - y0) * 1.5 + 40; if (bw / bh < 4 / 3) bw = bh * 4 / 3; else bh = bw * 3 / 4;
    bw = Math.min(bw, W); bh = Math.min(bh, H); const cxm = (x0 + x1) / 2, cym = (y0 + y1) / 2;
    const ox = Math.max(0, Math.min(W - bw, cxm - bw / 2)), oy = Math.max(0, Math.min(H - bh, cym - bh / 2)), sc = Wd / bw, Hd = Math.round(bh * sc);
    const cv = document.createElement("canvas"); cv.width = Wd; cv.height = Hd; const x = cv.getContext("2d");
    if (src) x.drawImage(src, ox, oy, bw, bh, 0, 0, Wd, Hd); else { x.fillStyle = "#0a1222"; x.fillRect(0, 0, Wd, Hd); }
    x.fillStyle = "rgba(5,9,19,.22)"; x.fillRect(0, 0, Wd, Hd);
    const P = id => { const p = raw(id); return [(p[0] - ox) * sc, (p[1] - oy) * sc]; };
    // skeleton
    x.lineCap = "round"; x.lineWidth = 3;
    for (const [a, b] of BONES) { const [x1, y1] = P(a), [x2, y2] = P(b); if (![x1, y1, x2, y2].every(isFinite)) continue;
      const L = a % 2 === 1 && b % 2 === 1 && a > 10, R = a % 2 === 0 && b % 2 === 0 && a > 10; x.strokeStyle = L ? "rgba(63,220,255,.85)" : R ? "rgba(255,122,92,.85)" : "rgba(234,243,255,.75)";
      x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke(); }
    const [cx, cy] = P("com"); if (isFinite(cx)) { x.fillStyle = "#ffc46b"; x.beginPath(); x.arc(cx, cy, 6, 0, 7); x.fill(); }
    // annotations
    const labels = [];
    for (const it of items) { const st = it.m.implausible ? "implaus" : it.m.status || "info", col = KCOL[st] || KCOL.info; x.strokeStyle = col; x.fillStyle = col; x.lineWidth = 4;
      if (it.t === "ang") { const [ax, ay] = P(it.a), [bx, by] = P(it.b), [qx, qy] = P(it.c); if (![ax, ay, bx, by, qx, qy].every(isFinite)) continue;
        x.beginPath(); x.moveTo(ax, ay); x.lineTo(bx, by); x.lineTo(qx, qy); x.stroke();
        const a1 = Math.atan2(ay - by, ax - bx), a2 = Math.atan2(qy - by, qx - bx); let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
        x.globalAlpha = .28; x.beginPath(); x.moveTo(bx, by); x.arc(bx, by, 30, a1, a1 + d, d < 0); x.closePath(); x.fill(); x.globalAlpha = 1;
        x.beginPath(); x.arc(bx, by, 30, a1, a1 + d, d < 0); x.stroke(); labels.push([bx, by, it, col]); }
      else if (it.t === "seg") { const [ax, ay] = P(it.a), [bx, by] = P(it.b); if (![ax, ay, bx, by].every(isFinite)) continue;
        x.beginPath(); x.moveTo(ax, ay); x.lineTo(bx, by); x.stroke();
        x.save(); x.setLineDash([6, 6]); x.lineWidth = 2; x.globalAlpha = .8; x.beginPath(); x.moveTo(ax, ay);
        const len = Math.hypot(bx - ax, by - ay); if (it.ref === "v") x.lineTo(ax, ay - len); else x.lineTo(ax + Math.sign(bx - ax || 1) * len, ay); x.stroke(); x.restore();
        labels.push([(ax + bx) / 2, (ay + by) / 2, it, col]); }
      else if (it.t === "dist") { const [ax, ay] = P(it.a), [bx, by] = P(it.b); if (![ax, ay, bx, by].every(isFinite)) continue;
        x.save(); x.setLineDash([4, 4]); x.lineWidth = 2; x.beginPath(); x.moveTo(bx, by); x.lineTo(bx, ay); x.stroke(); x.restore();
        x.lineWidth = 4; x.beginPath(); x.moveTo(ax, ay); x.lineTo(bx, ay); x.stroke(); labels.push([(ax + bx) / 2, ay - 14, it, col]); } }
    // label boxes (avoid overlaps by stacking)
    x.font = "bold 15px system-ui,sans-serif"; const placed = [];
    for (const [lx, ly, it, col] of labels) { const m = it.m, v = `${it.label} ${fmt(m.value, m.unit === "m" ? 2 : m.dp ?? 0)}${m.unit === "°" ? "°" : " " + (m.unit || "")}`,
        t2 = m.implausible ? "check: not measurable" : m.ref ? `target ${m.ref.lo}–${m.ref.hi}${m.ref.unit === "°" ? "°" : ""}` : "";
      const w = Math.max(x.measureText(v).width, t2 ? x.measureText(t2).width * .85 : 0) + 18, h = t2 ? 42 : 26;
      let bx = Math.min(Wd - w - 6, Math.max(6, lx + 16)), by = Math.min(Hd - h - 6, Math.max(6, ly - h / 2));
      for (let k = 0; k < 12 && placed.some(p => !(bx + w < p[0] || bx > p[0] + p[2] || by + h < p[1] || by > p[1] + p[3])); k++) by = Math.min(Hd - h - 6, by + h + 4) === by ? Math.max(6, by - h - 4) : by + h + 4;
      placed.push([bx, by, w, h]);
      x.fillStyle = "rgba(5,9,19,.86)"; x.strokeStyle = col; x.lineWidth = 2; x.beginPath(); x.roundRect ? x.roundRect(bx, by, w, h, 8) : x.rect(bx, by, w, h); x.fill(); x.stroke();
      x.fillStyle = col; x.font = "bold 15px system-ui,sans-serif"; x.fillText(v, bx + 9, by + 18);
      if (t2) { x.fillStyle = "#c9d6ea"; x.font = "12.5px system-ui,sans-serif"; x.fillText(t2, bx + 9, by + 35); } }
    // title bar
    x.fillStyle = "rgba(5,9,19,.8)"; x.fillRect(0, 0, Wd, 30); x.fillStyle = "#ffd98a"; x.font = "bold 14px system-ui,sans-serif";
    x.fillText(title.toUpperCase(), 10, 20);
  return cv.toDataURL("image/jpeg", .88);
}
async function keyframes() {
  const tok = ++kfToken; KF = []; if (!OUT) return; const specs = kfSpecs(), haveVid = !!(vid.src && MAP && vid.readyState >= 1 && RAW && vid.videoWidth === RAW.W);
  const Wd = 720, keep = cur;
  for (const sp of specs) {
    if (tok !== kfToken) return;
    if (haveVid) await seek(vid, MAP[sp.i]);
    const url = renderStill(haveVid ? vid : null, RAW.W, RAW.H, id => ptOf(id, sp.i), sp.items, `${sp.title} · frame ${sp.i + 1} · ${(sp.i / OUT.fps * 1000).toFixed(0)} ms`);
    KF.push({ title: sp.title, phase: sp.phase, i: sp.i, url, items: sp.items.map(it => ({ label: it.label, m: it.m })) });
  }
  if (tok !== kfToken) return; kfShow(); if (haveVid) goFrame(keep);
}
function startTimeline() { if (!OUT || !OUT.block || OUT.block.onset < 0) return OUT && OUT.block ? `<p class="note">Block timing couldn't be measured in this clip (athlete missing around the gun) — ${OUT.block.set >= 0 ? "'set'" + (OUT.block.marks >= 0 ? " and 'On your marks' are" : " is") + " shown below" : "the first frame with the athlete detected is shown below"}. Block times and steps need the drive out of the blocks in the clip.</p>` : ""; const b = OUT.block, fs = OUT.fps, ms = i => Math.round((i - b.onset) / fs * 1000), ST = OUT.steps || [];
  const ev = []; if (b.marks >= 0) ev.push(["On your marks", ms(b.marks), b.marks]); ev.push(["Set (last still frame)", ms(b.set), b.set], ["First movement", 0, b.onset]);
  if (b.rearOff >= 0) ev.push(["Rear foot off", ms(b.rearOff), b.rearOff]); ev.push(["Block exit", ms(b.frontOff), b.frontOff]);
  ST.forEach((st, k) => ev.push([`Step ${k + 1} ${st.side} · contact ${Math.round(st.tc * 1000)} ms${isFinite(st.tf) ? ` · flight ${Math.round(st.tf * 1000)} ms` : ""}`, ms(st.td), st.td]));
  return `<div class="tl">${ev.map(e => `<button class="tlb" data-go="${e[2]}"><b>${e[1] == null ? "—" : e[1] + " ms"}</b><span>${esc(e[0])}</span></button>`).join("")}</div>
    <p class="note">Start timeline — times from the first movement. Tap any event to open it in the Viewer.</p>`; }
function kfShow() { const card = $("kfCard"); if (!card) return; if (!KF.length) { card.hidden = true; return; } card.hidden = false;
  const tl = $("kfTime"); if (tl) { tl.innerHTML = startTimeline(); tl.querySelectorAll("[data-go]").forEach(x => x.onclick = () => { show("viewer"); goFrame(+x.dataset.go); }); }
  let ph = null;
  $("kf").innerHTML = KF.map(k => { const head = k.phase && k.phase !== ph ? `<h3 class="kfph">${esc(k.phase)}</h3>` : ""; ph = k.phase || ph;
    return head + `<figure class="kff"><img src="${k.url}" alt="${esc(k.title)} with joint angles marked"><figcaption><b>${esc(k.title)}</b> ${k.items.map(it => { const m = it.m, st = m.implausible ? "implaus" : m.status || "info";
    return `<span class="tag ${st}">${esc(it.label)} ${fmt(m.value, m.unit === "m" ? 2 : m.dp ?? 0)}${m.unit === "°" ? "°" : " " + esc(m.unit || "")}</span>`; }).join(" ")}${k.items.some(it => it.m && it.m.ref && isFinite(it.m.ref.lo)) ? `<div class="kfsc">${k.items.filter(it => it.m && it.m.ref && isFinite(it.m.ref.lo) && it.m.status !== "implaus").map(it => `<div class="kfs"><span>${esc(it.label)} <i class="note">${it.m.ref.guide ? "guide" : "target"} ${refTxt(it.m.ref)}</i></span>${scaleBar(Object.assign({ label: it.label }, it.m), true)}</div>`).join("")}</div>` : ""}</figcaption></figure>`; }).join("")
    + `<p class="note" style="grid-column:1/-1">Red = work on, amber = watch, green = on target, blue = measured (no target), grey "Check" = not measurable on this frame. Block-phase knee and hip angles: 180° = straight. Step frames: knee <b>bend</b>, 0° = straight. "Trunk vs ground" = angle to the horizontal; "Trunk lean" = forward lean from vertical. Dashed lines are the vertical/horizontal reference.</p>`; }


/* ---------- angles on any single frame (photo or pinned video frame) ---------- */
function frameItems(raw, mode, dirOverride) {
  const g = id => raw(id), hipM = g("hipM"), shM = g("shM"), nose = g(0), earM = [(g(7)[0] + g(8)[0]) / 2, (g(7)[1] + g(8)[1]) / 2];
  let dir = dirOverride || Math.sign((isFinite(earM[0]) ? nose[0] - earM[0] : 0) || (shM[0] - hipM[0]) || 1);
  const R2D = 180 / Math.PI, down = (a, b) => Math.atan2((b[0] - a[0]) * dir, b[1] - a[1]) * R2D;
  const lean = Math.atan2((shM[0] - hipM[0]) * dir, hipM[1] - shM[1]) * R2D;
  const S = BIO.SIDES, leg = s => { const hp = g(S[s].hip), kn = g(S[s].kn), an = g(S[s].an), th = down(hp, kn), sk = down(kn, an); return { s, th, sk, knee: 180 - (th - sk), shin: -sk }; };
  const L = leg("L"), Rr = leg("R"), F = L.th >= Rr.th ? L : Rr, Bk = F === L ? Rr : L;
  const refs = (BIO.REF && JSON.parse(JSON.stringify(BIO.REF))) || {}; for (const k in B.refs || {}) Object.assign(refs[k] = refs[k] || {}, B.refs[k]);
  const rm = /sprint_accel|sprint_block/.test(mode) ? "sprint_accel" : mode === "sprint_maxv" ? "sprint_maxv" : null, RF = rm ? (refs[rm] || {}) : {};
  const mk = (value, ref) => ({ value, unit: "°", dp: 0, ref, status: ref ? BIO.grade(value, ref) : "info" });
  const items = [
    { t: "seg", a: "hipM", b: "shM", ref: "v", label: "Trunk lean", m: mk(lean, rm === "sprint_accel" ? RF.trunkTO : rm === "sprint_maxv" ? RF.trunkTD : null) },
    { t: "ang", a: "knL", b: "hipM", c: "knR", label: "Thigh split", m: mk(Math.abs(L.th - Rr.th), rm === "sprint_accel" ? RF.sepTO : null) },
    { t: "ang", a: S[F.s].hip, b: S[F.s].kn, c: S[F.s].an, label: "Front knee", m: mk(F.knee, null) },
    { t: "ang", a: S[Bk.s].hip, b: S[Bk.s].kn, c: S[Bk.s].an, label: "Rear knee", m: mk(Bk.knee, null) },
    { t: "seg", a: S[F.s].kn, b: S[F.s].an, ref: "v", label: "Front shin", m: mk(F.shin, rm ? RF.shinTD : null) } ];
  return { items, dir, front: F.s };
}
const ptRaw = (lm, W, H) => id => { if (id === "hipM") return [(lm[23][0] + lm[24][0]) / 2 * W, (lm[23][1] + lm[24][1]) / 2 * H]; if (id === "shM") return [(lm[11][0] + lm[12][0]) / 2 * W, (lm[11][1] + lm[12][1]) / 2 * H];
  if (id === "knL") return [lm[25][0] * W, lm[25][1] * H]; if (id === "knR") return [lm[26][0] * W, lm[26][1] * H]; if (id === "com") return [NaN, NaN];
  const p = lm[id]; return p && (p[2] == null || p[2] > .2) ? [p[0] * W, p[1] * H] : [NaN, NaN]; };

/* ---------- photo / still analysis ---------- */
let imgLM = null, PH = null;
async function loadImageModel() { if (imgLM) return imgLM; const { FilesetResolver, PoseLandmarker } = await import(`${MP_URL}/vision_bundle.mjs`);
  const fileset = await FilesetResolver.forVisionTasks(`${MP_URL}/wasm`), key = $("model").value === "lite" ? "full" : $("model").value;
  const opts = d => ({ baseOptions: { modelAssetPath: modelUrl(key), delegate: d }, runningMode: "IMAGE", numPoses: 5, minPoseDetectionConfidence: .35 });
  try { imgLM = await PoseLandmarker.createFromOptions(fileset, opts("GPU")); } catch { imgLM = await PoseLandmarker.createFromOptions(fileset, opts("CPU")); } return imgLM; }
$("photoBtn").onclick = () => $("filePhoto").click();
$("filePhoto").addEventListener("change", async e => { const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  const img = new Image(); img.src = URL.createObjectURL(f); await img.decode();
  $("photoBox").hidden = false; $("photoNote").textContent = "Finding the athlete…"; $("photoOut").removeAttribute("src");
  try { const lm = await loadImageModel(), r = lm.detect(img), list = (r.landmarks || []).map(p => p.map(q => [q.x, q.y, q.visibility ?? 1]));
    photoFromLandmarks(img, list); }
  catch (err) { $("photoNote").textContent = /fetch|import/i.test(err?.message || "") ? "Couldn't load the pose model — connect to the internet once." : "Couldn't analyse the photo: " + (err?.message || err); } });
function photoFromLandmarks(img, list, sel, dir) {
  if (!list.length) { $("photoBox").hidden = false; $("photoNote").textContent = "No person found — use a clearer, side-on photo with the whole body in view."; return; }
  const W = img.naturalWidth, H = img.naturalHeight, ar = W / H, i = sel != null ? sel % list.length : BIO.largestPerson(list, ar);
  const mode = $("mode").value, raw = ptRaw(list[i], W, H), fi = frameItems(raw, mode, dir), name = curAth().name;
  const title = `${name} · photo check · ${MODE_NAME[mode] || ""}`, url = renderStill(img, W, H, raw, fi.items, title);
  PH = { img, list, sel: i, dir: fi.dir, url, items: fi.items, title };
  $("photoBox").hidden = false; $("photoOut").src = url;
  $("photoChips").innerHTML = fi.items.map(it => `<span class="tag ${it.m.status}">${esc(it.label)} ${fmt(it.m.value, 0)}°${it.m.ref ? ` <small>(${it.m.ref.lo}–${it.m.ref.hi})</small>` : ""}</span>`).join(" ");
  $("photoNote").textContent = `${list.length > 1 ? `${list.length} people found — showing person ${i + 1} (tap "Next person" if it's not the athlete). ` : ""}Running ${fi.dir > 0 ? "left → right" : "right → left"}. One frame only: the phase (touchdown, toe-off, flight) is judged by eye, and angles are only accurate when the camera is side-on at 90° — a camera looking along the lane distorts them. Use video analysis for timings and contacts.`;
}
$("photoNext").onclick = () => PH && photoFromLandmarks(PH.img, PH.list, PH.sel + 1, PH.dir);
$("photoDir").onclick = () => PH && photoFromLandmarks(PH.img, PH.list, PH.sel, -PH.dir);
$("photoSave").onclick = () => { if (!PH) return; fetch(PH.url).then(r => r.blob()).then(b => dl(b, `${curAth().name}-photo-check.jpg`)); };
$("photoAdd").onclick = () => { if (!PH) return; KF.push({ title: "Photo check", i: -1, url: PH.url, items: PH.items.map(it => ({ label: it.label, m: it.m })) }); kfShow(); toast("Added to the report (Report tab → Key positions)"); };
window.__photoFromLandmarks = photoFromLandmarks;

/* ---------- pin the current video frame into the report ---------- */
$("bPin").onclick = () => { if (!OUT) return toast("Analyse a video first");
  const raw = id => ptOf(id, cur), fi = frameItems(raw, OUT.opt.mode, OUT.dir);
  const haveVid = !!(vid.src && vid.videoWidth === RAW.W);
  const url = renderStill(haveVid ? vid : null, RAW.W, RAW.H, raw, fi.items, `${OUT.ath.name} · frame ${cur + 1} · ${(cur / OUT.fps * 1000).toFixed(0)} ms`);
  KF.push({ title: `Frame ${cur + 1}`, i: cur, url, items: fi.items.map(it => ({ label: it.label, m: it.m })) }); kfShow(); toast("Frame added to the report (Key positions)"); };

/* exports */
function dl(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name.replace(/[^\w.\-]+/g, "_"); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
function summaryText(o = OUT) { const lines = [`${o.ath.name} — ${MODE_NAME[o.opt.mode]} (${new Date(o.date).toLocaleDateString("en-AU")})`];
  for (const m of o.metrics.filter(m => isFinite(m.value) && !m.minor).slice(0, 14)) lines.push(`• ${m.label}: ${m.text || fmt(m.value, m.dp ?? 2)} ${m.text ? "" : m.unit || ""}${m.status === "warn" ? " (watch)" : m.status === "bad" ? " (work on)" : ""}`);
  for (const c of o.cues.filter(c => c.s !== "ok").slice(0, 4)) lines.push(`→ ${c.t}`); return lines.join("\n"); }
$("copyBtn").onclick = async () => { if (!OUT) return; try { await navigator.clipboard.writeText(summaryText()); toast("Summary copied"); } catch { toast("Copy blocked by the browser"); } };
$("csvBtn").onclick = () => { if (!OUT) return; const A = OUT.angles, hd = ["frame", "ms", "trunk", ...["L", "R"].flatMap(s => ["hip", "knee", "ankle", "thigh", "shin", "shoulder", "elbow"].map(k => s + "_" + k)), "com_f_m", "com_u_m", "com_vf", "com_vu", "stance"];
  const rows = [hd.join(",")]; for (let i = 0; i < OUT.n; i++) rows.push([i + 1, (i / OUT.fps * 1000).toFixed(1), A.trunk[i], ...["L", "R"].flatMap(s => ["hip", "knee", "ankle", "thigh", "shin", "shoulder", "elbow"].map(k => A[s][k][i])), OUT.com.f[i], OUT.com.u[i], OUT.com.vf[i], OUT.com.vu[i], stanceAt(i).join("+")].map(v => typeof v === "number" ? v.toFixed(3) : v).join(","));
  rows.push("", "metric,value,unit,L,R,status"); OUT.metrics.forEach(m => rows.push([`"${m.label}"`, m.text || fmt(m.value, 4), m.unit, fmt(m.L, 4), fmt(m.R, 4), m.status || ""].join(",")));
  dl(new Blob([rows.join("\n")], { type: "text/csv" }), `${OUT.ath.name}-${OUT.opt.mode}-${OUT.date.slice(0, 10)}.csv`); };
$("jsonBtn").onclick = () => { if (!OUT) return; dl(new Blob([JSON.stringify({ v: 1, ath: OUT.ath, date: OUT.date, opt: OUT.opt, raw: RAW, map: MAP, events: manual, keyframes: KF.map(k => ({ title: k.title, i: k.i, url: k.url })) })], { type: "application/json" }), `${OUT.ath.name}-${OUT.opt.mode}-${OUT.date.slice(0, 10)}-data.json`); };
$("loadJson").onclick = () => $("jsonIn").click();
$("jsonIn").addEventListener("change", async e => { const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try { const d = JSON.parse(await f.text()); RAW = d.raw; MAP = d.map; OPT = d.opt; run(d.events && d.events.some(x => !x.auto) ? d.events.filter(x => x.side === "L" || x.side === "R") : undefined); OUT.date = d.date; OUT.ath = d.ath;
    if (Array.isArray(d.keyframes) && d.keyframes.length) { kfToken++; KF = d.keyframes.map(k => ({ ...k, items: (kfSpecs().find(s => s.i === k.i) || { items: [] }).items.map(it => ({ label: it.label, m: it.m })) })); }
    renderReport(); toast(d.keyframes && d.keyframes.length ? "Loaded with the marked video stills" : "Loaded — this file has no video stills, so key positions show the skeleton only"); }
  catch { toast("That file isn't Biomech Lab data"); } });
$("saveBtn").onclick = () => { if (!OUT) return; const a = OUT.ath; if (a.id !== "me" && !$("consent").checked) return toast("Tick video consent for this athlete first");
  B.sessions.push({ id: Date.now().toString(36), athleteId: a.id, athleteName: a.name, date: OUT.date, mode: OUT.opt.mode, fps: OUT.fps, opt: { view: OUT.opt.view, camera: OUT.opt.camera, height: OUT.opt.height, mass: OUT.opt.mass },
    metrics: OUT.metrics.filter(m => isFinite(m.value)).map(m => ({ key: m.key, label: m.label, value: +(+m.value).toFixed(4), unit: m.unit, dp: m.dp, status: m.status, L: isFinite(m.L) ? +m.L.toFixed(4) : null, R: isFinite(m.R) ? +m.R.toFixed(4) : null, text: m.text })),
    cues: OUT.cues.map(c => ({ s: c.s, t: c.t })), warnings: OUT.warnings, lift: OUT.lift || null });
  if (OUT.lift && !OUT.lift.load) toast("Saved — add the load next time so it counts towards the 1RM profile");
  persist(); renderHistory(); toast("Saved to history"); };

/* ---------- reverse engineering ---------- */
const mval = k => { const m = OUT && OUT.metrics.find(x => x.key === k); return m ? m.value : NaN; };
function fillReverse() { if (!OUT) return; const m = OUT.opt.mode;
  if (/sprint/.test(m)) { [["rv_v", "v", 2], ["rv_sl", "sl", 2], ["rv_sf", "sf", 2], ["rv_tc", "tc", 3], ["rv_tf", "tf", 3]].forEach(([id, k, dp]) => { const v = mval(k); if (isFinite(v)) $(id).value = v.toFixed(dp); }); $("revMode").value = "sprint"; }
  if (m === "jump") { const h = mval("h"), tp = mval("tprop"); if (isFinite(h)) { $("rj_h").value = h.toFixed(1); $("rj_t").value = (h + 5).toFixed(0); } if (isFinite(tp)) $("rj_tp").value = tp.toFixed(3); $("revMode").value = "jump"; }
  if (m === "distance") { const sf = mval("sf"), sl = mval("sl"); if (isFinite(sf)) $("rp_cad").value = (sf * 60).toFixed(0); if (isFinite(sl)) $("rp_sl").value = sl.toFixed(2); $("revMode").value = "pace"; }
  revUI(); }
function revUI() { const m = $("revMode").value; $("revSprint").hidden = m !== "sprint"; $("revJump").hidden = m !== "jump"; $("revPace").hidden = m !== "pace"; $("revFV").hidden = m !== "fv"; calcRev(); }
$("revMode").addEventListener("change", revUI);
document.querySelectorAll("#tab-reverse input").forEach(i => i.addEventListener("input", e => { if (e.target.id === "rv_fly" && num(e.target.value) > 0) $("rv_target").value = (10 / num(e.target.value)).toFixed(2); if (e.target.id === "rv_fly30" && num(e.target.value) > 0) $("rv_target").value = (30 / num(e.target.value)).toFixed(2); calcRev(); }));
const pc = v => (v >= 0 ? "+" : "") + v.toFixed(1) + "%";
function calcRev() {
  const mass = num($("mass").value) || 70, height = num($("height").value) || 175, m = $("revMode").value;
  if (m === "sprint") {
    const cur = { v: num($("rv_v").value), sl: num($("rv_sl").value), sf: num($("rv_sf").value), tc: num($("rv_tc").value), tf: num($("rv_tf").value), mass, height }, tv = num($("rv_target").value);
    if (!(cur.v > 0 && cur.tc > 0 && tv > 0)) { $("rvOut").innerHTML = `<p class="note">Fill speed, step length, frequency, contact and flight (from a max-velocity analysis), then a target speed.</p>`; return; }
    if (!(cur.sl > 0)) cur.sl = cur.v / cur.sf; if (!(cur.sf > 0)) cur.sf = cur.v / cur.sl; cur.fAvg = (1 / cur.sf) / cur.tc;
    const now = BIO.springMass(mass, cur.v, cur.tc, cur.tf, .53 * height / 100), ops = BIO.reverseSprint(cur, { v: tv });
    const Lc = cur.v * cur.tc, gain = (tv / cur.v - 1) * 100;
    $("rvOut").innerHTML = `<div class="guide"><b>The physics chain.</b> Speed = step length × step frequency. The distance the body travels while the foot is on the ground (contact length, now <b>${Lc.toFixed(2)} m</b>) stays fairly constant for an athlete, so going ${pc(gain)} faster means contact must shrink to <b>${(Lc / tv * 1000).toFixed(0)} ms</b> (now ${(cur.tc * 1000).toFixed(0)}). Over each step the ground must still return body weight on average, so the shorter the contact relative to the step, the bigger the force.</div>
      <div class="scroll"><table style="margin-top:10px"><tr><th>Route to ${tv.toFixed(2)} m/s</th><th class="n">Step m</th><th class="n">Freq Hz</th><th class="n">Contact ms</th><th class="n">Flight ms</th><th class="n">Mean stance force ×BW</th><th class="n">Peak ×BW</th><th class="n">Leg stiffness kN/m</th></tr>
      <tr><td class="note">Now</td><td class="n">${fmt(cur.sl)}</td><td class="n">${fmt(cur.sf)}</td><td class="n">${(cur.tc * 1000).toFixed(0)}</td><td class="n">${(cur.tf * 1000).toFixed(0)}</td><td class="n">${fmt(cur.fAvg)}</td><td class="n">${fmt(now.fmaxBW)}</td><td class="n">${fmt(now.kleg, 1)}</td></tr>
      ${ops.map(o => `<tr><td>${esc(o.name)}${o.possible ? "" : ' <span class="tag bad">no flight left — not realistic</span>'}</td><td class="n">${fmt(o.sl)}<br><span class="note">${pc(o.dSL)}</span></td><td class="n">${fmt(o.sf)}<br><span class="note">${pc(o.dSF)}</span></td><td class="n">${(o.tc * 1000).toFixed(0)}<br><span class="note">${pc(o.dTc)}</span></td><td class="n">${(o.tf * 1000).toFixed(0)}</td><td class="n">${fmt(o.fAvg)}<br><span class="note">${pc(o.dF)}</span></td><td class="n">${fmt(o.fmaxBW)}</td><td class="n">${fmt(o.kleg, 1)}</td></tr>`).join("")}</table></div>
      <div class="cue info"><b>What to train for this target</b><ul>
        <li>Contact has to drop by ~${(cur.tc * 1000 - Lc / tv * 1000).toFixed(0)} ms → reactive strength and stiffness: pogos, hurdle hops, low drop jumps (contact &lt; 0.20 s), isometric ankle/knee holds.</li>
        <li>Longer steps at the same rhythm (route 1) need the most extra force (${pc(ops[0].dF)} mean stance force) → max strength + hip-extension power (heavy sled, trap-bar jumps, Nordics/hamstring work for the 'pull back').</li>
        <li>Faster rhythm at the same step (route 2) keeps the force multiple but must deliver it faster → front-side mechanics and swing speed: wicket runs, fast-leg drills, hip-flexor strength.</li>
        <li>Most athletes improve through a mix (route 3). Re-film every 4–6 weeks and see which lever is actually moving.</li></ul></div>`;
  }
  if (m === "jump") { const h = num($("rj_h").value), tp = num($("rj_tp").value) || .25, t = num($("rj_t").value);
    if (!(h > 0 && t > 0)) { $("rjOut").innerHTML = `<p class="note">Enter current and target jump height.</p>`; return; }
    const r = BIO.reverseJump({ mass, h, tprop: tp }, t);
    $("rjOut").innerHTML = `<div class="guide"><b>The physics chain.</b> Jump height is set only by take-off velocity (h = v²/2g). Velocity comes from net impulse (force × time above body weight). So ${t} cm needs a take-off speed of <b>${r.v0.toFixed(2)} m/s</b> and <b>${pc(r.dImpulse)}</b> more net impulse than ${h} cm.</div>
      <table style="margin-top:10px"><tr><td>Take-off velocity</td><td class="n">${r.v0.toFixed(2)} m/s</td></tr><tr><td>Flight time</td><td class="n">${(r.tf * 1000).toFixed(0)} ms</td></tr>
      <tr><td>Mean force needed if propulsion stays ${(tp * 1000).toFixed(0)} ms</td><td class="n">${r.FmeanBW.toFixed(2)} × BW (now ${r.FmeanNowBW.toFixed(2)})</td></tr>
      <tr><td>…or propulsion time needed at today's force</td><td class="n">${(r.tpIfForceSame * 1000).toFixed(0)} ms (deeper / longer push)</td></tr>
      <tr><td>Peak power at target (Sayers)</td><td class="n">${r.power.toFixed(0)} W</td></tr></table>
      <div class="cue info"><b>What to train</b><ul><li>More force in the same time → max strength (squat, trap-bar) then convert with jump squats / loaded CMJ.</li><li>Time-limited sports (sprint, reactive jumps) can't use a longer push — prioritise rate of force development and stretch-shortening work.</li></ul></div>`; }
  if (m === "pace") { const dist = num($("rp_d").value), ts = parseTime($("rp_t").value), cad = num($("rp_cad").value), sl = num($("rp_sl").value);
    if (!(dist > 0 && ts > 0)) { $("rpOut").innerHTML = `<p class="note">Enter distance and target time.</p>`; return; }
    const v = dist / ts, sf = cad / 60;
    $("rpOut").innerHTML = `<table><tr><td>Average speed needed</td><td class="n">${v.toFixed(2)} m/s (${Math.floor(1000 / v / 60)}:${String(Math.round(1000 / v % 60)).padStart(2, "0")} /km)</td></tr>
      ${sf > 0 ? `<tr><td>Step length needed at ${cad.toFixed(0)} spm</td><td class="n">${(v / sf).toFixed(2)} m ${sl > 0 ? `(${pc((v / sf / sl - 1) * 100)})` : ""}</td></tr>` : ""}
      ${sl > 0 ? `<tr><td>Cadence needed at ${sl.toFixed(2)} m steps</td><td class="n">${(v / sl * 60).toFixed(0)} spm ${sf > 0 ? `(${pc((v / sl / sf - 1) * 100)})` : ""}</td></tr>` : ""}</table>
      <p class="note">This is the average over the race. Film at goal pace (not easy pace) for the "now" numbers; for 800 m, compare the first and last 200 m to see which lever drops off with fatigue.</p>`; }
}
function parseTime(s) { s = String(s || "").trim(); if (!s) return NaN; const p = s.split(":").map(num); return p.length === 2 ? p[0] * 60 + p[1] : p[0]; }


/* ---------- sprint force–velocity profile (split times) ---------- */
$("fvTbl").tBodies[0].innerHTML = [5, 10, 20, 30, 40, ""].map(d => `<tr><td><input class="fvd" inputmode="decimal" value="${d}"></td><td><input class="fvt" inputmode="decimal" placeholder="s"></td></tr>`).join("");
let FV = null;
$("fvGo").onclick = () => {
  const rows = [...$("fvTbl").tBodies[0].rows].map(r => ({ d: num(r.querySelector(".fvd").value), t: num(r.querySelector(".fvt").value) })).filter(q => q.d > 0 && q.t > 0);
  const mass = num($("mass").value) || 70, height = num($("height").value) || 175;
  try { FV = BIO.sprintFV(rows, { mass, height, temp: num($("fv_temp").value) || 25, wind: num($("fv_wind").value) || 0 }); FV.date = new Date().toISOString(); }
  catch (e) { $("fvOut").innerHTML = `<p class="note" style="color:var(--co)">${esc(e.message)}</p>`; return; }
  const f = FV, td = num($("fv_td").value) || f.splits[f.splits.length - 1].d, tt = num($("fv_tt").value);
  const s = BIO.reverseFV(f, td, tt > 0 ? tt : BIO.timeAt(td, f.vmax, f.tau) - .05);
  const forceLed = Math.abs(s.sensitivity.f10) > Math.abs(s.sensitivity.v10);
  const fit = f.rmse < .03 ? "good" : f.rmse < .06 ? "fair — check the times" : "poor — re-check the split times";
  let html = `<div class="scroll"><table><tr><th>Measure</th><th class="n">Value</th><th>What it means</th></tr>
    <tr><td>Top speed reached (Vmax)</td><td class="n"><b>${f.vmax.toFixed(2)} m/s</b></td><td class="note">Modelled from the splits</td></tr>
    <tr><td>Acceleration time constant (τ)</td><td class="n">${f.tau.toFixed(2)} s</td><td class="note">Smaller = reaches top speed sooner</td></tr>
    <tr><td>F0 — max horizontal force</td><td class="n"><b>${f.F0kg.toFixed(2)} N/kg</b></td><td class="note">${f.F0.toFixed(0)} N · the 'push' in the first steps</td></tr>
    <tr><td>V0 — theoretical max velocity</td><td class="n"><b>${f.V0.toFixed(2)} m/s</b></td><td class="note">Speed at which force would fall to zero</td></tr>
    <tr><td>Pmax — max horizontal power</td><td class="n"><b>${f.Pmaxkg.toFixed(1)} W/kg</b></td><td class="note">F0 × V0 ÷ 4</td></tr>
    <tr><td>RFmax — best ratio of forces</td><td class="n">${f.RFmax.toFixed(1)}%</td><td class="note">Share of force pointed forwards (from 0.3 s)</td></tr>
    <tr><td>DRF — loss of force direction with speed</td><td class="n">${f.DRF.toFixed(1)}%</td><td class="note">Less negative = keeps pushing forwards as speed rises</td></tr>
    <tr><td>Fit to your splits</td><td class="n">±${(f.rmse * 1000).toFixed(0)} ms</td><td class="note">${fit}</td></tr></table></div>
    <p class="note">Split check: ${f.pred.map(p => `${p.d} m ${p.t.toFixed(2)} vs model ${p.tp.toFixed(2)}`).join(" · ")}. F–v slope and DRF are the least repeatable measures — compare trends, not single values.</p>
    <div class="guide"><b>Reverse-engineer ${td} m${tt > 0 ? ` in ${tt.toFixed(2)} s` : ""}.</b> Now ≈ ${s.now.toFixed(2)} s.
      <br>• Force route: F0 to <b>${s.forceRoute.F0kg.toFixed(2)} N/kg</b> (${pc(s.forceRoute.pct)}), V0 unchanged.
      <br>• Speed route: V0 to <b>${s.speedRoute.V0.toFixed(2)} m/s</b> (${pc(s.speedRoute.pct)}), F0 unchanged.
      <br>• Both: ${pc(s.bothRoute.pct)} each → F0 ${s.bothRoute.F0kg.toFixed(2)} N/kg, V0 ${s.bothRoute.V0.toFixed(2)} m/s, Pmax ${s.bothRoute.Pmaxkg.toFixed(1)} W/kg.
      <br>Over ${td} m, +10% F0 saves ${Math.abs(s.sensitivity.f10 * 1000).toFixed(0)} ms and +10% V0 saves ${Math.abs(s.sensitivity.v10 * 1000).toFixed(0)} ms — so <b>${forceLed ? "force (F0)" : "velocity (V0)"}</b> is the bigger lever at this distance.</div>
    <div class="cue info"><b>What to train</b><ul>${forceLed
      ? "<li>Raise F0 and RF: heavy sleds (>50% BM loads for speed-strength), hill sprints, acceleration starts, max strength and hip-extension power.</li><li>Cue the early steps: forward lean, push the ground back.</li>"
      : "<li>Raise V0 and keep DRF: max-velocity flys, wickets, light sleds (<15% BM), assisted/downhill only if mechanics hold, reactive strength (pogos, hurdle hops).</li><li>Front-side mechanics and fast leg recovery.</li>"}
      <li>Re-test with the same gates, surface and start every 4–6 weeks.</li></ul></div>`;
  $("fvOut").innerHTML = html;
  const cv = $("fvChart"); cv.hidden = false; const cu = f.curve.filter(q => q.v > .3);
  lineChart(cv, [{ name: "Horizontal force N/kg", y: cu.map(q => q.Fh / f.mass), c: "#3fdcff" }, { name: "Power W/kg ÷ 2", y: cu.map(q => q.P / f.mass / 2), c: "#ffc46b" }], { xlab: `speed 0 → ${f.vmax.toFixed(1)} m/s` });
};
$("fvSave").onclick = () => { if (!FV) return toast("Calculate the profile first"); const a = curAth(); if (a.id !== "me" && !$("consent").checked) return toast("Tick consent for this athlete on the Capture tab first");
  const M = (key, label, value, unit, dp) => ({ key, label, value: +value.toFixed(4), unit, dp });
  B.sessions.push({ id: Date.now().toString(36), athleteId: a.id, athleteName: a.name, date: FV.date, mode: "fvp", opt: { mass: FV.mass },
    metrics: [M("vmax", "Top speed (Vmax)", FV.vmax, "m/s", 2), M("F0kg", "F0", FV.F0kg, "N/kg", 2), M("V0", "V0", FV.V0, "m/s", 2), M("Pmaxkg", "Pmax", FV.Pmaxkg, "W/kg", 1), M("RFmax", "RFmax", FV.RFmax, "%", 1), M("DRF", "DRF", FV.DRF, "%", 1), M("tau", "τ", FV.tau, "s", 2)].concat(FV.splits.map(q => M("t" + q.d, `${q.d} m time`, q.t, "s", 2))),
    cues: [], warnings: [] });
  persist(); renderHistory(); toast("Profile saved to history"); };

/* ---------- history ---------- */
function mySessions() { return B.sessions.filter(s => s.athleteId === $("ath").value).sort((a, b) => b.date.localeCompare(a.date)); }
function keyNums(s) { return s.metrics.filter(m => m.status && m.status !== "info").slice(0, 3).map(m => `${m.label.split(" (")[0]} ${m.text || fmt(m.value, m.dp ?? 2)}${m.text ? "" : " " + (m.unit || "")}`).join(" · ") || s.metrics.slice(0, 3).map(m => `${m.label.split(" (")[0]} ${fmt(m.value, m.dp ?? 2)}`).join(" · "); }
function renderHistory() { const list = mySessions();
  $("hTbl").tBodies[0].innerHTML = list.map(s => `<tr><td><input type="checkbox" data-c="${s.id}"></td><td>${new Date(s.date).toLocaleDateString("en-AU")}</td><td>${MODE_NAME[s.mode]}${s.lift ? `<br><span class="note">${esc(s.lift.exName)}${s.lift.load ? " · " + s.lift.load + " kg" : ""}</span>` : ""}</td><td class="note">${esc(keyNums(s))}</td><td><button data-d="${s.id}" aria-label="Delete">✕</button></td></tr>`).join("") || `<tr><td colspan="5" class="note">No saved analyses for this athlete yet.</td></tr>`;
  renderLV();
  const modes = [...new Set(list.map(s => s.mode))]; $("trMode").innerHTML = modes.map(m => `<option value="${m}">${MODE_NAME[m]}</option>`).join(""); trMetrics(); }
function trMetrics() { const ss = mySessions().filter(s => s.mode === $("trMode").value), keys = new Map(); ss.forEach(s => s.metrics.forEach(m => !m.text && keys.set(m.key, m.label)));
  $("trMetric").innerHTML = [...keys].map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("");
  const pref = ["mcvBest", "v", "h", "rsi", "tc", "pk0"].find(k => keys.has(k)); if (pref) $("trMetric").value = pref; renderTrend(); }
$("trMode").addEventListener("change", trMetrics); $("trMetric").addEventListener("change", renderTrend);
function renderTrend() { if ($("tab-history").hidden) return; const ss = mySessions().filter(s => s.mode === $("trMode").value).reverse(), k = $("trMetric").value;
  const y = ss.map(s => (s.metrics.find(m => m.key === k) || {}).value ?? NaN); if (y.filter(isFinite).length) lineChart($("trChart"), [{ name: ($("trMetric").selectedOptions[0] || {}).text || k, y, c: "#3fdcff" }], { xlab: ss.length ? `${new Date(ss[0].date).toLocaleDateString("en-AU")} → ${new Date(ss[ss.length - 1].date).toLocaleDateString("en-AU")}` : "" }); }
$("hTbl").addEventListener("click", e => { const d = e.target.dataset.d; if (d && confirm("Delete this analysis?")) { B.sessions = B.sessions.filter(s => s.id !== d); persist(); renderHistory(); } });
$("cmpBtn").onclick = () => { const ids = [...document.querySelectorAll("[data-c]:checked")].map(c => c.dataset.c); if (ids.length !== 2) return toast("Tick exactly two analyses");
  const [a, b] = ids.map(id => B.sessions.find(s => s.id === id)).sort((p, q) => p.date.localeCompare(q.date)); const keys = [...new Set([...a.metrics, ...b.metrics].map(m => m.key))];
  $("cmpTbl").innerHTML = `<tr><th>Measure</th><th class="n">${new Date(a.date).toLocaleDateString("en-AU")}</th><th class="n">${new Date(b.date).toLocaleDateString("en-AU")}</th><th class="n">Change</th></tr>` + keys.map(k => { const x = a.metrics.find(m => m.key === k), y = b.metrics.find(m => m.key === k), m = x || y;
    const ch = x && y && isFinite(x.value) && isFinite(y.value) ? y.value - x.value : NaN; return `<tr><td>${esc(m.label)}</td><td class="n">${x ? x.text || fmt(x.value, m.dp ?? 2) : "–"}</td><td class="n">${y ? y.text || fmt(y.value, m.dp ?? 2) : "–"}</td><td class="n">${isFinite(ch) ? (ch >= 0 ? "+" : "") + fmt(ch, m.dp ?? 2) + " " + (m.unit || "") : ""}</td></tr>`; }).join("");
  $("cmpCard").hidden = false; };
$("expAll").onclick = () => dl(new Blob([JSON.stringify(B, null, 1)], { type: "application/json" }), `jarvis-biomech-backup-${new Date().toISOString().slice(0, 10)}.json`);


/* ---------- load–velocity profile ---------- */
function renderLV() { const ss = mySessions().filter(s => s.lift && s.lift.load > 0), exs = [...new Set(ss.map(s => s.lift.exercise))], keep = $("lvEx").value;
  $("lvEx").innerHTML = exs.length ? exs.map(e => `<option value="${e}">${esc(BIO.EX[e] ? BIO.EX[e].name : e)}</option>`).join("") : `<option value="">No lifts saved with a load yet</option>`;
  if (exs.includes(keep)) $("lvEx").value = keep; const ex = BIO.EX[$("lvEx").value];
  if (!$("lvV").value || $("lvV").dataset.ex !== $("lvEx").value) { $("lvV").value = (B.refs.liftEx && B.refs.liftEx[$("lvEx").value] && B.refs.liftEx[$("lvEx").value].v1rm) || (ex && ex.v1rm) || ""; $("lvV").dataset.ex = $("lvEx").value; }
  calcLV(); }
function calcLV() { const exk = $("lvEx").value, days = num($("lvDays").value) || 9999, since = Date.now() - days * 864e5;
  const ss = mySessions().filter(s => s.lift && s.lift.load > 0 && s.lift.exercise === exk && new Date(s.date).getTime() >= since);
  const pts = ss.map(s => ({ load: s.lift.load, v: s.lift.first || s.lift.best, date: s.date })), v1 = num($("lvV").value);
  if (!pts.length) { $("lvOut").innerHTML = `<p class="note">Analyse a lift with "Load on bar" filled in, then Save to history.</p>`; lineChart($("lvChart"), [], {}); return; }
  const fit = BIO.lvProfile(pts, v1);
  $("lvOut").innerHTML = `<table><tr><th>Date</th><th class="n">Load kg</th><th class="n">First-rep velocity m/s</th></tr>${pts.map(p => `<tr><td>${new Date(p.date).toLocaleDateString("en-AU")}</td><td class="n">${p.load}</td><td class="n">${fmt(p.v)}</td></tr>`).join("")}</table>` +
    (fit ? `<div class="guide"><b>Estimated 1RM: ${fit.e1rm.toFixed(0)} kg</b> (load at ${v1} m/s). Fit R² ${fit.r2.toFixed(2)} from ${fit.n} sets spanning ${fit.spread.toFixed(0)} kg.${fit.r2 < .9 ? " <b>Low R² — re-film or add sets before trusting this.</b>" : ""}${fit.spread < 30 ? " Loads are close together — add a lighter or heavier set for a better estimate." : ""}<br>Each 0.1 m/s ≈ ${Math.abs(fit.slope * .1).toFixed(1)} kg for this athlete.</div>` : `<p class="note">Need sets at 2 or more different loads.</p>`);
  const xs = pts.map(p => p.v); if (fit) { const vmin = Math.min(v1, ...xs) - .05, vmax = Math.max(...xs) + .05, N = 30, line = [], dots = [];
    const grid = [...Array(N + 1).keys()].map(k => vmin + (vmax - vmin) * k / N);
    grid.forEach(g => { line.push(fit.icpt + fit.slope * g); const hit = pts.find(p => Math.abs(p.v - g) <= (vmax - vmin) / N / 2); dots.push(hit ? hit.load : NaN); });
    lineChart($("lvChart"), [{ name: "Fitted line (load vs velocity)", y: line, c: "#3fdcff" }, { name: "Your sets", y: dots, c: "#ffc46b", dots: true }], { xlab: `velocity ${vmin.toFixed(2)} → ${vmax.toFixed(2)} m/s` }); } }
$("lvEx").addEventListener("change", renderLV); $("lvDays").addEventListener("input", calcLV);
$("lvV").addEventListener("change", () => { const e = $("lvEx").value, v = num($("lvV").value); if (e && v > 0) { B.refs.liftEx = B.refs.liftEx || {}; B.refs.liftEx[e] = { v1rm: v }; persist(); } calcLV(); });

/* ---------- reference bands ---------- */
const BMODES = { sprint_maxv: "Sprint max velocity", sprint_accel: "Sprint acceleration", distance: "Running economy", jump: "Jumps", lift: "Lift", general: "Symmetry" };
$("bMode").innerHTML = Object.entries(BMODES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
$("bMode").addEventListener("change", renderBands);
function renderBands() { const m = $("bMode").value, base = BIO.REF[m], over = (B.refs[m] || {});
  $("bTbl").tBodies[0].innerHTML = Object.entries(base).map(([k, r]) => { const o = Object.assign({}, r, over[k] || {}); return `<tr data-k="${k}"><td>${esc(k)} <span class="note">(${esc(r.unit)})</span></td><td><input data-f="lo" value="${o.lo}" inputmode="decimal" style="width:90px"></td><td><input data-f="hi" value="${o.hi}" inputmode="decimal" style="width:90px"></td><td class="note">${esc(r.better || "in range")}</td><td class="note">${esc(r.note || "")}</td></tr>`; }).join(""); }
$("bSave").onclick = () => { const m = $("bMode").value; B.refs[m] = B.refs[m] || {};
  document.querySelectorAll("#bTbl tr[data-k]").forEach(tr => { const lo = num(tr.querySelector('[data-f="lo"]').value), hi = num(tr.querySelector('[data-f="hi"]').value); if (isFinite(lo) && isFinite(hi)) B.refs[m][tr.dataset.k] = { lo, hi }; });
  persist(); toast("Bands saved"); if (OUT) { run(manual.some(e => !e.auto) ? manual.filter(e => e.side === "L" || e.side === "R") : undefined); } };
$("bReset").onclick = () => { delete B.refs[$("bMode").value]; persist(); renderBands(); toast("Defaults restored"); };

/* ---------- boot ---------- */
fillAth(); modeUI(); revUI();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { });
