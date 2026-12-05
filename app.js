/* Jarvis standalone PWA — body composition module. Data stays on the device (localStorage), optional Google Sheets sync. */
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const num = v => { const n = parseFloat(String(v ?? "").replace(",", ".")); return isFinite(n) ? n : null; };
const r1 = n => n == null ? "—" : Number(n).toFixed(1);
const toast = t => { const d = document.createElement("div"); d.className = "toast"; d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 2600); };

/* ---------- storage ---------- */
const KEY = "jarvis.v1";
let S;
try { S = JSON.parse(localStorage.getItem(KEY)) } catch { S = null }
// No athlete names in the public code: athletes are added on the device (Athletes tab) or arrive from the private Sheet.
if (!S) S = { athletes: [], sessions: [], settings: {} };
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(S)) } catch { toast("Storage full or blocked — export a backup") } };
persist();
if (navigator.storage?.persist) navigator.storage.persist().catch(()=>{});

/* ---------- sites ---------- */
const SITES = [
["tri","Triceps",366,136,"back","Back of the upper arm, on the mid-acromiale–radiale line (halfway between shoulder tip and elbow), at the most posterior point. Arm relaxed. Vertical fold."],
["sub","Subscapular",347,152,"back","Find the inferior angle of the scapula (subscapulare). Site is 2 cm along a line running down and out from it. Fold runs obliquely, about 45° down and outwards."],
["bic","Biceps",55,130,"","Front of the upper arm on the same mid-acromiale–radiale level as triceps, at the most anterior point. Vertical fold."],
["ili","Iliac crest",64,214,"","Just above the iliac crest (iliocristale) on the mid-axillary line — side of the body, arm across the chest. Fold runs near-horizontal, slightly down towards the front."],
["sup","Supraspinale",79,192,"","Where a line from the ASIS (iliospinale) to the front armpit crease crosses a horizontal line at iliac-crest level. Fold runs medially downwards, about 45°."],
["abd","Abdominal",91,202,"","5 cm to the athlete's right of the navel (omphalion), same height. Vertical fold."],
["thi","Front thigh",80,290,"","Seated, knee at 90°: midpoint of the front thigh, halfway between the inguinal fold and the top of the kneecap. Vertical fold."],
["calf","Medial calf",91,378,"","Foot on a box, knee at 90°: inner (medial) side of the calf at its maximum girth. Vertical fold."]];
const SUM7 = ["tri","sub","bic","sup","abd","thi","calf"];
const PHASES = ["GPP","SPP","Pre-comp","Peak"];
const ALIAS = {tri:/^tricep/,sub:/^subscap/,bic:/^bicep/,ili:/^(iliac|crest)/,sup:/^supra/,abd:/^(abdom|abs|abdo)/,thi:/^(thigh|front)/,calf:/^(calf|calves|medial)/,mass:/^(mass|weight)/,ht:/^(height|tall)/};
let cur = null, vals = {}, selSite = "tri";

const today=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)};
$("date").value = today();
$("sites").tBodies[0].innerHTML = SITES.map(([k,n,,,side]) => `<tr class="site"><td>${n}${side?' <span class="note">(back)</span>':""}</td>${[0,1,2].map(i=>`<td class="n"><input id="${k}${i}" data-k="${k}" inputmode="decimal" aria-label="${n} reading ${i+1}"></td>`).join("")}<td class="n"><b id="${k}u">—</b></td></tr>`).join("");
document.querySelectorAll(".site input,#mass,#ht").forEach(i => i.addEventListener("input", calc));
$("phase").addEventListener("change", calc); $("date").addEventListener("change", calc);

function used(k){ const v=[0,1,2].map(i=>num($(k+i).value)).filter(x=>x!=null);
  if(!v.length) return {v:null};
  if(v.length===1) return {v:v[0]};
  if(v.length===2){ const d=Math.abs(v[0]-v[1])/Math.min(v[0],v[1]); return {v:(v[0]+v[1])/2, third:d>0.05}; }
  return {v:[...v].sort((a,b)=>a-b)[1]}; }
const mine = () => cur ? S.sessions.filter(s=>s.athleteId===cur.id).sort((a,b)=>a.date<b.date?-1:1) : [];
const band = (a,ph) => { const b=a?.bands?.[ph]; return b && b[0]!=null && b[1]!=null ? b : null; };

