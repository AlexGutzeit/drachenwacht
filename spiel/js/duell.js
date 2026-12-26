// duell.js – Strahlenduell (Alex 25.12.2026: „eine sehr, sehr geile Idee“). Reine Spielregel ohne Bild: Einzelspieler, KI und Server rechnen dasselbe.
//
//   Auslösen   Ein Wasser- und ein Feuerdrache verschiedener Teams speien im Flug aufeinander, Maul gegen Maul, freie Sicht. Dann verkeilen sich die Strahlen.
//   Verkeilt   Beide stehen flügelschlagend gegeneinander in der Luft und kreisen langsam umeinander; gespien wird von selbst. Der Treffpunkt der Strahlen wandert.
//   Schieben   Dieselbe Bedienung wie das Ringen im Griff: Rolle links, rechts, links, rechts. Wer schneller wechselt, schiebt den Treffpunkt zum Gegner.
//              Jeder Druck kostet Ausdauer. Wem Wasser oder Glut ausgeht, dessen Strahl bricht ein.
//   Losreißen  (Alex 25.12.2026: „Kann ich mich dann trotzdem einfach irgendwie wegdrehen?“) Kurz voll zur Seite lenken: Er bricht aus, der gegnerische Strahl streift
//              ihn noch (halber Schaden), aber er trudelt nicht und fliegt sofort weiter. Der andere hat gewonnen.
//   Ende       Erreicht der Treffpunkt ein Maul, entlädt sich alles auf diesen Drachen: Schaden, und er wird trudelnd davongeschleudert (griff.js schleudere,
//              mit Aufprallschaden). Läuft die Zeit ab, verliert, wer zurückliegt; steht es gleich, fliegen beide auseinander.
//
// p = Lage des Treffpunkts zwischen den Mäulern: 0 am Maul des Wasserdrachen, 1 am Maul des Feuerdrachen. Wasser schiebt nach oben, Feuer nach unten.

import * as THREE from "three";
import { WASSER_HOEHE } from "./welt.js";

export const DUELL = {
  AB_MIN: 12, AB_MAX: 52,          // m zwischen den Mäulern beim Auslösen
  WINKEL: Math.cos(30 * Math.PI / 180),      // so genau müssen BEIDE aufeinander zielen
  ZUENDEN: 0.12,                   // s müssen sich die Strahlen treffen
  BODEN_MIN: 9,                    // m über Grund
  ABSTAND: 34, ZIEH: 2.2,          // m zwischen den Körpern, darauf ziehen sie sich zusammen (Rate 1/s)
  KREISEN: 0.24,                   // rad/s umeinander
  KRAFT: 0.04, AUFSCHAUKELN: 0.5, // Verschiebung je Druck; je Sekunde Dauer wirkt jeder Druck so viel stärker – es kippt immer heftiger
  LEER: 0.12, VERBRAUCH: 1 / 2,    // je s, wenn der Vorrat leer ist; „Adrenalin“ (Alex 25.12.2026): Halber Verbrauch, mit dem Nachfüllen im Flug (0,03/s) bleibt ein Drittel des üblichen Verlusts; leer kann man sich mit schnellem Drücken noch wehren (weniger als die Hälfte hieße: füllt sich im Duell auf)
  RAND: 0.07,                      // so nah am Maul ist es entschieden
  DAUER_MAX: 5, GLEICH: 0.05,      // s; danach entscheidet die Lage, so knapp zählt als Gleichstand
  SCHADEN: 30, SCHADEN_GLEICH: 10,
  // Alex 25.12.2026: „Das muss wie eine kleine Explosion zurück werfen.“
  WURF: 95, WURF_HOCH: 24, WURF_GLEICH: 70,   // m/s im ersten Augenblick; die Luft bremst (griff.js SPRENG_LUFT) → rund 45 m
  RUECKSTOSS: 17,                  // m/s nach hinten für den Sieger
  TRUDELN: 1.2,                    // s ohne Kontrolle
  WEICH_AB: 0.8, WEICH_ZEIT: 0.3, WEICH_FRUEH: 0.6, WEICH_SCHADEN: 15, WEICH_STOSS: 26,   // Losreißen: Ausschlag, s gehalten, frühestens nach s, Schaden, m/s zur Seite
  PAUSE: 12,                       // s bis zum nächsten Duell desselben Drachen
};

