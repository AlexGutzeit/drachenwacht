// Druckwelle beim Zusammenprall der Tornados (Claude 25.12.2026, Alex: „die Drachen, je nach Abstand zur Druckwelle unterschiedlich stark weg gedrückt“).
// Ohne Browser: Stoß nimmt mit dem Abstand ab, kommt mit der sichtbaren Front an, trifft je Welle einmal, richtet keinen Schaden an; der Mehrspieler-Server
// hält einen weggedrückten Drachen nicht für einen Teleport.   node test/druckwelle.mjs
import "../server/umgebung.mjs";
import { createRequire } from "node:module"; import { spawn } from "node:child_process"; import { setTimeout as pause } from "node:timers/promises";
const THREE = await import("three"); const { erzeugeKern } = await import("../spiel/js/kern.js"); const { wellenRadius, stossTempo } = await import("../spiel/js/druckwelle.js");
console.warn = () => {};
let ok = 0, schlecht = 0; const pruefe = (n, b, i = "") => { b ? ok++ : schlecht++; console.log(`${b ? "OK  " : "FAIL"} ${n} ${i}`); };
const DT = 1 / 60, HOCH = 60;
const kernNeu = () => { const k = erzeugeKern({ szene: new THREE.Scene(), seed: 3 }); k.starteRunde({ modus: "stadt", art: "wasser", schwierigkeit: "normal", ohneSpieler: true, dauer: 900 }); k.ki.pausiere(true); return k; };
const setze = (d, x, y, z, kurs = 0) => { d.phase = "flug"; d.lebt = true; d.schutzBis = 0; d.flug.setze({ pos: [x, y, z], kurs, tempo: 0 }); d.gruppe.position.set(x, y, z); };
const probe = (k) => k.verwaltung.drachen.find(d => !d.unverwundbar);      // der erste ist der unsichtbare Zuschauer (geschützt)
// letzte Rückgabe der Flugphysik (Lage des Körpers)
const lagen = new WeakMap(); const letzte = (d) => { if (!lagen.has(d)) { const alt = d.flug.aktualisiere; d.flug.aktualisiere = (...a) => { const r = alt(...a); lagen.set(d, r); return r; }; lagen.set(d, d.flug.aktualisiere(0, { kurve: 0, nicken: 0 })); } return lagen.get(d); };
const zuTornados = (k) => { const m = k.stadt.markt; k.tornadoSys.erzeuge("wasser", 1, { x: m.x - 9, z: m.z }); k.tornadoSys.erzeuge("feuer", 1, { x: m.x + 9, z: m.z }); k.tornadoSys.setzeTempo?.("wasser", 0); k.tornadoSys.setzeTempo?.("feuer", 0); };