function calc(){ vals={}; const third=[];
  SITES.forEach(([k,n])=>{ const u=used(k); vals[k]=u.v; $(k+"u").textContent=r1(u.v); if(u.third) third.push(n); });
  const h=num($("ht").value), m=num($("mass").value), bmi=m&&h?m/((h/100)**2):null;
  const s7=SUM7.every(k=>vals[k]!=null)?SUM7.reduce((a,k)=>a+vals[k],0):null, s8=s7!=null&&vals.ili!=null?s7+vals.ili:null;
  const L=m&&s7?m/Math.pow(s7,cur?.exp||0.14):null;
  $("s7").textContent=r1(s7); $("s8").textContent=r1(s8); $("lmi").textContent=L?L.toFixed(2):"—"; $("bmi").textContent=bmi?bmi.toFixed(1):"—";
  const prev=mine().filter(s=>s.date<$("date").value).pop();
  const d=(a,b,f)=>a!=null&&b!=null?((a-b>=0?"+":"")+(a-b).toFixed(f)):"—";
  $("d7").textContent=d(s7,prev?.s7,1); $("dl").textContent=d(L,prev?.lmi,2);
  const ph=$("phase").value, b=band(cur,ph); let bl="";
  if(cur?.junior) bl='<span class="tag">Junior: tracking trend only</span>';
  else if(!b) bl=`<span class="tag">No ${esc(ph)} band set</span>`;
  else if(s7!=null){ const st=s7>b[1]?["warn","Above"]:s7<b[0]?["warn","Below"]:["good","Within"]; bl=`<span class="tag ${st[0]}">${st[1]} ${esc(ph)} band ${b[0]}–${b[1]} mm</span>`; }
  $("bandline").innerHTML=bl;
  const w=[]; if(third.length) w.push("Take a 3rd reading: "+third.join(", "));
  if(prev&&m&&prev.mass&&(prev.mass-m)/prev.mass>0.02&&s7!=null&&prev.s7&&s7<prev.s7) w.push("Mass down >2% with Σ7 falling: check energy availability and recovery.");
  $("warn").textContent=w.join(" · ");
  nutrition(m,ph,s7,b); drawBody();
  return {h,m,bmi,s7,s8,L};
}

function nutrition(m,ph,s7,b){ const el=$("nut");
  if(!m){ el.textContent="Enter body mass to calculate daily targets."; return; }
  const g=(lo,hi)=>`${Math.round(lo*m)}–${Math.round(hi*m)} g/day (${lo}–${hi} g/kg)`;
  const base={GPP:{c:[4,6],t:"Building block: fuel the volume, spread protein over 4–5 meals (~0.3 g/kg each), protein after training and before sleep."},
    SPP:{c:[4,6],t:"Periodise carbohydrate: top of range on speed / high-intensity days, lower on recovery days."},
    "Pre-comp":{c:[3,6],t:"Lower volume: 3–5 g/kg on light days, 5–6 g/kg on hard days. Hold body composition steady, practise race-day foods."},
    Peak:{c:[5,7],t:"Competition: 5–7 g/kg carbohydrate the day before and on race day, familiar low-fibre foods, hydration plan. No dieting."}}[ph];
  let li=[`Carbohydrate: ${g(...base.c)}`,`Protein: ${g(1.6,2.0)}`,base.t];
  if(cur?.junior) li=[`Carbohydrate: ${g(...base.c)}`,`Protein: ${g(1.4,1.8)}`,"Growth first: regular meals and snacks, no energy deficits and no skinfold targets.","Involve parent/guardian; refer to an accredited sports dietitian for any body-composition goal."];
  else if(b&&s7!=null&&s7>b[1]) li.push(ph==="Peak"?"Above band at peak: do not diet now — hold, and address it in the next GPP.":"Above band: small deficit (~250–500 kcal) on low-intensity days only, protein at top of range, gradual drop over weeks.");
  else if(b&&s7!=null&&s7<b[0]) li.push("Below band: increase energy intake and check for low energy availability (RED-S) signs — fatigue, illness, injury, mood.");
  el.innerHTML=`<ul class="nut">${li.map(t=>`<li>${esc(t)}</li>`).join("")}</ul>`;
}

