/**
 * Jarvis → Google Sheets sync (Apps Script web app).
 * Set-up: open a new Google Sheet → Extensions → Apps Script → paste this file → Save →
 * Deploy → New deployment → type "Web app" → Execute as: Me → Who has access: Anyone →
 * Deploy → copy the Web app URL into Jarvis → Settings → Sync URL.
 * The URL works like a password: anyone with it can add rows, so don't share it.
 */
const SHEET_ID = "1f0gvS7maQGUR71ZTPDyD9XSJxkp5c7dbjQtYoSrzVz8"; // Jarvis Data
const SESSION_HEADERS = ["id","athlete","athleteId","date","phase","height_cm","mass_kg","bmi","sum7","sum8","lmi",
  "triceps","subscapular","biceps","iliac_crest","supraspinale","abdominal","front_thigh","medial_calf","saved_at","synced_at"];
const ATHLETE_HEADERS = ["id","name","event","junior","consent","bands_json","updated_at"];

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const data = JSON.parse(e.postData.contents);
    // Works whether the script was opened from the sheet (Extensions → Apps Script) or created separately.
    const ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SHEET_ID);
    const now = new Date();
    (data.athletes || []).forEach(a => upsert_(sheet_(ss, "Athletes", ATHLETE_HEADERS), a.id,
      [a.id, a.name, a.event || "", !!a.junior, !!a.consent, JSON.stringify(a.bands || {}), now]));
    (data.sessions || []).forEach(s => {
      const v = s.sites || {};
      upsert_(sheet_(ss, "Sessions", SESSION_HEADERS), s.id,
        [s.id, s.athlete || "", s.athleteId, s.date, s.phase, s.height, s.mass, s.bmi, s.s7, s.s8, s.lmi,
         v.tri, v.sub, v.bic, v.ili, v.sup, v.abd, v.thi, v.calf, s.saved, now]);
    });
    return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}

function sheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(headers);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length).setFontWeight("bold");
  }
  return sh;
}

/** Update the row whose column A matches id, or append a new row. */
function upsert_(sh, id, row) {
  const last = sh.getLastRow();
  if (last > 1) {
    const ids = sh.getRange(2, 1, last - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (ids[i][0] === id) { sh.getRange(i + 2, 1, 1, row.length).setValues([row]); return; }
    }
  }
  sh.appendRow(row);
}
