// Claude 15.12.2026 (Alex: „Dass die Drachen erst später einen Tornado bilden? Ja, dann mach das.“): zufälliger Auftakt.
// Die KI beginnt in jeder Runde erst nach einer ausgelosten Wartezeit von selbst ihren ersten Tornado und fliegt erst
// dann zum ersten Mal zum Katapult. Der Ruf eines Menschen wirkt weiterhin sofort. Ohne Browser (Kern in Node).
import path from "node:path";
import { fileURLToPath } from "node:url";
const WURZEL = process.env.DW_SPIEL || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await import(path.join(WURZEL, "server/umgebung.mjs"));
const THREE = await import("three");
const { erzeugeKern } = await import(path.join(WURZEL, "spiel/js/kern.js"));
const { AUFTAKT_MIN, AUFTAKT_MAX } = await import(path.join(WURZEL, "spiel/js/ki.js"));
console.warn = () => {};
let ok = 0, schlecht = 0;
const pruefe = (n, b, i = "") => { b ? ok++ : schlecht++; console.log(`${b ? "OK  " : "FAIL"} ${n} ${i}`); };
const zufall = (seed) => { let z = (seed * 2654435761) >>> 0;
  Math.random = () => { z |= 0; z = (z + 0x6D2B79F5) | 0; let t = Math.imul(z ^ (z >>> 15), 1 | z); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const DT = 1 / 60;

/** Eine reine KI-Runde (Stadtmodus); misst, wann zum ersten Mal ein Feuer-KI kreist bzw. zum Katapult fliegt. */
function runde(seed, sek, auftakt) {
  zufall(seed);
  const kern = erzeugeKern({ szene: new THREE.Scene(), seed });
  kern.starteRunde({ modus: "stadt", art: "wasser", schwierigkeit: "normal", ohneSpieler: true, dauer: 900 });
  if (auftakt) kern.ki.setzeAuftakt(auftakt[0], auftakt[1]);
  const feuer = kern.verwaltung.drachen.filter(d => d.art === "feuer");
  let ersterKreis = null, erstesKatapult = null, ersterSchuss = null, info = null;
  for (let i = 0; i < sek * 60; i++) {
    kern.schritt(DT);
    const t = (i + 1) * DT;
    if (!info) info = kern.ki.auftaktInfo();
    for (const d of feuer) {
      const z = (kern.ki.kiRoh(d.id) || {}).zustand;
      if (z === "tornadoKreis" && ersterKreis === null) ersterKreis = +t.toFixed(1);
      if (z === "katapult" && erstesKatapult === null) erstesKatapult = +t.toFixed(1);
    }
    if (ersterSchuss === null && kern.katapultSys.info().schuesse > 0) ersterSchuss = +t.toFixed(1);
  }
  const rel = info ? { wasser: +(info.wasser - info.start).toFixed(1), feuer: +(info.feuer - info.start).toFixed(1), katapult: +(info.katapult - info.start).toFixed(1) } : null;
  return { ersterKreis, erstesKatapult, ersterSchuss, rel };
}

// ---------------------------------------------------------------- Auslosung
{
  const lose = [];
  for (let s = 1; s <= 8; s++) lose.push(runde(s, 1).rel);
  const alle = lose.flatMap(l => [l.wasser, l.feuer, l.katapult]);
  pruefe(`Jede Runde lost drei Wartezeiten aus, alle zwischen ${AUFTAKT_MIN} und ${AUFTAKT_MAX} s`,
    lose.every(Boolean) && alle.every(x => x >= AUFTAKT_MIN && x <= AUFTAKT_MAX), JSON.stringify(lose.slice(0, 3)));
  const feuerZeiten = lose.map(l => l.feuer);
  pruefe("Die Wartezeiten unterscheiden sich von Runde zu Runde und zwischen den Seiten (Spanne der Feuer-Zeiten ≥ 25 s)",
    Math.max(...feuerZeiten) - Math.min(...feuerZeiten) >= 25 && lose.every(l => Math.abs(l.wasser - l.feuer) > 0.01),
    "Feuer: " + feuerZeiten.join(" ") + " | Wasser: " + lose.map(l => l.wasser).join(" "));
  // dieselbe Runde zweimal mit demselben Zufall → dieselbe Auslosung (Messungen bleiben wiederholbar)
  const a = runde(5, 1).rel, b = runde(5, 1).rel;
  pruefe("Gleicher Zufall, gleiche Auslosung (Messungen bleiben wiederholbar)", JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a));
}

// ---------------------------------------------------------------- Wirkung
{
  // Vergleich: dieselbe Runde ohne Wartezeit (wie früher) und mit fester Wartezeit von 60 s
  const frueher = runde(3, 45, [0, 0]);
  pruefe("Ohne Wartezeit (0 s) beginnt Feuer wie früher sofort: Kreisen oder Katapult in den ersten 20 s",
    (frueher.ersterKreis !== null && frueher.ersterKreis < 20) || (frueher.erstesKatapult !== null && frueher.erstesKatapult < 20), JSON.stringify(frueher));
  const spaet = runde(3, 240, [60, 60]);
  pruefe("Mit 60 s Wartezeit: vorher kreist kein Feuer-KI für einen Tornado und keiner fliegt zum Katapult",
    (spaet.ersterKreis === null || spaet.ersterKreis >= 60) && (spaet.erstesKatapult === null || spaet.erstesKatapult >= 60) && (spaet.ersterSchuss === null || spaet.ersterSchuss >= 60), JSON.stringify(spaet));
  // Wann genau, hängt vom Stand ab: Nach 60 s brennt schon einiges, Tornado und Katapult lohnen sich erst wieder,
  // wenn genug heile Häuser beisammenstehen – deshalb nur „irgendwann danach“ (innerhalb von 3 Minuten).
  pruefe("… danach beginnt die KI wieder von selbst (Kreisen oder Katapult-Anflug innerhalb von 3 Minuten nach Ablauf)",
    (spaet.ersterKreis !== null && spaet.ersterKreis >= 60) || (spaet.erstesKatapult !== null && spaet.erstesKatapult >= 60), JSON.stringify(spaet));
}

// ---------------------------------------------------------------- Ruf eines Menschen wirkt trotz Wartezeit
{
  zufall(4);
  const kern = erzeugeKern({ szene: new THREE.Scene(), seed: 4 });
  kern.starteRunde({ modus: "stadt", art: "feuer", schwierigkeit: "normal", dauer: 900 });
  kern.ki.setzeAuftakt(600, 600);   // die KI dürfte in diesem Test von selbst nie beginnen
  const v = kern.verwaltung, m = kern.stadt.markt;
  const mensch = v.drachen.find(d => d.spieler && d.team === "feuer");
  const gefaehrten = v.drachen.filter(d => d.team === "feuer" && !d.spieler);
  const halte = () => { mensch.phase = "flug"; mensch.lebt = true; mensch.gesundheit = 100; mensch.schutzBis = 1e9;
    mensch.flug.setze({ pos: [m.x, 150, m.z], kurs: 0, tempo: 0 }); mensch.gruppe.position.set(m.x, 150, m.z); };
  let vorRuf = 0, nachRuf = 0, angenommen = null;
  for (let i = 0; i < 60 * 70; i++) {
    halte();
    if (i === 60 * 30) angenommen = kern.rufeTornado(mensch.id);
    kern.schritt(DT);
    const kreisend = gefaehrten.filter(d => (kern.ki.kiRoh(d.id) || {}).zustand === "tornadoKreis").length;
    if (i < 60 * 30) vorRuf = Math.max(vorRuf, kreisend); else nachRuf = Math.max(nachRuf, kreisend);
  }
  pruefe("Während der Wartezeit beginnt die KI im Team eines Menschen keinen Tornado von selbst (30 s)", vorRuf === 0, `Kreisende vor dem Ruf: ${vorRuf}`);
  pruefe("Ruft der Mensch, kommen die Gefährten trotz Wartezeit sofort (mindestens einer kreist binnen 40 s)", !!angenommen && nachRuf >= 1, `Ruf angenommen: ${JSON.stringify(angenommen)}, Kreisende danach: ${nachRuf}`);
}

console.log(`${ok} OK, ${schlecht} FAIL`);
process.exit(schlecht ? 1 : 0);
