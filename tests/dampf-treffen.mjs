// Claude 14.12.2026 (Alex): „Was passiert, wenn Feuer- auf Wassertornado trifft? Extremer Wasserdampf und gegenseitig
// schwächen. Wasserdampf schädigt die Feuerdrachen“ und „Wasserstrahl und Feuerstrahl treffen aufeinander: bisschen
// Wasserdampf, Nachteil von Feuerdrachen“. Ohne Browser (Kern in Node).
import "../server/umgebung.mjs";
const THREE = await import("three");
const { erzeugeKern } = await import("../spiel/js/kern.js");
console.warn = () => {};
let ok = 0, schlecht = 0;
const pruefe = (n, b, i = "") => { b ? ok++ : schlecht++; console.log(`${b ? "OK  " : "FAIL"} ${n} ${i}`); };
const DT = 1 / 60;
const neu = (modus = "stadt") => { const k = erzeugeKern({ szene: new THREE.Scene(), seed: 3 }); k.starteRunde({ modus, art: "wasser", schwierigkeit: "normal", ohneSpieler: true, dauer: 900 }); k.ki.pausiere(true); return k; };
const setze = (d, x, y, z, kurs = 0) => { d.phase = "flug"; d.lebt = true; d.schutzBis = 0; d.flug.setze({ pos: [x, y, z], kurs, tempo: 0 }); d.gruppe.position.set(x, y, z); };

// ---------------------------------------------------------------- Tornado gegen Tornado
{
  // Vergleich: zwei Tornados dicht beieinander (40 m vor dem Markt) gegen einen einzelnen an derselben Stelle
  const lauf = (beide) => {
    const kern = neu();
    const m = kern.stadt.markt, ts = kern.tornadoSys;
    const v = kern.verwaltung;
    const feuerD = v.drachen.find(d => d.art === "feuer"), wasserD = v.drachen.find(d => d.art === "wasser" && d.steuerung === "ki");
    for (const d of v.drachen) if (d !== feuerD && d !== wasserD) setze(d, m.x + 600, 150, m.z + 600);   // alle anderen weit weg
    ts.erzeuge("wasser", 1, { x: m.x - 60, z: m.z });
    if (beide) ts.erzeuge("feuer", 1, { x: m.x - 60, z: m.z + 18 });
    let dampfMax = 0, radiusMax = 0, treffSek = 0, g0f = null, g0w = null;
    for (let i = 0; i < 60 * 6; i++) {
      // beide Probe-Drachen stehen 40 m seitlich der Begegnung auf 20 m Höhe – außerhalb der Tornados (deren Saum reicht seit 24.12. weiter), aber im Dampf
      const b = ts.begegnung(), px = b ? b.x : m.x - 60, pz = (b ? b.z : m.z + 9) + 40;
      setze(feuerD, px, 20, pz); setze(wasserD, px + 3, 20, pz); feuerD.gesundheit = Math.min(feuerD.gesundheit, 100);
      if (i === 30) { feuerD.gesundheit = 100; wasserD.gesundheit = 100; g0f = 100; g0w = 100;
        kern.strahlen.setzeVorrat(feuerD.id, { glut: 1 }); kern.strahlen.setzeVorrat(wasserD.id, { tank: 1 }); }
      kern.schritt(DT);
      for (const f of kern.dampfSys.info()) { dampfMax = Math.max(dampfMax, f.staerke); radiusMax = Math.max(radiusMax, f.radius); }
      treffSek = ts.statistik().treffen;
    }
    const k = Object.fromEntries(ts.tornados().map(t => [t.art, t.kraft]));
    return { kraftW: k.wasser ?? 0, kraftF: k.feuer ?? 0, dampfMax, radiusMax, treffSek: +treffSek.toFixed(1), zahl: ts.statistik().treffenZahl, feuerD: +feuerD.gesundheit.toFixed(0), wasserD: +wasserD.gesundheit.toFixed(0),
      glut: +kern.strahlen.vorrat(feuerD.id).glut.toFixed(3), tank: +kern.strahlen.vorrat(wasserD.id).tank.toFixed(3) };
  };
  const b = lauf(true), e = lauf(false);
  pruefe("Tornados begegnen sich: beide verlieren deutlich Kraft (gegenüber einem einzelnen an derselben Stelle)",
    b.zahl === 1 && b.treffSek > 3 && b.kraftW < e.kraftW - 0.3 && b.kraftF < 0.75, JSON.stringify({ begegnung: b, allein: e }));
  pruefe("… dazwischen entsteht ein großes, starkes Dampffeld (Radius ≥ 30 m, Stärke ≥ 0,7)", b.dampfMax >= 0.7 && b.radiusMax >= 30 && e.dampfMax === 0, `Stärke ${b.dampfMax}, Radius ${b.radiusMax} m; allein: ${e.dampfMax}`);
  pruefe("… der Dampf schadet beiden Drachen daneben (das genaue Verhältnis prüft der Abschnitt „Dampf schadet beiden“)", b.feuerD < 92 && b.wasserD < 92 && Math.abs(b.wasserD - b.feuerD) < 6 && e.feuerD >= 99 && e.wasserD >= 97, `Feuerdrache ${b.feuerD}, Wasserdrache ${b.wasserD}; ohne Begegnung: Feuerdrache ${e.feuerD}, Wasserdrache ${e.wasserD}`);
}

