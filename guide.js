/* Jarvis — ISAK site marking reference. Original diagrams; wording paraphrased for coaching use.
   Always defer to the current ISAK manual and your accreditation training. */
{
const CO="var(--co)", CY="var(--cy)", OUT='fill="var(--skin)" stroke="var(--mute)" stroke-width="1.5"';
const dot=(x,y,c,r=5)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const site=(x,y)=>`<circle cx="${x}" cy="${y}" r="11" fill="none" stroke="${CY}" stroke-width="2"/>${dot(x,y,CY,6)}`;
const dash=(x1,y1,x2,y2,c=CY)=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="1.6" stroke-dasharray="5 4"/>`;
const solid=(x1,y1,x2,y2,c=CO)=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="2.2"/>`;
// fold direction: a double-headed bar centred on the site
const fold=(x,y,deg)=>{const r=deg*Math.PI/180,dx=Math.cos(r)*22,dy=Math.sin(r)*22;return `<line x1="${x-dx}" y1="${y-dy}" x2="${x+dx}" y2="${y+dy}" stroke="${CY}" stroke-width="3" stroke-linecap="round" opacity=".55"/>`;};
// label with leader: from point (px,py) to text at (tx,ty)
const lab=(px,py,tx,ty,t,s,anc="start")=>`<line x1="${px}" y1="${py}" x2="${tx+(anc==="start"?-4:4)}" y2="${ty}" stroke="var(--mute)" stroke-width=".8" stroke-dasharray="3 3"/><text x="${tx}" y="${ty-2}" text-anchor="${anc}" font-size="14" font-weight="700" fill="var(--ink)">${t}</text>${s?`<text x="${tx}" y="${ty+15}" text-anchor="${anc}" font-size="12" fill="var(--mute)">${s}</text>`:""}`;
const cap=(x,y,t)=>`<text x="${x}" y="${y}" text-anchor="middle" font-size="12" fill="var(--mute)">${t}</text>`;
const svg=(body,h=340)=>`<svg viewBox="0 0 380 ${h}" role="img" style="width:100%;height:auto;display:block">${body}</svg>`;

/* shared drawings */
const arm=(focus)=>svg(`<g transform="translate(0 40)"><path d="M95 45Q125 20 158 45Q178 170 160 300L92 300Q74 170 95 45Z" ${OUT}/>
  ${solid(125,50,125,292)}${dash(64,170,188,170)}${dot(125,50,CO)}${dot(125,292,CO)}${dot(125,170,CO)}
  ${focus==="bic"?site(174,170)+fold(174,170,90):dot(174,170,CY,4)}${focus==="tri"?site(78,170)+fold(78,170,90):dot(78,170,CY,4)}
  ${lab(131,50,212,50,"Acromiale","Top edge of shoulder bone")}
  ${lab(131,167,212,126,"Midpoint","Half of acromiale–radiale")}
  ${focus==="bic"?lab(186,174,212,206,"Biceps site","Most anterior point"):lab(66,166,16,-22,"Triceps site","Most posterior point")}
  ${lab(131,292,212,292,"Radiale","Top of radius head")}
  ${cap(80,330,"Back")}${cap(170,330,"Front")}</g>`,380);
const trunkF=(inner)=>svg(`<path d="M40 40Q40 30 60 28L180 28Q200 30 200 40L204 200Q206 250 196 300L44 300Q34 250 36 200Z" ${OUT}/>
  <line x1="120" y1="28" x2="120" y2="300" stroke="var(--mute)" stroke-width=".8" stroke-dasharray="2 4"/>
  <path d="M36 205Q44 188 56 192Q76 205 88 242" fill="none" stroke="var(--mute)" stroke-width="1.5"/>
  ${inner}${cap(120,322,"Front view · athlete's right side on your left")}`);
const GUIDES=[
{k:"tri",n:1,title:"Triceps",
 pos:"Standing relaxed, right arm hanging by the side with the elbow straight (forearm position as per your ISAK manual).",
 marks:["Acromiale: the top outer edge of the acromion (shoulder tip).","Radiale: the top of the head of the radius, on the outside of the elbow."],
 steps:["Measure acromiale → radiale with a segmometer or straight tape.","Halve the distance and mark the mid-acromiale–radiale point on the side of the arm.","Project a short horizontal line from that mark around to the back of the arm.","Triceps site = the most posterior point of the arm on that line (look from the side)."],
 fold:"Vertical, parallel to the long axis of the arm.",
 errors:["Arm tensed or elbow bent while marking.","Site drifting to the inner or outer side instead of directly behind.","Fold taken at an angle."],
 svg:()=>arm("tri")},
{k:"sub",n:2,title:"Subscapular",
 pos:"Standing relaxed, arms hanging by the sides. If the scapula is hard to find, have the athlete place the arm behind the back briefly, find the angle, then relax again.",
 marks:["Subscapulare: the lowest tip of the inferior angle of the scapula."],
 steps:["Palpate along the medial border of the scapula down to its lowest tip and mark it.","From that tip, measure 2 cm along a line running outwards and downwards at 45°.","Mark the site at the 2 cm point."],
 fold:"Oblique, running down and out at about 45° (along the natural skin fold line).",
 errors:["Measuring on the angle itself instead of 2 cm away.","Fold taken vertically or horizontally instead of at 45°.","Shoulders elevated or arms not relaxed."],
 svg:()=>svg(`<path d="M30 40Q40 26 70 24L210 24Q232 28 236 50L232 320L34 320Z" ${OUT}/>
   <line x1="80" y1="24" x2="80" y2="320" stroke="var(--mute)" stroke-width="1" stroke-dasharray="2 4"/>
   <path d="M100 58L196 50L150 190Z" fill="none" stroke="var(--mute)" stroke-width="1.5"/>
   ${dot(150,190,CO)}${dash(150,190,196,236)}${site(168,208)}${fold(168,208,45)}
   ${lab(144,192,16,250,"Subscapulare","Lowest tip of scapula","start")}
   ${lab(178,214,246,170,"Subscapular site","2 cm down-out at 45°")}
   ${cap(80,338,"Spine")}${cap(240,338,"Back view · right scapula")}`,350)},
{k:"bic",n:3,title:"Biceps",
 pos:"Standing relaxed, right arm hanging by the side with the elbow straight (forearm position as per your ISAK manual).",
 marks:["Acromiale and radiale — same landmarks as triceps.","Use the same mid-acromiale–radiale line."],
 steps:["Use the mid-acromiale–radiale mark you made for triceps.","Project the horizontal line around to the front of the arm.","Biceps site = the most anterior point of the arm on that line (look from the side)."],
 fold:"Vertical, parallel to the long axis of the arm.",
 errors:["Marking a new midpoint instead of using the triceps level.","Site placed over the inner arm instead of the front.","Pinching too deep and catching muscle — roll the fold to be sure."],
 svg:()=>arm("bic")},
{k:"ili",n:4,title:"Iliac crest",
 pos:"Standing, right arm moved across the chest (or abducted) so the side of the trunk is clear.",
 marks:["Ilio-axilla line: an imaginary vertical line from the middle of the armpit down the side of the trunk.","Iliocristale: the highest point of the iliac crest on that line."],
 steps:["Find the iliac crest with your fingers and follow it to the side of the trunk.","Mark the highest point of the crest where it meets the ilio-axilla line.","The site is immediately above that mark."],
 fold:"Runs slightly downwards towards the front, following the natural fold line.",
 errors:["Site too far forward (that becomes supraspinale) or too far back.","Fold taken below the crest instead of just above it.","Arm still hanging and getting in the way."],
 svg:()=>trunkF(`${dash(40,40,40,290)}${dot(44,192,CO)}${site(46,176)}${fold(46,176,15)}
   ${lab(46,60,216,62,"Ilio-axilla line","Down from mid-armpit")}
   ${lab(50,194,216,240,"Iliocristale","Top of crest on that line")}
   ${lab(58,172,216,150,"Iliac crest site","Just above the crest")}`)},
{k:"sup",n:5,title:"Supraspinale",
 pos:"Standing relaxed, arms by the sides.",
 marks:["Iliospinale: the lowest point of the front iliac spine (ASIS) — have the athlete lift the heel to let the hip relax if it is hard to feel.","Anterior axillary border: the top of the front armpit fold.","The level of the iliocristale (from the iliac crest site)."],
 steps:["Imagine a line from the iliospinale up to the anterior axillary border.","Imagine a horizontal line at the level of the iliocristale.","Supraspinale site = where those two lines cross."],
 fold:"Runs medially downwards at about 45°, following the natural fold.",
 errors:["Confusing it with the iliac crest site (supraspinale is further forward).","Fold taken vertically.","Wrong ASIS point — use its lowest tip."],
 svg:()=>trunkF(`${solid(88,242,62,62)}${dot(88,242,CO)}${dot(62,62,CO)}${dash(36,196,150,196)}${site(81,196)}${fold(81,196,135)}
   ${lab(66,62,216,62,"Anterior axillary border","Front armpit fold")}
   ${lab(150,196,216,150,"Iliocristale level","Horizontal line")}
   ${lab(92,200,216,206,"Supraspinale site","Where the lines cross")}
   ${lab(92,244,216,266,"Iliospinale","Lowest tip of ASIS")}`)},
{k:"abd",n:6,title:"Abdominal",
 pos:"Standing relaxed, breathing normally. Take the reading at the end of a normal breath out.",
 marks:["Omphalion: the centre of the navel."],
 steps:["Locate the centre of the navel.","Measure 5 cm horizontally to the athlete's right.","Mark the site at that point."],
 fold:"Vertical.",
 errors:["Taking the fold from the edge of the navel instead of 5 cm out.","Athlete holding their breath or bracing the abdomen.","Fold taken horizontally."],
 svg:()=>trunkF(`${dot(120,200,CO)}${solid(120,200,95,200,CO)}${site(95,200)}${fold(95,200,90)}
   ${lab(124,198,216,170,"Omphalion","Centre of the navel")}
   ${lab(100,206,216,232,"Abdominal site","5 cm to athlete's right")}`)},
{k:"thi",n:7,title:"Front thigh",
 pos:"Seated on the front edge of a box, trunk upright, knee bent to 90°, foot flat.",
 marks:["Inguinal point: where the inguinal fold crosses the midline of the front thigh.","Anterior patella: the top (superior) edge of the kneecap on the midline."],
 steps:["Measure from the inguinal point to the top of the kneecap along the front of the thigh.","Mark the midpoint on the front midline of the thigh.","If the fold is hard to hold, the athlete lifts the thigh with both hands under it, or an assistant raises the skin with two hands."],
 fold:"Vertical, parallel to the long axis of the thigh.",
 errors:["Knee not at 90°.","Site on the outer thigh instead of the front midline.","Caliper slipping on a tight fold — re-grip and re-measure."],
 svg:()=>svg(`<path d="M40 110Q40 92 66 92L262 102Q290 108 288 132L288 300L248 300L246 162L66 168Q40 168 40 140Z" ${OUT}/>
   <rect x="28" y="168" width="220" height="14" rx="3" fill="none" stroke="var(--mute)" stroke-width="1"/>
   ${solid(72,96,250,104)}${dot(72,96,CO)}${dot(250,104,CO)}${site(161,100)}${fold(161,100,0)}
   ${lab(72,92,20,40,"Inguinal point","Hip crease, front midline")}
   ${lab(161,110,120,222,"Front thigh site","Midpoint of the two")}
   ${lab(252,100,228,64,"Top of patella","Upper edge")}
   ${cap(150,270,"Seated side view · knee at 90°")}`,290)},
{k:"calf",n:8,title:"Medial calf",
 pos:"Seated or standing with the right foot on a box, knee at 90°, calf relaxed.",
 marks:["Level of the maximum calf girth (find it with a tape, moving up and down).","Medial (inner) side of the calf at that level."],
 steps:["Find the level of greatest calf girth and mark it.","Mark the site on the most medial point of the calf at that level."],
 fold:"Vertical.",
 errors:["Site taken on the back of the calf instead of the inner side.","Not at the level of maximum girth.","Calf tensed — keep the foot relaxed on the box."],
 svg:()=>svg(`<path d="M96 30L156 30Q172 90 170 140Q168 200 150 250L140 300L112 300L104 250Q92 200 92 140Q92 80 96 30Z" ${OUT}/>
   ${dash(70,130,196,130)}<ellipse cx="131" cy="130" rx="40" ry="7" fill="none" stroke="${CO}" stroke-width="1.6"/>${site(170,130)}${fold(170,130,90)}
   ${lab(92,130,10,292,"Max girth","Find with a tape","start")}
   ${lab(182,132,216,150,"Medial calf site","Inner side at max girth")}
   ${cap(150,22,"Front view · right leg (inner side on your right)")}`,320)},
];
const EXTRA=[
{title:"Stretch stature (height)",steps:["Barefoot, heels together, heels, buttocks and upper back touching the stadiometer.","Head in the Frankfort plane (ear canal level with the lower edge of the eye socket).","Ask for a deep breath in and hold; apply a gentle upward lift under the jaw while the headboard comes down firmly.","Record to the nearest 0.1 cm at the end of the breath in."]},
{title:"Body mass",steps:["Minimal clothing, ideally the morning after voiding and before eating.","Calibrated scale on a hard, level floor.","Athlete stands still in the centre, looking ahead.","Record to the nearest 0.1 kg; note time and conditions so repeat tests match."]},
{title:"General skinfold technique",steps:["Mark all sites on the right side before measuring.","Grasp the fold 1 cm from the mark, thumb and finger in line with the fold direction; caliper faces 1 cm from the fingers, at mid-fold depth.","Read 2 seconds after full caliper pressure.","Measure every site in order, then repeat the full set; take a 3rd set where two readings differ by more than 5%."]}];

const CHECKS={
 tri:{f:[["L","Acromiale → radiale length (cm)"],["m","Acromiale → your mark (cm)"]],c:v=>[v.L/2,v.m,"cm",0.5,1.0,"Mark should be at half the acromiale–radiale length."]},
 bic:{f:[["L","Acromiale → radiale length (cm)"],["m","Acromiale → your mark (cm)"]],c:v=>[v.L/2,v.m,"cm",0.5,1.0,"Biceps uses the same midpoint level as triceps."]},
 sub:{f:[["m","Inferior angle → your mark (cm)"]],c:v=>[2,v.m,"cm",0.3,0.6,"Site is 2 cm from the inferior angle, along the 45° line."]},
 abd:{f:[["m","Navel centre → your mark (cm)"]],c:v=>[5,v.m,"cm",0.3,0.6,"Site is 5 cm horizontally from the centre of the navel."]},
 thi:{f:[["L","Inguinal point → top of patella (cm)"],["m","Inguinal point → your mark (cm)"]],c:v=>[v.L/2,v.m,"cm",0.5,1.0,"Mark should be at half the inguinal–patella length."]},
 calf:{f:[["G","Largest calf girth found (cm)"],["m","Girth at your mark (cm)"]],c:v=>[v.G,v.m,"cm",0.2,0.5,"Mark should sit at the level of maximum girth."]},
 ili:{note:"Landmark-only site (no tape check). Palpate the crest, then use Camera → Check my mark to catch big errors."},
 sup:{note:"Landmark-only site (no tape check). Re-check both lines cross at iliocristale level, then use Camera → Check my mark."}};
const chkHtml=g=>{const c=CHECKS[g.k];if(!c)return"";if(c.note)return`<div class="chk"><h3 style="margin-top:0">Check your mark</h3><p class="note">${c.note}</p></div>`;
 return`<div class="chk" data-chk="${g.k}"><h3 style="margin-top:0">Check your mark (tape)</h3><div class="row">${c.f.map(([id,l])=>`<label class="f">${l}<input data-f="${id}" inputmode="decimal"></label>`).join("")}</div><p class="chkres note">Enter the tape measurements.</p></div>`;};
const esc=s=>String(s).replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));
const li=a=>`<ul class="nut">${a.map(x=>`<li>${esc(x)}</li>`).join("")}</ul>`;
const card=g=>`<div class="card" id="guide-${g.k}">
  <h2>${g.n}. ${g.title}</h2>
  <div class="gfig">${g.svg()}</div>
  <p class="legend"><span style="color:var(--co)">●</span> landmark &nbsp; <span style="color:var(--cy)">◎</span> site &nbsp; <span style="color:var(--cy);opacity:.6">━</span> fold direction</p>
  <h3>Athlete position</h3><p>${esc(g.pos)}</p>
  <h3>Landmarks</h3>${li(g.marks)}
  <h3>How to mark</h3><ol>${g.steps.map(s=>`<li>${esc(s)}</li>`).join("")}</ol>
  <h3>Fold</h3><p>${esc(g.fold)}</p>
  <h3>Common errors</h3>${li(g.errors)}
  ${chkHtml(g)}
</div>`;
document.getElementById("guideList").innerHTML=
  `<div class="card"><h2>ISAK site guide</h2><p class="note">Right side of the body. Original diagrams for quick reference — always follow the current ISAK manual and your accreditation training.</p>
   <div class="row" style="gap:6px">${GUIDES.map(g=>`<button data-jump="${g.k}">${g.n}. ${g.title}</button>`).join("")}<button data-jump="extra">Stature, mass, technique</button></div></div>`
  +GUIDES.map(card).join("")
  +`<div id="guide-extra">${EXTRA.map(e=>`<div class="card"><h2>${esc(e.title)}</h2><ol>${e.steps.map(s=>`<li>${esc(s)}</li>`).join("")}</ol></div>`).join("")}</div>`;
