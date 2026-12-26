// Strahlenduell (Claude 25.12.2026, duell.js). Ohne Browser: Auslösen nur Maul gegen Maul, Schieben durch Wechseln, Sieger/Verlierer/Gleichstand, Ausdauer, leerer Vorrat,
// Abbruch, kein Schaden während des Duells, nicht in Hang oder Haus kreisen, Netzabbild.   node test/duell.mjs
import "../server/umgebung.mjs";
const THREE = await import("three"); const { erzeugeKern } = await import("../spiel/js/kern.js"); const { DUELL } = await import("../spiel/js/duell.js");
console.warn = () => {};
let ok = 0, schlecht = 0; const pruefe = (n, b, i = "") => { b ? ok++ : schlecht++; console.log(`${b ? "OK  " : "FAIL"} ${n} ${i}`); };
const DT = 1 / 60, LEER = { nicken: 0, kurve: 0, rolle: 0, looping: false, boost: false };
const kursVon = (yaw) => ((-yaw * 180 / Math.PI) % 360 + 360) % 360;
/** Zwei Drachen Maul gegen Maul über freiem Feld; ab = Abstand, dreh = Winkel, um den Feuer danebenzielt */
function lage({ ab = 34, dreh = 0, hoch = 70, speit = true, ort = null } = {}) {
  const k = erzeugeKern({ szene: new THREE.Scene(), seed: 3 }); k.starteRunde({ modus: "stadt", art: "wasser", schwierigkeit: "normal", ohneSpieler: true, dauer: 900 }); k.ki.pausiere(true);
  const D = k.verwaltung.drachen.filter(d => !d.unverwundbar), w = D.find(d => d.art === "wasser"), f = D.find(d => d.art === "feuer"), m = ort || { x: k.stadt.markt.x, z: k.stadt.markt.z };
  k.verwaltung.drachen.forEach((d, i) => { if (d !== w && d !== f) { d.phase = "nest"; d.abhebenZeit = 1e9; d.eingabeFn = () => LEER; } });
  const y = Math.max(k.welt.hohen.hill(m.x, m.z), 0) + hoch, setze = (d, x, yaw) => { d.phase = "flug"; d.lebt = true; d.schutzBis = 0; d.gesundheit = 100; d.flug.setze({ pos: [x, y, m.z], kurs: kursVon(yaw), tempo: 12, pitch: 0 }); d.gruppe.position.set(x, y, m.z); d.gruppe.rotation.set(0, yaw, 0); d.eingabeFn = () => ({ ...LEER, spucken: speit }); };
  setze(w, m.x - ab / 2, Math.PI / 2); setze(f, m.x + ab / 2, -Math.PI / 2 + dreh); const E = []; k.beiEreignis(e => { if (/duell|griff/.test(e.typ)) E.push({ ...e, t: k.zeit() }); });
  return { k, w, f, E, D: k.duellSys };
}
/** Schritte rechnen; rw/rf = Wechsel je Sekunde */
function laufe(L, sek, { rw = 0, rf = 0, je = null, bis = null } = {}) { let aw = 0, af = 0, sw = 1, sf = 1; for (let i = 0; i < sek * 60; i++) { aw += rw * DT; af += rf * DT; if (aw >= 1) { aw--; sw = -sw; L.D.ringe(L.w.id, sw); } if (af >= 1) { af--; sf = -sf; L.D.ringe(L.f.id, sf); } L.k.schritt(DT); if (je) je(i * DT); if (bis && bis()) return i * DT; } return sek; }
const an = (L) => L.D.imDuell(L.w) && L.D.imDuell(L.f), ende = (L) => L.E.find(e => e.typ === "duellEnde");

