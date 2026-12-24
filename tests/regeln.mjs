// Claude 12.12.2026 – Spielregeln ohne Browser prüfen (Fehler aus der Gesamtprüfung vom 12.12., jetzt als Dauertest):
// Tornado (gegnerischer Strahl schwächt, eigener stärkt, Zielen ändert nichts), Wiederaufbau nach jeder Zerstörung
// mit voller Bauzeit, Endtext nach Ergebnis, Ei-Match hat ein Ende, Ei fällt am Ort des Trägers,
// Katapult-Frist, Vorrat im Netz-Abbild.
//   node test/regeln.mjs
const WURZEL = new URL("..", import.meta.url);
await import(new URL("server/umgebung.mjs", WURZEL).href);
const THREE = await import("three");
const { erzeugeKern } = await import(new URL("spiel/js/kern.js", WURZEL).href);
console.warn = () => {};
const DT = 1 / 60;
let ok = 0, schlecht = 0;
const pruefe = (n, b, i = "") => { b ? ok++ : schlecht++; console.log(`${b ? "OK  " : "FAIL"} ${n} ${i}`); };
const neu = (o = {}) => erzeugeKern({ szene: new THREE.Scene(), seed: 3, ...o });
const ZWEI = { spieler: [{ id: "a", name: "A", art: "wasser", team: "wasser" }, { id: "b", name: "B", art: "feuer", team: "feuer" }],
  bots: { art: "keine" }, schwierigkeit: "normal" };

// ---------------------------------------------------------------- Tornado
function tornadoLauf(schuetzeArt, nurZielen = false) {
  const kern = neu({ mehrspieler: ZWEI });
  kern.starteRunde({ modus: "stadt", art: "wasser", dauer: 600 });
  kern.tornadoSys.erzeuge("feuer", 0.5);
  const d = schuetzeArt ? kern.fernDrachen().find(x => x.art === schuetzeArt) : null;
  if (d) kern.verwaltung.abheben(d, kern.zeit());
  let seite0 = null;
  for (let i = 0; i < 60 * 5; i++) {
    const t = kern.tornadoSys.tornados()[0];
    if (!t) break;
    if (d) {
      const px = t.x + 30, pz = t.z + 6, py = Math.max(kern.welt.hohen.hill(px, pz), 0) + 12;
      kern.strahlen.setzeVorrat(d.id, { tank: 1, glut: 1 });
      kern.verwaltung.setzeFernLage(d, { pos: [px, py, pz], yaw: -Math.PI / 2, pitch: 0, roll: 0, tempo: 0, spucken: !nurZielen });
      if (nurZielen) for (let s = 1; s <= 26; s++) kern.strahlen.pruefeKollision(px - s * 2.6, py, pz);
    }
    kern.schritt(DT);
  }
  const t = kern.tornadoSys.tornados()[0];
  return t ? t.kraft : 0;
}
{
  const ohne = tornadoLauf(null), wasser = tornadoLauf("wasser"), feuer = tornadoLauf("feuer"), zielen = tornadoLauf("wasser", true);
  const f = (v) => v.toFixed(3);
  pruefe("Feuertornado: gegnerisches Wasser schwächt ihn", wasser < ohne - 0.1, `ohne ${f(ohne)}, mit Wasser ${f(wasser)}`);
  pruefe("Feuertornado: eigenes Feuer stärkt ihn", feuer > ohne + 0.1, `ohne ${f(ohne)}, mit Feuer ${f(feuer)}`);
  pruefe("Zielen allein (Zielhilfe) verändert ihn nicht", Math.abs(zielen - ohne) < 0.005, `ohne ${f(ohne)}, nur gezielt ${f(zielen)}`);
  pruefe("ein Gegner allein löscht einen halben Tornado nicht in 5 s", wasser > 0.02, f(wasser));
}