// ---- Abstand, Zeitpunkt, Richtung: je Lauf ein Drache in anderer Entfernung, verglichen mit demselben Lauf ohne Stoß
const lauf = (ab, stoss = true, { winkel = 2.2, sek = 4, kurs = 0, surfen = false, unverwundbar = false } = {}) => {
  const k = kernNeu(), m = k.stadt.markt, d = probe(k); k.verwaltung.drachen.filter(x => x !== d).forEach((x, i) => { setze(x, m.x + 900 + i * 30, 200, m.z + 900); });
  const x = m.x + Math.cos(winkel) * ab, z = m.z + Math.sin(winkel) * ab; setze(d, x, HOCH, z, kurs); d.gesundheit = 100;
  const rufe = []; k.tornadoSys.setzeStossCb((o, v) => { if (o === d) rufe.push(v); }); const echt = d.flug.stosse, echtS = d.flug.surfe; if (!stoss) { d.flug.stosse = () => {}; d.flug.surfe = () => true; } else if (!surfen) d.flug.surfe = () => false;
  zuTornados(k); let an = null, front = null, welle = null; const kipp = { roll: 0, nick: 0 }; const blick = new THREE.Vector3(); let blickFertig = false;
  for (let i = 0; i < sek * 60; i++) { if (unverwundbar) d.unverwundbar = true; const w0 = k.tornadoSys.druckwellen()[0], da = w0 && wellenRadius(w0.alt, w0.wucht) > Math.hypot(ab, HOCH - w0.y - 12) - 5; if (!da) setze(d, x, HOCH, z, kurs);      // bis kurz vor dem Eintreffen an der Stelle halten, sonst fliegt er der langsamer werdenden Front davon
    const vor = d.flug.gruppePos.clone(); k.schritt(DT); const w = k.tornadoSys.druckwellen()[0]; if (w && !welle) welle = { x: w.x, y: w.y, z: w.z };
    if (rufe.length && an === null) { an = w.alt; front = wellenRadius(w.alt, w.wucht); front -= Math.hypot(vor.x - w.x, vor.y - w.y - 12, vor.z - w.z); } const l = letzte(d); if (!blickFertig) { blick.set(Math.sin(l.yaw), 0, Math.cos(l.yaw)); blickFertig = true; } if (rufe.length) { if (Math.abs(l.rollwinkel) > Math.abs(kipp.roll)) kipp.roll = l.rollwinkel; if (Math.abs(l.pitchKoerper) > Math.abs(kipp.nick)) kipp.nick = l.pitchKoerper; } }
  d.flug.stosse = echt; d.flug.surfe = echtS; return { p: d.flug.gruppePos.clone(), rufe, an, front, welle, ges: d.gesundheit, wellen: k.tornadoSys.statistik().wellen, kipp, blick };
};
{ const E = [70, 110, 150, 185], W = E.map(ab => { const a = lauf(ab), o = lauf(ab, false); return { ab, weg: a.p.distanceTo(o.p), aussen: Math.hypot(a.p.x - a.welle.x, a.p.z - a.welle.z) - Math.hypot(o.p.x - a.welle.x, o.p.z - a.welle.z), a }; });
  pruefe("je näher, desto weiter weggedrückt", W.every((w, i) => !i || w.weg < W[i - 1].weg * 0.8), W.map(w => `${w.ab} m → ${w.weg.toFixed(0)} m`).join(", "));
  pruefe("dicht dran deutlich, am Rand kaum", W[0].weg > 25 && W[3].weg < 6, "");
  pruefe("nach außen gedrückt", W.slice(0, 3).every(w => w.aussen > w.weg * 0.6), W.map(w => w.aussen.toFixed(0)).join(", "));
  pruefe("der Stoß kommt mit der sichtbaren Front an (≤ 4 m)", W.every(w => w.a.front === null || Math.abs(w.a.front) <= 4), W.map(w => `${w.ab} m: nach ${w.a.an?.toFixed(2)} s, Abweichung ${w.a.front?.toFixed(1)} m`).join("; "));
  pruefe("weiter weg kommt er später an", W.slice(0, 3).every((w, i) => !i || w.a.an > W[i - 1].a.an));
  pruefe("genau ein Stoß je Welle", W.slice(0, 3).every(w => w.a.rufe.length === w.a.wellen), W.map(w => `${w.a.rufe.length}/${w.a.wellen}`).join(" "));
  pruefe("kein Schaden durch die Druckwelle", W[1].a.ges === 100, String(W[1].a.ges)); }
{ const a = lauf(110, true, { unverwundbar: true }); pruefe("wer geschützt ist, bleibt verschont", a.rufe.length === 0); }
pruefe("außerhalb der Reichweite nichts", stossTempo(250, 1) === 0 && stossTempo(160, 0.75) === 0);