/* ---------- anatomy figure ---------- */
const HALF="M100 55C104 55 107 57 108 60L109 70C116 76 130 79 141 82C150 85 155 93 155 106C156 122 157 138 155 152C155 162 156 168 154 174C153 192 152 214 149 236C149 246 152 256 148 262C144 266 139 263 139 256C139 246 138 238 138 230C138 214 139 194 138 176C137 168 137 160 136 150C135 140 134 128 132 120C133 140 134 160 129 180C128 192 130 204 135 214C139 224 140 236 139 250C139 274 136 298 132 322C130 332 128 338 127 346C130 360 131 380 126 400C123 416 120 428 119 436C122 442 129 448 128 452C122 455 108 455 105 452C104 446 106 440 106 434C106 420 107 404 107 386C107 372 106 360 106 346C105 336 104 326 104 314C104 296 103 276 100 258";
function figure(c,back){ const o=c-100,S_='stroke="var(--cy)"',M=`fill="none" ${S_} stroke-opacity=".38" stroke-width="1.1" stroke-linecap="round"`;
  const half=`<path d="${HALF}L100 55Z" fill="var(--skin)"/><path d="${HALF}" fill="none" ${S_} stroke-opacity=".7" stroke-width="1.4"/>`;
  const both=d=>`<path d="${d}" ${M}/><path d="${d}" ${M} transform="translate(200 0) scale(-1 1)"/>`;
  let g=`<g transform="translate(${o} 0)"><g>${half}</g><g transform="translate(200 0) scale(-1 1)">${half}</g><ellipse cx="100" cy="34" rx="17" ry="21" fill="var(--skin)" ${S_} stroke-opacity=".7" stroke-width="1.4"/>`;
  if(!back) g+=both("M110 72C118 80 132 84 141 84")+both("M141 84C146 96 148 110 146 122")+both("M102 92C112 90 128 92 134 104C134 114 128 120 116 122C108 122 102 118 101 112")+both("M146 122C147 134 146 144 143 152")+both("M137 174C140 190 143 206 146 222")+`<path d="M100 92L100 182" ${M}/>`+both("M101 132C108 131 113 132 117 134M101 148C108 147 113 148 117 150M101 164C108 163 113 164 117 166")+both("M117 128C118 150 117 172 112 196")+both("M124 124C128 140 129 160 125 178")+both("M129 214C122 228 112 238 102 246")+`<circle cx="100" cy="196" r="1.8" fill="var(--cy)" opacity=".8"/>`+both("M124 262C122 286 118 306 114 324M108 300C112 312 112 326 108 336M132 270C134 290 132 312 126 330")+both("M110 340C112 335 120 334 122 340C122 346 118 350 114 350C110 350 108 346 110 340")+both("M122 356C124 372 124 388 120 404M109 360C110 380 110 400 110 420");
  else g+=both("M100 62C112 74 128 80 142 84M100 62L100 132")+both("M142 84C138 104 124 116 100 132")+`<path d="M100 132L100 236" ${M} stroke-dasharray="2 3"/>`+both("M106 92L134 90L126 144Z")+both("M141 84C150 92 154 104 154 116")+both("M140 118C144 132 146 144 145 156")+both("M131 124C134 150 132 172 126 190")+both("M101 214C114 212 132 218 138 232C140 246 132 258 118 260C110 260 104 258 101 254")+both("M114 266C116 290 117 310 117 330")+both("M110 352C108 366 110 380 114 390M124 352C127 366 126 380 120 392")+both("M116 398L114 432");
  return g+`</g><text x="${c}" y="466" text-anchor="middle" font-size="12" font-weight="600" fill="var(--mute)">${back?"BACK · athlete's right = your right":"FRONT · athlete's right = your left"}</text>`; }
function drawBody(){ const on=k=>vals[k]!=null;
  $("body").innerHTML=`${figure(100,false)}${figure(320,true)}`+SITES.map(([k,n,x,y],i)=>{ const sel=k===selSite;
    return `<g class="dot" data-site="${k}" style="cursor:pointer">${sel?`<circle cx="${x}" cy="${y}" r="14" fill="none" stroke="var(--co)" stroke-width="2"/>`:""}<circle cx="${x}" cy="${y}" r="${on(k)?9:7}" fill="${on(k)?"var(--cy)":"var(--panel)"}" stroke="var(--cy)" stroke-width="2"/><text x="${x}" y="${y+3.5}" text-anchor="middle" font-size="9" font-weight="700" fill="${on(k)?"var(--bg)":"var(--cy)"}" pointer-events="none">${i+1}</text>${sel?`<text x="${Math.min(Math.max(x,50),390)}" y="${y-18}" text-anchor="middle" font-size="12" font-weight="700" fill="var(--co)" paint-order="stroke" stroke="var(--panel)" stroke-width="3" pointer-events="none">${n}</text>`:""}</g>`; }).join("");
  const s=SITES.find(x=>x[0]===selSite), i=SITES.indexOf(s);
  $("guide").innerHTML=`<b>${i+1}. ${s[1]}</b> <span class="note">(${s[4]==="back"?"back view":"front view"}, ${on(s[0])?"logged "+r1(vals[s[0]])+" mm":"not logged"})</span><br>${s[5]}`;
  document.querySelectorAll("tr.site").forEach((r,j)=>r.classList.toggle("sel",SITES[j][0]===selSite)); }
