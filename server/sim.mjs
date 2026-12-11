// sim.mjs – Etappe 6a: die gemeinsame Welt OHNE Browser rechnen.
// Startet den Spielkern (spiel/js/kern.js) mit der Browser-Attrappe
// (umgebung.mjs), setzt eine KI-Runde an und rechnet sie in festen
// 60-Hz-Schritten so schnell wie möglich durch.
// Aufruf:  node server/sim.mjs [--seed 1] [--sekunden 120] [--modus stadt|tdm|ei]
import "./umgebung.mjs";
import { performance } from "node:perf_hooks";

// Argumente
const arg = (name, fallback) => {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
};
const seed = Number(arg("seed", 1));
const sekunden = Number(arg("sekunden", 120));
const modus = arg("modus", "stadt");
if (!["stadt", "tdm", "ei"].includes(modus)) {
  console.error("Unbekannter Modus:", modus, "(stadt|tdm|ei)");
  process.exit(1);
}

const SIM_HZ = 60;
const SIM_DT = 1 / SIM_HZ;

const tStart = performance.now();
const THREE = await import("three");
const { erzeugeKern } = await import("../spiel/js/kern.js");
const szene = new THREE.Scene();
const kern = erzeugeKern({ szene, seed });
const tKern = performance.now();

// KI-Runde ohne Spieler (3 gegen 3)
kern.starteRunde({ modus, art: "wasser", schwierigkeit: "normal", ohneSpieler: true });

// feste Schritte so schnell wie möglich
let schritte = 0;
let msMax = 0;
let msSumme = 0;
const tRechnen = performance.now();
while (schritte < Math.round(sekunden * SIM_HZ)) {
  const t0 = performance.now();
  kern.schritt(SIM_DT);
  const ms = performance.now() - t0;
  msSumme += ms;
  if (ms > msMax) msMax = ms;
  schritte++;
}
const tFertig = performance.now();

// ---- Ausgabe
const speicherMB = Math.round(process.memoryUsage().rss / 1e6);
const stadt = kern.stadt.zustandsUebersicht();
const runde = kern.modus.holeRunde();
const kz = kern.katapultSys.info();
const tornadoStat = kern.tornadoSys.statistik();
const abschuesse = kern.kampf.abschuesse();
const zustand = kern.zustandFuerNetz();
const netzBytes = JSON.stringify(zustand).length;

console.log(`Drachenwacht-Kern, Modus ${modus}, Seed ${seed}, ${sekunden} s Spielzeit`);
console.log(`Aufbau (Kern):        ${Math.round(tKern - tStart)} ms`);
console.log(`Rechnen:              ${Math.round(tFertig - tRechnen)} ms für ${schritte} Schritte`);
console.log(`ms je Schritt:        Mittel ${(msSumme / schritte).toFixed(3)} · Max ${msMax.toFixed(3)}`);
console.log(`Speicher:             ${speicherMB} MB (RSS)`);
console.log(`Stadt:                ${stadt.zustandProzent} % (heil ${stadt.heil} · brennend ${stadt.brennend} · zerstört ${stadt.zerstoert})`);
console.log(`Abschüsse:            ${abschuesse.length}${abschuesse.length ? " · " + JSON.stringify(abschuesse) : ""}`);
console.log(`Tornados:             entstanden W ${tornadoStat.entstanden.wasser} / F ${tornadoStat.entstanden.feuer} · Abbrüche ${JSON.stringify(tornadoStat.abbrueche)}`);
console.log(`Katapult:             Schüsse ${kz.schuesse} · Ladung ${kz.ladung} · bereit ${kz.bereit}`);
console.log(`Rundenstand:          ${JSON.stringify(runde.ergebnis !== null ? runde.ergebnis : { modus: runde.modus, zeitRest: Math.round(runde.zeitRest), laeuft: runde.laeuft })}`);
console.log(`zustandFuerNetz():    ${netzBytes} Bytes JSON`);