// ---- Richtung (Alex 25.12.): von der Seite weggedrückt, von vorn angehoben, von hinten vorangeschoben. Der Drache steht 80 m östlich des Aufpralls; die Welle läuft nach Osten.
{ const R = {}; for (const [n, kurs] of [["a", 0], ["b", 90], ["c", 180], ["d", 270]]) { const a = lauf(80, true, { winkel: 0, kurs, sek: 2.2 }), o = lauf(80, false, { winkel: 0, kurs, sek: 2.2 }); const vor = a.blick.x; R[n] = { vor, dx: a.p.x - o.p.x, dy: a.p.y - o.p.y, roll: a.kipp.roll, nick: a.kipp.nick }; }
  const L = Object.values(R), vorn = L.find(r => r.vor < -0.9), hinten = L.find(r => r.vor > 0.9), seite = L.filter(r => Math.abs(r.vor) < 0.1), z = r => `dx ${r.dx.toFixed(0)} m, dy ${r.dy.toFixed(0)} m, Rollen ${r.roll.toFixed(2)}, Nicken ${r.nick.toFixed(2)}`;
  pruefe("von vorn: deutlich angehoben, Kopf hoch", vorn.dy > 12 && vorn.dy > hinten.dy * 2 && vorn.nick > 0.35, z(vorn));
  pruefe("von hinten: vorangeschoben, kaum angehoben", hinten.dx > 20 && hinten.dx > vorn.dx && hinten.nick < 0 && hinten.nick > -0.3, z(hinten));
  pruefe("von der Seite: weggedrückt und gekippt, links und rechts gegengleich", seite.length === 2 && seite.every(r => r.dx > 20 && Math.abs(r.roll) > 0.4) && seite[0].roll * seite[1].roll < 0, seite.map(z).join(" | ")); }