// ---- Auslösen
{ const L = lage(), t = laufe(L, 1.5, { bis: () => an(L) }); pruefe("Maul gegen Maul: Strahlen verkeilen sich schnell", an(L) && t < 0.4, `nach ${t.toFixed(2)} s`); }
{ const L = lage({ dreh: 0.9 }); laufe(L, 0.8); pruefe("wer danebenzielt, löst nichts aus", !L.D.statistik.duelle); }
{ const L = lage({ ab: 90 }); laufe(L, 0.3); pruefe("zu weit weg: nichts", !L.D.statistik.duelle); }
{ const L = lage({ speit: false }); laufe(L, 0.6); pruefe("ohne Strahl kein Duell", !L.D.statistik.duelle); }
{ const L = lage(); L.f.team = "wasser"; laufe(L, 0.6); pruefe("nicht im eigenen Team", !L.D.statistik.duelle); }
{ const L = lage(); L.f.unverwundbar = true; laufe(L, 0.6); pruefe("nicht mit geschützten Drachen", !L.D.statistik.duelle); }

// ---- Verlauf: Lage, kein Sprung, kein Schaden
{ const L = lage(); laufe(L, 1, { bis: () => an(L) }); let sprung = 0, vor = L.w.gruppe.position.clone(), blick = 1, ab = 0, ges = L.w.gesundheit + L.f.gesundheit; const ges0 = ges; const v = new THREE.Vector3();
  laufe(L, 2.5, { rw: 3, rf: 3, je: (t) => { sprung = Math.max(sprung, vor.distanceTo(L.w.gruppe.position)); vor.copy(L.w.gruppe.position); ges = Math.min(ges, L.w.gesundheit + L.f.gesundheit); if (t > 0.6) { v.copy(L.f.gruppe.position).sub(L.w.gruppe.position); ab = v.length(); v.normalize(); const e = L.w.letztesErgebnis; blick = Math.min(blick, (v.x * Math.sin(e.yaw) + v.z * Math.cos(e.yaw)) / Math.hypot(v.x, v.z)); } } });
  pruefe("beide stehen sich zugewandt gegenüber", an(L) && blick > 0.99 && Math.abs(ab - DUELL.ABSTAND) < 2, `Abstand ${ab.toFixed(1)} m`); pruefe("kein Sprung beim Verkeilen", sprung < 1.2, `höchstens ${sprung.toFixed(2)} m je Schritt`); pruefe("während des Duells kein Schaden", ges === ges0, `${ges0.toFixed(1)} → ${ges.toFixed(1)}`); }