const selectSite=k=>{ if(k&&k!==selSite){ selSite=k; drawBody(); } };
$("body").addEventListener("click",e=>selectSite(e.target.closest(".dot")?.dataset.site));
$("sites").addEventListener("focusin",e=>selectSite(e.target.dataset?.k));

/* ---------- athletes ---------- */
function renderAth(){ const sel=$("ath"), keep=cur?.id;
  S.athletes.sort((a,b)=>a.name.localeCompare(b.name));
  sel.innerHTML=S.athletes.length?S.athletes.map(a=>`<option value="${esc(a.id)}">${esc(a.name)}</option>`).join(""):'<option value="">No athletes</option>';
  const pref=keep||S.settings.lastAth||(S.athletes.find(a=>a.consent)||{}).id;
  if(pref&&S.athletes.some(a=>a.id===pref)) sel.value=pref;
  $("athList").tBodies[0].innerHTML=S.athletes.map(a=>`<tr><td><b>${esc(a.name)}</b><br><span class="note">${esc(a.event||"")}${a.junior?" · junior":""}</span></td><td>${a.consent?'<span class="tag good">Consent ✓</span>':'<span class="tag warn">No consent</span>'}</td><td class="n">${S.sessions.filter(s=>s.athleteId===a.id).length} sessions</td><td class="n"><button data-edit="${esc(a.id)}">Edit</button></td></tr>`).join("");
  pick(); }
function pick(){ cur=S.athletes.find(a=>a.id===$("ath").value)||null;
  $("consent").textContent=cur&&!cur.consent?`Body-measurement consent not recorded for ${cur.name} — saving is blocked. Tick it under Athletes → Edit.`:"";
  $("save").disabled=!cur||!cur.consent;
  const ls=mine().filter(x=>x.height).pop(); if(ls&&!$("ht").value) $("ht").value=ls.height;
  renderHist(); calc(); }
$("ath").addEventListener("change",()=>{ $("ht").value=""; lastKey=null; S.settings.lastAth=$("ath").value; persist(); pick(); });
let editing=null;
function openDlg(a){ editing=a; $("dlgT").textContent=a?"Edit athlete":"Add athlete";
  $("aName").value=a?.name||""; $("aEvent").value=a?.event||""; $("aJr").checked=!!a?.junior; $("aCons").checked=!!a?.consent; $("aExp").value=a?.exp||0.14;
  $("bands").innerHTML=PHASES.map(p=>{ const b=a?.bands?.[p]||[]; return `<div class="row" style="margin:6px 0"><span style="width:80px;align-self:center">${p}</span><label class="f">Low<input data-p="${p}" data-i="0" value="${b[0]??""}" inputmode="decimal"></label><label class="f">High<input data-p="${p}" data-i="1" value="${b[1]??""}" inputmode="decimal"></label></div>`; }).join("");
  $("dlg").showModal(); }
$("addAth").addEventListener("click",()=>openDlg(null));
$("athList").addEventListener("click",e=>{ const id=e.target.dataset?.edit; if(id) openDlg(S.athletes.find(a=>a.id===id)); });
$("dlg").addEventListener("close",()=>{ if($("dlg").returnValue!=="ok") return;
  const name=$("aName").value.trim(); if(!name) return;
  const bands={}; document.querySelectorAll("#bands input").forEach(i=>{ (bands[i.dataset.p]??=[null,null])[i.dataset.i]=num(i.value); });
  const body={name,event:$("aEvent").value.trim(),junior:$("aJr").checked,consent:$("aCons").checked,exp:num($("aExp").value)||0.14,bands};
  body.updatedAt=new Date().toISOString();
  if(editing) Object.assign(editing,body); else { const id=name.toLowerCase().replace(/[^a-z0-9]+/g,"-")+"-"+Date.now().toString(36); S.athletes.push({id,...body}); $("ath").value=id; cur={id}; }
  persist(); renderAth(); queueSync(); });

