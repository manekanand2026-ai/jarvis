/**
 * Jarvis ⇄ Google Sheets cloud sync (Apps Script web app), v2.
 * doPost: the app sends new or changed athletes and sessions; rows are updated by id.
 * doGet:  the app reads everything back, so phone and laptop share the same data.
 *
 * Set-up: open the Jarvis Data sheet → Extensions → Apps Script → paste this file → Save →
 * Deploy → Manage deployments → ✏️ → Version: New version → Deploy (the /exec URL stays the same).
 * SECURITY (v3): every request must carry the passcode stored in Project Settings → Script properties → JARVIS_KEY.
 * Without it the script refuses to read or write. Keep the /exec URL private as well.
 * This script is bound to the Jarvis Data sheet, so no sheet ID is stored in the public code.
 */
const SHEET_ID = ""; // leave empty: the script uses the sheet it is attached to
function keyOk_(k) { const want = PropertiesService.getScriptProperties().getProperty("JARVIS_KEY");
  if (!want || want.length < 8) return false;                       // refuse until a real passcode is set
  if (typeof k !== "string" || k.length !== want.length) return false;
  let d = 0; for (let i = 0; i < want.length; i++) d |= want.charCodeAt(i) ^ k.charCodeAt(i); return d === 0; }
const SESSION_HEADERS = ["id","athlete","athleteId","date","phase","height_cm","mass_kg","bmi","sum7","sum8","lmi",
  "triceps","subscapular","biceps","iliac_crest","supraspinale","abdominal","front_thigh","medial_calf","saved_at","synced_at","raw_json"];
const ATHLETE_HEADERS = ["id","name","event","junior","consent","bands_json","updated_at","exp"];
const SITE_KEYS = ["tri","sub","bic","ili","sup","abd","thi","calf"];

function book_() { return SpreadsheetApp.getActiveSpreadsheet() || (SHEET_ID && SpreadsheetApp.openById(SHEET_ID)); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const data = JSON.parse(e.postData.contents);
    if (!keyOk_(data.key)) return json_({ ok: false, error: "passcode" });
    const ss = book_(), now = new Date().toISOString();
    const ash = sheet_(ss, "Athletes", ATHLETE_HEADERS), ssh = sheet_(ss, "Sessions", SESSION_HEADERS);
    // Athletes: only replace a row when this device's copy is newer (protects edits made on another device).
    (data.athletes || []).forEach(a => upsert_(ash, a.id,
      [a.id, a.name, a.event || "", !!a.junior, !!a.consent, JSON.stringify(a.bands || {}), "'" + (a.updatedAt || "2000-01-01T00:00:00.000Z"), a.exp || 0.14],
      old => String(a.updatedAt || "") > (old[6] instanceof Date ? old[6].toISOString() : String(old[6] || ""))));
    (data.sessions || []).forEach(s => {
      const v = s.sites || {};
      upsert_(ssh, s.id,
        [s.id, s.athlete || "", s.athleteId, "'" + s.date, s.phase, s.height, s.mass, s.bmi, s.s7, s.s8, s.lmi,
         v.tri, v.sub, v.bic, v.ili, v.sup, v.abd, v.thi, v.calf, "'" + (s.saved || now), "'" + now, JSON.stringify(s.raw || {})]);
    });
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

/** Returns all athletes and sessions so another device can catch up. */
function doGet(e) {
  try {
    if (!keyOk_(e && e.parameter && e.parameter.key)) return json_({ ok: false, error: "passcode" });
    const ss = book_(), tz = ss.getSpreadsheetTimeZone();
    const rows = name => { const sh = ss.getSheetByName(name); if (!sh || sh.getLastRow() < 2) return [];
      const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues(), h = v.shift();
      return v.filter(r => r[0] !== "").map(r => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };
    const day = d => d instanceof Date ? Utilities.formatDate(d, tz, "yyyy-MM-dd") : String(d || "");
    const iso = d => d instanceof Date ? d.toISOString() : String(d || "");
    const num = x => x === "" || x == null ? null : Number(x);
    const parse = (t, f) => { try { return t ? JSON.parse(t) : f; } catch (_) { return f; } };
    const athletes = rows("Athletes").map(r => ({ id: String(r.id), name: String(r.name), event: String(r.event || ""),
      junior: r.junior === true || r.junior === "TRUE", consent: r.consent === true || r.consent === "TRUE",
      bands: parse(r.bands_json, {}), updatedAt: iso(r.updated_at), exp: num(r.exp) || 0.14 }));
    const cols = ["triceps","subscapular","biceps","iliac_crest","supraspinale","abdominal","front_thigh","medial_calf"];
    const sessions = rows("Sessions").map(r => ({ id: String(r.id), athlete: String(r.athlete), athleteId: String(r.athleteId),
      date: day(r.date), phase: String(r.phase), height: num(r.height_cm), mass: num(r.mass_kg), bmi: num(r.bmi),
      s7: num(r.sum7), s8: num(r.sum8), lmi: num(r.lmi),
      sites: Object.fromEntries(SITE_KEYS.map((k, i) => [k, num(r[cols[i]])])),
      raw: parse(r.raw_json, {}), saved: iso(r.saved_at) }));
    return json_({ ok: true, athletes, sessions });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function sheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(headers); sh.setFrozenRows(1); sh.getRange(1, 1, 1, headers.length).setFontWeight("bold"); }
  else if (sh.getLastColumn() < headers.length) {                       // older sheet: add the new columns
    if (sh.getMaxColumns() < headers.length) sh.insertColumnsAfter(sh.getMaxColumns(), headers.length - sh.getMaxColumns());
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return sh;
}

/** Update the row whose column A matches id (only if isNewer says so, when given), or append a new row. */
function upsert_(sh, id, row, isNewer) {
  const last = sh.getLastRow();
  if (last > 1) {
    const ids = sh.getRange(2, 1, last - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === String(id)) {
        if (isNewer && !isNewer(sh.getRange(i + 2, 1, 1, row.length).getValues()[0])) return;
        sh.getRange(i + 2, 1, 1, row.length).setValues([row]); return; }
    }
  }
  sh.appendRow(row);
}