// ---- Surfen (Alex 25.12.): wer vom Aufprall wegfliegt, reitet auf der Front; wer wegdreht, fällt herunter; wer quer oder entgegen fliegt, surft gar nicht erst
{ const ritt = (abweichung, lenke = () => 0, start = 60, boost = false) => { const k = kernNeu(), m = k.stadt.markt, d = probe(k); k.verwaltung.drachen.filter(x => x !== d).forEach((x, i) => setze(x, m.x + 900 + i * 30, 200, m.z + 900));
    const kurs = ((-(Math.PI / 2 + abweichung) * 180 / Math.PI) % 360 + 360) % 360; let da = false, dauer = 0, maxAb = 0, n = 0, tief = 0, zeit = 0, seit = 0, quer = 0; 
    d.eingabeFn = () => ({ nicken: 0, kurve: da ? lenke(dauer, zeit, d) : 0, rolle: 0, looping: false, boost: da && boost, spucken: false }); zuTornados(k); let p0 = null;
    for (let i = 0; i < 6 * 60; i++) { const w = k.tornadoSys.druckwellen()[0]; if (!da && !(w && wellenRadius(w.alt, w.wucht) > start - 5)) { setze(d, m.x + start, 45, m.z, kurs); d.flug.setze({ pos: [m.x + start, 45, m.z], kurs, tempo: 25 }); } else if (!da) { da = true; p0 = d.flug.gruppePos.clone(); } k.schritt(DT); if (da) { zeit += DT; quer = d.flug.gruppePos.x - p0.x; }
      if (d.flug.surft()) { if (!seit) seit = zeit; dauer += DT; const p = d.flug.gruppePos; if (w) { const a = Math.hypot(p.x - w.x, p.y - w.y - 12, p.z - w.z) - wellenRadius(w.alt, w.wucht); if (dauer > 0.6) maxAb = Math.max(maxAb, Math.abs(a)); } if (p.y < k.welt.hohen.hill(p.x, p.z) + 3) tief++; n++; } }
    return { dauer, seit, quer, ruhe: d.flug.stoss().length(), maxAb, tief, weit: d.flug.gruppePos.distanceTo(p0), surfer: k.tornadoSys.statistik().surfer }; };
  const z = r => `${r.dauer.toFixed(1)} s, ${r.weit.toFixed(0)} m, höchstens ${r.maxAb.toFixed(1)} m neben dem Kamm`, g = ritt(0), schraeg = ritt(0.5), quer = ritt(1.5), gegen = ritt(3.1), dreht = ritt(0, t => t > 0.8 ? 1 : 0), sanft = ritt(0, t => Math.sin(t * 3) * 0.3);
  pruefe("geradeaus weg: surft lange auf dem Kamm", g.dauer > 3 && g.weit > 220 && g.maxAb < 9, z(g)); pruefe("leicht schräg weg: surft auch", schraeg.dauer > 2, z(schraeg)); pruefe("sanftes Lenken erlaubt", sanft.dauer > 3, z(sanft));
  pruefe("quer oder entgegen: kein Surfen", !quer.surfer && !gegen.surfer); pruefe("wer wegdreht, fällt herunter", dreht.dauer < g.dauer - 1 && dreht.weit < g.weit - 40, z(dreht)); 
  // Seitlich getroffen (Flug nach Norden, Welle läuft nach Osten): links = +1 dreht gegen, −1 dreht hinein (oder umgekehrt, je nach Kurs) – beide Seiten probieren
  const l = ritt(Math.PI / 2, (d, t) => t > 0.25 && t < 1.7 ? 1 : 0), re = ritt(Math.PI / 2, (d, t) => t > 0.25 && t < 1.7 ? -1 : 0), los = ritt(Math.PI / 2), hinein = l.surfer ? l : re, dagegen = l.surfer ? re : l;
  pruefe("seitlich getroffen und hineingedreht: erwischt die Welle noch", hinein.surfer === 1 && hinein.dauer > 1.5 && !!(l.surfer ^ re.surfer), `ab ${hinein.seit.toFixed(2)} s, ${z(hinein)}`);
  pruefe("seitlich getroffen, nichts getan: nur weggedrückt, danach freier Flug", !los.surfer && los.quer > 20 && los.ruhe < 1, `${los.quer.toFixed(0)} m, Rest ${los.ruhe.toFixed(1)} m/s`);
  pruefe("gegenarbeiten: deutlich weniger weggedrückt", !dagegen.surfer && dagegen.quer < los.quer * 0.7, `${dagegen.quer.toFixed(0)} statt ${los.quer.toFixed(0)} m`);
  pruefe("beim Surfen nicht in den Hang", !g.tief && !schraeg.tief, `${g.tief}/${schraeg.tief}`); }