/* ---------- sessions ---------- */
$("save").addEventListener("click",()=>{ const r=calc(); if(!cur?.consent) return;
  if(r.s7==null){ $("warn").textContent="All 7 sites (excluding iliac crest) are needed before saving."; return; }
  const raw={}; SITES.forEach(([k])=>raw[k]=[0,1,2].map(i=>num($(k+i).value)));
  const id=cur.id+"_"+$("date").value;
  const s={id,athleteId:cur.id,athlete:cur.name,date:$("date").value,phase:$("phase").value,height:r.h,mass:r.m,bmi:r.bmi?+r.bmi.toFixed(1):null,s7:+r.s7.toFixed(1),s8:r.s8!=null?+r.s8.toFixed(1):null,lmi:r.L?+r.L.toFixed(3):null,raw,sites:{...vals},saved:new Date().toISOString(),synced:false};
  S.sessions=S.sessions.filter(x=>x.id!==id).concat(s); persist(); renderAth(); toast("Session saved ✓"); queueSync(); });
$("clear").addEventListener("click",()=>{ SITES.forEach(([k])=>[0,1,2].forEach(i=>$(k+i).value="")); $("mass").value=""; calc(); });
function renderHist(){ const h=mine().slice().reverse();
  $("hist").tBodies[0].innerHTML=h.length?h.map(s=>`<tr><td>${esc(s.date)}</td><td>${esc(s.phase)}</td><td class="n">${r1(s.height)}</td><td class="n">${r1(s.mass)}</td><td class="n">${r1(s.bmi)}</td><td class="n">${r1(s.s7)}</td><td class="n">${r1(s.s8)}</td><td class="n">${s.lmi?s.lmi.toFixed(2):"—"}</td><td class="n"><button data-load="${esc(s.id)}">Open</button></td></tr>`).join(""):'<tr><td colspan="9" class="note">No sessions saved for this athlete.</td></tr>';
  drawSpark(); }
$("hist").addEventListener("click",e=>{ const s=S.sessions.find(x=>x.id===e.target.dataset?.load); if(!s) return;
  $("date").value=s.date; $("phase").value=s.phase; $("mass").value=s.mass??""; $("ht").value=s.height??"";
  SITES.forEach(([k])=>[0,1,2].forEach(i=>$(k+i).value=s.raw?.[k]?.[i]??"")); show("measure"); calc(); });
function drawSpark(){ const s=$("spark"), W=s.clientWidth, H=s.clientHeight, d=mine().filter(x=>x.s7!=null); if(!W) return;
  if(!d.length){ s.innerHTML=`<text x="${W/2}" y="${H/2}" text-anchor="middle" fill="var(--mute)" font-size="13">No saved sessions yet</text>`; return; }
  const b=cur?.junior?null:band(cur,$("phase").value), ys=d.map(x=>x.s7).concat(b||[]), lo=Math.min(...ys)*0.9, hi=Math.max(...ys)*1.1, P=26;
  const X=i=>d.length===1?W/2:P+i*(W-2*P)/(d.length-1), Y=v=>H-P-(v-lo)/((hi-lo)||1)*(H-2*P);
  const ls=d.filter(x=>x.lmi), ll=Math.min(...ls.map(x=>x.lmi))*0.995, lh=Math.max(...ls.map(x=>x.lmi))*1.005, YL=v=>H-P-(v-ll)/((lh-ll)||1)*(H-2*P);
  let o=b?`<rect x="0" y="${Y(b[1])}" width="${W}" height="${Y(b[0])-Y(b[1])}" fill="var(--cy)" opacity=".1"/>`:"";
  o+=`<polyline fill="none" stroke="var(--cy)" stroke-width="2.5" points="${d.map((x,i)=>X(i)+","+Y(x.s7)).join(" ")}"/>`;
  if(ls.length>1) o+=`<polyline fill="none" stroke="var(--co)" stroke-width="2" stroke-dasharray="4 3" points="${ls.map(x=>X(d.indexOf(x))+","+YL(x.lmi)).join(" ")}"/>`;
  o+=d.map((x,i)=>`<circle cx="${X(i)}" cy="${Y(x.s7)}" r="4" fill="var(--cy)"/>${W>520||i===d.length-1?`<text x="${X(i)}" y="${Y(x.s7)-9}" text-anchor="middle" font-size="11" fill="var(--ink)">${x.s7.toFixed(1)}</text>`:""}`).join("");
  s.innerHTML=o; }