// ---------------------------------------------------------------- Wiederaufbau
{
  const kern = neu();
  kern.starteRunde({ modus: "stadt", art: "wasser", ohneSpieler: true, dauer: 3600 });
  kern.ki.alleEntfernen();
  const haus = kern.stadt.haeuser.find(h => h.brennbar);
  // Claude 16.12.: Die Wartezeit bis zum Baubeginn lost jedes Haus beim Zerstören neu aus (58 s × 0,5…1,5); die
  // BAUZEIT bleibt nach jeder Zerstörung voll (das war der Fehler vom 12.12.: zweites Mal ohne Bauzeit).
  const { AUFBAU_WARTEZEIT: W, AUFBAU_STREUUNG: S, AUFBAU_DAUER: D } = kern.brennen.aufbauKonstanten;
  const lauf = () => { let s = 0, warte = 0, bau = 0;
    while (haus.zustand !== "heil" && s < 400 * 60) { kern.schritt(DT); s++; if (haus.zustand === "zerstoert") warte++; else if (haus.zustand === "aufbau") bau++; }
    return { warte: warte / 60, bau: bau / 60 }; };
  const laeufe = [];
  for (let i = 0; i < 12; i++) { kern.brennen.setzeHaus(haus.id, { zustand: "zerstoert" }); laeufe.push(lauf()); }
  const bau = laeufe.map(l => l.bau), warte = laeufe.map(l => l.warte);
  pruefe("Wiederaufbau: die Bauzeit ist nach JEDER Zerstörung voll und gleich lang", Math.max(...bau) - Math.min(...bau) < 1 && Math.abs(bau[0] - D) < 2,
    "Bauzeiten " + bau.map(z => z.toFixed(0)).join(" ") + ` s (Soll ${D})`);
  pruefe(`Wiederaufbau: die Wartezeit davor streut je Zerstörung zwischen ${W * (1 - S)} und ${W * (1 + S)} s`,
    warte.every(z => z >= W * (1 - S) - 0.5 && z <= W * (1 + S) + 0.5) && Math.max(...warte) - Math.min(...warte) > 15,
    "Wartezeiten " + warte.map(z => z.toFixed(0)).join(" ") + " s");
  pruefe("Wiederaufbau: im Mittel 60 s Wartezeit, gestreut ±50 %", W === 60 && S === 0.5, `W ${W}, S ${S}`);
}

// ---------------------------------------------------------------- Endtext Stadtmodus
for (const [art, kaputt] of [["feuer", true], ["feuer", false], ["wasser", true], ["wasser", false]]) {
  const kern = neu();
  let ende = null;
  kern.beiEreignis(e => { if (e.typ === "rundenende") ende = e.details; });
  kern.starteRunde({ modus: "stadt", art, dauer: 2 });
  kern.ki.alleEntfernen();
  if (kaputt) for (const h of kern.stadt.haeuser) if (h.brennbar) kern.brennen.setzeHaus(h.id, { zustand: "zerstoert" });
  for (let i = 0; i < 200 && !ende; i++) kern.schritt(DT);
  const erwartet = ende.ergebnis === "wasser" ? /gerettet/ : /gefallen/;
  pruefe(`Heile Stadt → Wasser, zerstörte → Feuer (Spieler ${art})`, ende.ergebnis === (kaputt ? "feuer" : "wasser"), ende.ergebnis);
  pruefe(`Endtext passt zum Ergebnis (Spieler ${art}, Stadt ${kaputt ? "zerstört" : "heil"})`, erwartet.test(ende.text) && ende.sieg === (ende.ergebnis === art),
    `${ende.ergebnis}: „${ende.text}“, sieg ${ende.sieg}`);
}

// ---------------------------------------------------------------- Rundenverlauf (Alex 13.12.)
{
  const lauf = (modus) => {
    const kern = neu();
    let ende = null;
    kern.beiEreignis(e => { if (e.typ === "rundenende") ende = e.details; });
    kern.starteRunde({ modus, art: "wasser", dauer: 22, ziel: 1 });
    kern.ki.alleEntfernen();
    const br = kern.stadt.haeuser.filter(h => h.brennbar);
    for (let i = 0; i < 60 * 40 && !ende; i++) {
      if (i === 60 * 12) br.slice(0, Math.ceil(br.length * 0.7)).forEach(h => kern.brennen.setzeHaus(h.id, { zustand: "zerstoert" }));
      kern.schritt(DT);
    }
    return ende;
  };
  const e = lauf("stadt"), v = e && e.verlauf;
  pruefe("Rundenverlauf: Start 100 %, alle 5 s ein Wert, letzter Wert = Endstand (22-s-Runde: 6 Werte)",
    !!v && v.schritt === 5 && v.werte.length === 6 && v.werte[0] === 100 && v.werte[2] === 100 && v.werte[3] < 50 && Math.abs(v.werte[5] - e.stadtProzent) <= 1, JSON.stringify([v, e && e.stadtProzent]));
}
// ---------------------------------------------------------------- keine Sofort-Regel mehr (Alex 13.12.)
{
  const m = await import(new URL("spiel/js/modus.js", WURZEL).href);
  const probe = (dauer, heil, schritte) => {   // heil = Zahl der Häuser, die stehen bleiben
    const kern = neu();
    let ende = null;
    kern.beiEreignis(e => { if (e.typ === "rundenende") ende = e.details; });
    kern.starteRunde({ modus: "stadt", art: "wasser", dauer });
    kern.ki.alleEntfernen();
    const br = kern.stadt.haeuser.filter(h => h.brennbar);
    br.slice(heil).forEach(h => kern.brennen.setzeHaus(h.id, { zustand: "zerstoert" }));
    for (let i = 0; i < schritte && !ende; i++) kern.schritt(DT);
    return { prozent: kern.stadt.zustandsUebersicht().zustandProzent, ende: ende ? ende.ergebnis : null, regel: kern.modus.wertung().runde.regel };
  };
  const a = probe(300, 0, 600), b = probe(1800, 3, 600);
  pruefe("Stadt bei 0 % bzw. ~10 %: die Runde läuft weiter (kein Sofort-Sieg für Feuer)", a.prozent < 5 && a.ende === null && b.prozent < 14 && b.ende === null, JSON.stringify([a.prozent, a.ende, b.prozent, b.ende]));
  const c = probe(8, 0, 700);
  pruefe("… am Rundenende gewinnt dann Feuer (unter 50 %)", c.ende === "feuer", JSON.stringify([c.prozent, c.ende]));
  pruefe("Regeltext nennt nur noch das Rundenende; sofortGrenze gibt es nicht mehr", /Rundenende/.test(a.regel) && !/sofort/i.test(a.regel) && m.sofortGrenze === undefined, a.regel);
}

