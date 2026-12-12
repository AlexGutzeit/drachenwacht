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
  const bisHeil = () => { let s = 0; while (haus.zustand !== "heil" && s < 400 * 60) { kern.schritt(DT); s++; } return s / 60; };
  const zeiten = [];
  for (let i = 0; i < 3; i++) { kern.brennen.setzeHaus(haus.id, { zustand: "zerstoert" }); zeiten.push(bisHeil()); }
  pruefe("Wiederaufbau dauert nach JEDER Zerstörung gleich lang", Math.max(...zeiten) - Math.min(...zeiten) < 2 && zeiten[0] > 120,
    zeiten.map(z => z.toFixed(0) + " s").join(", "));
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
  pruefe(`Endtext passt zum Ergebnis (Spieler ${art}, Stadt ${kaputt ? "zerstört" : "heil"})`, erwartet.test(ende.text) && ende.sieg === (ende.ergebnis === art),
    `${ende.ergebnis}: „${ende.text}“, sieg ${ende.sieg}`);
}

// ---------------------------------------------------------------- Sofort-Grenze je Rundenlänge
{
  const { sofortGrenze } = await import(new URL("spiel/js/modus.js", WURZEL).href);
  const g = [300, 600, 900, 1200, 1800].map(sofortGrenze);
  pruefe("Sofort-Grenze: 20 % bis 15 min, 18 % bei 20 min, 14 % bei 30 min", g.join(",") === "20,20,20,18,14", g.join(","));
  const probe = (dauer, heil) => {   // heil = Zahl der Häuser, die stehen bleiben
    const kern = neu();
    let ende = null;
    kern.beiEreignis(e => { if (e.typ === "rundenende") ende = e.details; });
    kern.starteRunde({ modus: "stadt", art: "wasser", dauer });
    kern.ki.alleEntfernen();
    const br = kern.stadt.haeuser.filter(h => h.brennbar);
    br.slice(heil).forEach(h => kern.brennen.setzeHaus(h.id, { zustand: "zerstoert" }));
    for (let i = 0; i < 30; i++) kern.schritt(DT);
    return { prozent: kern.stadt.zustandsUebersicht().zustandProzent, ende: ende ? ende.ergebnis : null, grenze: kern.modus.holeRunde() && kern.modus.details().sofortGrenze };
  };
  const a = probe(300, 5), b = probe(1800, 5), c = probe(1800, 3);
  pruefe("5-min-Runde: bei ~16 % gewinnt Feuer sofort", a.prozent < 20 && a.prozent >= 14 && a.ende === "feuer", JSON.stringify(a));
  pruefe("30-min-Runde: bei ~16 % läuft sie weiter, unter 14 % gewinnt Feuer sofort", b.prozent >= 14 && b.ende === null && c.prozent < 14 && c.ende === "feuer", JSON.stringify([b, c]));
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
