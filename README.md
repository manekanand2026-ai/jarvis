# Jarvis: standalone app (v1.0)

An installable app (PWA) for Android. It works offline. Data stays on your phone, with an optional copy sent to Google Sheets.

## What's inside
| File | What it does |
|---|---|
| `index.html` | The app screens: Measure, Camera, History, Athletes, Settings |
| `app.js` | Calculations (Σ7, Σ8, LMI, BMI, ISAK mean/median rule), phase bands, nutrition, voice input, history, sync, backup |
| `camera.js` | Camera site guide, using MediaPipe Pose running on the phone. No cost, and no video leaves the device |
| `sw.js`, `manifest.json`, `icons/` | Make it installable and let it work offline |
| `google-sheets-sync.gs` | Paste into Google Apps Script to receive the data in a Sheet |

## 1. Put it online (free, about 10 minutes, on your laptop)
The camera, microphone and install all need an HTTPS address. **GitHub Pages** is free:
1. Create a free account at github.com.
2. Click **New repository**, name it `jarvis`, set it to **Public** and click Create.
3. Click **uploading an existing file**, drag in **all the files and the `icons` folder** from this zip, then click **Commit changes**.
4. Go to **Settings → Pages → Source: Deploy from a branch → Branch: main / (root) → Save**.
5. After 1–2 minutes your app is at `https://<your-username>.github.io/jarvis/`.

The repository is public, but your **athlete data is not in it**. Data lives only on your phone and in your Google Sheet.

## 2. Install on your Android phone
1. Open the address in **Chrome**.
2. Tap **⋮ → Add to Home screen → Install**.
3. Jarvis opens full-screen with its own icon. Open the **Camera** tab once while online so the pose model downloads. After that it works offline.

## 3. Cloud sync with Google Sheets (phone + laptop share the same data)
The Jarvis Data sheet is the cloud copy. Each device sends its new data there and downloads everything back, so every device shows the same athletes and sessions.
1. Open the Jarvis Data sheet → **Extensions → Apps Script**. Replace all the code with `google-sheets-sync.gs` and **Save**.
2. First time: **Deploy → New deployment → ⚙ Web app**, Execute as **Me**, Who has access **Anyone**, **Deploy**, approve permissions.
   After a code change: **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. The /exec URL stays the same.
3. On **each device**, paste the Web app URL (ends in `/exec`) into Jarvis → **Settings → Sync URL → Save URL**.
4. Jarvis syncs when it opens, after each save, when you come back to it and when you tap **Sync now**.

The /exec URL works like a password: anyone who has it can read and add athlete data. Don't share it.

## 4. First use
- **Athletes → Edit**: tick **Body-measurement consent signed**. Saving is blocked until you do.
- Set Σ7 bands per phase once each athlete has a baseline. Juniors get trends only.
- **Measure**: type readings, or tap **🎙 Speak** and say "triceps 8.2 8.4, subscapular 9.1 9.0, height 178, mass 69.2".
- **Settings → Export backup** regularly. Clearing Chrome's site data deletes data held on the phone.

## Updating the app
Replace the changed files in the GitHub repository. Phones pick up the new version the next time Jarvis opens online.