// ---------------------------------------------------------------- Ei: Lage am Markt (Alex 17.12.: 8 m zum Wassernest)
for (const seed of [3, 11]) {
  const kern = erzeugeKern({ szene: new THREE.Scene(), seed });
  kern.starteRunde({ modus: "ei", art: "wasser", ohneSpieler: true, dauer: 300, ziel: 2 });
  const [ex, , ez] = kern.eiSys.marktPos(), e = { x: ex, z: ez };   // marktPos liefert [x, y, z]
  const m = kern.stadt.markt, h = kern.hoehlenSys.hoehlen, K = kern.eiSys.konstanten;
  const w = h.wasser.nest, f = h.feuer.nest, l = Math.hypot(f.x - w.x, f.z - w.z);
  // Anteil der Verschiebung entlang der Linie Wassernest → Feuernest (negativ = zum Wassernest) und quer dazu
  const laengs = ((e.x - m.x) * (f.x - w.x) + (e.z - m.z) * (f.z - w.z)) / l;
  const quer = Math.abs(((e.x - m.x) * -(f.z - w.z) + (e.z - m.z) * (f.x - w.x)) / l);
  pruefe(`Ei liegt ${K.EI_ZUM_WASSERNEST} m auf der Linie Nest–Nest zum Wassernest hin und ${K.EI_ABSTAND_KIRCHE} m quer dazu (Startwert ${seed})`,
    K.EI_ZUM_WASSERNEST === 2 && Math.abs(laengs + 2) < 0.01 && Math.abs(quer - K.EI_ABSTAND_KIRCHE) < 0.01,
    `längs ${laengs.toFixed(2)} m, quer ${quer.toFixed(2)} m; zum Wassernest ${Math.hypot(e.x - w.x, e.z - w.z).toFixed(0)} m, zum Feuernest ${Math.hypot(e.x - f.x, e.z - f.z).toFixed(0)} m`);
  // frei auf dem Platz: kein Gebäude überdeckt die Stelle
  let naechstes = Infinity, name = "";
  for (const haus of kern.stadt.haeuser) { const a = Math.hypot(haus.position.x - e.x, haus.position.z - e.z) - (haus.halbmesser || 0); if (a < naechstes) { naechstes = a; name = haus.art || "haus"; } }
  pruefe(`… und frei auf dem Platz: das nächste Gebäude ist mehr als 2 m entfernt (Startwert ${seed})`, naechstes > 2, `${name} in ${naechstes.toFixed(1)} m`);
}