export function erzeugeDuellSystem({ verwaltung, hohen, stadt = null, griff, holeEi = () => null, vorrat = () => null, netz = () => false }) {
  let zeit = 0, nr = 0, rollSperre = false;
  const duelle = [];                       // { w, f, p, seit, m: Mitte, vm: deren Tempo, phi, omega, ab, neig, ringW, ringF, gw, gf }
  const naehe = new Map();                 // "w:f" → s, die sich die Strahlen schon treffen
  const pauseBis = new Map(), enden = [];  // enden: { nr, w, f, sieger, zeit } – kurz im Netzabbild
  const hoerer = [], ringHoerer = [], gesehen = new Set(), wunsch = new Map();
  const melde = (typ, d = {}) => { for (const fn of hoerer) fn({ typ, ...d }); };
  const statistik = { duelle: 0, wasser: 0, feuer: 0, gleich: 0, abbruch: 0, gewichen: 0, zeit: 0 };
  const _u = new THREE.Vector3(), _v = new THREE.Vector3(), _q = new THREE.Vector3();
  const klemme = (x, a, b) => Math.max(a, Math.min(b, x)), dreh = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const boden = (x, z) => Math.max(hohen.hill(x, z), WASSER_HOEHE);
  const von = (d) => duelle.find(x => x.w === d || x.f === d) || null;
  const imFlug = (d) => d.lebt && d.phase === "flug";

  function darf(d) {
    if (!imFlug(d) || d.unverwundbar || zeit < d.schutzBis || zeit < (pauseBis.get(d.id) || 0) || von(d) || griff.gebunden(d) || griff.faengtSich(d)) return false;
    if (d.letztesErgebnis && d.letztesErgebnis.looping > 0) return false;
    const ei = holeEi(); if (ei && ei.info && ei.info().traeger === d.id) return false;
    const p = d.gruppe.position; return p.y - boden(p.x, p.z) > DUELL.BODEN_MIN;
  }
  function freieSicht(a, b) {
    for (let i = 1; i < 8; i++) { _q.lerpVectors(a, b, i / 8); if (_q.y < boden(_q.x, _q.z) + 1 || (stadt && stadt.kollidiert(_q))) return false; }
    return true;
  }
  /** Zielen Wasserquelle a und Feuerquelle b aufeinander? */
  function treffenSich(a, b) {
    _u.copy(b.pos).sub(a.pos); const l = _u.length(); if (l < DUELL.AB_MIN || l > DUELL.AB_MAX) return false; _u.divideScalar(l);
    return a.richtung.dot(_u) >= DUELL.WINKEL && -b.richtung.dot(_u) >= DUELL.WINKEL;
  }
  const leer = (d) => { if (!d.begrenztVorrat) return false; const v = vorrat(d.id); return !!v && (d.art === "wasser" ? v.tank : v.glut) <= 0.005; };

  function neu(w, f) {
    const a = w.gruppe.position, b = f.gruppe.position, u = b.clone().sub(a), ab = Math.max(1, u.length()), flach = Math.max(0.01, Math.hypot(u.x, u.z));
    const tempoVon = (d, out) => { const e = d.letztesErgebnis; if (!e) return out.set(0, 0, 0); const c = Math.cos(e.pitch); return out.set(Math.sin(e.yaw) * c, Math.sin(e.pitch), Math.cos(e.yaw) * c).multiplyScalar(e.tempo || 0); };
    const vw = tempoVon(w, new THREE.Vector3()), vf = tempoVon(f, new THREE.Vector3()), quer = ((vf.x - vw.x) * u.z - (vf.z - vw.z) * u.x) / flach;      // > 0: phi wächst
    const ring = () => ({ seite: 0, t: -1, au: null, gut: 1 }), lage = (d) => ({ yaw: d.letztesErgebnis ? d.letztesErgebnis.yaw : d.gruppe.rotation.y, pitch: d.letztesErgebnis ? d.letztesErgebnis.pitch : 0 });
    const x = { w, f, p: 0.5, pBild: 0.5, seit: zeit, m: a.clone().add(b).multiplyScalar(0.5), vm: vw.add(vf).multiplyScalar(0.5), phi: Math.atan2(u.x, u.z), omega: klemme(quer / ab, -0.8, 0.8), sinn: quer < 0 ? -1 : 1, ab, neig: Math.atan2(u.y, flach), ringW: ring(), ringF: ring(), vorW: lage(w), vorF: lage(f) };
    w.imDuell = f.imDuell = true; duelle.push(x); return x;
  }
  function beginne(w, f) {
    neu(w, f); statistik.duelle++;
    for (const [a, b] of [[w, f], [f, w]]) { a.gegnerTreffer = { id: b.id, zeit }; a.letzteSchuetze = b.id; a.letzterTrefferZeit = zeit; }
    melde("duell", { w: w.id, f: f.id });
  }

  const treffpunkt = (x, out) => { const a = x.w.gruppe.position, b = x.f.gruppe.position; return out.lerpVectors(a, b, (3.5 + (x.ab - 7) * x.p) / Math.max(x.ab, 7)); };
  function entferne(x) { const i = duelle.indexOf(x); if (i >= 0) duelle.splice(i, 1); for (const d of [x.w, x.f]) { d.imDuell = false; pauseBis.set(d.id, zeit + DUELL.PAUSE); } }
  function schade(d, menge, durch) { d.gesundheit = Math.max(0, d.gesundheit - menge); d.letzterTrefferZeit = zeit; d.blitzBis = zeit + 0.2; d.gegnerTreffer = { id: durch.id, zeit }; d.letzteSchuetze = durch.id; }
  /** Der Sieger wird vom Rückstoß ein Stück zurückgedrückt (ferne Spieler rechnen das selbst) */
  function rueckstoss(d) {
    griff.gibFrei(d, 0.12); if (d.steuerung === "fern") return;
    const y = d.letztesErgebnis ? d.letztesErgebnis.yaw : d.gruppe.rotation.y; d.flug.stosse(-Math.sin(y) * DUELL.RUECKSTOSS, 2, -Math.cos(y) * DUELL.RUECKSTOSS);
  }
  /** sieger: "w", "f", "" (gleich) oder null (abgebrochen: einer tot, weg oder von einer Druckwelle erfasst) */
  function beende(x, sieger) {
    const ort = treffpunkt(x, new THREE.Vector3()); entferne(x);
    _u.set(Math.sin(x.phi), 0, Math.cos(x.phi));
    const wirf = (d, durch, v, menge) => { const s = d === x.w ? -1 : 1; schade(d, menge, durch); griff.schleudere(d, _v.set(_u.x * s * v, DUELL.WURF_HOCH, _u.z * s * v), durch.id, DUELL.TRUDELN * (v < DUELL.WURF ? 0.6 : 1)); };
    if (sieger === null) { statistik.abbruch++; for (const d of [x.w, x.f]) if (imFlug(d)) griff.gibFrei(d, 0.1); }
    else if (sieger === "") { statistik.gleich++; wirf(x.w, x.f, DUELL.WURF_GLEICH, DUELL.SCHADEN_GLEICH); wirf(x.f, x.w, DUELL.WURF_GLEICH, DUELL.SCHADEN_GLEICH); }
    else { const s = sieger === "w" ? x.w : x.f, v = s === x.w ? x.f : x.w; statistik[s.art]++; wirf(v, s, DUELL.WURF, DUELL.SCHADEN); rueckstoss(s); }
    enden.push({ nr: ++nr, w: x.w.id, f: x.f.id, sieger, zeit, ort });
    melde("duellEnde", { w: x.w.id, f: x.f.id, sieger, pos: ort.toArray() });
  }

  /** Zur Seite ausbrechen: seite 1 = links, -1 = rechts (wie die Kurve) */
  function brichAus(d, seite) {
    griff.gibFrei(d, 0.12); if (d.steuerung === "fern") return;
    const y = d.letztesErgebnis ? d.letztesErgebnis.yaw : d.gruppe.rotation.y; d.flug.stosse(Math.cos(y) * seite * DUELL.WEICH_STOSS, 4, -Math.sin(y) * seite * DUELL.WEICH_STOSS);
  }
  function weiche(id, seite) {
    const d = verwaltung.finde(id), x = d && von(d); if (!x || netz() || (seite !== 1 && seite !== -1) || zeit - x.seit < DUELL.WEICH_FRUEH) return false;
    const s = d === x.w ? x.f : x.w, ort = treffpunkt(x, new THREE.Vector3()), sieger = s === x.w ? "w" : "f"; entferne(x); schade(d, DUELL.WEICH_SCHADEN, s); brichAus(d, seite); griff.gibFrei(s, 0.12); statistik[s.art]++; statistik.gewichen++;
    enden.push({ nr: ++nr, w: x.w.id, f: x.f.id, sieger, zeit, ort, weich: seite }); melde("duellEnde", { w: x.w.id, f: x.f.id, sieger, weich: seite, pos: ort.toArray() }); return true;
  }

  // ---- Schieben (wie griff.js ringe: nur der Wechsel zählt, höchstens ein voller Druck je Takt)
  function ringe(id, seite) {
    const d = verwaltung.finde(id); if (!d || !d.lebt || (seite !== 1 && seite !== -1)) return false; const x = von(d); if (!x) return false;
    const r = d === x.w ? x.ringW : x.ringF; if (seite === r.seite) return false;
    r.gut = Math.min(3, r.gut + Math.max(0, zeit - r.t) / griff.konstanten.RING_TAKT); const f = Math.min(1, r.gut); r.gut -= f; r.seite = seite; r.t = zeit;
    x.p = klemme(x.p + (d === x.w ? 1 : -1) * DUELL.KRAFT * (1 + DUELL.AUFSCHAUKELN * (zeit - x.seit)) * f * griff.kraft(d, r, f), 0, 1); return true;
  }
  /** Eingabe im Duell: Steuern ruht, der Strahl läuft von selbst, Rollen schiebt */
  function filtere(d, e) {
    const x = von(d);
    if (d.steuerung === "spieler") {
      if (x) {
        rollSperre = true; const ring = d === x.w ? x.ringW : x.ringF; let r = Math.sign(e.rolle || 0);
        if (typeof e.rollNr === "number") { if (ring.nr === undefined) ring.nr = e.rollNr; if (e.rollNr === ring.nr) r = 0; else { ring.nr = e.rollNr; r = e.rollSeite; } }
        if (r && r !== ring.seite && ringe(d.id, r)) for (const fn of ringHoerer) fn(d, r);
        // Losreißen: erst muss der Knüppel einmal ruhig gewesen sein – wer in der Kurve ins Duell gerät, soll nicht aus Versehen aussteigen
        const k = e.kurve || 0; if (Math.abs(k) < 0.4) { ring.ruhig = true; ring.weichSeit = null; } else if (ring.ruhig && Math.abs(k) >= DUELL.WEICH_AB) { const s = Math.sign(k); if (ring.weichSeit === null || ring.weichSeite !== s) { ring.weichSeit = zeit; ring.weichSeite = s; } else if (zeit - ring.weichSeit >= DUELL.WEICH_ZEIT && zeit - x.seit >= DUELL.WEICH_FRUEH) { ring.weichSeit = zeit; if (netz()) for (const fn of ringHoerer) fn(d, s * 2); else wunsch.set(d.id, s); } }
      } else if (rollSperre) { if (!e.rolle && !e.looping) rollSperre = false; else e = { ...e, rolle: 0, looping: false }; }      // die letzte Taste löst danach keine Rolle aus
    }
    return x ? { ...e, nicken: 0, kurve: 0, rolle: 0, looping: false, boost: false, spucken: true } : e;
  }

  /** Beide auf ihre Plätze: einander zugewandt, von der Wucht zitternd – wer zurückliegt, stärker */
  function stelle(x) {
    const t = zeit - x.seit, ein = Math.min(1, t / 0.3), c = Math.cos(x.neig); _u.set(Math.sin(x.phi) * c, Math.sin(x.neig), Math.cos(x.phi) * c);
    for (const [d, s, vor, last] of [[x.w, -1, x.vorW, 1 - x.p], [x.f, 1, x.vorF, x.p]]) {
      const yaw = s < 0 ? x.phi : x.phi + Math.PI, pitch = -s * x.neig, z = 0.02 + 0.09 * last * last, k = d === x.w ? 0 : 2;
      _v.copy(x.m).addScaledVector(_u, s * x.ab / 2); _v.y += Math.sin(t * 5.1 + k) * 0.25;
      griff.setzeLage(d, _v, vor.yaw + dreh(yaw - vor.yaw) * ein, vor.pitch + (pitch - vor.pitch) * ein + Math.sin(t * 23 + k) * z * 0.5, Math.sin(t * 17 + k) * z, 13);
    }
  }
  function bewege(x, dt) {
    x.m.addScaledVector(x.vm, dt); x.vm.multiplyScalar(Math.exp(-dt * 2.5));
    x.omega += (x.sinn * DUELL.KREISEN - x.omega) * Math.min(1, dt * 1.5); x.phi = dreh(x.phi + x.omega * dt);
    x.ab += (DUELL.ABSTAND - x.ab) * Math.min(1, dt * DUELL.ZIEH); x.neig += (klemme(x.neig, -0.3, 0.3) - x.neig) * Math.min(1, dt * 2);
    // nicht in Hang oder Dach kreisen: beide Plätze prüfen, notfalls steigen
    let hub = 0; for (const s of [-1, 1]) { _q.set(x.m.x + Math.sin(x.phi) * s * x.ab / 2, x.m.y + Math.sin(x.neig) * s * x.ab / 2, x.m.z + Math.cos(x.phi) * s * x.ab / 2); hub = Math.max(hub, boden(_q.x, _q.z) + DUELL.BODEN_MIN - _q.y); _q.y -= 2; if (stadt && stadt.kollidiert(_q)) hub = Math.max(hub, 5); }
    if (hub > 0) x.m.y += Math.min(hub, 14 * dt);
  }

  /** Nach Flugphysik und Greifen aufrufen: führt die laufenden Duelle */
  function aktualisiere(dt, jetzt) {
    zeit = jetzt; while (enden.length && zeit - enden[0].zeit > 1) enden.shift();
    for (const [id, s] of wunsch) weiche(id, s); wunsch.clear();
    for (const x of [...duelle]) {
      if (!imFlug(x.w) || !imFlug(x.f) || !verwaltung.finde(x.w.id) || !verwaltung.finde(x.f.id)) { if (netz()) entferne(x); else beende(x, null); continue; }
      bewege(x, dt); stelle(x); griff.haltAusdauer(x.w, x.ringW); griff.haltAusdauer(x.f, x.ringF); if (netz()) continue;
      statistik.zeit += dt; if (leer(x.w)) x.p -= DUELL.LEER * dt; if (leer(x.f)) x.p += DUELL.LEER * dt;
      if (x.p >= 1 - DUELL.RAND) beende(x, "w"); else if (x.p <= DUELL.RAND) beende(x, "f");
      else if (zeit - x.seit > DUELL.DAUER_MAX) beende(x, Math.abs(x.p - 0.5) < DUELL.GLEICH ? "" : x.p > 0.5 ? "w" : "f");
    }
  }
  /** Nach dem Sammeln der Strahlquellen: neue Duelle zünden, laufende Strahlen genau aufeinander richten */
  function strahlen(dt, quellen) {
    if (!netz()) {
      const jetzt = new Set();
      for (const a of quellen) { if (a.art !== "wasser") continue; for (const b of quellen) {
        if (b.art !== "feuer" || !treffenSich(a, b)) continue; const w = verwaltung.finde(a.id), f = verwaltung.finde(b.id);
        if (!w || !f || w.team === f.team || !darf(w) || !darf(f) || leer(w) || leer(f) || !freieSicht(a.pos, b.pos)) continue;
        const k = a.id + ":" + b.id, s = (naehe.get(k) || 0) + dt; jetzt.add(k); if (s >= DUELL.ZUENDEN) { naehe.delete(k); beginne(w, f); } else naehe.set(k, s);
      } }
      for (const k of [...naehe.keys()]) if (!jetzt.has(k)) naehe.delete(k);
    }
    for (const x of duelle) {
      const a = quellen.find(q => q.id === x.w.id), b = quellen.find(q => q.id === x.f.id); if (!a || !b) continue;
      _u.copy(b.pos).sub(a.pos); const l = _u.length(); if (l < 1) continue; _u.divideScalar(l);
      a.richtung.copy(_u); b.richtung.copy(_u).negate(); a.vel.set(0, 0, 0); b.vel.set(0, 0, 0); x.pBild += (x.p - x.pBild) * Math.min(1, dt * 8); a.verbrauch = b.verbrauch = DUELL.VERBRAUCH; a.duell = l * x.pBild; b.duell = l * (1 - x.pBild); /* gezeichnet wandert der Treffpunkt weich, statt bei jedem Druck zu springen */      // m bis zum Treffpunkt (strahlbild.js)
    }
  }
  /** Die verkeilten Strahlen verletzen den Gegner nicht – das tut erst die Entladung am Ende. Treffer anderer zählen weiter. */
  function bereinige(treffer) {
    for (const x of duelle) for (const [d, g] of [[x.w, x.f], [x.f, x.w]]) {
      const e = treffer[d.id], a = e && e[g.art]; if (!a || !a.w) continue; const s = a.w[g.id] || 0; if (!s) continue;
      const summe = Object.values(a.w).reduce((q, y) => q + y, 0); delete a.w[g.id]; if (summe - s < 1e-6) delete e[g.art]; else { a.m *= (summe - s) / summe; a.n = Math.max(1, Math.round(a.n * (summe - s) / summe)); }
    }
    return treffer;
  }

  // ---- Mehrspieler: Abbild für die Clients und dessen Übernahme (Ids übersetzt der Aufrufer)
  const r2 = (n) => +n.toFixed(2);
  const bild = () => (duelle.length || enden.length ? { d: duelle.map(x => [x.w.id, x.f.id, r2(x.p), r2(x.m.x), r2(x.m.y), r2(x.m.z), +x.phi.toFixed(3), r2(x.ab), +x.neig.toFixed(3), r2(x.omega)]), e: enden.map(e => [e.nr, e.w, e.f, e.sieger, e.weich || 0, ...e.ort.toArray().map(r2)]) } : null);
  function uebernehme(b, finde) {
    const da = new Set();
    for (const [wi, fi, p, mx, my, mz, phi, ab, neig, omega] of (b && b.d) || []) {
      const w = finde(wi), f = finde(fi); if (!w || !f) continue; let x = duelle.find(y => y.w === w && y.f === f), frisch = !x;
      if (frisch) { x = neu(w, f); melde("duell", { w: w.id, f: f.id }); }
      const k = frisch ? 0.5 : 0.35; da.add(x); x.p += (p - x.p) * k; x.m.lerp(_v.set(mx, my, mz), k); x.phi += dreh(phi - x.phi) * k; x.ab += (ab - x.ab) * k; x.neig += (neig - x.neig) * k; x.omega = omega; x.sinn = omega < 0 ? -1 : 1; x.vm.set(0, 0, 0);
    }
    for (const x of [...duelle]) if (!da.has(x)) { entferne(x); for (const d of [x.w, x.f]) if (d.steuerung === "spieler" && imFlug(d) && !griff.gebunden(d)) { griff.gibFrei(d, 0.12); if (x.stoss && x.stoss.d === d && zeit - x.stoss.zeit < 1.5) d.flug.stosse(...x.stoss.v); } }
    for (const [n, wi, fi, sieger, weich, ...pos] of (b && b.e) || []) { if (gesehen.has(n)) continue; gesehen.add(n); const w = finde(wi), f = finde(fi), v = sieger === "w" ? f : w, s = sieger === "w" ? w : sieger === "f" ? f : null; if (weich && v && v.steuerung === "spieler" && imFlug(v)) brichAus(v, weich); if (!weich && s && s.steuerung === "spieler" && imFlug(s)) rueckstoss(s); melde("duellEnde", { w: w ? w.id : null, f: f ? f.id : null, sieger, weich, pos }); }
  }

  return {
    aktualisiere, strahlen, bereinige, filtere, ringe, weiche, bild, uebernehme, statistik, konstanten: DUELL, treffpunkt,
    beiRingen: (fn) => ringHoerer.push(fn), beiEreignis: (fn) => hoerer.push(fn),
    /** Liegt der Punkt in einem laufenden Duell? (nur für die Dampf-Zeichnung) */
    nah: (x, y, z) => { for (const d of duelle) if ((d.m.x - x) ** 2 + (d.m.y - y) ** 2 + (d.m.z - z) ** 2 < 900) return true; for (const e of enden) if (Math.hypot(e.ort.x - x, e.ort.y - y, e.ort.z - z) < 40) return true; return false; },
    von, imDuell: (d) => !!von(d), alle: () => duelle,
    /** Abbruch ohne Sieger: Spieler geht, verliert die Verbindung oder eine Druckwelle reißt die beiden auseinander */
    loese: (d) => { const x = von(d); if (!x || netz()) return false; beende(x, null); return true; },
    /** Mehrspieler-Client: Die Druckwelle hat den eigenen Drachen im Duell erfasst. Lösen darf nur der Server – der Stoß gilt, sobald er es tut (sonst verpuffte er in stelle()). */
    merkeStoss(d, ...v) { const x = netz() && d.steuerung === "spieler" && von(d); if (x) x.stoss = { d, v, zeit }; },
    raeume() { for (const x of duelle) x.w.imDuell = x.f.imDuell = false; wunsch.clear(); duelle.length = 0; enden.length = 0; naehe.clear(); pauseBis.clear(); gesehen.clear(); rollSperre = false; },
  };
}