new ResizeObserver(drawSpark).observe($("spark"));
$("csv").addEventListener("click",async()=>{ const rows=[["athlete","date","phase","height_cm","mass_kg","bmi","sum7","sum8","lmi",...SITES.map(s=>s[1])]].concat(mine().map(s=>[s.athlete,s.date,s.phase,s.height,s.mass,s.bmi,s.s7,s.s8,s.lmi,...SITES.map(([k])=>s.sites?.[k]??"")]));
  try{ await navigator.clipboard.writeText(rows.map(r=>r.join(",")).join("\n")); toast("CSV copied"); }catch{ toast("Copy blocked"); } });

/* ---------- voice (Web Speech API) ---------- */
/* Speech → readings. Tolerant of how Android dictation spells site names and numbers. */
const PHRASES=[["tri",/\b(tri ?ceps?|try ?ceps?|tricep)\b/g],["sub",/\b(sub ?scap\w*|sub ?scapula\w*)\b/g],["bic",/\b(bi ?ceps?|bicep)\b/g],
 ["ili",/\b(il+i?[ae]c( crest)?|il+eac( crest)?|crest)\b/g],["sup",/\b(supra ?spin\w*|super ?spin\w*|supra)\b/g],["abd",/\b(abdom\w*|abdo|abs)\b/g],
 ["thi",/\b((front )?thigh|thai)\b/g],["calf",/\b((medial )?(calf|calves|cough))\b/g],["mass",/\b(body ?mass|mass|weight)\b/g],["ht",/\b(height|tall)\b/g]];
const WORDN={zero:0,oh:0,one:1,two:2,to:2,too:2,three:3,four:4,for:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90,hundred:100};
let lastKey=null;
function wordsToNums(t){ // "eight point two" -> "8.2", "sixty nine point five" -> "69.5", "one seventy eight" -> "178"
  return t.replace(/\b((?:zero|oh|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)(?:[\s-]+(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred))*)\b/g,m=>{
    const out=[]; let curr=null;
    for(const w of m.split(/[\s-]+/)){ const v=WORDN[w];
      if(curr===null){ curr=v===100?100:v; continue; }
      if(v===100) curr=(curr||1)*100;
      else if(curr>0&&curr<10&&v>=10) curr=curr*100+v;                 // "one seventy" -> 170
      else if(curr>=20&&curr%10===0&&v<10&&curr%100!==0) curr+=v;     // "sixty nine" -> 69
      else if(curr>=100&&curr%100===0) curr+=v;                       // "one hundred seventy" -> 170
      else if(curr>=100&&curr%10===0&&v<10) curr+=v;                  // "170 eight" -> 178
      else { out.push(curr); curr=v; } }                              // "eight eight" -> two readings
    if(curr!==null) out.push(curr); return out.join(" "); }); }
function parseSpeech(t){
  t=" "+wordsToNums(t.toLowerCase())+" ";
  t=t.replace(/(\d+)\s*(point|dot|\.)\s*(\d+)/g,"$1.$3").replace(/,/g," ");
  for(const [k,re] of PHRASES) t=t.replace(re,` §${k} `);
  const got={}; let key=lastKey;
  for(const w of t.split(/\s+/)){ if(w.startsWith("§")){ key=w.slice(1); got[key]=got[key]||[]; continue; }
    const n=num(w); if(n!=null&&key){ (got[key]=got[key]||[]).push(n); } }
  for(const [k,v] of Object.entries(got)){ if(!v.length) continue;
    if(k==="mass"||k==="ht"){ $(k).value=v[v.length-1]; continue; }
    let slot=[0,1,2].findIndex(i=>$(k+i).value==="");      // fill the next empty reading for this site
    if(slot<0) slot=0;
    v.slice(0,3).forEach(n=>{ if(slot<3) $(k+slot++).value=n; }); selSite=k; }
  if(key&&key!=="mass"&&key!=="ht") lastKey=key;
  calc(); }
window.jarvisParse=parseSpeech; // handy for testing in the console
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
if(SR){ const rec=new SR(); rec.lang="en-AU"; rec.continuous=true; rec.interimResults=true; let listening=false;
  $("mic").hidden=false;
  rec.onresult=e=>{ for(let i=e.resultIndex;i<e.results.length;i++){ const r=e.results[i]; if(r.isFinal){ $("heard").textContent="Logged: "+r[0].transcript; parseSpeech(r[0].transcript); } else $("heard").textContent="Hearing: "+r[0].transcript; } };
  rec.onend=()=>{ if(listening) try{ rec.start(); }catch{} else $("mic").classList.remove("on"); };
  rec.onerror=e=>{ const m={"not-allowed":"Microphone blocked — allow it for Chrome in Android settings, or type.","service-not-allowed":"Microphone blocked — allow it for Chrome in Android settings, or type.","network":"Voice needs internet (Google speech service). Type readings while offline.","audio-capture":"No microphone found."}[e.error];
    if(m){ listening=false; $("mic").classList.remove("on"); $("micnote").textContent=m; } };
  $("mic").addEventListener("click",()=>{ listening=!listening; $("mic").classList.toggle("on",listening); if(listening) try{ rec.start(); }catch{} else rec.stop(); }); }