## Known limits (v1)
- Camera site positions are **estimates** from body landmarks: good for checking a pen mark is in the right area, not for mm-level landmarking. ISAK palpation stays the reference.
- The camera guide works best facing the athlete square-on, full body in frame, in good light.
- Voice entry needs Chrome on Android and an internet connection (Google's speech service).

## Biomech Lab (biomech.html) — v1.0, Dec 2026
Video biomechanics on the phone. Open from the "Biomech Lab →" link in the Jarvis header.
- **Movements:** sprint acceleration, sprint max velocity, running economy (400 m–distance), CMJ/squat jump, drop jump, lifts (velocity from video), throws/strikes and kicks (kinematic sequence), any-sport joint angles.
- **Pipeline:** MediaPipe Pose run frame by frame on the video (on device) → 4th-order zero-lag Butterworth → 14-segment centre of mass (de Leva) → contacts/flight/reps/sequence → metrics vs coach-editable bands → cues and drills.
- **Beyond-the-eye measures:** touchdown distance to CoM, knee yield in stance, thigh retraction speed, foot speed before contact, step-by-step L/R symmetry, mean stance force (impulse balance), peak force and leg/vertical stiffness (Morin 2005 spring-mass), RSI / RSI-mod, take-off velocity, Sayers power, velocity loss, X-factor.
- **Reverse-engineer tab:** target speed → step length/frequency routes → contact time and force required → what to train. Also jump height → impulse, and race time → cadence/step length.
- **Viewer:** frame-by-frame skeleton, CoM trail, ground line, coach correction of touchdown/toe-off, save annotated frame.
- **Data:** `localStorage["jarvis.bio.v1"]`, reads athletes from `jarvis.v1`. Video consent tick required per athlete (except "Me / demo"). Export CSV / full data (re-openable) / backup.
- **Files:** biomech.html, biomech.js (UI), biomech-core.js (engine, no DOM; testable in Node).
- **Accuracy:** single-camera 2D estimates. Film side-on, tripod, 240 fps slow-mo for running/jumps. Verified on synthetic data: contact/flight within 1 frame, step frequency exact, speed within 1–2%, jump height within ~2% at 240 fps.

### Biomech Lab v1.1 (4 Dec 2026)
- Lift mode: exercise list (back/front squat, deadlift/trap-bar, bench, overhead press, split squat, hip thrust, jump squat, clean, snatch, other). Speed point chosen per exercise (shoulders = bar on back, hands = bar in hands, hips), with manual override.
- Load on bar (kg); velocity zones (Mann); rough %1RM from group-average velocity tables (Fahs et al. 2019); near-failure warning against velocity at 1RM.
- History: load–velocity profile from saved sets at 2+ loads → estimated 1RM (velocity at 1RM editable per exercise).
- Deadlift / clean / hip-thrust reps that start from the bottom are now detected; lowering time fixed.
- Jarvis bottom bar now has a ⚡ Biomech button.

### Biomech Lab v1.2 (4 Dec 2026)
- Fix: option boxes (exercise, load, action side, known speed) now only appear for the movement they belong to.
- New: Sprint force–velocity profile from split times (Samozino et al. field method) in the Reverse tab: Vmax, τ, F0, V0, Pmax, RFmax, DRF, fit check, F–v/power chart, save to history, and reverse-engineering of a target time (force route, speed route, both) with which lever matters more.

### Biomech Lab v1.3 (4 Dec 2026)
- Fix: with other people in the video, Jarvis no longer jumps to them. Detects up to 5 people per frame and runs a multi-person tracker (each person keeps an identity with a predicted path); only the chosen athlete is analysed. Frames where the athlete is hidden are left out rather than switched.
- New "👤 Pick the athlete" under the video preview: tap the athlete at the start frame (default = tallest person). The report says how many frames had other people and how many the athlete was hidden.

### Biomech Lab v2.0 (5 Dec 2026)
- New: Block start mode — set-position angles (front/rear knee and hip, trunk, shoulders vs hands, CoM height), movement onset, rear-foot and front-foot block exit, block time, rear push share, block velocity, block power, push-off angle, trunk/front knee at exit, then first-step analysis.
- New: Team sport change of direction / deceleration — approach speed, braking time, average/peak deceleration, exit speed, video COD time (2.5 m in and out), penultimate and plant step contact time / knee bend / trunk lean; front view: knee/ankle width ratio and sideways trunk lean on the plant.
- New design: Solar Forge gold + cyan HUD theme, movement tiles with line-art athletes, report hero with technique index ring, headline KPI cards and "biggest lever", phone-friendly measurement cards, floating glass navigation.
- Safety: contacts under 60 ms flagged as unrealistic.

## Security (v2.0, 5 Dec 2026)
- **No personal data in this public repo.** Athletes are added on the device or come from the private Google Sheet. All measurements and analyses stay on the device (browser storage) and in the owner's private Sheet; videos never leave the phone.
- **Sync passcode.** The Apps Script refuses every read and write unless the request carries the passcode stored in Apps Script → Project Settings → Script properties → `JARVIS_KEY` (12+ characters). Enter the same passcode in Jarvis → Settings → Sync passcode. Keep the /exec URL private too.
- **Sheet stays private.** Only the owner's Google account opens the Sheet; the script is bound to it, so no sheet ID is published.
- **Phone.** Use a screen lock on the measuring phone; anyone holding an unlocked phone can open the app's local data.
- One platform: Jarvis (body composition) and Biomech Lab are pages of the same app and share the Solar Forge design.

### Biomech Lab v2.1 (5 Dec 2026) — report rework
- **Quality gate:** every value is checked against physically possible ranges; impossible values show "Check" and are never graded. A data-quality score (detection, frame rate, camera, hidden frames, impossible values) decides whether the clip is reliable. Unreliable clips get no technique index, no cues and no training plan — only the reasons and how to re-film.
- **Key positions:** annotated stills from the video at the key moments of each movement (e.g. block start: 'set', block exit, first touchdown), cropped around the athlete, with skeleton, angle arcs and reference lines. Red = work on, amber = watch, green = on target, grey = not measurable; target ranges printed beside each angle. Included in Print / PDF.
- **Training plan:** each real weakness becomes a prioritised plan item — why it matters, sessions with dose and coaching cue, frequency and what to re-test — fitted to the coach's rules (48 h between high-intensity sprint sessions, time-based sled loads, re-test in the 3 + 1 test week).
- Fixed: block time 0.000 s / NaN% when the block phase isn't visible; clearer hidden-frame message.

### Biomech Lab v2.2 (5 Dec 2026)
- **📷 Analyse a photo / still:** pick a photo or screenshot from real footage; the pose model finds the athlete (Next person if several), measures trunk lean, thigh split, front/rear knee and front shin, and draws them on the real image with targets for the chosen movement. Download the image or add it to the report.
- **📌 Add this frame to report** (Viewer): pins any video frame, marked up the same way, into Key positions.
- Key-position stills, photo checks and pinned frames all use one renderer on the real image, cropped around the athlete; Export full data keeps the marked stills.

### Biomech Lab v3.6 (6 Dec 2026) — frames restored and expanded
- Frame-by-frame sequence: up to 16 real frames evenly spaced across the analysed clip, each with front/rear knee bend, trunk lean and thigh split drawn on the image (all sprint, hurdle, jump, race-walk and change-of-direction modes).
- Step frames are always shown again; on poor clips they are labelled "unverified (poor clip)" and not coloured.
- Reports now carry up to 44 real-footage stills (v3.5 could show just 1 on a poor clip).

### Biomech Lab v3.5 (6 Dec 2026) — accuracy guard-rails from Rajesh's v3.4 report
- Headline cards never show impossible values (e.g. block time 0.000 s, rear knee 207°): they show "Check — not measurable".
- A block phase shorter than 0.1 s is rejected (no fake block exit/steps on the same frame as 'set').
- First-step contact (0.09–0.35 s) and touchdown distance (±0.35 m) must be physically possible before they can be graded "OK".
- Centre-of-mass height in 'set' is now measured above the feet (was measured from the bottom of the picture).
- Clips that are both very poor (score < 25) and damaged (≥5 impossible values, athlete seen in < 45% of frames, or no still 'set') are not graded: no score, colours, lever or plan; values listed for reference.
- If no still 'set' can be found, the report shows the first frame where the athlete was detected (never a wrong frame labelled 'set').
- Joint-range table flags impossible ranges/speeds as "Check".

### Biomech Lab v3.4 (6 Dec 2026) — fixes from Rajesh's real report
- Tracker re-acquires the athlete after he is lost (blur, crouch → upright, panning). Previously, after about 1 s undetected he was never picked up again, so the drive out of the blocks and the first steps were cut from the data.
- If more than one person is in the first frame and nobody was picked, Jarvis asks you to tap the athlete before analysing (the "tallest person" default could pick a standing official).
- Warning when the athlete is lost before the clip ends ("lost 1.9 s in — the last 2.1 s weren't analysed").
- A start only counts if a foot leaves the block soon after (the rise from 'marks' to 'set' is no longer taken as the start).
- Steps only after the start, with realistic contact times (block-foot jitter is no longer shown as "step 1/2").
- If the drive isn't in the data, the report still shows 'On your marks' and 'Set' (last still frame) with scales, and says why block times and steps are missing.
- Impossible values on the stills (e.g. trunk −151°) show "Check" and are never graded.
- Clear conventions: "Trunk vs ground" (block phase) and "Trunk lean" (from vertical, steps); step frames show knee bend (0° = straight).

### Biomech Lab v3.3 (6 Dec 2026) — full report on real-world clips + reference scales
- Fixes the empty report: on clips with many missing frames (athlete hidden/blurred, panning, 60 fps) v3.1/v3.2 found no start and showed ~1 value. Start detection now bridges gaps, and every angle is read from the nearest frame where the athlete is really seen.
- First movement found from any-direction movement away from 'set', scaled to the clip's own jitter (exact on clean clips).
- Low-quality clips keep the full report (grades, cues, plan), marked "≈ low confidence" instead of being wiped.
- Reference scale bars on every banded measurement, on each still and in the training plan (green target, amber watch, red work-on, marker = athlete).
- Guide bands added for set/block-exit angles (front/rear hip, trunk, push-off, front knee at exit). Guide bands never show "work on" because no single best set position exists.
- Stills: starting block position ('On your marks'), set, rear foot off, block exit, then steps 1–3 at touchdown, mid-stance, toe-off and flight, then a later step.

### Biomech Lab v3.2 (5 Dec 2026) — test-and-fix release
- Contact times: edges now come from foot height, so fixed-camera block/acceleration clips no longer read contacts ~20 ms short (now within 1 frame of truth).
- Block start: a clip that begins after the gun now says so and still analyses every step (no more 0-second block times).
- Race walk: knee angles use the median of all steps (one noisy frame can't fail an athlete); the most bent step is listed to check.
- Decathlon/heptathlon show only their own movements.

### Biomech Lab v3.1 (5 Dec 2026) — complete start-to-sprint report
- Start detection rebuilt: finds "On your marks", the still "set" hold and the real first movement, measured against the front block foot so it works with a panning camera (previously the rise from marks to set was taken as the start).
- Foot-leaves-block needs a sustained toe movement (no more 1-frame block times).
- Block start mode now analyses every step in the clip: first 4 steps (acceleration bands) plus a "later steps" summary (contact, flight, frequency, shin, trunk, touchdown distance, knee yield).
- Report → Key positions now shows the whole sequence on real frames: marks, set, rear foot off, block exit, steps 1–4 touchdown + toe-off, and a later step's touchdown, mid-stance, toe-off and flight (knee lift), grouped by phase.
- Start timeline: every event in ms from first movement; tap to open the frame in the Viewer.

### Biomech Lab v3.0 (5 Dec 2026) — athletics events + expert models
- **Event selector:** 100, 200, 400, 100mH, 110mH, 400mH, 800, 1500, 3000 m SC, 5000, 10,000, marathon, race walk, long jump, triple jump, high jump, pole vault, shot, discus, hammer, javelin, decathlon, heptathlon, plus "team sport / gym / any". Each event shows only the movements that matter for it, its own filming guide and its own reference bands.
- **New movements:** Hurdle clearance (take-off/landing distance, 60:40 share, flight time, CoM rise, steps after landing); Jump take-off (approach speed, last/penultimate step, CoM lowering, contact, plant knee and trunk, take-off velocities from the flight parabola, take-off angle, horizontal speed lost; triple-jump hop/step/jump %; high jump/pole vault predicted CoM rise); Race-walk legality (flight per step vs judge-visibility thresholds, knee straight from contact to vertical, traffic-light verdict); Throw release (hand speed, release angle and height, with event bands).
- **Expert models (Phase 1):** front-side vs ground-based strategy (peak thigh flexion/extension), ankle dorsiflexion at touchdown, knee-to-knee distance (flagged low impact), force–velocity profile from block-start video, plan items tagged with impact on performance and the muscles involved.
- Reference sources: hurdles (Hanley et al. 2021; González-Frutos et al. 2019; Čoh et al.), triple jump (Allen, King & Yeadon 2013), long jump take-off (Linthorne; elite case data), race walk (Hanley, Tucker & Bissas 2019), throws (Linthorne; Lenz & Rappl). Bands marked as starting points can be edited.