// ---- Schieben und Ende
const kampf = (rw, rf, vorher = () => {}) => { const L = lage(); laufe(L, 1, { bis: () => an(L) }); vorher(L); const pw = L.w.gruppe.position.clone(), pf = L.f.gruppe.position.clone(); const t = laufe(L, 6, { rw, rf, bis: () => ende(L) }), gw = L.w.gesundheit, gf = L.f.gesundheit; const a = L.f.gruppe.position.clone(), b = L.w.gruppe.position.clone(); laufe(L, 1); return { L, t, s: ende(L)?.sieger, gw, gf, flugF: a.distanceTo(L.f.gruppe.position), flugW: b.distanceTo(L.w.gruppe.position) }; };
{ const a = kampf(6, 2.5), b = kampf(2.5, 6), c = kampf(4, 4), n = kampf(0, 0);
  pruefe("wer schneller wechselt, gewinnt – beide Seiten gleich", a.s === "w" && b.s === "f" && Math.abs(a.t - b.t) < 0.1, `${a.t.toFixed(1)} / ${b.t.toFixed(1)} s`);
  pruefe("Verlierer verliert Lebensenergie, Sieger nicht", Math.abs(a.gf - 100 + DUELL.SCHADEN) < 1 && a.gw > 99 && Math.abs(b.gw - 100 + DUELL.SCHADEN) < 1 && b.gf > 99, `${a.gw.toFixed(1)}/${a.gf.toFixed(1)}, ${b.gw.toFixed(1)}/${b.gf.toFixed(1)}`);
  pruefe("Verlierer wird weggesprengt, der Sieger nur ein Stück zurückgestoßen", a.flugF > 40 && b.flugW > 40 && a.flugF > a.flugW * 2, `${a.flugF.toFixed(0)} m gegen ${a.flugW.toFixed(0)} m`);
  pruefe("gleich stark: Zeitgrenze, beide fliegen auseinander", c.s === "" && Math.abs(c.gw - c.gf) < 1 && Math.abs(c.gw - 100 + DUELL.SCHADEN_GLEICH) < 1 && c.t > 4.5, `${c.t.toFixed(1)} s`); pruefe("niemand drückt: ebenfalls gleich", n.s === ""); }
{ const L = lage(); laufe(L, 1, { bis: () => an(L) }); const p0 = L.D.alle()[0].p; for (let i = 0; i < 20; i++) { L.D.ringe(L.w.id, 1); L.k.schritt(DT); } pruefe("dieselbe Seite immer wieder zählt nur einmal", L.D.alle()[0].p - p0 < DUELL.KRAFT * 1.5); }
{ const L = lage(); laufe(L, 1, { bis: () => an(L) }); const x = L.D.alle()[0], p0 = x.p; let s = 1; for (let i = 0; i < 60; i++) { s = -s; if (L.D.imDuell(L.w)) L.D.ringe(L.w.id, s); L.k.schritt(DT); } pruefe("Autoklicker hat keinen Vorteil über 11 Wechsel/s", x.p - p0 <= DUELL.KRAFT * 1.4 * 15, (x.p - p0).toFixed(2)); }
{ const L = lage(); laufe(L, 1, { bis: () => an(L) }); L.w.flug.setzeAusdauer(1); const vor = L.w.flug.ausdauer(); laufe(L, 1.5, { rw: 5, rf: 5 }); pruefe("Schieben kostet Ausdauer", L.w.flug.ausdauer() < vor - 0.15, `${vor.toFixed(2)} → ${L.w.flug.ausdauer().toFixed(2)}`); }
{ const a = kampf(3, 3, L => { L.w.begrenztVorrat = true; L.k.strahlen.setzeVorrat(L.w.id, { tank: 0, glut: 0 }); }); const b = kampf(6.5, 3, L => { L.w.begrenztVorrat = true; L.k.strahlen.setzeVorrat(L.w.id, { tank: 0, glut: 0 }); });
  pruefe("leerer Tank: wird zurückgedrängt, wer viel schneller drückt, hält trotzdem dagegen", a.s === "f" && a.t < 4.5 && b.s === "w", `gleich schnell: verloren nach ${a.t.toFixed(1)} s, doppelt so schnell: gewonnen nach ${b.t.toFixed(1)} s`); }
{ const L = lage(); for (const d of [L.w, L.f]) { d.begrenztVorrat = true; L.k.strahlen.setzeVorrat(d.id, { tank: 1, glut: 1 }); } laufe(L, 1, { bis: () => an(L) }); const v = () => [L.k.strahlen.vorrat(L.w.id).tank, L.k.strahlen.vorrat(L.f.id).glut], v0 = v(); laufe(L, 3, { rw: 3, rf: 3 }); const v1 = v(), c = v0.map((x, i) => x - v1[i]);
  pruefe("Adrenalin: der Vorrat sinkt nur ein Drittel so schnell, beide gleich", an(L) && Math.abs(c[0] - 0.09) < 0.02 && Math.abs(c[0] - c[1]) < 0.005, c.map(x => x.toFixed(3)).join(" / ")); }
{ const L = lage(); laufe(L, 1, { bis: () => an(L) }); L.f.gesundheit = 20; laufe(L, 6, { rw: 7, bis: () => ende(L) }); laufe(L, 0.1); pruefe("tödliche Entladung zählt als Abschuss", !L.f.lebt && L.w.gesundheit > 95, `lebt ${L.f.lebt}, ${L.f.phase}, ${L.f.gesundheit}, Sieger ${L.w.gesundheit.toFixed(1)}, Wertung ${JSON.stringify(L.k.modus.holeRunde().teamAbschuesse || null)}`); }
{ const L = lage(); laufe(L, 1, { bis: () => an(L) }); laufe(L, 6, { rw: 6, bis: () => ende(L) }); const n = L.D.statistik.duelle; laufe(L, 4); pruefe("danach eine Pause", L.D.statistik.duelle === n); }
{ const L = lage(); laufe(L, 1, { bis: () => an(L) }); L.D.loese(L.w); pruefe("Abbruch (Spieler geht): beide frei, kein Schaden", !an(L) && ende(L).sieger === null && L.w.gesundheit === 100 && L.f.gesundheit === 100); laufe(L, 0.5); }

