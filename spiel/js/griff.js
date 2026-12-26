// griff.js – Drachen greifen Drachen (Alex 23.12.2026: „wenn man es schafft, von hinten oben ran zu fliegen und dann greifen, ins Genick beißen, im
// Sturzflug in Richtung Boden und kurz vor dem Aufprall loslassen“). Reine Spielregel ohne Bild: Einzelspieler, KI und Server rechnen dasselbe.
//
//   Zupacken   nur von hinten oben, nah dran, etwa gleicher Kurs, nicht langsamer als das Opfer.
//   Sturzflug  Der Angreifer kann mit der Last nicht steigen, nur lenken und flacher oder steiler stürzen. Beide können nicht spucken. Der Biss selbst schadet kaum.
//   Schaden    entsteht beim AUFPRALL (Alex 24.12.2026) – Boden, Haus, Turm, Stadtmauer – und zwar nach dessen Härte: Es zählt das Tempo senkrecht zur Fläche.
//              Das eigene Element federt (Wasserdrache in den See, Feuerdrache in die Lava), das fremde verletzt zusätzlich.
//   Loslassen  Beide trudeln, je wilder der Sturz, desto länger; der Packende hat sich immer zuerst wieder im Griff. Wer sich in der Luft fängt, kommt fast heil davon.
//   Zu spät    Schlägt das Paar gemeinsam auf, trifft es beide – den Unteren mit voller Härte.
//   Ringen     (Alex 24.12.2026) BEIDE drücken Rolle links, rechts, links, rechts – der Gepackte, um freizukommen, der Packende, um festzuhalten. Nur der Wechsel zählt. Dieselben
//              Tasten für beide, sonst hätte der mit nur einer Taste das leichtere Spiel. Wer schneller drückt, gewinnt. Jeder Druck kostet Ausdauer; wer leer ist, hat kaum noch Kraft. Wird der Angreifer beschossen, lässt er los.
//
//   Eine Taste Spucken packt zu, wenn die Lage passt (neuer Druck; wer schon spuckt, spuckt weiter), der nächste Druck lässt los.
//   Maul auf   Der Packende lässt schlagartig los, wenn er Spucken drückt – im Griff ist das Maul ja am Hals. Keine Zusatztaste (Alex 24.12.2026).
//
// Die Greiftaste taste(id) packt zu und lässt ebenfalls los. ringe(id, seite) ist ein Druck beim Ringen (-1/1 = Rolle links/rechts).

import * as THREE from "three";
import { WASSER_HOEHE } from "./welt.js";

export const GRIFF = {
  NAH: 11,                 // m zwischen den Körpermitten
  HOEHE_MIN: 0.5, HOEHE_MAX: 9.5,   // m über dem Opfer
  KURS: 0.5,               // cos des Kursunterschieds (60°)
  TEMPO_SPIEL: 4,          // m/s darf das Opfer schneller sein
  BODEN_MIN: 16,           // m über Grund: tiefer packt keiner mehr zu
  FENSTER: 0.35,           // s bleibt ein Druck auf die Taste gültig
  DAUER_MAX: 8,            // s, dann rutscht das Opfer aus den Krallen
  PAUSE: 30,               // s bis zum nächsten Zupacken
  SCHUTZ: 10,              // s kann dasselbe Opfer nicht wieder gepackt werden
  BISS: 1,                 // Gesundheit/s – der Aufprall zählt, nicht der Biss
  RING_KRAFT: 0.07,        // je Druck, für beide gleich; wehr läuft von START bis 1 (= frei)
  WEHR_START: 0.2, WEHR_VON_SELBST: 0.05,  // je s: Festhalten ermüdet von selbst
  RING_TAKT: 0.09,         // s: schneller (über 11 Wechsel/s) bringt nichts mehr – kein Vorteil für Autoklicker oder Tastatur
  RING_KOSTEN: 0.035, RING_MATT: 0.3,       // Ausdauer je Druck; so viel Wirkung bleibt ohne Ausdauer
  SCHMERZ: 15,             // Gesundheit, die der Angreifer verlieren muss, damit er loslässt
  TAUMEL: 0.7, TAUMEL_WILD: 0.9,          // s ohne Kontrolle nach dem Loslassen: Grundwert + Zuschlag nach dem Trudeln (0..1)
  FANG: 0.15, FANG_WILD: 0.35,            // dasselbe für den Packenden – immer kürzer
  FALL: 12,                // m/s² im Taumeln
  PRALL_AB: 8, PRALL_FAKTOR: 0.26, PRALL_HOCH: 1.55, PRALL_MAX: 85,      // Schaden = FAKTOR × (Härte in m/s − AB)^HOCH: 15 m/s → 5, 25 → 21, 40 → 56, 47 → 76
  ELEMENT_EIGEN: 0.6, ELEMENT_SCHADEN: 25,          // eigenes Element federt; fremdes schadet IMMER mehr als Fels: gleicher Aufprall + 25
  ZU_TIEF: 5.2,            // m über Grund: der Angreifer schlägt mit auf
  SPRENG_LUFT: 1.9, SPRENG_SALTI: 2, SPRENG_PRALL: 34,      // Entladung im Strahlenduell: Luftwiderstand (1/s), Überschläge rückwärts, höchstens so harter Aufprall (m/s)
  SELBST: 0.7,             // Anteil der Härte, der ihn dabei trifft
  HAENGT_TIEF: 3.8, HAENGT_VOR: 1.8,   // Lage des Opfers unter dem Angreifer
};