// ---------------------------------------------------------------- Dampf schadet beiden (ohne Vorratsverlust)
// (Alex 14.12.: „Wasserdampf schadet Feuer mehr als Wasser“; 15.12.: Vorratsverlust auf beiden Seiten gestrichen)
{
  // neutrale Stelle hoch in der Luft, weit weg von Markt (Brunnen), See und Lava; Dampffeld von Hand gehalten.
  // Vergleich mit einem Lauf OHNE Dampf – die Vorräte erholen sich im Flug von selbst etwas, das rechnet sich so heraus.
  const lauf = (mitDampf) => {
    const kern = neu();
    const v = kern.verwaltung, m = kern.stadt.markt;
    const w = v.drachen.find(d => d.art === "wasser" && d.steuerung === "ki"), f = v.drachen.find(d => d.art === "feuer");
    for (const d of v.drachen) if (d !== w && d !== f) setze(d, m.x + 900, 150, m.z + 900);
    const x = m.x + 320, y = 90, z = m.z - 320;
    w.gesundheit = 100; f.gesundheit = 100;
    kern.strahlen.setzeVorrat(w.id, { tank: 0.6 }); kern.strahlen.setzeVorrat(f.id, { glut: 0.6 });
    for (let i = 0; i < 60 * 5; i++) {
      setze(w, x - 2, y, z); setze(f, x + 2, y, z);
      if (mitDampf) kern.dampfSys.erzeuge(x, y, z, 1, { radius: 20 });
      kern.schritt(DT);
    }
    return { feuer: f.gesundheit, wasser: w.gesundheit, glut: kern.strahlen.vorrat(f.id).glut, tank: kern.strahlen.vorrat(w.id).tank };
  };
  const d = lauf(true), o = lauf(false);
  const r = { feuer: +(o.feuer - d.feuer).toFixed(1), wasser: +(o.wasser - d.wasser).toFixed(1), glut: +(o.glut - d.glut).toFixed(3), tank: +(o.tank - d.tank).toFixed(3) };
  const { DAMPF_WASSER_FAKTOR: anteil } = await import("../spiel/js/kampf.js");
  pruefe(`Dampf schadet beiden: Feuerdrache verliert Gesundheit, Wasserdrache ${anteil}-mal so viel (seit 22.12. gleich viel – Alex: Basiswerte beider Seiten gleich)`,
    anteil === 1 && r.feuer > 15 && Math.abs(r.wasser / r.feuer - anteil) < 0.06, "Verlust gegenüber ohne Dampf: " + JSON.stringify(r));
  // Alex 15.12.: Der Dampf kostet keinen Vorrat mehr – weder Glut noch Wasser
  pruefe("Dampf kostet keinen Vorrat: Glut und Wasser bleiben im Dampf genau wie ohne Dampf",
    Math.abs(r.glut) < 0.001 && Math.abs(r.tank) < 0.001, `Unterschied Glut ${r.glut}, Wasser ${r.tank}`);
}