// ---- Losreißen: der Spieler lenkt voll zur Seite
const weich = (kurveFn, sek = 2.5) => { const L = lage(); L.w.steuerung = "spieler"; let t0 = null; L.w.eingabeFn = () => ({ ...LEER, spucken: true, kurve: t0 === null ? 1 : kurveFn(L.k.zeit() - t0) }); laufe(L, 1, { bis: () => an(L) }); t0 = L.k.zeit(); const y = L.w.letztesErgebnis.yaw; const t = laufe(L, sek, { rw: 3, rf: 3, bis: () => ende(L) }), p = L.w.gruppe.position.clone(); const g = [L.w.gesundheit, L.f.gesundheit]; laufe(L, 0.8); const q = L.w.gruppe.position; return { L, t, g, e: ende(L), links: (q.x - p.x) * Math.cos(y) - (q.z - p.z) * Math.sin(y), taumelt: L.k.griffSys.taumelt(L.w) }; };
{ const a = weich(t => t < 0.9 ? 0 : 1), b = weich(t => t < 0.9 ? 0 : -1), c = weich(() => 1), d = weich(t => t > 0.9 && t < 1.1 ? 1 : 0), i = r => `${r.t.toFixed(1)} s, ${r.links.toFixed(0)} m nach links`;
  pruefe("voll zur Seite lenken: reißt sich los, in diese Richtung", a.e?.weich === 1 && b.e?.weich === -1 && a.links > 10 && b.links < -10, `${i(a)}; ${i(b)}`); pruefe("losgerissen: halber Schaden, kein Trudeln, der andere gewinnt", a.e?.sieger === "f" && Math.abs(a.g[0] - 85) < 1 && a.g[1] > 99 && !a.taumelt, a.g.map(x => x.toFixed(1)).join("/"));
  pruefe("aus der Kurve hineingeraten oder kurz gezuckt: bleibt drin", !c.e && !d.e); }

{ const L = lage(); laufe(L, 1, { bis: () => an(L) }); laufe(L, 6, { rw: 6, bis: () => ende(L) }); laufe(L, 0.3); const a = L.f.letztesErgebnis.yaw, zu = L.w.gruppe.position.clone().sub(L.f.gruppe.position); pruefe("der Verlierer fliegt rückwärts, das Gesicht zum Gegner", Math.cos(a - Math.atan2(zu.x, zu.z)) > 0.9 && L.k.griffSys.taumelt(L.f)); }

