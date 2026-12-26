// raum-worker.mjs – Etappe 6b1: EIN Worker (node:worker_threads) pro Raum.
// Grund: Die Spielmodule haben modulweiten Zustand (z. B. spur.js) – zwei
// Räume im selben Thread würden sich stören. Der Hauptthread (spielserver.mjs)
// macht nur Netz + Raumverwaltung.
//
// Der Worker baut den Spielkern (spiel/js/kern.js) mit dem Raum-Seed, stellt
// ferngesteuerte Spielerdrachen + Bots auf und rechnet mit festen 60-Hz-
// Schritten in Echtzeit. Zustand: 20×/s an den Hauptthread.
//
// Nachrichten Hauptthread -> Worker:
//   {t:"start", konfig:{seed, modus, dauer, ziel, stadtZaehlt, schwierigkeit, bots, spieler:[{id,name,art,team}]}}
//   {t:"lage", id, pos, yaw, pitch, roll, tempo, spuckt}   (id = Spieler-Id)
//   {t:"abheben", id} | {t:"verlassen", id} | {t:"stop"}
//   Etappe 6c: {t:"abgeschnitten", id} (Verbindung weg → fliegt heim),
//   {t:"botUebernehmen", id} (Bot steuert weiter), {t:"wiedergekommen", id}
// Nachrichten Worker -> Hauptthread:
//   {t:"los", drachen:[{id, dracheId, name, team, art}]}
//   {t:"zustand", daten}            (20×/s; haeuser als Delta)
//   {t:"ereignis", e}               (Kern-Ereignisse, gefiltert)
//   {t:"statistik", ...}            (Schrittzeiten, RSS – alle 5 s)
//   {t:"fehler", text}
import { parentPort, workerData } from "node:worker_threads";
import { performance } from "node:perf_hooks";
import "./umgebung.mjs";   //MUSS vor den Spielmodulen kommen (Node-20-Ladehaken)
import { STOSS_ZEIT } from "../spiel/js/druckwelle.js";

const DT = 1 / 60;               // fester Simulationsschritt
const MAX_KONTO = 0.25;          // kein Aufholen über 0,25 s
const ZUSTAND_ALLE = 3;          // Schritte zwischen Zustands-Sendungen (60/3 = 20 Hz)
const HAEUSER_VOLL_ALLE = 2;     // s: Häuser vollständig senden
const EI_WEITER = 8;             // s: Ei-Zwischenrunde schaltet der Server selbst weiter

const sende = (nachricht) => parentPort.postMessage(nachricht);

// ---------------------------------------------------------------- Partikel
// Ein leeres Partikelsystem geht NICHT ohne großen Umbau: strahlen.js benutzt
// partikel.wasser und partikel.feuer direkt als Kollisions-/Schadenssystem
// (posX/anzahl/menge, wasserNaeheWirkung). Der Worker lässt also das eigene
// (headless) System des Kerns laufen – wie server/sim.mjs (NOTIZEN 6b1).

let kern = null;
let THREE = null;
let konfig = null;
const dracheVon = new Map();     // spielerId -> Drache (fern)
let zeitKonto = 0;
let letzteZeit = performance.now();
let schrittNr = 0;
let msSumme = 0, msMax = 0, schritteGesamt = 0;
let letzteHaeuser = new Map();   // id -> {zustand, feuer, gesundheit, aufbau} (gesendet)
let zeitSeitVoll = 0;
let weiterRundeZeitpunkt = null;
const botUebernommen = new Set();   // Spieler-Ids, deren Drachen gerade die KI steuert (Etappe 6c)
let testFeuerePend = null;   // DW_TEST: Schuss, sobald das Katapult bereit ist
let laufend = false;
let schleifenId = null;
let statistikZeitpunkt = 0;