// ---- Greifen (Alex 25.12.): Hält ein Drache einen anderen, reißt die Welle sie auseinander; ihr schwacher Ausläufer nicht
{ const paar = (ab, welle, gier) => { const k = kernNeu(), m = k.stadt.markt, G = k.griffSys, frei = k.verwaltung.drachen.filter(d => !d.unverwundbar), A = frei.find(d => d.team === "wasser"), O = frei.find(d => d.team === "feuer"), er = []; G.beiEreignis(e => er.push(e)); for (const x of frei) if (x !== A && x !== O) setze(x, m.x + 900, 200, m.z + 900);
    for (const d of [A, O]) d.eingabeFn = () => ({ nicken: 1, kurve: 0, rolle: 0, looping: false, boost: false, spucken: false }); const kurs = ((-gier * 180 / Math.PI) % 360 + 360) % 360, lege = (d, p) => { setze(d, ...p, kurs); d.flug.setze({ pos: p, kurs, tempo: 27 }); };
    if (welle) zuTornados(k); for (let i = 0; i < 600; i++) { const w = k.tornadoSys.druckwellen()[0]; if (!welle || (w && wellenRadius(w.alt, w.wucht) > ab - 50)) break; lege(A, [m.x + ab, 94.5, m.z]); lege(O, [m.x + ab, 90, m.z + 60]); k.schritt(DT); }
    lege(O, [m.x + ab, 90, m.z]); lege(A, [m.x + ab - 5 * Math.sin(gier), 94.5, m.z - 5 * Math.cos(gier)]); A.gesundheit = O.gesundheit = 100; k.schritt(DT); G.taste(A.id); for (let i = 0; i < 6; i++) k.schritt(DT); const gepackt = G.packt(A) || er.some(e => e.typ === "griff"); let t = null, weit = 0;
    for (let i = 0; i < 90; i++) { k.schritt(DT); if (t === null && !G.packt(A)) t = i * DT; if (t !== null && i * DT < t + 0.8) weit = A.gruppe.position.distanceTo(O.gruppe.position); }
    if (t !== null) for (let i = 0; i < 90; i++) k.schritt(DT);
    return { gepackt, t, weit, wie: er.filter(e => e.typ === "griffEnde").map(e => e.wie).join(), druck: G.statistik.druck, leben: [A.gesundheit, O.gesundheit].map(Math.round), frei: !G.gebunden(A) && !G.gebunden(O) }; };
  const L = [0, Math.PI / 2, Math.PI, -Math.PI / 2].map(g => paar(75, true, g)), ohne = paar(75, false, 0), fern = paar(150, true, 0), knapp = paar(105, true, 0), z = r => `${r.wie || "hält"}, ${r.weit.toFixed(0)} m, Leben ${r.leben.join("/")}`;
  pruefe("Griff hält ohne Welle", ohne.gepackt && ohne.t === null, z(ohne)); pruefe("Welle reißt das Paar auseinander, aus jeder Richtung", L.every(r => r.gepackt && r.wie === "druck" && r.druck === 1 && r.weit > 14), L.map(z).join(" | ")); pruefe("danach fangen sich beide wieder", L.every(r => r.frei));
  pruefe("nur nah genug: bei 105 m reißt der Griff, bei 150 m hält er", knapp.gepackt && knapp.druck === 1 && fern.gepackt && fern.druck === 0, `${z(knapp)} | ${z(fern)}`); }

// ---- dasselbe auf dem Server: zwei menschliche Mitspieler, ihre Lage kommt von außen
{ const k = erzeugeKern({ szene: new THREE.Scene(), seed: 3, mehrspieler: { spieler: [{ id: "a", name: "A", art: "wasser", team: "wasser" }, { id: "b", name: "B", art: "feuer", team: "feuer" }], bots: { art: "keine" }, schwierigkeit: "normal" } }); k.starteRunde({ modus: "stadt", art: "wasser", dauer: 600 });
  const m = k.stadt.markt, G = k.griffSys, [A, O] = ["wasser", "feuer"].map(t => k.fernDrachen().find(d => d.team === t)), lage = (d, p) => { d.phase = "flug"; d.lebt = true; d.schutzBis = 0; k.verwaltung.setzeFernLage(d, { pos: p, yaw: 0, pitch: 0, roll: 0, tempo: 27, spucken: false }); d.gruppe.position.set(...p); }, er = []; G.beiEreignis(e => er.push(e.typ + ":" + (e.wie || "")));
  for (const d of [A, O]) k.verwaltung.abheben(d, k.zeit()); zuTornados(k); for (let i = 0; i < 600; i++) { const w = k.tornadoSys.druckwellen()[0]; if (w && wellenRadius(w.alt, w.wucht) > 25) break; lage(A, [m.x + 75, 94.5, m.z - 5]); lage(O, [m.x + 75, 90, m.z + 60]); k.schritt(DT); }
  lage(O, [m.x + 75, 90, m.z]); lage(A, [m.x + 75, 94.5, m.z - 5]); k.schritt(DT); G.taste(A.id); for (let i = 0; i < 4; i++) k.schritt(DT); const gepackt = G.packt(A); let weit = 0; for (let i = 0; i < 60; i++) { lage(A, [m.x + 75, 94.5, m.z - 5]); k.schritt(DT); weit = Math.max(weit, A.gruppe.position.distanceTo(O.gruppe.position)); }
  const netz = G.bild(); pruefe("Mehrspieler: Server trennt das Paar und schickt das Trudeln an alle", gepackt && er.includes("griffEnde:druck") && weit > 14 && !netz.g.length, `${er.join(" ")}, ${weit.toFixed(0)} m, trudelt ${netz.t.length}`); }