document.getElementById("guideList").addEventListener("input",e=>{const box=e.target.closest("[data-chk]");if(!box)return;
  const c=CHECKS[box.dataset.chk],v={};box.querySelectorAll("input").forEach(i=>v[i.dataset.f]=parseFloat(i.value.replace(",",".")));
  const out=box.querySelector(".chkres");if(Object.values(v).some(x=>!isFinite(x))){out.className="chkres note";out.textContent="Enter the tape measurements.";return;}
  const [exp,got,u,ok,warn,why]=c.c(v),err=got-exp,a=Math.abs(err);
  out.className="chkres verdict "+(a<=ok?"ok":a<=warn?"warn":"bad");
  out.innerHTML="";const b=document.createElement("b");b.textContent=a<=ok?`✓ Correct — ${a.toFixed(1)} ${u} off`:a<=warn?`Close — ${err>0?"+":""}${err.toFixed(1)} ${u}`:`Re-mark — ${err>0?"+":""}${err.toFixed(1)} ${u}`;
  out.append(b,document.createTextNode(` Expected ${exp.toFixed(1)} ${u}, measured ${got.toFixed(1)} ${u}. ${why} (Jarvis tolerance: ±${ok} ${u} OK, ±${warn} ${u} close.)`));});
document.getElementById("guideList").addEventListener("click",e=>{const k=e.target.dataset?.jump;if(k)document.getElementById("guide-"+k)?.scrollIntoView({behavior:"smooth"});});
window.jarvisOpenGuide=k=>{document.dispatchEvent(new CustomEvent("jarvis-show",{detail:"guide"}));setTimeout(()=>document.getElementById("guide-"+k)?.scrollIntoView(),60);};
}