// ---------------------------------------------------------------- Strahl gegen Strahl
{
  const kern = neu("tdm");
  const v = kern.verwaltung, m = kern.stadt.markt;
  const w = v.drachen.find(d => d.art === "wasser" && d.steuerung === "ki"), f = v.drachen.find(d => d.art === "feuer");
  for (const d of v.drachen) if (d !== w && d !== f) setze(d, m.x + 600, 150, m.z + 600);
  // Frontal, 16 m auseinander, weit weg von Häusern (kein Haus-Dampf): beide spucken (Eingabe fest statt KI)
  const x0 = m.x + 300, z0 = m.z - 300, y0 = 70;
  const spuck = () => ({ nicken: 0, kurve: 0, rolle: 0, spucken: true, looping: false, schub: 0 });
  w.eingabeFn = spuck; f.eingabeFn = spuck;
  let groesste = 0, felder = 0, naheMitte = false, wirkungFeuer = 0, gF = 100;
  for (let i = 0; i < 60 * 5; i++) {
    setze(w, x0, y0, z0, 0); setze(f, x0, y0, z0 + 16, 180);
    w.gesundheit = 100;
    kern.strahlen.setzeVorrat(w.id, { tank: 1 }); kern.strahlen.setzeVorrat(f.id, { glut: 1 });
    kern.schritt(DT);
    const inf = kern.dampfSys.info();
    felder = Math.max(felder, inf.length);
    for (const d of inf) { groesste = Math.max(groesste, d.staerke); if (Math.abs(d.pos[2] - (z0 + 8)) < 10 && Math.abs(d.pos[0] - x0) < 6) naheMitte = true; }
    wirkungFeuer = Math.max(wirkungFeuer, kern.dampfSys.wirkungAn({ x: x0, y: y0, z: z0 + 16 }));
  }
  const richtung = [w.gruppe.getWorldDirection(new THREE.Vector3()).z.toFixed(2), f.gruppe.getWorldDirection(new THREE.Vector3()).z.toFixed(2)];
  pruefe("Wasser- trifft Feuerstrahl: zwischen den Drachen entsteht ein kleines Dampffeld (höchstens Stärke 0,12)",
    felder >= 1 && naheMitte && groesste > 0.05 && groesste <= 0.12 + 1e-9, `Felder ${felder}, stärkstes ${groesste}, zwischen den Drachen: ${naheMitte}, Blickrichtungen ${richtung}`);
  pruefe("… der Feuerdrache (16 m entfernt, Treffpunkt 8 m vor ihm) steht in schwachem Dampf (Feld reicht 12 m)", wirkungFeuer > 0.03 && wirkungFeuer <= 0.12, `Wirkung am Feuerdrachen ${wirkungFeuer.toFixed(2)}`);
}
// ---------------------------------------------------------------- Wasser auf das Lavafeld
// (Alex 14.12.: „Da kann auch Wasser auf Lava treffen → Dampf“)
if (typeof (await import("../spiel/js/dampf.js")).LAVA_DAMPF_MAX === "number") {
  const lauf = (aufLava, spucken = true) => {
    const kern = neu();
    const v = kern.verwaltung, lava = kern.quellenSys.info().lavaspalte, m = kern.stadt.markt;
    const w = v.drachen.find(d => d.art === "wasser" && d.steuerung === "ki"), f = v.drachen.find(d => d.art === "feuer");
    for (const d of v.drachen) if (d !== w && d !== f) setze(d, m.x + 900, 150, m.z + 900);
    // Wasserdrache dicht über dem Boden, spuckt waagerecht: der Strahl sinkt und trifft ~20–40 m weiter vorn den Boden.
    // Feuerdrache: 12 m (Tankhöhe) über der Stelle, an der der Dampf entsteht – bzw. über der Aufschlagstelle.
    const zx = aufLava ? lava.x : lava.x + 250, zz = aufLava ? lava.z : lava.z + 250;
    const hoehe = (x, z) => Math.max(kern.welt.hohen.hill(x, z), 0);
    w.eingabeFn = () => ({ nicken: 0, kurve: 0, rolle: 0, spucken, looping: false, schub: 0 });
    f.eingabeFn = () => ({ nicken: 0, kurve: 0, rolle: 0, spucken: false, looping: false, schub: 0 });
    let dampfMax = 0, wirkung = 0, feld = null;
    for (let i = 0; i < 60 * 6; i++) {
      w.gesundheit = 100;
      setze(w, zx, hoehe(zx, zz - 25) + 1.4, zz - 25, 0);
      const fx = zx, fz = zz + 8;   // feste Stelle ~33 m vor dem Wasserdrachen, 12 m über dem Boden
      setze(f, fx, hoehe(fx, fz) + 12, fz);
      if (i === 90) f.gesundheit = 50;   // angeschlagen: über der Lava heilt er (+5/s) – der Dampf bremst das
      kern.strahlen.setzeVorrat(w.id, { tank: 1 });
      kern.schritt(DT);
      const inf = kern.dampfSys.info();
      if (inf.length && !feld) feld = inf[0];
      for (const d of inf) dampfMax = Math.max(dampfMax, d.staerke);
      wirkung = Math.max(wirkung, kern.dampfSys.wirkungAn({ x: fx, y: hoehe(fx, fz) + 12, z: fz }));
    }
    return { dampfMax, wirkung: +wirkung.toFixed(2), feuerdrache: +f.gesundheit.toFixed(0), feldAbstandLava: feld ? +kern.quellenSys.feldAbstand(feld.pos[0], feld.pos[2]).toFixed(2) : null };
  };
  const lava = lauf(true), ohne = lauf(true, false), wiese = lauf(false);
  pruefe("Wasserstrahl auf das Lavafeld: Dampffeld über der Lava (höchstens Stärke 0,5), reicht bis zum Feuerdrachen in Tankhöhe",
    lava.dampfMax > 0.2 && lava.dampfMax <= 0.5 + 1e-9 && lava.wirkung > 0.1, JSON.stringify(lava));
  pruefe("… der Feuerdrache 12 m über der Lava heilt im Dampf langsamer als ohne; derselbe Strahl auf eine Wiese macht keinen Dampf",
    ohne.dampfMax === 0 && lava.feuerdrache < ohne.feuerdrache - 3 && wiese.dampfMax === 0, JSON.stringify({ lava, ohne, wiese }));
}
// ---------------------------------------------------------------- Wasserdrache über dem Lavafeld
// (Alex 14.12.: „Wenn ein Wasserdrache über dem Lavafeld fliegt, muss auch dieser Schaden nehmen“)
{
  const kern = neu();
  const v = kern.verwaltung, lava = kern.quellenSys.info().lavaspalte, m = kern.stadt.markt;
  const [w1, w2, w3] = v.drachen.filter(d => d.art === "wasser" && d.steuerung === "ki");
  for (const d of v.drachen) if (![w1, w2, w3].includes(d)) setze(d, m.x + 900, 150, m.z + 900);
  const boden = Math.max(kern.welt.hohen.hill(lava.x, lava.z), 0);
  for (const d of [w1, w2, w3]) d.gesundheit = 100;
  for (let i = 0; i < 60 * 4; i++) {
    setze(w1, lava.x, boden + 1.5, lava.z); setze(w2, lava.x + 4, boden + 4, lava.z); setze(w3, lava.x + 250, Math.max(kern.welt.hohen.hill(lava.x + 250, lava.z), 0) + 3, lava.z);
    kern.schritt(DT);
  }
  const g = [w1, w2, w3].map(d => +d.gesundheit.toFixed(0));
  // spiegelbildlich zum See (Alex 14.12.): 5 Gesundheit/s, nur unter 2,2 m
  pruefe("Wasserdrache dicht über dem Lavafeld (1,5 m) nimmt Schaden wie der Feuerdrache über dem See (~5/s); in 4 m Höhe und abseits der Lava nicht",
    g[0] <= 82 && g[0] >= 76 && g[1] >= 99 && g[2] >= 99, `dicht über der Lava ${g[0]} (nach 4 s), in 4 m Höhe ${g[1]}, abseits ${g[2]}`);
}