// ---- letzter Schlag, wenn einer zusammenbricht; neue Runde beginnt ohne alte Welle; später Abhebender bleibt verschont
{ const k = kernNeu(); for (const d of k.verwaltung.drachen) d.phase = "nest", d.abhebenZeit = 1e9; zuTornados(k); const wuchten = []; let n = 0; const sieh = () => { for (const w of k.tornadoSys.druckwellen()) if (w.id > n) { n = w.id; wuchten.push(w.wucht); } };
  for (let i = 0; i < 90; i++) { k.schritt(DT); sieh(); } pruefe("eine Welle beim Aufprall", wuchten.length === 1 && wuchten[0] === 1, wuchten.join(" "));
  const d = probe(k), m = k.stadt.markt; let ruf = 0; k.tornadoSys.setzeStossCb(() => ruf++); setze(d, m.x + 60, HOCH, m.z + 40); for (let i = 0; i < 30; i++) k.schritt(DT); pruefe("wer erst hinter der Front abhebt, bekommt nichts ab", ruf === 0, `${ruf}`);
  k.tornadoSys.setzeKraft("feuer", 0); for (let i = 0; i < 60 * 40 && wuchten.length < 2; i++) { k.tornadoSys.setzeKraft("feuer", 0); k.schritt(DT); sieh(); } pruefe("letzter Schlag, wenn einer zusammenbricht", wuchten.length === 2 && wuchten[1] < 1, wuchten.join(" "));
  k.starteRunde({ modus: "stadt", art: "wasser", schwierigkeit: "normal", ohneSpieler: true, dauer: 900 }); k.schritt(DT); pruefe("neue Runde ohne alte Welle", k.tornadoSys.druckwellen().length === 0 && k.tornadoSys.statistik().wellen === 0); }

// ---- Boden und Häuser halten ihn auf: tiefer Flug mitten in der Stadt, rundum
{ let unter = 0, drin = 0; for (let i = 0; i < 8; i++) { const k = kernNeu(), m = k.stadt.markt, d = probe(k); for (const o of k.verwaltung.drachen.filter(x => x !== d)) setze(o, m.x + 900, 200, m.z + 900); const w = i * Math.PI / 4, x = m.x + Math.cos(w) * 45, z = m.z + Math.sin(w) * 45;
    setze(d, x, k.welt.hohen.hill(x, z) + 9, z); zuTornados(k); let hier = 0; for (let s = 0; s < 240; s++) { k.schritt(DT); const p = d.flug.gruppePos; if (p.y < k.welt.hohen.hill(p.x, p.z) + 1) unter++; hier = k.stadt.kollidiert(p) ? hier + 1 : 0; if (hier > 20) drin++; } }
  pruefe("nie unter dem Boden, nie in einem Haus festgeklemmt", !unter && !drin, `${unter} / ${drin}`); }

