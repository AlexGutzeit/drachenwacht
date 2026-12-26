// Claude 12.12.2026 (Alex: „Es soll im KI-Verhalten keinen Unterschied geben, ob ein Mensch dabei ist oder nicht“):
// Die KI-Gefährten beginnen einen Tornado auch dann von selbst, wenn ein lebender Mensch im Team ist, der NICHT kreist.
// Früher: nie (das Team des Spielers bekam nur Tornados, wenn er selbst kreiste). Ohne Browser (Kern in Node).
//   DW_SPIEL=/pfad/zu/einer/kopie node test/ki-tornado-mensch.mjs   → Gegenprobe gegen einen anderen Stand
import path from "node:path";
import { fileURLToPath } from "node:url";
const WURZEL = process.env.DW_SPIEL || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await import(path.join(WURZEL, "server/umgebung.mjs"));
const THREE = await import("three");
const { erzeugeKern } = await import(path.join(WURZEL, "spiel/js/kern.js"));
console.warn = () => {};
let ok = 0, schlecht = 0;
const pruefe = (n, b, i = "") => { b ? ok++ : schlecht++; console.log(`${b ? "OK  " : "FAIL"} ${n} ${i}`); };

/** Eine Stadt-Runde mit einem Menschen im Team `art`, der weit weg von der Quelle geradeaus „parkt“ (kreist nie). */
function runde(art, seed, maxSek, bisEnde = false) {
  let z = (seed * 2654435761) >>> 0;
  Math.random = () => { z |= 0; z = (z + 0x6D2B79F5) | 0; let t = Math.imul(z ^ (z >>> 15), 1 | z); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const kern = erzeugeKern({ szene: new THREE.Scene(), seed });
  kern.starteRunde({ modus: "stadt", art, schwierigkeit: "normal", dauer: 900 });
  if (kern.ki.setzeAuftakt) kern.ki.setzeAuftakt(0, 0);   // hier geht es um die Mensch-Regel, nicht um den zufälligen Auftakt (15.12., eigener Test auftakt.mjs)
  const v = kern.verwaltung;
  const mensch = v.drachen.find(d => d.spieler && d.team === art);
  const m = kern.stadt.markt;
  let immerLebendig = !!mensch, entstanden = 0, zeit = 0, kreiser = new Set();
  const gefaehrten = v.drachen.filter(d => d.team === art && !d.spieler);
  const alleinSeit = new Map(); let alleinMax = 0;
  for (let i = 0; i < maxSek * 60; i++) {
    // Mensch: lebt, fliegt, steht hoch über dem Markt – weit weg von See und Lavaspalte, ohne Kurve
    mensch.phase = "flug"; mensch.lebt = true; mensch.gesundheit = 100; mensch.schutzBis = 1e9;
    mensch.flug.setze({ pos: [m.x, 150, m.z], kurs: 0, tempo: 0 });
    mensch.gruppe.position.set(m.x, 150, m.z);
    if (bisEnde) {
      // zweiter Gefährte dauerhaft „beschädigt auf dem Rückzug“ und weit weg: steht für den Tornado nicht bereit
      const g = gefaehrten[1];
      g.phase = "flug"; g.lebt = true; g.gesundheit = 15; g.schutzBis = 1e9;
      g.flug.setze({ pos: [m.x + 60, 150, m.z], kurs: 0, tempo: 0 }); g.gruppe.position.set(m.x + 60, 150, m.z);
    }
    kern.schritt(1 / 60);
    if (!mensch.lebt) immerLebendig = false;
    for (const id of kern.tornadoSys.storer(art) || []) kreiser.add(id);
    // Wie lange hängt ein Gefährte im Kreis-Zustand, während zu wenige mitmachen? (nötig: 2 von 3; der Mensch macht nie mit)
    const dabei = gefaehrten.filter(d => d.lebt && d.phase === "flug" && (kern.ki.kiRoh(d.id) || {}).zustand === "tornadoKreis");
    for (const d of gefaehrten) {
      if (dabei.includes(d) && dabei.length < 2) {
        if (!alleinSeit.has(d.id)) alleinSeit.set(d.id, i);
        alleinMax = Math.max(alleinMax, (i - alleinSeit.get(d.id)) / 60);
      } else alleinSeit.delete(d.id);
    }
    entstanden = kern.tornadoSys.statistik().entstanden[art];
    zeit = i / 60;
    if (entstanden > 0 && !bisEnde) break;
  }
  return { entstanden, zeit: Math.round(zeit), immerLebendig, menschKreiste: kreiser.has(mensch.id), kiKreiser: [...kreiser].filter(id => id !== mensch.id).length,
    alleinMax: +alleinMax.toFixed(1), abbrueche: kern.ki.tornadoAlleinAbbrueche ? kern.ki.tornadoAlleinAbbrueche() : null,
    rueckkehren: kern.ki.tornadoRueckkehren ? kern.ki.tornadoRueckkehren() : null };
}

// Je Team vier feste Runden. In JEDER muss die KI es von selbst versuchen (kreisen, während der Mensch lebt und nicht
// kreist). Entstehen muss der Tornado nicht in jeder: Im Dreier-Team müssen dann BEIDE Gefährten gleichzeitig kreisen
// (Hälfte von drei = zwei) – das gelingt nicht immer, genau wie ein reines KI-Team mit einem Verhinderten.
for (const art of ["wasser", "feuer"]) {
  let entstanden = 0;
  for (const seed of [1, 2, 3, 4]) {
    const r = runde(art, seed, 300);
    entstanden += r.entstanden;
    pruefe(`Mensch im Team ${art} (Startwert ${seed}), kreist nie: die KI-Gefährten beginnen von selbst zu kreisen`,
      r.immerLebendig && !r.menschKreiste && r.kiKreiser > 0, JSON.stringify(r));
  }
  // Claude 24.12.: Beim Wasser gelingt es nur in etwa jeder dritten Runde (je 32 Runden: 14 vor, 11 nach der Balance-Änderung) – vier Runden ohne sind normal. Deshalb weitersuchen.
  let runden = 4; while (!entstanden && runden < 12) entstanden += runde(art, ++runden, 300).entstanden;
  pruefe(`Team ${art}: so entsteht auch wirklich ein Tornado (mindestens in einer von höchstens zwölf Runden)`, entstanden > 0, `${entstanden} in ${runden} Runden`);
}
// Abbruch (Alex 12.12.: „Wenn keiner in absehbarer Zeit dazu kommt, soll abgebrochen werden und zurück in den Kampf“):
// Hier ist ein Gefährte dauerhaft beschädigt auf dem Rückzug (im Test festgehalten) – der andere darf höchstens 20 s
// allein im Kreis-Zustand bleiben (vorher bis zu 55 s).
{
  // Claude 26.12.: Nicht in jeder Runde bleibt überhaupt jemand allein (nach der Streuungs-Änderung kam es mit Startwert 1 nie vor, der Test hatte nichts zu prüfen). Deshalb weitersuchen,
  // bis die Lage eintritt; die Grenze von 20 s muss in JEDER gesehenen Runde halten.
  let s = 1, r = runde("wasser", s, 420, true), laengst = r.alleinMax; while (!r.abbrueche && laengst <= 20.6 && s < 8) { r = runde("wasser", ++s, 420, true); laengst = Math.max(laengst, r.alleinMax); }
  r.alleinMax = laengst; r.runden = s;
  pruefe("allein im Kreis-Zustand: nach spätestens 20 s Abbruch und zurück in den Kampf", r.alleinMax > 5 && r.alleinMax <= 20.6 && r.abbrueche > 0, JSON.stringify(r));
  pruefe("… und ohne Helfer im Anflug kehrt niemand um", r.rueckkehren === 0, `Umkehren ${r.rueckkehren}`);
}
// Umkehren (Alex 12.12.: „Wenn nach 20 Sekunden aber gerade jemand zum Helfen entgegenkommt, gemeinsam wieder zum See
// fliegen“): Gleiche Lage – aber direkt nach dem Abbruch fliegt der Mensch auf den See zu. Der Gefährte kehrt um und
// bleibt dabei, solange der Mensch kommt bzw. am See ist (kein zweiter Abbruch).
{
  let z = (1 * 2654435761) >>> 0;
  Math.random = () => { z |= 0; z = (z + 0x6D2B79F5) | 0; let t = Math.imul(z ^ (z >>> 15), 1 | z); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const kern = erzeugeKern({ szene: new THREE.Scene(), seed: 1 });
  kern.starteRunde({ modus: "stadt", art: "wasser", schwierigkeit: "normal", dauer: 900 });
  if (kern.ki.setzeAuftakt) kern.ki.setzeAuftakt(0, 0);   // hier geht es um die Mensch-Regel, nicht um den zufälligen Auftakt (15.12., eigener Test auftakt.mjs)
  const v = kern.verwaltung, mensch = v.drachen.find(d => d.spieler && d.team === "wasser"), m = kern.stadt.markt;
  const [g1, g2] = v.drachen.filter(d => d.team === "wasser" && !d.spieler);
  const see = kern.hohen ? kern.hohen.see : { x: -230, z: 170 };
  const halte = (d, x, y, zz, kurs = 0, tempo = 0) => {
    d.phase = "flug"; d.lebt = true; d.schutzBis = 1e9;
    d.flug.setze({ pos: [x, y, zz], kurs, tempo }); d.gruppe.position.set(x, y, zz);
  };
  const zustand = () => (kern.ki.kiRoh(g1.id) || {}).zustand;
  let abbruchBei = -1, umkehrBei = -1, anflugWeg = 0, zweiterAbbruch = false, kreistNachUmkehr = 0, schritte = 0;
  for (let i = 0; i < 420 * 60; i++) {
    mensch.gesundheit = 100; g2.gesundheit = 15;
    halte(g2, m.x + 60, 150, m.z);                                   // zweiter Gefährte: beschädigt, weit weg
    if (abbruchBei < 0) halte(mensch, m.x, 150, m.z);                // Mensch zuerst unbeteiligt über dem Markt
    else {
      // … nach dem Abbruch: Anflug auf den See mit 22 m/s, bis 60 m vor die Mitte, dort bleibt er
      anflugWeg = Math.min(anflugWeg + 22 / 60, Math.hypot(see.x - m.x, see.z - m.z) - 60);
      const dx = see.x - m.x, dz = see.z - m.z, L = Math.hypot(dx, dz);
      const kurs = -Math.atan2(dx, dz) * 180 / Math.PI;
      halte(mensch, m.x + dx / L * anflugWeg, 60, m.z + dz / L * anflugWeg, kurs, 22);
    }
    if (kern.tornadoSys.tornados().some(x => x.art === "feuer")) kern.tornadoSys.reset();      // hier geht es ums Umkehren; ein Feuertornado in der Nähe hat sonst Vorrang
    kern.schritt(1 / 60);
    const ab = kern.ki.tornadoAlleinAbbrueche(), um = kern.ki.tornadoRueckkehren();
    if (abbruchBei < 0 && ab > 0) abbruchBei = i / 60;
    if (abbruchBei >= 0 && umkehrBei < 0 && um > 0) umkehrBei = i / 60;
    if (umkehrBei >= 0) { schritte++; if (zustand() === "tornadoKreis") kreistNachUmkehr++; if (ab > 1) zweiterAbbruch = true; }
    if (umkehrBei >= 0 && i / 60 - umkehrBei > 40) break;
    if (abbruchBei >= 0 && umkehrBei < 0 && i / 60 - abbruchBei > 30) break;
  }
  pruefe("Helfer fliegt nach dem Abbruch auf den See zu: der Gefährte kehrt um (binnen weniger Sekunden)",
    abbruchBei > 0 && umkehrBei >= abbruchBei && umkehrBei - abbruchBei < 5, `Abbruch bei ${abbruchBei.toFixed(1)} s, Umkehr bei ${umkehrBei.toFixed(1)} s`);
  pruefe("… und bleibt dabei, solange der Helfer kommt bzw. am See ist (kein zweiter Abbruch in 40 s)",
    !zweiterAbbruch && schritte > 0 && kreistNachUmkehr / schritte > 0.95, `im Kreis-Zustand ${(100 * kreistNachUmkehr / Math.max(1, schritte)).toFixed(0)} %`);
}
// Tornado-Ruf (Alex 13.12.: „Den Tornado-Ruf finde ich eine gute Idee“): Zu Rundenbeginn lohnt sich der Wassertornado
// für die KI NICHT (heile, trockene Stadt: Wert 3,6 < 5). Ruft der Mensch, fliegen beide Gefährten trotzdem zur Quelle
// und der Tornado entsteht – ohne dass der Mensch selbst kreist. Zweiter Ruf sofort danach: abgelehnt (Abstand).
if (typeof (await (async () => { const k = erzeugeKern({ szene: new THREE.Scene(), seed: 9 }); return k.rufeTornado; })()) === "function") {
  let z = (7 * 2654435761) >>> 0;
  Math.random = () => { z |= 0; z = (z + 0x6D2B79F5) | 0; let t = Math.imul(z ^ (z >>> 15), 1 | z); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const lauf = (rufen) => {
    const kern = erzeugeKern({ szene: new THREE.Scene(), seed: 7 });
    kern.starteRunde({ modus: "stadt", art: "wasser", schwierigkeit: "normal", dauer: 900 });
    if (kern.ki.setzeAuftakt) kern.ki.setzeAuftakt(0, 0);   // hier geht es um die Mensch-Regel, nicht um den zufälligen Auftakt (15.12., eigener Test auftakt.mjs)
    const v = kern.verwaltung, mensch = v.drachen.find(d => d.spieler && d.team === "wasser"), m = kern.stadt.markt;
    // Feuer-KI still halten (sonst brennt es bald und Wasser startet ohnehin): alle Feuerdrachen bleiben im Nest
    const feuer = v.drachen.filter(d => d.team === "feuer");
    let angenommen = null, zweiter = null, lohnteVorher = null, entstanden = 0, nach = -1, standBeimRuf = null;
    for (let i = 0; i < 70 * 60; i++) {
      mensch.phase = "flug"; mensch.lebt = true; mensch.gesundheit = 100; mensch.schutzBis = 1e9;
      mensch.flug.setze({ pos: [m.x, 150, m.z], kurs: 0, tempo: 0 }); mensch.gruppe.position.set(m.x, 150, m.z);
      for (const f of feuer) { if (f.phase === "flug") v.setzeNest(f, kern.zeit(), { abhebenIn: 1e9 }); }
      if (i === 5 * 60) {
        lohnteVorher = kern.ki.tornadoDebug().wasser;
        if (rufen) { angenommen = kern.rufeTornado(mensch.id); zweiter = kern.rufeTornado(mensch.id); standBeimRuf = kern.tornadoSys.kreisStand().wasser; }
      }
      kern.schritt(1 / 60);
      entstanden = kern.tornadoSys.statistik().entstanden.wasser;
      if (entstanden && nach < 0) { nach = Math.round(i / 60 - 5); break; }
    }
    return { lohnteVorher, angenommen, zweiter, entstanden, nach, standBeimRuf, rufDanach: kern.tornadoSys.kreisStand().wasser };
  };
  const mit = lauf(true), ohne = lauf(false);
  pruefe("Tornado-Ruf: angenommen, zweiter Ruf sofort danach abgelehnt, Anzeige-Daten melden den Ruf",
    mit.angenommen === true && mit.zweiter === false && mit.standBeimRuf.ruf > 20 && mit.standBeimRuf.rufIn > 30, JSON.stringify([mit.angenommen, mit.zweiter, mit.standBeimRuf]));
  pruefe("Tornado-Ruf: obwohl es sich für die KI nicht lohnt, entsteht der Wassertornado (Mensch kreist nicht)",
    mit.lohnteVorher === false && mit.entstanden === 1 && mit.nach > 0 && mit.nach < 60, JSON.stringify(mit));
  pruefe("Gegenprobe ohne Ruf: in derselben Lage entsteht keiner", ohne.lohnteVorher === false && ohne.entstanden === 0, JSON.stringify(ohne));
  pruefe("solange der gerufene Tornado lebt, ist kein neuer Ruf möglich", mit.rufDanach.ruf === 0 && mit.rufDanach.rufIn > 0, JSON.stringify(mit.rufDanach));
} else {
  pruefe("Tornado-Ruf vorhanden (kern.rufeTornado)", false, "fehlt in diesem Stand");
}
// Anzeige-Daten: Zahl der Kreisenden und nötige Zahl stehen bereit (Hinweis „1 von 2 kreisen“)
{
  const kern = erzeugeKern({ szene: new THREE.Scene(), seed: 3 });
  kern.starteRunde({ modus: "stadt", art: "wasser", schwierigkeit: "normal", dauer: 300 });
  if (kern.ki.setzeAuftakt) kern.ki.setzeAuftakt(0, 0);   // hier geht es um die Mensch-Regel, nicht um den zufälligen Auftakt (15.12., eigener Test auftakt.mjs)
  for (let i = 0; i < 120; i++) kern.schritt(1 / 60);
  const ks = kern.tornadoSys.kreisStand ? kern.tornadoSys.kreisStand() : null;
  pruefe("kreisStand liefert je Team Kreisende und nötige Zahl (Dreier-Team: 2 nötig)", !!ks && ks.wasser.n === 2 && ks.feuer.n === 2 && ks.wasser.k === 0, JSON.stringify(ks));
}
console.log(`${ok} OK, ${schlecht} FAIL`);
process.exit(schlecht ? 1 : 0);