// ---------------------------------------------------------------- Katapult mit Wasser löschen
// (Alex 14.12.: „Kann man einen geladenen Katapult vielleicht mit Wasser löschen? → Dampf“, „muss sich wieder regenerieren“)
if (typeof neu().katapultSys.loesche === "function") {
  const kern = neu();
  const v = kern.verwaltung, k0 = kern.katapultSys.info(), m = kern.stadt.markt;
  const w = v.drachen.find(d => d.art === "wasser" && d.steuerung === "ki");
  for (const d of v.drachen) if (d !== w) setze(d, m.x + 900, 150, m.z + 900);
  let spucken = true;
  w.eingabeFn = () => ({ nicken: 0, kurve: 0, rolle: 0, spucken, looping: false, schub: 0 });
  // 16 m vor dem Katapult, auf Höhe seiner Mitte, Blick genau darauf
  const px = k0.x, pz = k0.z - 16, py = k0.y + 3.4;
  let dampf = 0, verlauf = [];
  for (let i = 0; i < 60 * 8; i++) {
    w.gesundheit = 100; setze(w, px, py, pz, 0);
    kern.strahlen.setzeVorrat(w.id, { tank: 1 });
    kern.schritt(DT);
    if (i % 60 === 59) verlauf.push(+kern.katapultSys.info().ladung.toFixed(2));
    for (const d of kern.dampfSys.info()) if (Math.hypot(d.pos[0] - k0.x, d.pos[2] - k0.z) < 8) dampf = Math.max(dampf, d.staerke);
  }
  const nach = kern.katapultSys.info();
  pruefe("Wasserstrahl auf das geladene Katapult: Ladung sinkt, es ist nicht mehr schussbereit, am Katapult steht Dampf",
    k0.bereit && !nach.bereit && nach.ladung < 0.4 && kern.katapultSys.geloeschtZahl() === 1 && dampf >= 0.5, `Ladung je Sekunde ${verlauf.join(" ")}, bereit ${nach.bereit}, Dampf ${dampf}`);
  spucken = false;
  const l0 = nach.ladung;
  for (let i = 0; i < 60 * 62; i++) { w.gesundheit = 100; setze(w, px, py, pz, 0); kern.schritt(DT); }
  const spaeter = kern.katapultSys.info();
  pruefe("… danach lädt es von selbst wieder auf und ist nach spätestens 60 s wieder schussbereit", spaeter.bereit && spaeter.ladung === 1, `Ladung ${l0} → ${spaeter.ladung}, bereit ${spaeter.bereit}`);
}
console.log(`${ok} OK, ${schlecht} FAIL`);
process.exit(schlecht ? 1 : 0);