// ---- Mehrspieler: Der Client rechnet Welle und Stoß selbst; der Server darf ihn nicht zurückholen. Gegenprobe: derselbe Sprung ohne Welle wird gebremst.
{ const { WebSocket } = createRequire(new URL("../server/package.json", import.meta.url).href)("ws"), PORT = 9050 + process.pid % 50;
  const server = spawn(process.execPath, ["spielserver.mjs"], { cwd: new URL("../server", import.meta.url).pathname, env: { ...process.env, PORT: String(PORT), DW_MAX_RAEUME: "1", DW_LEERZEIT: "2", DW_TEST: "1" }, stdio: "ignore" }); process.on("exit", () => { try { server.kill(); } catch {} });
  const G = `http://127.0.0.1:${PORT}/gesund`; for (let i = 0; i < 50; i++) { try { if ((await fetch(G)).ok) break; } catch {} await pause(200); }
  const N = [], ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`); await new Promise(r => ws.on("open", r)); ws.on("message", d => { try { N.push(JSON.parse(d.toString())); } catch {} });
  const sende = o => ws.send(JSON.stringify(o)), warte = async t => { for (let i = 0; i < 1200; i++) { const n = N.find(x => x.t === t); if (n) return n; await pause(50); } throw new Error("keine Nachricht " + t); }, stand = () => N.findLast(n => n.t === "zustand")?.daten;
  try { sende({ t: "erstelle", name: "Welle" }); await warte("raum"); sende({ t: "einstellungen", modus: "stadt", dauerMin: 10, schwierigkeit: "leicht", bots: { art: "gleich", plus: 0 } }); await pause(300); sende({ t: "start" }); const los = await warte("los"), ich = () => stand()?.drachen.find(d => d.i === los.dracheId);
    await pause(1500); sende({ t: "abheben" }); for (let i = 0; i < 80 && ich()?.ph !== "f"; i++) await pause(100);
    // mit 45 m/s zum Markt (0,0) bis auf 60 m heran, dann dort kreisend warten
    let p = [...ich().p]; const melde = (tempo = 45) => sende({ t: "lage", pos: p, yaw: 0, pitch: 0, roll: 0, tempo, spucken: false });
    for (let i = 0; i < 1200; i++) { const f = Math.hypot(p[0], p[2]); if (f < 62) break; p = [p[0] - p[0] / f * 2.2, Math.max(Math.min(140, p[1] + 1), 0), p[2] - p[2] / f * 2.2]; melde(); await pause(50); }
    while (p[1] > 42) { p[1] -= 2; melde(); await pause(50); }
    const zahl = async (sek) => { const bis = Date.now() + sek * 1000; while (Date.now() < bis) { melde(0); await pause(50); } return (await (await fetch(G)).json()).raeume[0].statistik.lageKorrekturen; }, T = () => stand().tornados || [];
    // 140 m in EINER Meldung: mehr, als das eigene Wegbudget (80 m) hergibt, aber im Rahmen der Reserve für den Stoß
    const satz = () => { const f = Math.hypot(p[0], p[2]); p = [p[0] + p[0] / f * 140, p[1] + 25, p[2] + p[2] / f * 140]; melde(); };
    sende({ t: "testTornado", art: "wasser" }); sende({ t: "testTornado", art: "feuer" }); const k0 = await zahl(5.6); let nah = 1e9;
    for (let i = 0; i < 1000; i++) { const t = T(); if (t.length === 2) nah = Math.hypot(t[0].x - t[1].x, t[0].z - t[1].z); if (nah < 23) break; melde(0); await pause(50); }
    pruefe("die Tornados treffen sich am Server", nah < 23, `${nah.toFixed(0)} m, ${ich()?.ph}`); await pause(1500); /* erst wenn die Front ihn am Server sicher erreicht hat (62 m: ~0,3 s nach dem Knall, die Erlaubnis gilt 6 s); mit 120 ms kam der Satz manchmal davor */ satz(); const k1 = await zahl(5.8); pruefe("Server lässt den weggedrückten Mitspieler gewähren", k1 === k0, `Korrekturen ${k0} → ${k1}`);
    await zahl(1.5); satz(); const k2 = await zahl(5.8); pruefe("Gegenprobe: derselbe Satz ohne Druckwelle wird gebremst", k2 > k1, `${k1} → ${k2}`);
  } catch (e) { pruefe("Mehrspieler-Teil läuft durch", false, e.message); } finally { try { ws.close(); } catch {} server.kill(); } }
console.log(`\n${ok} OK, ${schlecht} FAIL`); process.exit(schlecht ? 1 : 0);