// ---------------------------------------------------------------- Ei: Match endet, Verlängerung endet
{
  const kern = neu();
  let ende = null, wechsel = 0;
  kern.beiEreignis(e => { if (e.typ === "rundenende") ende = e.details; if (e.typ === "rundenwechsel") { wechsel++; kern.modus.weiterRunde(); kern.ki.alleEntfernen(); } });
  kern.starteRunde({ modus: "ei", art: "wasser", ohneSpieler: true, dauer: 5, ziel: 2 });
  kern.ki.alleEntfernen();
  for (let i = 0; i < 60 * 5 * 12 && !ende; i++) kern.schritt(DT);
  pruefe("Ei-Match ohne Ablieferung endet nach 2 × Ziel + 1 Runden unentschieden", !!ende && ende.ergebnis === "unentschieden" && wechsel === 4,
    `Rundenwechsel ${wechsel}, Ende ${ende ? ende.ergebnis + " – " + ende.text : "keins"}`);
}
{
  const kern = neu({ mehrspieler: ZWEI });
  let ereignis = null;
  kern.beiEreignis(e => { if (e.typ === "rundenende" || e.typ === "rundenwechsel") ereignis = e; });
  kern.starteRunde({ modus: "ei", art: "wasser", dauer: 3, ziel: 3 });
  const d = kern.fernDrachen().find(x => x.spielerId === "a");
  kern.verwaltung.abheben(d, kern.zeit());
  const m = kern.eiSys.marktPos();
  let sek = 0;
  // Träger kreist über dem Markt und liefert nie ab
  while (!ereignis && sek < 120) {
    for (let i = 0; i < 60; i++) { kern.verwaltung.setzeFernLage(d, { pos: [m[0], m[1] + 3, m[2]], yaw: 0, pitch: 0, roll: 0, tempo: 20, spucken: false }); kern.schritt(DT); }
    sek++;
  }
  pruefe("Ei-Verlängerung endet nach 60 s, auch wenn das Ei getragen wird", !!ereignis && sek >= 60 && sek <= 66, `Rundenende nach ${sek} s`);
}

// ---------------------------------------------------------------- Ei: Träger verlässt die Runde
{
  const kern = neu({ mehrspieler: ZWEI });
  kern.starteRunde({ modus: "ei", art: "wasser", dauer: 300, ziel: 3 });
  const d = kern.fernDrachen().find(x => x.spielerId === "a");
  kern.verwaltung.abheben(d, kern.zeit());
  const m = kern.eiSys.marktPos();
  for (let i = 0; i < 30; i++) { kern.verwaltung.setzeFernLage(d, { pos: [m[0], m[1] + 3, m[2]], yaw: 0, pitch: 0, roll: 0, tempo: 20, spucken: false }); kern.schritt(DT); }
  const vorher = kern.eiSys.info().zustand;
  kern.verwaltung.setzeNest(d, kern.zeit()); d.unverwundbar = true; kern.verwaltung.setzeFernLage(d, null);   // wie raum-worker „verlassen“
  for (let i = 0; i < 10; i++) kern.schritt(DT);
  const danach = kern.eiSys.info(), nest = kern.eiSys.nestPos("wasser");
  const zumNest = Math.hypot(danach.pos[0] - nest[0], danach.pos[2] - nest[2]), zumMarkt = Math.hypot(danach.pos[0] - m[0], danach.pos[2] - m[2]);
  pruefe("Träger verlässt die Runde: Ei fällt dort, wo es getragen wurde", vorher === "getragen" && danach.zustand === "liegt" && zumMarkt < 10 && zumNest > 100,
    `${zumMarkt.toFixed(0)} m vom Markt, ${zumNest.toFixed(0)} m vom eigenen Nest`);
}

// ---------------------------------------------------------------- Katapult-Frist + Vorrat im Netz-Abbild
{
  const kern = neu({ mehrspieler: ZWEI });
  kern.starteRunde({ modus: "stadt", art: "wasser", dauer: 600 });
  const d = kern.fernDrachen().find(x => x.art === "feuer");
  kern.verwaltung.abheben(d, kern.zeit());
  kern.katapultSys.setze({ ladung: 1, bereit: true });
  const k = kern.katapultSys.info();
  const lage = { pos: [k.x + 5, k.y + 8, k.z], yaw: 0, pitch: 0, roll: 0, tempo: 10, spucken: false };
  let geparkt = -1, frei = -1;
  for (let i = 0; i < 60 * 40; i++) {
    if (d.phase === "flug") kern.verwaltung.setzeFernLage(d, lage);
    kern.schritt(DT);
    if (geparkt < 0 && d.phase === "geparkt") geparkt = i / 60;
    if (geparkt >= 0 && frei < 0 && d.phase === "flug") { frei = i / 60; break; }
  }
  pruefe("Katapult: Spieler wird nach ~25 s Zielen wieder abgehoben", geparkt >= 0 && frei - geparkt > 24 && frei - geparkt < 27, `geparkt ${geparkt.toFixed(1)} s, frei nach ${(frei - geparkt).toFixed(1)} s`);
  kern.strahlen.setzeVorrat(d.id, { glut: 0.37 });
  const z = kern.zustandFuerNetz().drachen.find(x => x.id === d.id);
  pruefe("Netz-Abbild enthält den Vorrat der Spielerdrachen", Array.isArray(z.vorrat) && Math.abs(z.vorrat[1] - 0.37) < 0.02, JSON.stringify(z.vorrat));
}
console.log(`\n${ok} OK, ${schlecht} FAIL`);
process.exit(schlecht ? 1 : 0);