// Claude 11.12. (Alex: „Teleport flicken“): Der Client meldet seine Position selbst. Der Server nimmt
// sie nur an, soweit sie seit der letzten erreichbar war: höchstens PLAUS_TEMPO m/s (Boost 45, Looping ~63)
// plus Puffer. Weiter entfernt → der Drache rückt am Server nur so weit wie erlaubt in diese Richtung.
// Ehrliche Spieler merken nichts; ein Teleport wird zum Flug mit Höchsttempo (Ei/Nest/Schaden rechnet der
// Server mit dieser Position). Nach Phasenwechsel (Abheben, Wiedereinstieg) gilt ein größerer Puffer.
// Wegbudget (Token-Bucket): füllt sich mit PLAUS_TEMPO m/s bis PLAUS_BUDGET_MAX m, jede Bewegung verbraucht
// ihren Weg. Ehrlicher Flug (≤ 63 m/s) hält es voll; Netz-Zittern und ein Funkloch von ~1,5 s passen hinein;
// ein Teleport verbraucht es einmal und kommt danach nur mit 75 m/s voran.
const PLAUS_TEMPO = 75;          // m/s (Boost 45, Looping ~63)
const PLAUS_BUDGET_MAX = 80;     // m
const PLAUS_PUFFER_WECHSEL = 40; // m nach Phasenwechsel (Abheben 14 m vor dem Nest usw.), Bezug Server-Position
let lageKorrekturen = 0;         // Zähler (Statistik/Tests)
function plausiblePos(d, pos) {
  const jetzt = performance.now() / 1000;
  const lp = d.lagePruef;
  const gleichePhase = !!lp && lp.phaseSeit === d.zeitPhase && lp.phase === d.phase;
  // Bezug: zuletzt angenommene Meldung; nach Phasenwechsel die Server-Position
  const g = d.gruppe.position;
  const ref = gleichePhase ? lp.pos : [g.x, g.y, g.z];
  // Druckwelle der Tornados (Claude 25.12.): Wen sie trifft, der darf eine Weile weiter kommen als aus eigener Kraft
  const stoss = d.stossReserve && jetzt < d.stossReserve.bis ? d.stossReserve : null;
  let budget = (gleichePhase
    ? Math.min(PLAUS_BUDGET_MAX, lp.budget + PLAUS_TEMPO * Math.max(0, jetzt - lp.zeit))
    : PLAUS_PUFFER_WECHSEL) + (stoss ? stoss.weg : 0);
  const dx = pos[0] - ref[0], dy = pos[1] - ref[1], dz = pos[2] - ref[2];
  const dist = Math.hypot(dx, dy, dz);
  budget += Math.max(0, -dy) * 0.45;      // Überschall-Sturzflug (Claude 25.12.): bis 96 m/s, aber nur, wer wirklich fällt – jeder Meter Höhe erlaubt fast einen halben Meter mehr Weg
  let neu = pos, rest = budget - dist;
  if (dist > budget) {
    lageKorrekturen++;
    const f = budget / dist;
    neu = [+(ref[0] + dx * f).toFixed(2), +(ref[1] + dy * f).toFixed(2), +(ref[2] + dz * f).toFixed(2)];
    rest = 0;
  }
  // Claude 12.12.: nie unter dem Boden (dort war ein Drache unangreifbar – auch als Ei-Träger); die
  // Flugphysik hält ehrliche Spieler ohnehin 1,6 m über Grund
  const boden = Math.max(kern.welt.hohen.hill(neu[0], neu[2]), 0) + 1.2;
  if (neu[1] < boden) { if (neu === pos) neu = [pos[0], pos[1], pos[2]]; neu[1] = +boden.toFixed(2); lageKorrekturen++; }
  if (stoss) { stoss.weg = Math.min(stoss.weg, rest); rest -= stoss.weg; }      // zuerst zählt das eigene Budget, dann die Reserve
  d.lagePruef = { zeit: jetzt, phaseSeit: d.zeitPhase, phase: d.phase, pos: neu,
    budget: gleichePhase ? rest : PLAUS_BUDGET_MAX };   // nach dem Wechsel startet das Budget voll
  return neu;
}

// Etappe 6c: Verbindung weg während der Runde – der Drache fliegt von selbst
// zum eigenen Nest zurück (auf dem Rückflug angreifbar, im Nest sicher);
// nach botUebernehmen steuert er weiter wie ein Bot (Patrouille Stadt <-> Höhle).
const heimModus = new Map();   // dracheId -> "heim" (danach übernimmt die volle KI, ki.uebernimm)