$("speak").addEventListener("click",()=>{ if(!("speechSynthesis" in window)) return toast("Speech not supported");
  const r=calc(); const t=`${cur?.name||"Athlete"}. Sum of seven, ${r.s7!=null?r.s7.toFixed(1)+" millimetres":"not complete"}. ${r.L?"Lean mass index "+r.L.toFixed(2)+". ":""}${r.bmi?"B M I "+r.bmi.toFixed(1)+". ":""}${$("bandline").textContent}. ${$("d7").textContent!=="—"?"Change since last session "+$("d7").textContent+" millimetres.":""}`;
  speechSynthesis.cancel(); const u=new SpeechSynthesisUtterance(t); u.lang="en-AU"; speechSynthesis.speak(u); });

/* ---------- Google Sheets sync (Apps Script web app) ---------- */
$("syncUrl").value=S.settings.syncUrl||""; $("syncKey").value=S.settings.syncKey||"";
$("saveSync").addEventListener("click",()=>{ const u=$("syncUrl").value.trim(); if(u&&!/^https:\/\/script\.google(usercontent)?\.com\//.test(u)) return toast("URL must start with https://script.google.com/");
  if(u&&!/\/exec(\?.*)?$/.test(u)){ $("syncStatus").textContent="✗ That isn't the Web app URL. In Apps Script: Deploy → Manage deployments → copy the URL that ends in /exec (not the editor link or a /dev URL)."; return; } S.settings.syncUrl=u; S.settings.syncKey=$("syncKey").value.trim(); persist(); toast("Sync settings saved"); syncNow(true); });
$("syncNow").addEventListener("click",()=>syncNow(true));
let syncing=false, syncTimer=null;
const queueSync=()=>{ clearTimeout(syncTimer); syncTimer=setTimeout(syncNow,800); };
async function syncNow(manual){ const url=S.settings.syncUrl; const pend=S.sessions.filter(s=>!s.synced);
  if(!url){ $("syncStatus").textContent="No sync URL set — data is on this phone only."; return; }
  if(!S.settings.syncKey){ $("syncStatus").textContent="Add the sync passcode (Settings) — the sheet now refuses requests without it."; return; }
  if(syncing) return; if(!navigator.onLine){ $("syncStatus").textContent=`Offline — ${pend.length} session(s) waiting.`; return; }
  syncing=true; $("syncStatus").textContent="Syncing…";
  const body=JSON.stringify({key:S.settings.syncKey,athletes:S.athletes.map(({id,name,event,junior,consent,bands,exp,updatedAt})=>({id,name,event,junior,consent,bands,exp,updatedAt:updatedAt||"2000-01-01T00:00:00.000Z"})),sessions:pend.map(({synced,...s})=>s)});
  const done=msg=>{ pend.forEach(s=>s.synced=true); S.settings.lastSync=new Date().toISOString(); persist(); $("syncStatus").textContent=msg; if(manual) toast("Synced to Google Sheets"); };
  try{
    // text/plain POST is a "simple" request, so the Apps Script reply can be read and checked.
    const r=await fetch(url,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body,redirect:"follow"});
    const txt=await r.text(); let j=null; try{ j=JSON.parse(txt); }catch{}
    if(j&&j.error==="passcode"){ $("syncStatus").textContent="✗ Wrong or missing passcode. It must match JARVIS_KEY in the Apps Script project's Script properties."; syncing=false; return; }
    if(j&&j.ok){ done(`✓ Sent ${pend.length} session(s)`); await pull(url,manual,pend.length); }
    else if(/accounts\.google\.com|ServiceLogin|Sign in/i.test(txt)) $("syncStatus").textContent="✗ Google asked for a sign-in. In Apps Script: Deploy → Manage deployments → edit → Who has access: Anyone (not 'Anyone with Google account') → Deploy.";
    else if(/Script function not found: doPost/i.test(txt)) $("syncStatus").textContent="✗ The script has no doPost. Paste the full google-sheets-sync.gs code, Save, then Deploy → New deployment.";
    else $("syncStatus").textContent="✗ The sheet replied with an error: "+txt.replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim().slice(0,220);
  }catch(err){
    // Could not read the reply (network or browser block): fall back to a blind send so data still goes out.
    try{ await fetch(url,{method:"POST",mode:"no-cors",headers:{"Content-Type":"text/plain;charset=utf-8"},body}); done(`Sent ${pend.length} session(s), but the sheet's reply couldn't be read. Check the Sessions/Athletes tabs.`); }
    catch{ $("syncStatus").textContent=`✗ Sync failed (no connection to Google). ${pend.length} session(s) waiting; will retry.`; }
  }
  syncing=false; }
