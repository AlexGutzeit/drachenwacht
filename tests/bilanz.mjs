// Claude 12.12.2026 – Balance messen: viele Runden KI gegen KI ohne Browser, mehrere gleichzeitig.
// Der Zufall ist je Runde festgelegt (Startwert) – dieselbe Runde liefert dasselbe Ergebnis; Änderungen an den
// Regeln lassen sich so Runde für Runde vergleichen.
//   node test/bilanz.mjs <stadt|tdm|ei> [Runden=30] [Dauer s=300] [leicht|normal|schwer] [gleichzeitig=6] [erster Startwert=1]
//   Umgebung DW_SPIEL=/pfad/zu/einer/kopie  → misst eine Variante (Ordner mit spiel/ und server/)
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ICH = fileURLToPath(import.meta.url);
const WURZEL = process.env.DW_SPIEL || path.resolve(path.dirname(ICH), "..");

if (process.argv[2] === "--runde") {
  // ------------------------------------------------------------ eine Runde (Kindprozess)
  const [modus, seedS, dauerS, schwierigkeit] = process.argv.slice(3);
  const seed = Number(seedS), dauer = Number(dauerS);
  // fester Zufall (mulberry32) statt Math.random – macht die Runde wiederholbar
  let z = (seed * 2654435761) >>> 0;
  Math.random = () => { z |= 0; z = (z + 0x6D2B79F5) | 0; let t = Math.imul(z ^ (z >>> 15), 1 | z); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  await import(path.join(WURZEL, "server/umgebung.mjs"));
  const THREE = await import("three");
  const { erzeugeKern } = await import(path.join(WURZEL, "spiel/js/kern.js"));
  console.warn = () => {};
  const kern = erzeugeKern({ szene: new THREE.Scene(), seed });
  let ende = null, weiterIn = -1;
  kern.beiEreignis(e => { if (e.typ === "rundenende") ende = e.details; if (e.typ === "rundenwechsel") weiterIn = 60; });
  kern.starteRunde({ modus, art: "wasser", schwierigkeit, ohneSpieler: true, dauer, ziel: modus === "ei" ? 2 : 20 });
  const max = Math.round((modus === "ei" ? dauer * 5 + 400 : modus === "tdm" ? 760 : dauer + 5) * 60);
  let stadtSumme = 0, n = 0;
  for (let i = 0; i < max && !ende; i++) {
    kern.schritt(1 / 60);
    if (weiterIn > 0 && --weiterIn === 0) { weiterIn = -1; kern.modus.weiterRunde(); }
    if (i % 60 === 0) { stadtSumme += kern.stadt.zustandsUebersicht().zustandProzent; n++; }
  }
  const ab = kern.kampf.abschuesse(), r = kern.modus.holeRunde(), w = kern.modus.wertung();
  const summe = (team, k) => w.zeilen.filter(x => x.team === team).reduce((a, x) => a + (x[k] || 0), 0);
  console.log("ERGEBNIS " + JSON.stringify({ seed, ergebnis: ende ? ende.ergebnis : "kein Ende", stadt: ende ? ende.stadtProzent : null, stadtMittel: +(stadtSumme / n).toFixed(1),
    zeit: +kern.zeit().toFixed(0), abW: ab.filter(a => a.schuetze && a.schuetze.team === "wasser").length, abF: ab.filter(a => a.schuetze && a.schuetze.team === "feuer").length,
    torn: kern.tornadoSys.statistik().entstanden, kat: kern.katapultSys.info().schuesse, ei: r.rundenSiege || null,
    entz: summe("feuer", "entzuendet"), gel: summe("wasser", "geloescht"),
    // Claude 12.12.: wie oft brach eine KI einen Tornado-Versuch ab, weil 20 s niemand dazukam
    kreisAb: kern.ki.tornadoAlleinAbbrueche ? kern.ki.tornadoAlleinAbbrueche() : null }));
  process.exit(0);
}

// -------------------------------------------------------------- Sammellauf
const modus = process.argv[2] || "stadt";
const runden = Number(process.argv[3] || 30), dauer = Number(process.argv[4] || 300);
const schwierigkeit = process.argv[5] || "normal", gleichzeitig = Number(process.argv[6] || 6), erster = Number(process.argv[7] || 1);
const offen = Array.from({ length: runden }, (_, i) => erster + i), erg = [];
await Promise.all(Array.from({ length: gleichzeitig }, async () => {
  while (offen.length) {
    const seed = offen.shift();
    const r = await new Promise((fertig) => {
      const p = spawn(process.execPath, [ICH, "--runde", modus, String(seed), String(dauer), schwierigkeit], { stdio: ["ignore", "pipe", "ignore"] });
      let aus = ""; p.stdout.on("data", d => { aus += d; });
      p.on("exit", () => { const m = aus.match(/ERGEBNIS (.*)/); fertig(m ? JSON.parse(m[1]) : { seed, ergebnis: "ABSTURZ" }); });
    });
    erg.push(r);
  }
}));
erg.sort((a, b) => a.seed - b.seed);
const z = (e) => erg.filter(r => r.ergebnis === e).length;
const m = (k) => (erg.reduce((a, r) => a + (+r[k] || 0), 0) / erg.length).toFixed(1);
const gewertet = z("wasser") + z("feuer");
console.log(`${modus} · ${runden} Runden à ${dauer} s · ${schwierigkeit} · ${path.basename(WURZEL)}`);
console.log(`  Wasser ${z("wasser")} : ${z("feuer")} Feuer · unentschieden ${z("unentschieden")}${z("kein Ende") + z("ABSTURZ") ? ` · OHNE ENDE/ABSTURZ ${z("kein Ende") + z("ABSTURZ")}` : ""}` +
  ` → Wasser gewinnt ${gewertet ? (100 * z("wasser") / gewertet).toFixed(0) : "–"} % der entschiedenen Runden`);
console.log(`  Stadt am Ende Ø ${m("stadt")} % (im Rundenmittel ${m("stadtMittel")} %) · Abschüsse je Runde W ${m("abW")} : ${m("abF")} F · Katapult ${m("kat")} · ` +
  `Tornados W ${(erg.reduce((a, r) => a + (r.torn ? r.torn.wasser : 0), 0) / erg.length).toFixed(1)} : ${(erg.reduce((a, r) => a + (r.torn ? r.torn.feuer : 0), 0) / erg.length).toFixed(1)} F · ` +
  `entzündet ${m("entz")} · gelöscht ${m("gel")} · Rundendauer Ø ${m("zeit")} s`);
if (process.env.DW_EINZELN) console.log("  " + erg.map(r => `${r.seed}:${String(r.ergebnis)[0]}${r.stadt ?? ""}`).join(" "));