// ------------------------------------------------------------ Start
async function start() {
  THREE = await import("three");
  const { erzeugeKern } = await import("../spiel/js/kern.js");
  const szene = new THREE.Scene();
  kern = erzeugeKern({ szene, seed: konfig.seed, mehrspieler: {
    spieler: konfig.spieler,
    bots: konfig.bots || { art: "keine" },
    schwierigkeit: konfig.schwierigkeit || "normal",
  } });

  // Ereignisse weiterreichen; was im Browser per Klick weiterschaltet
  // (Ei-Zwischenrunde) schaltet der Worker nach 8 s selbst weiter.
  kern.kampf.setzeMeldeCb((text) => sende({ t: "ereignis", e: { typ: "meldung", text } }));      // „X hat Y gelöscht“ (fehlte bei allen Mitspielern, 24.12.)
  kern.beiEreignis((e) => {
    // Anzeigen-Relevante fürs Netz raus, Spielereignisse rein
    if (["kameraZuruecksetzen", "schubZurueck", "puffer", "hauptmenue"].includes(e.typ)) return;
    if (e.typ === "rundenwechsel") {
      weiterRundeZeitpunkt = (kern.zeit ? kern.zeit() : 0) + EI_WEITER;
      sende({ t: "ereignis", e: { typ: "rundenwechsel", sekundenBisWeiter: EI_WEITER, d: e.d } });   // d = Rundenstand für den Zwischenbildschirm (22.12.)
      return;
    }
    sende({ t: "ereignis", e });
  });

  // Druckwelle: Der Client schiebt seinen Drachen selbst; hier wird nur der zusätzliche Weg erlaubt (plausiblePos)
  kern.tornadoSys.setzeStossCb((d, v) => {
    if (d.steuerung !== "fern") return;
    const jetzt = performance.now() / 1000, alt = d.stossReserve && jetzt < d.stossReserve.bis ? d.stossReserve.weg : 0;
    d.stossReserve = { weg: Math.min(200, alt + v * STOSS_ZEIT * 1.25 + 60), bis: jetzt + 6 };
  });

  // Runde starten (aufstellungMehrspieler stellt Teams + Bots auf)
  kern.starteRunde({ modus: konfig.modus || "stadt", art: "wasser", schwierigkeit: konfig.schwierigkeit,
    dauer: konfig.dauer, ziel: konfig.ziel, stadtZaehlt: konfig.stadtZaehlt });

  sende({ t: "los", drachen: kern.fernDrachen().map(d => ({
    id: d.spielerId, dracheId: d.id, name: (konfig.spieler.find(s => s.id === d.spielerId) || {}).name || "",
    team: d.team, art: d.art })) });

  laufend = true;
  letzteZeit = performance.now();
  schleifenId = setInterval(takt, 16);
}