// ---- Druckwelle der Tornados (Alex 25.12.: „müssen die zwei Duellanten dann auch auseinandergerissen werden“) – nur nah genug, wie beim Greifen
for (const [ab, reisst] of [[75, true], [175, false]]) { const m = lage().k.stadt.markt, x = m.x + ab; const neu = lage({ hoch: 60, ort: { x, z: m.z } }), N = neu.k.tornadoSys; laufe(neu, 1, { bis: () => an(neu) });
  N.erzeuge("wasser", 1, { x: m.x - 9, z: m.z }); N.erzeuge("feuer", 1, { x: m.x + 9, z: m.z }); N.setzeTempo?.("wasser", 0); N.setzeTempo?.("feuer", 0); neu.D.konstanten.DAUER_MAX = 60; let vor = null, t = 0; laufe(neu, 5, { je: (s) => { t = s; if (vor === null && ende(neu)) vor = [neu.w, neu.f].map(d => d.gruppe.position.clone()); }, bis: () => vor });
  const a0 = vor && vor[0].distanceTo(vor[1]); if (vor) laufe(neu, 1.2); neu.D.konstanten.DAUER_MAX = 5; const a1 = neu.w.gruppe.position.distanceTo(neu.f.gruppe.position);
  if (reisst) pruefe("Druckwelle reißt die Duellanten auseinander, ohne Sieger und Schaden", ende(neu)?.sieger === null && neu.w.gesundheit > 85 && neu.f.gesundheit > 85 /* nur Reste der Strahlen, keine Entladung */ && a1 > a0 + 12 && neu.w.gruppe.position.distanceTo(vor[0]) > 10 && neu.f.gruppe.position.distanceTo(vor[1]) > 10, vor ? `${a0.toFixed(0)} → ${a1.toFixed(0)} m auseinander, Wege ${neu.w.gruppe.position.distanceTo(vor[0]).toFixed(0)}/${neu.f.gruppe.position.distanceTo(vor[1]).toFixed(0)} m, Sieger ${ende(neu).sieger}, Leben ${neu.w.gesundheit.toFixed(1)}/${neu.f.gesundheit.toFixed(1)}` : "kein Ende"); else pruefe("weit weg: das Duell geht weiter", an(neu)); }

// ---- Gelände: tief über der Stadt darf niemand in Hang oder Haus stecken
{ let steckt = 0, tief = 99, n = 0; for (const [dx, dz] of [[0, 0], [60, 20], [-70, 40], [30, -80], [160, 0], [0, 190]]) { const k0 = { x: dx, z: dz }, L0 = lage(); const m = L0.k.stadt.markt, L = lage({ hoch: 26, ort: { x: m.x + k0.x, z: m.z + k0.z } }); laufe(L, 1, { bis: () => an(L) }); if (!an(L)) continue; n++;
    laufe(L, 4, { rw: 3, rf: 3, je: () => { if (!an(L)) return; for (const d of [L.w, L.f]) { const p = d.gruppe.position; if (L.k.stadt.kollidiert(p)) steckt++; tief = Math.min(tief, p.y - Math.max(L.k.welt.hohen.hill(p.x, p.z), 0)); } } }); }
  pruefe("kreist nicht in Haus oder Hang", n >= 3 && !steckt && tief > 4, `${n} Lagen, tiefste ${tief.toFixed(1)} m`); }

// ---- Netzabbild: ein zweites System folgt dem ersten
{ const L = lage(), N = lage({ speit: false }); const { erzeugeDuellSystem } = await import("../spiel/js/duell.js"), g = N.k.griffSys, C = erzeugeDuellSystem({ verwaltung: N.k.verwaltung, hohen: N.k.welt.hohen, stadt: N.k.stadt, griff: g, netz: () => true }); const E = []; C.beiEreignis(e => E.push(e));
  const finde = (i) => i === L.w.id ? N.w : i === L.f.id ? N.f : null; let abw = 0, z = 0, warAn = false; laufe(L, 6, { rw: 5, rf: 2, je: () => { z += DT; N.k.griffSys.aktualisiere(DT, z); C.aktualisiere(DT, z); if (Math.round(z * 60) % 4 === 0) C.uebernehme(JSON.parse(JSON.stringify(L.D.bild())), finde); if (C.imDuell(N.w) && an(L) && L.k.zeit() - L.D.alle()[0].seit > 0.8) { warAn = true; abw = Math.max(abw, N.w.gruppe.position.distanceTo(L.w.gruppe.position)); } } });
  pruefe("Mitspieler sehen dasselbe Duell am selben Ort", warAn && abw < 1.5, `höchstens ${abw.toFixed(2)} m daneben`); pruefe("und genau einen Beginn und ein Ende mit Sieger", E.filter(e => e.typ === "duell").length === 1 && E.filter(e => e.typ === "duellEnde").length === 1 && E.at(-1).sieger === "w" && !C.imDuell(N.w)); }

console.log(`\n${ok} OK, ${schlecht} FAIL`); process.exit(schlecht ? 1 : 0);