export function erzeugeGriffSystem({ verwaltung, hohen, stadt = null, lavaAbstand = null, holeEi = () => null, netz = () => false }) {
  let zeit = 0;
  const griffe = new Map();                 // Angreifer-Id → { a, o, seit, wehr, ringA, ringO, gA }
  const taumel = new Map();                 // Opfer-Id → { bis, pos, vel, dreh, von } – eigene Bahn: weder Flugphysik noch Lagemeldungen reden hinein
  const fang = new Map();                   // Angreifer-Id → { bis, wild } – muss sich nach dem Loslassen selbst erst fangen
  const druck = new Map();                  // Id → Zeitpunkt des letzten Drucks (Zupacken versucht FENSTER Sekunden lang)
  const pauseBis = new Map(), schutzBis = new Map();
  const hoerer = [], ringHoerer = [], losWunsch = new Set(); let spuckt = false, stumm = false, rollSperre = false;
  const melde = (typ, d = {}) => { for (const fn of hoerer) fn({ typ, ...d }); };
  const _vel = new THREE.Vector3(), _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, "YXZ");
  const statistik = { fels: 0, bau: 0, see: 0, lava: 0, prall: 0, gepackt: 0, aufschlag: 0, gefangen: 0, losgerissen: 0, druck: 0, beide: 0, schmerz: 0, zeit: 0, wasser: 0, feuer: 0, schaden: { wasser: 0, feuer: 0 } };

  const boden = (x, z) => Math.max(hohen.hill(x, z), WASSER_HOEHE);
  const kurs = (d) => (d.letztesErgebnis ? d.letztesErgebnis.yaw : d.gruppe.rotation.y);
  const tempo = (d) => (d.letztesErgebnis ? d.letztesErgebnis.tempo || 0 : 0);
  const packt = (d) => griffe.get(d.id) || null;
  const gepacktVon = (d) => { for (const g of griffe.values()) if (g.o === d) return g; return null; };
  const klemme = (x, a, b) => Math.max(a, Math.min(b, x));
  /** Wie wild trudeln die beiden (0..1)? Nach Tempo und Dauer des gemeinsamen Sturzes */
  const wildheit = (g) => klemme((tempo(g.a) - 20) / 30, 0, 1) * 0.5 + klemme((zeit - g.seit) / 4, 0, 1) * 0.5;
  const fangZeit = (w) => GRIFF.FANG + GRIFF.FANG_WILD * w, taumelZeit = (w) => GRIFF.TAUMEL + GRIFF.TAUMEL_WILD * w;
  const bauAn = (p) => (stadt ? stadt.kollidiert(p) : null);          // Häuser, Kirche, Türme, Tor, Stadtmauer (durch Bäume brechen sie hindurch)
  /** Härte des Aufpralls (m/s senkrecht zur Fläche): am Gelände nach der Hangneigung, an Bauwerken nach der Seite, von der er kommt */
  function haerte(v, p, bau) {
    if (bau) return Math.max(Math.hypot(v.x, v.z), bau.position && bau.hoehe && p.y > bau.position.y + bau.hoehe * 0.8 ? Math.abs(v.y) : 0);
    const e = 1.5, nx = boden(p.x - e, p.z) - boden(p.x + e, p.z), nz = boden(p.x, p.z - e) - boden(p.x, p.z + e), l = Math.hypot(nx, 2 * e, nz); return Math.max(0, -(v.x * nx + v.y * 2 * e + v.z * nz) / l);
  }
  /** Schaden für Drache d; anteil = wie viel der Härte ihn trifft. Rückgabe { schaden, wo } */
  function prall(d, h, p, bau, anteil = 1) {
    const s = Math.min(GRIFF.PRALL_MAX, GRIFF.PRALL_FAKTOR * Math.max(0, h * anteil - GRIFF.PRALL_AB) ** GRIFF.PRALL_HOCH);
    const wo = bau ? "bau" : hohen.hill(p.x, p.z) <= WASSER_HOEHE ? "see" : lavaAbstand && lavaAbstand(p.x, p.z) < 1 ? "lava" : "fels"; if (wo === "fels" || wo === "bau") return { schaden: s, wo };
    const eigen = (wo === "see") === (d.art === "wasser"); return { schaden: eigen ? s * GRIFF.ELEMENT_EIGEN : s + GRIFF.ELEMENT_SCHADEN * Math.min(1, anteil * 1.4), wo, fremd: !eigen };
  }
  let gesperrt = () => false;                 // im Strahlenduell (duell.js) wird weder gepackt noch gegriffen
  const frei = (d) => d.lebt && d.phase === "flug" && !gesperrt(d) && !griffe.has(d.id) && !gepacktVon(d) && !taumel.has(d.id) && !(fang.has(d.id) && zeit < fang.get(d.id).bis);

  function darf(a) {
    if (a.letztesErgebnis && a.letztesErgebnis.looping > 0) return false;      // aus dem Looping ging es mit Beute steil nach oben
    if (!frei(a) || a.unverwundbar || zeit < (pauseBis.get(a.id) || 0)) return false;
    const ei = holeEi(); if (ei && ei.info && ei.info().traeger === a.id) return false;       // mit dem Ei in den Krallen geht es nicht
    return true;
  }
  /** Passt die Lage? spiel = Zugabe in Metern (Mehrspieler: Verzögerung ausgleichen). */
  function passt(a, o, spiel = 0) {
    if (o === a || o.team === a.team || !frei(o) || o.unverwundbar || zeit < o.schutzBis || zeit < (schutzBis.get(o.id) || 0)) return false;
    const p = a.gruppe.position, q = o.gruppe.position, dy = p.y - q.y;
    if (dy < GRIFF.HOEHE_MIN - spiel || dy > GRIFF.HOEHE_MAX + spiel) return false;
    const dx = q.x - p.x, dz = q.z - p.z; if (dx * dx + dz * dz + dy * dy > (GRIFF.NAH + spiel) ** 2) return false;
    if (Math.cos(kurs(a) - kurs(o)) < GRIFF.KURS) return false;
    const vor = dx * Math.sin(kurs(o)) + dz * Math.cos(kurs(o)); if (vor < -3 - spiel) return false;      // schon vorbei: von vorn oben zählt nicht
    if (tempo(a) < tempo(o) - GRIFF.TEMPO_SPIEL - spiel) return false;
    return p.y - boden(p.x, p.z) > GRIFF.BODEN_MIN;
  }
  function moeglich(a) {
    if (!darf(a)) return null; let best = null, bd = 1e9; const spiel = a.steuerung === "fern" ? 4 : 0;
    for (const o of verwaltung.drachen) { if (!passt(a, o, spiel + (o.steuerung === "fern" && !netz() ? 1 : 0))) continue; const d = a.gruppe.position.distanceToSquared(o.gruppe.position); if (d < bd) { bd = d; best = o; } }
    return best;
  }

  function packe(a, o) {
    griffe.set(a.id, neuerGriff(a, o, GRIFF.WEHR_START));
    pauseBis.set(a.id, zeit + GRIFF.PAUSE); druck.delete(a.id); statistik.gepackt++; statistik[a.team]++;
    o.gegnerTreffer = { id: a.id, zeit }; o.letzteSchuetze = a.id; o.letzterTrefferZeit = zeit;
    melde("griff", { a: a.id, o: o.id });
  }
  /** Griff beenden. wie: "los" (absichtlich/abgerutscht → taumelt), "gerissen"/"schmerz" (Opfer sofort wieder frei), "aufschlag" */
  function beende(g, wie) {
    griffe.delete(g.a.id); schutzBis.set(g.o.id, zeit + GRIFF.SCHUTZ); pauseBis.set(g.a.id, zeit + GRIFF.PAUSE);
    // Beide müssen sich fangen – der Packende immer zuerst; wer sich losreißt, trudelt nur kurz
    const w = wildheit(g), kurz = wie === "los" ? 1 : wie === "aufschlag" ? 0.8 : 0.5; if (g.a.lebt && g.a.phase === "flug") fang.set(g.a.id, { bis: zeit + fangZeit(w) * kurz, wild: w });
    if (wie !== "aufschlag" && g.o.lebt && g.o.phase === "flug") {
      const t = Math.max(12, tempo(g.a)), f = g.a.letztesErgebnis || { yaw: 0, pitch: -0.5 }, c = Math.cos(f.pitch);
      const vel = new THREE.Vector3(Math.sin(f.yaw) * c * t, Math.sin(f.pitch) * t - 2, Math.cos(f.yaw) * c * t);
      taumel.set(g.o.id, { bis: zeit + taumelZeit(w) * kurz, wild: w, pos: g.o.gruppe.position.clone(), vel, dreh: 0, von: g.a.id });
    } else gibFrei(g.o, 0.15);
    melde("griffEnde", { a: g.a.id, o: g.o.id, wie });
  }
  /** Druckwelle der Tornados (Alex 25.12.2026: „werden diese auseinander gerissen“): d = einer der beiden, vx/vy/vz = Stoß in m/s. Der Gepackte wird trudelnd davongeschleudert, der Packende zur anderen Seite gedrückt. */
  function reisse(d, vx, vy, vz) {
    if (netz()) return false; const g = griffe.get(d.id) || gepacktVon(d); if (!g) return false;      // Mehrspieler-Client: entscheidet der Server
    const v = Math.hypot(vx, vz) || 1, qx = -vz / v, qz = vx / v, seite = (g.a.gruppe.position.x - g.o.gruppe.position.x) * qx + (g.a.gruppe.position.z - g.o.gruppe.position.z) * qz >= 0 ? 1 : -1, trennt = 8 + 0.25 * v;
    beende(g, "druck"); statistik.druck++; const t = taumel.get(g.o.id);
    if (t) { t.vel.multiplyScalar(0.4).add(_vel.set(vx * 0.9 - qx * seite * trennt, vy * 0.6, vz * 0.9 - qz * seite * trennt)); t.bis = zeit + 1.1; t.welle = true; t.wild = Math.max(t.wild, 0.6); }
    if (g.a.steuerung !== "fern") g.a.flug.stosse(qx * seite * trennt, 6, qz * seite * trennt);
    return true;
  }
  /** Trudelnd davongeschleudert (duell.js): vel in m/s, von = wer es war (für die Wertung eines Absturzes) */
  function schleudere(d, vel, von, dauer) {
    if (!d.lebt || d.phase !== "flug") return; taumel.set(d.id, { bis: zeit + dauer, wild: 0.8, pos: d.gruppe.position.clone(), vel: vel.clone(), dreh: 0, von, welle: true, rueck: true, seit: zeit, dauer });      // rueck: Er fliegt rückwärts, das Gesicht bleibt zum Gegner
  }
  function gibFrei(o, pitch) {
    if (!o.lebt || o.phase !== "flug") return;
    if (o.steuerung === "fern") { o.lagePruef = null; return; }          // Server: die Lage kommt gleich wieder vom Spieler selbst
    const p = o.gruppe.position, y = kurs(o); o.flug.setze({ pos: [p.x, p.y, p.z], kurs: ((-y * 180 / Math.PI) % 360 + 360) % 360, tempo: 18, pitch });
  }
  function schade(o, menge, von) { if (netz()) return; o.gesundheit = Math.max(0, o.gesundheit - menge); o.letzterTrefferZeit = zeit; if (von !== null) { o.gegnerTreffer = { id: von, zeit }; o.letzteSchuetze = von; const a = verwaltung.finde(von); if (a) statistik.schaden[a.team] += menge; } }

  /** Die eine Taste. Rückgabe: was sie bewirkt hat. */
  function taste(id) {
    const d = verwaltung.finde(id); if (!d || !d.lebt) return null;
    const g = griffe.get(id); if (g) { if (zeit - g.seit > 0.35) { beende(g, "los"); return "los"; } return null; }
    if (gepacktVon(d)) return null;
    if (!darf(d)) return null; druck.set(id, zeit); return "griff";
  }

  /** Kraft für einen Druck beim Ringen – und die Ausdauer dafür abziehen. Ferne Spieler (Server) melden ihre Ausdauer mit der Lage, sie zieht ihr Browser ab. */
  function kraft(d, r, f) {
    if (d.steuerung === "fern") {      // Server: führt selbst mit und glaubt der gemeldeten Ausdauer nur nach unten
      const au = d.fernLage && typeof d.fernLage.au === "number" ? d.fernLage.au : 1; r.au = Math.min(r.au ?? 1, au); const voll = r.au >= GRIFF.RING_KOSTEN; r.au = Math.max(0, r.au - GRIFF.RING_KOSTEN * f); return voll ? 1 : GRIFF.RING_MATT;
    }
    if (r.au === null) r.au = d.flug.ausdauer(); const voll = r.au >= GRIFF.RING_KOSTEN; r.au = Math.max(0, r.au - GRIFF.RING_KOSTEN * f); d.flug.setzeAusdauer(r.au); return voll ? 1 : GRIFF.RING_MATT;
  }
  /** Ein Druck beim Ringen: seite -1 = Rolle links, 1 = Rolle rechts. Für Beute und Packenden genau dieselbe Regel. Rückgabe: true = hat gezählt */
  function ringe(id, seite) {
    const d = verwaltung.finde(id); if (!d || !d.lebt || (seite !== 1 && seite !== -1)) return false; const g = griffe.get(id) || gepacktVon(d); if (!g) return false;
    const r = g.a === d ? g.ringA : g.ringO; if (seite === r.seite) return false; r.gut = Math.min(3, (r.gut ?? 1) + Math.max(0, zeit - r.t) / GRIFF.RING_TAKT); const f = Math.min(1, r.gut); r.gut -= f;      // auf Dauer nicht mehr als ein voller Druck je Takt; der kleine Vorrat gleicht Netz-Zittern aus
    r.seite = seite; r.t = zeit; g.wehr = Math.max(0, g.wehr + (g.a === d ? -1 : 1) * GRIFF.RING_KRAFT * f * kraft(d, r, f)); return true;
  }
  /** Aus der Steuerung des Spielers: jeder Wechsel der Rollrichtung ist ein Druck */
  function ringEingabe(d, e, g) {
    const ring = g.a === d ? g.ringA : g.ringO; let r = Math.sign(e.rolle || 0); if (typeof e.rollNr === "number") { if (ring.nr === undefined) ring.nr = e.rollNr; if (e.rollNr === ring.nr) return; ring.nr = e.rollNr; r = e.rollSeite; }
    if (r && r !== ring.seite && ringe(d.id, r)) for (const fn of ringHoerer) fn(d, r);
  }
  /** Im Griff ändert nur das Ringen die Ausdauer: weder erholt sie sich, noch kostet der Sturz welche */
  function haltAusdauer(d, r) { if (d.steuerung === "fern") return; if (r.au === null) r.au = d.flug.ausdauer(); else d.flug.setzeAusdauer(r.au); }
  const neuerGriff = (a, o, wehr) => ({ a, o, seit: zeit, wehr, ringA: { seite: 0, t: -1, au: null }, ringO: { seite: 0, t: -1, au: null }, spuckVor: true, gA: a.gesundheit });

  /** Eingabe des Angreifers unter Last: immer abwärts, träge in der Kurve, kein Feuer, keine Kunststücke. Das Opfer steuert nichts. */
  function filtere(d, e) {
    // Nach dem Ringen löst die noch gedrückte (oder gemerkte) Rolltaste keine echte Rolle aus
    if (d.steuerung === "spieler") { if (griffe.has(d.id) || gepacktVon(d)) rollSperre = true; else if (rollSperre) { if (!e.rolle && !e.looping) rollSperre = false; else e = { ...e, rolle: 0, looping: false }; } }
    // Spieler: neuer Druck auf Spucken in Greiflage packt zu statt zu spucken – bis zum Loslassen der Taste kommt kein Strahl
    if (d.steuerung === "spieler") { const neu = e.spucken && !spuckt; spuckt = !!e.spucken; if (!spuckt) stumm = false; if (neu && !griffe.has(d.id) && moeglich(d)) { stumm = true; if (netz()) for (const fn of ringHoerer) fn(d, 0); else losWunsch.add(d.id); } }
    const g = griffe.get(d.id);
    if (g) { if (d.steuerung === "spieler") { ringEingabe(d, e, g); if (e.spucken && !g.spuckVor && zeit - g.seit > 0.35) { if (netz()) for (const fn of ringHoerer) fn(d, 0); else losWunsch.add(d.id); } g.spuckVor = !!e.spucken; } const n = e.nicken || 0; return { ...e, nicken: n < 0 ? -0.62 + n * 0.38 : -0.62 + n * 0.5, kurve: (e.kurve || 0) * 0.6, rolle: 0, looping: false, spucken: false, boost: false, sturz: true, ...(typeof e.schub === "number" ? { schub: 0.8 } : null) }; }
    const fa = fang.get(d.id); if (fa) { if (zeit >= fa.bis) fang.delete(d.id); else { const n = e.nicken || 0; return { ...e, nicken: -0.35 + n * 0.2, kurve: (e.kurve || 0) * 0.3 + Math.sin(zeit * 9 + d.id) * 0.5 * fa.wild, rolle: 0, looping: false, spucken: false, boost: false, sturz: true }; } }
    const von = gepacktVon(d); if (von && d.steuerung === "spieler") ringEingabe(d, e, von);
    if (taumel.has(d.id) || von) return { ...e, nicken: 0, kurve: 0, rolle: 0, looping: false, spucken: false, boost: false };
    return stumm && d.steuerung === "spieler" ? { ...e, spucken: false } : e;
  }

  /** Überschlag rückwärts, erst schnell, dann auslaufend; am Ende steht er wieder gerade */
  const salto = (t) => { const x = Math.min(1, Math.max(0, (zeit - t.seit) / t.dauer)); return GRIFF.SPRENG_SALTI * Math.PI * 2 * (1 - (1 - x) ** 2); };
  function setzeLage(o, pos, yaw, pitch, roll, t, ueber = 0) {      // ueber: Überschlag, nur für die Haltung des Körpers
    o.gruppe.position.copy(pos); o.gruppe.rotation.set(-pitch - ueber, yaw, roll);
    if (o.steuerung !== "fern") o.flug.setze({ pos: [pos.x, pos.y, pos.z], kurs: ((-yaw * 180 / Math.PI) % 360 + 360) % 360, tempo: t, pitch });
    const fz = o.letztesErgebnis; if (fz) { fz.yaw = yaw; fz.pitch = pitch; fz.rollwinkel = roll; fz.tempo = t; if (fz.pos && fz.pos !== o.gruppe.position && fz.pos.copy) fz.pos.copy(pos); }
  }
  /** Platz des Opfers: unter dem Angreifer, etwas voraus – sein Nacken liegt vor dessen Maul. */
  function haenge(g) {
    const f = g.a.letztesErgebnis || { yaw: g.a.gruppe.rotation.y, pitch: 0, rollwinkel: 0 }, t = zeit - g.seit, zappel = Math.sin(t * 17) * 0.10 + Math.sin(t * 11 + 1) * 0.08;
    _q.setFromEuler(_e.set(-f.pitch, f.yaw, 0, "YXZ")); _v.set(0, -GRIFF.HAENGT_TIEF, GRIFF.HAENGT_VOR).applyQuaternion(_q).add(g.a.gruppe.position);
    const ein = Math.min(1, t / 0.22); if (ein < 1) _v.lerp(g.o.gruppe.position, 1 - ein);      // kurz heranziehen statt springen
    setzeLage(g.o, _v, f.yaw, f.pitch * 0.75 + zappel * 0.5, zappel, tempo(g.a));
  }

  /** Nach der Flugphysik aufrufen. */
  function aktualisiere(dt, jetzt) {
    zeit = jetzt;
    for (const id of losWunsch) taste(id); losWunsch.clear();
    for (const [id, t] of druck) { const a = verwaltung.finde(id); if (!a || zeit - t > GRIFF.FENSTER) { druck.delete(id); continue; } if (netz()) continue; const o = moeglich(a); if (o) packe(a, o); }
    for (const g of [...griffe.values()]) {
      const { a, o } = g;
      if (!a.lebt || a.phase !== "flug" || !o.lebt || o.phase !== "flug") { griffe.delete(a.id); if (o.lebt && o.phase === "flug") gibFrei(o, 0.1); melde("griffEnde", { a: a.id, o: o.id, wie: "tot" }); continue; }
      haenge(g); haltAusdauer(a, g.ringA); haltAusdauer(o, g.ringO);
      if (netz()) continue;                                       // Mehrspieler-Client: nur nachstellen, entschieden wird am Server
      schade(o, GRIFF.BISS * dt, a.id); g.wehr += GRIFF.WEHR_VON_SELBST * dt; statistik.zeit += dt;
      const p = a.gruppe.position, h = p.y - boden(p.x, p.z), bau = bauAn(o.gruppe.position);
      if (h < GRIFF.ZU_TIEF || bau) { const f = a.letztesErgebnis || { yaw: 0, pitch: 0 }, t = tempo(a), c = Math.cos(f.pitch); _vel.set(Math.sin(f.yaw) * c * t, Math.sin(f.pitch) * t, Math.cos(f.yaw) * c * t); const H = haerte(_vel, o.gruppe.position, bau), so = prall(o, H, o.gruppe.position, bau), sa = prall(a, H, p, bau, GRIFF.SELBST);
        schade(o, so.schaden, a.id); schade(a, sa.schaden, null); statistik.beide++; statistik[so.wo]++; statistik.prall += so.schaden; melde("griffAufschlag", { a: a.id, o: o.id, beide: true, pos: o.gruppe.position.toArray(), tempo: H, wo: so.wo, fremd: !!so.fremd, schaden: Math.round(so.schaden) }); beende(g, "aufschlag"); }
      else if (g.wehr >= 1) { statistik.losgerissen++; beende(g, "gerissen"); }
      else if (g.gA - a.gesundheit >= GRIFF.SCHMERZ) { statistik.schmerz++; beende(g, "schmerz"); }
      else if (zeit - g.seit > GRIFF.DAUER_MAX) beende(g, "los");
    }
    for (const [id, t] of [...taumel]) {
      const o = verwaltung.finde(id); if (!o || !o.lebt || o.phase !== "flug") { taumel.delete(id); continue; }
      if (t.rueck) t.vel.multiplyScalar(Math.exp(-GRIFF.SPRENG_LUFT * dt));      // weggesprengt: erst rasend schnell, dann bremst ihn die Luft
      t.vel.y -= GRIFF.FALL * dt; t.dreh += dt * 5.5; _v.copy(t.pos.addScaledVector(t.vel, dt)); const b = boden(_v.x, _v.z) + 1.7, v = t.vel.length(), rw = t.rueck ? -1 : 1, y = Math.atan2(t.vel.x * rw, t.vel.z * rw);
      const bau = bauAn(_v);
      if (_v.y <= b || bau) {
        const H0 = haerte(t.vel, _v, bau), H = t.rueck ? Math.min(GRIFF.SPRENG_PRALL, H0) : H0, so = prall(o, H, _v, bau); if (bau) _v.addScaledVector(t.vel, -dt * 2); else _v.y = b;       // vor der Wand bleiben
        setzeLage(o, _v, y, 0.25, 0, 12); taumel.delete(id); if (!netz()) { statistik.aufschlag++; statistik[so.wo]++; statistik.prall += so.schaden; } schade(o, so.schaden, t.von); gibFrei(o, 0.3);
        if (!netz()) melde("griffAufschlag", { a: t.von, o: id, beide: false, pos: [_v.x, _v.y, _v.z], tempo: H, wo: so.wo, fremd: !!so.fremd, schaden: Math.round(so.schaden) }); continue;
      }
      setzeLage(o, _v, y, Math.asin(Math.max(-1, Math.min(1, t.vel.y / Math.max(v, 1)))) * 0.6 * rw + Math.sin(t.dreh) * 0.35, Math.sin(t.dreh * 0.8) * (t.rueck ? 0.7 : 1.1), v, t.rueck ? salto(t) : 0);
      if (zeit >= t.bis) { taumel.delete(id); statistik.gefangen++; gibFrei(o, -0.25); melde("griffGefangen", { a: t.von, o: id, welle: !!t.welle }); }
    }
  }

  // ---- Mehrspieler: Abbild für die Clients und dessen Übernahme (Ids übersetzt der Aufrufer)
  const bild = () => ({ g: [...griffe.values()].map(g => [g.a.id, g.o.id, +g.wehr.toFixed(2)]), t: [...taumel].map(([id, t]) => [id, +t.vel.x.toFixed(1), +t.vel.y.toFixed(1), +t.vel.z.toFixed(1), +Math.max(0, t.bis - zeit).toFixed(2), ...(t.rueck ? [1] : [])]), p: [...pauseBis].filter(([, t]) => t > zeit).map(([id, t]) => [id, Math.ceil(t - zeit)]),
    s: verwaltung.drachen.map(d => [d.id, Math.ceil((Math.max(d.schutzBis || 0, schutzBis.get(d.id) || 0) - zeit) * 10) / 10]).filter(([, s]) => s > 0) });
  function uebernehme(b, finde) {
    if (!b) return; const da = new Set();
    for (const [ai, oi, w] of b.g || []) { const a = finde(ai), o = finde(oi); if (!a || !o) continue; da.add(a.id); const g = griffe.get(a.id); if (g && g.o === o) g.wehr += (w - g.wehr) * 0.35; else { griffe.set(a.id, neuerGriff(a, o, w)); druck.delete(a.id); melde("griff", { a: a.id, o: o.id }); } }
    for (const [id, g] of [...griffe]) if (!da.has(id)) { griffe.delete(id); if (g.a.steuerung === "spieler") { const w = wildheit(g); fang.set(id, { bis: zeit + fangZeit(w), wild: w }); } melde("griffEnde", { a: id, o: g.o.id, wie: "netz" }); if (g.o.steuerung === "spieler" && !(b.t || []).some(([i]) => finde(i) === g.o)) gibFrei(g.o, 0.15); }
    { const da = new Set((b.t || []).map(([i]) => finde(i))); for (const d of verwaltung.drachen) if (d._taumelNetz && !da.has(d)) d._taumelNetz = 0; }      // Der Server führt ihn nicht mehr als trudelnd: Das nächste Trudeln ist ein neues, auch binnen 3 s
    for (const [oi, x, y, z, rest, rueck] of b.t || []) { const o = finde(oi); if (o && !taumel.has(o.id) && !(o._taumelNetz > zeit)) { o._taumelNetz = zeit + 3; taumel.set(o.id, { bis: zeit + (rest || GRIFF.TAUMEL), wild: 0.5, pos: o.gruppe.position.clone(), vel: new THREE.Vector3(x, y, z), dreh: 0, von: null, rueck: !!rueck, welle: !!rueck, seit: zeit, dauer: rest || GRIFF.TAUMEL }); } }
    pauseBis.clear(); schutzBis.clear(); for (const [i, s] of b.s || []) { const d = finde(i); if (d) schutzBis.set(d.id, zeit + s); }
    for (const [i, s] of b.p || []) { const d = finde(i); if (d) pauseBis.set(d.id, zeit + s); }
  }

  return {
    aktualisiere, taste, ringe, reisse, schleudere, gibFrei, setzeLage, kraft, haltAusdauer, setzeGesperrt: (fn) => { gesperrt = fn; }, beiRingen: (fn) => ringHoerer.push(fn), filtere, moeglich, darf, bild, uebernehme, statistik, konstanten: GRIFF,
    packt: (d) => !!packt(d), opferVon: (d) => { const g = packt(d); return g ? g.o : null; }, gepackt: (d) => !!gepacktVon(d), griffAn: gepacktVon, griffVon: packt, taumelt: (d) => taumel.has(d.id), /** von der Entladung eines Duells weggesprengt? → Geschwindigkeit */ gesprengt: (d) => { const t = taumel.get(d.id); return t && t.rueck ? t.vel : null; },
    faengtSich: (d) => fang.has(d.id) && zeit < fang.get(d.id).bis,
    /** Ab dieser Höhe über Grund sollte der Packende loslassen, um sich selbst noch abzufangen (KI und grüner Knopf) */
    losHoehe: (a) => { const g = packt(a), f = a.letztesErgebnis; if (!g || !f) return 0; return 7 + Math.max(0, -Math.sin(f.pitch) * f.tempo) * (0.42 + fangZeit(wildheit(g)) * 0.95); },
    gebunden: (d) => griffe.has(d.id) || taumel.has(d.id) || !!gepacktVon(d),
    pause: (d) => Math.max(0, (pauseBis.get(d.id) || 0) - zeit),
    /** Griff sofort lösen (Spieler geht oder verliert die Verbindung) */
    loese: (d) => { const g = packt(d); if (g) beende(g, "los"); },
    beiEreignis: (fn) => hoerer.push(fn),
    raeume() { losWunsch.clear(); fang.clear(); griffe.clear(); taumel.clear(); druck.clear(); pauseBis.clear(); schutzBis.clear(); },
    /** für die KI: Gegner in Anschleich-Lage? (hinter ihm, nicht zu weit, genug Höhe) */
    lauerbar: (a, o) => { if (o.team === a.team || !frei(o) || o.unverwundbar || zeit < o.schutzBis || zeit < (schutzBis.get(o.id) || 0)) return false; const p = a.gruppe.position, q = o.gruppe.position, dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz); const h = q.y - boden(q.x, q.z); return l < 75 && h > 26 && h < 140 && (dx * Math.sin(kurs(o)) + dz * Math.cos(kurs(o))) / Math.max(l, 1) > 0.35; },
  };
}