// ------------------------------------------------------------ Simulationsschleife (Echtzeit)
function takt() {
  if (!kern || !laufend) return;
  try {
    const jetzt = performance.now();
    let dt = (jetzt - letzteZeit) / 1000;
    letzteZeit = jetzt;
    if (dt > MAX_KONTO) dt = MAX_KONTO;   // kein Aufholen nach Rucklern
    zeitKonto += dt;
    while (zeitKonto >= DT) {
      const t0 = performance.now();
      // Etappe 6c: Heimkehr/Bot-Drachen prüfen (Nest rein / abheben)
      if (heimModus.size) heimSchritt(kern.zeit());
      kern.schritt(DT);
      const ms = performance.now() - t0;
      msSumme += ms; schritteGesamt++;
      if (ms > msMax) msMax = ms;
      zeitKonto -= DT;
      schrittNr++;

      // DW_TEST (pi-tests/51): geplanter Test-Schuss, sobald das Katapult
      // bereit ist (Bots könnten sonst das bereite Fenster wegfeuern)
      if (testFeuerePend) {
        if (kern.katapultSys.info().bereit) {
          kern.katapultSys.feueren(testFeuerePend.x, testFeuerePend.z);
          testFeuerePend = null;
        }
      }

      // Ei-Zwischenrunde: nach 8 s selbst weiter
      if (weiterRundeZeitpunkt !== null && kern.zeit() >= weiterRundeZeitpunkt) {
        weiterRundeZeitpunkt = null;
        kern.modus.weiterRunde();
        // Claude 10.12.: Drachen von Spielern ohne Verbindung übernimmt die KI auch in der neuen Runde wieder
        for (const id of botUebernommen) { const d = dracheVon.get(id); if (d) { kern.ki.uebernimm(d, konfig.schwierigkeit || "normal"); d.unverwundbar = false; if (d.phase === "nest") d.abhebenZeit = kern.zeit() + 1.5; } }
        heimModus.clear();      // wer beim Rundenwechsel auf dem Heimflug war, sitzt jetzt im Nest
      }
      // Zustand 20×/s
      if (schrittNr % ZUSTAND_ALLE === 0) sendeZustand();
    }
    // Statistik alle 5 s
    if (jetzt - statistikZeitpunkt > 5000) {
      statistikZeitpunkt = jetzt;
      sende({ t: "statistik", schritte: schritteGesamt,
        msMittel: +(msSumme / Math.max(1, schritteGesamt)).toFixed(3), msMax: +msMax.toFixed(2),
        rssMB: Math.round(process.memoryUsage().rss / 1e6), lageKorrekturen });
    }
  } catch (err) {
    // Kein Ausnahme darf den Worker beenden – Schleife läuft weiter
    sende({ t: "fehler", text: "rechnung: " + (err && err.message || err) });
  }
}

// ------------------------------------------------------------ Zustand: kompakt + Häuser-Delta
// Datenmenge sparen (Ziel < 1,5 kB je Sendung bei 3 gegen 3): kurze Feldnamen,
// Häuser nur als Delta (plus alle 2 s vollständig), Tornados/Katapult/Ei/Runde
// jedes Mal (klein). Protokoll: server/PROTOKOLL.md.
const PHASE_KURZ = { nest: "n", flug: "f", sturz: "s", todt: "t", wartet: "w", geparkt: "p" };