/* Pull everything from the sheet and merge: newest copy of each athlete/session wins. */
async function pull(url,manual,sent){
  try{
    const r=await fetch(url+(url.includes("?")?"&":"?")+"key="+encodeURIComponent(S.settings.syncKey||"")+"&t="+Date.now()); const txt=await r.text(); let j=null; try{ j=JSON.parse(txt); }catch{}
    if(!j||!j.ok){ $("syncStatus").textContent=/doGet/i.test(txt)?"✓ Sent to sheet, but cloud download isn't set up: paste the new sync script and deploy a New version (see README).":"✓ Sent, but download failed: "+(j?.error||txt.replace(/<[^>]+>/g," ").trim().slice(0,160)); return; }
    let addA=0,addS=0;
    for(const ra of j.athletes){ const la=S.athletes.find(a=>a.id===ra.id);
      if(!la){ S.athletes.push({...ra}); addA++; }
      else if((ra.updatedAt||"")>(la.updatedAt||"")){ Object.assign(la,ra); addA++; } }
    for(const rs of j.sessions){ const ls=S.sessions.find(s=>s.id===rs.id);
      if(!rs.raw||!Object.keys(rs.raw).length) rs.raw=Object.fromEntries(Object.entries(rs.sites||{}).map(([k,v])=>[k,[v,null,null]]));
      if(!ls){ S.sessions.push({...rs,synced:true}); addS++; }
      else if(ls.synced&&(rs.saved||"")>(ls.saved||"")){ Object.assign(ls,rs,{synced:true}); addS++; } }
    S.settings.lastSync=new Date().toISOString(); persist(); renderAth();
    $("syncStatus").textContent=`✓ In sync with the cloud · sent ${sent} session(s), received ${addS} session(s) and ${addA} athlete update(s) · ${new Date().toLocaleString()}`;
    if(manual) toast("Cloud sync complete");
  }catch{ $("syncStatus").textContent="✓ Sent, but couldn't download from the sheet (no connection). Will retry."; }
}
window.addEventListener("online",()=>syncNow());
document.addEventListener("visibilitychange",()=>{ if(!document.hidden) syncNow(); });

/* ---------- backup ---------- */
$("exp").addEventListener("click",()=>{ const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([JSON.stringify(S,null,1)],{type:"application/json"})); a.download=`jarvis-backup-${today()}.json`; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),2000); });
$("imp").addEventListener("change",async e=>{ const f=e.target.files[0]; if(!f) return;
  try{ const d=JSON.parse(await f.text()); if(!Array.isArray(d.athletes)||!Array.isArray(d.sessions)) throw 0;
    const ids=new Set(S.sessions.map(s=>s.id)); d.sessions.forEach(s=>{ if(!ids.has(s.id)) S.sessions.push(s); });
    d.athletes.forEach(a=>{ if(!S.athletes.some(x=>x.id===a.id)) S.athletes.push(a); });
    persist(); renderAth(); toast("Backup imported"); }catch{ toast("Not a Jarvis backup file"); } e.target.value=""; });

/* ---------- tabs ---------- */
function show(t){ document.querySelectorAll("main>section").forEach(s=>s.hidden=s.id!=="tab-"+t);
  document.querySelectorAll("nav button").forEach(b=>b.classList.toggle("on",b.dataset.tab===t)); if(t==="history") drawSpark(); window.scrollTo(0,0);
  document.dispatchEvent(new CustomEvent("jarvis-tab",{detail:t})); }
document.querySelectorAll("nav button").forEach(b=>b.addEventListener("click",()=>show(b.dataset.tab)));
document.addEventListener("jarvis-show",e=>show(e.detail));
$("fullGuide").addEventListener("click",()=>window.jarvisOpenGuide?.(selSite));

renderAth(); syncNow();
if("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(()=>{});
}