// ------------------------------------------------------------ Etappe 6c: heimfliegen/Bot
const clampEingabe = (v) => Math.max(-1, Math.min(1, v));
function wrapWinkel(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
/** Zielpunkt der Heimkehr/Bot-Steuerung je Modus. */
function heimZiel(d) {
  const h = kern.hoehlenSys.hoehlen[d.art];
  const ausgang = h ? h.ausgang : { x: 0, y: 60, z: -420 };
  return { x: ausgang.x, y: ausgang.y + 15, z: ausgang.z };
}
/** Vorübergehende KI-Eingabe: Kurs zum Ziel, Gelände im Auge (Regler wie ki.js). */
function heimEingabe(dt, zeit, d) {
  const fz = d.letztesErgebnis;
  if (!fz || !kern) return null;
  const ziel = heimZiel(d);
  const dx = ziel.x - fz.pos.x, dy = ziel.y - fz.pos.y, dz = ziel.z - fz.pos.z;
  const hor = Math.max(Math.hypot(dx, dz), 0.001);
  const yawZiel = Math.atan2(dx, dz);
  const pitchZiel = Math.max(-0.55, Math.min(0.6, Math.atan2(dy, hor)));
  const kursFehler = wrapWinkel(yawZiel - fz.yaw);
  let kurve = clampEingabe(kursFehler * 1.7);
  let nicken = clampEingabe((pitchZiel - fz.pitch) * 2.5);
  // Mindesthöhe über Gelände (wie die KI: +13 m, hier mit Puffer)
  const gh = Math.max(kern.welt.hohen.hill(fz.pos.x, fz.pos.z), 0);
  if (fz.pos.y < gh + 18) nicken = Math.max(nicken, 0.6);
  return { nicken, kurve, rolle: 0, boost: false, spucken: false, schub: 0.8 };
}
/** Pro Schritt: Heimkehr-Drache nah am Nest → reinsetzen (sicher);
 *  Bot-Drache im Nest → nach einer Weile abheben. */
function heimSchritt(zeit) {
  for (const [id, modus] of heimModus) {
    const d = kern.verwaltung.finde(id);
    if (!d || !d.lebt || d.phase === "todt" || d.phase === "wartet") continue;
    const ziel = heimZiel(d);
    const dist = Math.hypot(ziel.x - d.gruppe.position.x, ziel.z - d.gruppe.position.z);
    if (modus === "heim") {
      if (d.phase === "flug" && dist < 45) {
        kern.verwaltung.setzeNest(d, zeit, { abhebenIn: 1e9 });   // bleibt sitzen (kein Selbst-Abheben)
        d.unverwundbar = true;                     // im Nest sicher
      }
    }
  }
}

function hausKompakt(h) {
  return { i: h.id, z: h.zustand, f: h.feuer, g: h.gesundheit, a: h.aufbau, n: h.naesse || 0 };
}

function sendeZustand() {
  const z = kern.zustandFuerNetz();
  zeitSeitVoll += ZUSTAND_ALLE * DT;
  const voll = zeitSeitVoll >= HAEUSER_VOLL_ALLE;
  if (voll) zeitSeitVoll = 0;
  const aktuell = new Map();
  const delta = [];
  for (const h of z.haeuser) {
    aktuell.set(h.id, h);
    const alt = letzteHaeuser.get(h.id);
    if (voll || !alt || alt.zustand !== h.zustand || alt.feuer !== h.feuer ||
        alt.gesundheit !== h.gesundheit || alt.aufbau !== h.aufbau || alt.naesse !== h.naesse) delta.push(hausKompakt(h));
  }
  letzteHaeuser = aktuell;
  sende({ t: "zustand", daten: {
    zeit: z.zeit,
    drachen: z.drachen.map(d => ({ i: d.id, a: d.art === "feuer" ? 1 : 0,
      t: d.team === "feuer" ? 1 : 0, p: d.pos, y: d.yaw, pi: d.pitch, r: d.roll,
      te: d.tempo, ph: PHASE_KURZ[d.phase] || d.phase, g: d.gesundheit,
      sp: d.spuckt ? 1 : 0, ...(d.vorrat ? { v: d.vorrat } : {}) })),
    haeuser: delta, hv: voll ? 1 : 0,
    tornados: z.tornados,
    ...(z.griff && (z.griff.g.length || z.griff.t.length || z.griff.p.length) ? { griff: z.griff } : { griff: { g: [] } }), ...(z.duell ? { duell: z.duell } : {}),
    // Claude 12.12.: Tornado-Ladung + Abklingzeit je Team (HUD der Mitspieler)
    tl: z.tornadoLadung ? { w: z.tornadoLadung.l.wasser, f: z.tornadoLadung.l.feuer,
      aw: z.tornadoLadung.a.wasser, af: z.tornadoLadung.a.feuer,
      // kreisende/nötige Drachen je Team („1 von 2 dabei“)
      kw: z.tornadoLadung.k.wasser.k, nw: z.tornadoLadung.k.wasser.n, kf: z.tornadoLadung.k.feuer.k, nf: z.tornadoLadung.k.feuer.n,
      // Tornado-Ruf: rw/rf Restzeit eines laufenden Rufs, sw/sf so lange kein neuer Ruf möglich (s)
      rw: z.tornadoLadung.k.wasser.ruf, rf: z.tornadoLadung.k.feuer.ruf, sw: z.tornadoLadung.k.wasser.rufIn, sf: z.tornadoLadung.k.feuer.rufIn } : null,
    katapult: { b: z.katapult.bereit ? 1 : 0, l: z.katapult.ladung, s: z.katapult.schuesse,
      x: z.katapult.x, y: z.katapult.y, z: z.katapult.z,
      // Etappe 6b3: fliegende Feuerbälle ({i, v, n, t})
      f: z.katapult.fb || [] },
    ei: { z: z.ei.zustand, t: z.ei.traeger, p: z.ei.pos },
    runde: z.runde,
  } });
}

// Schaf oder Bewohner in den Händen: Wer geht oder die Verbindung verliert, lässt los – sonst hinge es bei allen anderen für immer dort
const haeltSpass = new Map();
function spassLos(id) { const h = haeltSpass.get(id), d = dracheVon.get(id); if (!h || !d) return; haeltSpass.delete(id); sende({ t: "ereignis", e: { typ: "spass", d: d.id, wer: h.wer, i: h.i, an: false, v: [0, 0, 0] } }); }

// ------------------------------------------------------------ Eingaben (vom Hauptthread, bereits geprüft)
// Was während des Ladens ankommt, wird danach nachgeholt (ein „verlassen“ in dieser Zeit ging verloren – der Drache saß die ganze Runde reglos im Nest)
let startFertig = false; const wartend = [];
function verarbeite(n) {
  if (n.t !== "stop" && !startFertig) { if (n.t !== "lage") wartend.push(n); return; }
  if (n.t === "lage") {
    const d = dracheVon.get(n.id);
    if (!d) return;
    n.pos = plausiblePos(d, n.pos);
    kern.verwaltung.setzeFernLage(d, { pos: n.pos, yaw: n.yaw, pitch: n.pitch,
      roll: n.roll, tempo: n.tempo, spucken: !!n.spucken, au: n.au });
    // Für Katapult-Zielmodus: „spucken“ als Eingabeflanke + Zielkreis-
    // Eingabe (nicken/kurve) erkennen – der eigene Kern am Server bedient
    // damit Zielmodus und Schuss (Etappe 6b3)
    const vn = Math.max(-1, Math.min(1, Number(n.vn) || 0));
    const vk = Math.max(-1, Math.min(1, Number(n.vk) || 0));
    kern.setzeEingabe(d.id, { nicken: vn, kurve: vk, rolle: 0, boost: false, spucken: !!n.spucken });
  } else if (n.t === "testTornado") {
    // Nur mit DW_TEST=1 (pi-tests/51): Tornado nach Belieben aufstellen
    if (process.env.DW_TEST === "1" && (n.art === "wasser" || n.art === "feuer")) {
      kern.tornadoSys.erzeuge(n.art, 1);
    }
  } else if (n.t === "testFeuere") {
    // Nur mit DW_TEST=1 (pi-tests/51): Katapult-Feuerball auf festes Ziel –
    // der Schuss wird eingeplant und geht, sobald das Katapult bereit ist
    if (process.env.DW_TEST === "1" && kern
        && typeof n.x === "number" && typeof n.z === "number") {
      testFeuerePend = { x: n.x, z: n.z };
    }
  } else if (n.t === "abheben") {
    const d = dracheVon.get(n.id);
    if (!d) return;
    if (d.phase === "geparkt") kern.verwaltung.abhebenHier(d, kern.zeit());
    else kern.verwaltung.abheben(d, kern.zeit());
  } else if (n.t === "greif") {
    // Greifen (griff.js): zupacken, loslassen oder sich wehren – entscheidet der Kern
    const d = dracheVon.get(n.id);
    if (d && kern) kern.greifTaste(d.id);
  } else if (n.t === "ringen") {
    const d = dracheVon.get(n.id);
    if (d && kern) { if (Math.abs(n.s) === 2) kern.duellSys.weiche(d.id, Math.sign(n.s)); else if (!kern.griffSys.ringe(d.id, n.s)) kern.duellSys.ringe(d.id, n.s); }
  } else if (n.t === "spass") {
    // Schaf oder Bewohner hochgenommen/losgelassen: nur Bild, wird an alle weitergereicht
    const d = dracheVon.get(n.id);
    if (d) { if (n.an) haeltSpass.set(n.id, { wer: n.wer, i: n.i }); else haeltSpass.delete(n.id); sende({ t: "ereignis", e: { typ: "spass", d: d.id, wer: n.wer, i: n.i, an: n.an, v: n.v } }); }
  } else if (n.t === "tornadoRuf") {
    // Tornado-Ruf eines Spielers: Der Kern prüft selbst (lebt, Runde läuft, Abstand zum letzten Ruf)
    const d = dracheVon.get(n.id);
    if (d && kern) kern.rufeTornado(d.id);
  } else if (n.t === "verlassen") {
    const d = dracheVon.get(n.id);
    if (!d) return;
    spassLos(n.id); kern.griffSys.loese(d); kern.duellSys.loese(d);
    if (n.bot) {
      // Claude 11.12.: Raumeinstellung „Bot bei Abbruch“ – die volle Spiel-KI übernimmt sofort (wie botUebernehmen)
      heimModus.delete(d.id);
      kern.verwaltung.setzeFernLage(d, null);
      kern.ki.uebernimm(d, konfig.schwierigkeit || "normal");
      botUebernommen.add(n.id);
      d.unverwundbar = false;
      if (d.phase === "nest") d.abhebenZeit = kern.zeit() + 1.5;
      return;
    }
    // Drache bleibt im Nest und ist unverwundbar (6c regelt Nachrücken/Platz)
    kern.verwaltung.setzeNest(d, kern.zeit());
    d.unverwundbar = true;
    kern.verwaltung.setzeFernLage(d, null);
  } else if (n.t === "abgeschnitten") {
    // Etappe 6c: Verbindung weg – der Drache fliegt von selbst zum Nest
    // (Rückflug angreifbar, im Nest sicher); bis dahin oder danach steuert
    // ggf. der Bot weiter (botUebernehmen).
    const d = dracheVon.get(n.id);
    if (!d) return;
    kern.duellSys.loese(d); kern.griffSys.loese(d);      // ein Packender ohne Verbindung ließe nie los
    if (d.phase === "geparkt") { if (kern.katapultSys.info().benutzer === d.id) kern.katapultSys.verlasseZielmodus(); d.abhebenZeit = 0; }      // Katapult freigeben
    spassLos(n.id);
    heimModus.set(d.id, "heim");
    d.steuerung = "ki";          // vorübergehend KI-gesteuert (Flugphysik)
    d.eingabeFn = heimEingabe;
    kern.verwaltung.setzeFernLage(d, null);
  } else if (n.t === "botUebernehmen") {
    // Etappe 6c: nach 15 s ohne Rückkehr spielt das Team nicht in Unterzahl
    const d = dracheVon.get(n.id);
    if (!d) return;      // auch ein gerade toter Drache wird übernommen (kam sonst nie: die Nachricht gibt es nur einmal)
    // Claude 10.12.: die volle Spiel-KI übernimmt (kämpft/löscht/zündet wie die anderen Bots) statt einer Patrouille
    heimModus.delete(d.id);
    kern.ki.uebernimm(d, konfig.schwierigkeit || "normal");
    botUebernommen.add(n.id);
    if (d.phase === "nest") {
      d.abhebenZeit = kern.zeit() + 1.5;   // bot hebt selbst ab
      d.unverwundbar = false;
    }
  } else if (n.t === "wiedergekommen") {
    // Etappe 6c: Spieler ist zurück – übernimmt seinen Drachen an Ort und Stelle
    const d = dracheVon.get(n.id);
    if (!d) return;
    heimModus.delete(d.id);
    kern.ki.gibAb(d);
    botUebernommen.delete(n.id);
    d.eingabeFn = null;
    d.steuerung = "fern";
    d.unverwundbar = false; d.lagePruef = null;      // Bezug ist die Stelle, an der er jetzt fliegt, nicht die vor dem Abbruch (er sprang sonst zurück, 26.12.)
    kern.verwaltung.setzeFernLage(d, null);
  } else if (n.t === "stop") {
    laufend = false;
    if (schleifenId !== null) clearInterval(schleifenId);
    process.exit(0);
  }
}

parentPort.on("message", (n) => {
  try {
    if (n && n.t === "start" && !kern) {
      konfig = n.konfig;
      start().then(() => {
        // spielerId -> Drache nach dem Start mappen
        for (const d of kern.fernDrachen()) dracheVon.set(d.spielerId, d);
        startFertig = true; for (const w of wartend.splice(0)) verarbeite(w);
      }).catch((err) => { sende({ t: "fehler", text: "start: " + (err && err.stack || err) }); sende({ t: "startFehler" }); });   // Text geht nur ins Server-Protokoll
      return;
    }
    verarbeite(n);
  } catch (err) {
    sende({ t: "fehler", text: "nachricht: " + (err && err.message || err) });
  }
});