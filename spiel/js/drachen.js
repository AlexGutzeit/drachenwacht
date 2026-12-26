// drachen.js – Drachenverwaltung (Etappe 3a).
// Mehrere Drachen gleichzeitig: jeder ist ein Objekt mit eigener
// Flugphysik (flug.js), eigenem Modell (drache.js) und eigener Eingabe.
// Die Steuerquelle ist austauschbar:
//   - "spieler": Eingabe kommt pro Schritt von der Steuerung (main.js),
//   - "ki":      feste/programmierbare Eingabe (3b ersetzt sie durch ki.js),
//   - "netz":    später (Etappe 6).
//
// Eingabe-Form überall: {nicken, kurve, rolle, boost, spucken}
// (kurve = +1 ist LINKS, s. Konventions-Korrektur in NOTIZEN.md).
//
// Zustände pro Drache: "flug" -> "sturz" (erschossen, trudelt mit Rauch/
// Dampf zu Boden) -> "todt" (liegt kurz) -> "wartet" (unsichtbar, bis zum
// Wiedereinstieg) -> "flug" (wieder in der eigenen Höhle, 3 s Schutz).
//
// Die Strahl-Kollision prüft gegen ALLE lebenden Drachen außer dem
// Schützen: kugeln() liefert {pos, radius, id, art} – main.js hängt das
// an strahlen.setzeDrachenKugeln.

import * as THREE from "three";
import { erzeugeDrache } from "./drache.js";
import { erzeugeFlug } from "./flug.js";
import { WASSER_HOEHE } from "./welt.js";

const GESUNDHEIT_MAX = 100;
const LIEGEN_PLATZ = 1.5;          // s: danach gibt ein Abgeschossener seinen Nestplatz frei (so lange lag er früher; länger liegen darf nichts am Spiel ändern)
const LIEGEN = 4.7;                // s, die ein Abgeschossener sichtbar liegen bleibt (kürzer als WIEDEREINSTIEG_WARTEN)
const WIEDEREINSTIEG_WARTEN = 5;   // s zwischen Tod und Wiedereinstieg
const SCHUTZ_DAUER = 3;            // s Schutz beim Wiedereinstieg
// Etappe 5a: Nest-Phase – Drache sitzt im Nest seiner Höhle (unverwundbar,
// keine Bewegung). Spieler hebt per Tipp/Taste ab, KI selbst (0–2 s).
const NEST_ABHEBEN_MIN = 0;        // s (KI, zufällig bis NEST_ABHEBEN_MAX)
const NEST_ABHEBEN_MAX = 2;        // s
const NEST_SCHUTZ = 2.5;           // s Schutz nach dem Abheben (aus dem Maul)
const KUGEL = { wasser: 3.6, feuer: 3.6 };   // Claude 10.12.: gleich groß (vorher 3,4 / 3,8 – Feuer war ein 25 % größeres Ziel)

export function erzeugeDrachenVerwaltung({ szene, hohen, stadt, hoehlen, partikel }) {
  const drachen = [];
  let naechsteId = 1;

  function yawNachMitte(pos) {
    return Math.atan2(-pos.x, -pos.z);   // Blick zum Stadtzentrum (0,0)
  }

  /** Drache hinzufügen. pos/kurs: Option (sonst Höhleneingang der Art).
   *  Etappe 6b1: steuerung "fern" = Mehrspieler-Server – der Client meldet die
   *  Lage per setzeFernLage(), die Flugphysik wird übersprungen. */
  function hinzu({ art, team, steuerung = "ki", pos, kurs, eingabe = null,
                   eingabeFn = null, spieler = false, begrenztVorrat = false,
                   spielerId = null }) {
    if (art !== "wasser" && art !== "feuer") throw new Error("Unbekannte Drachenart: " + art);
    const id = naechsteId++;
    const modell = erzeugeDrache({ art });
    modell.gruppe.rotation.order = "YXZ";
    // Test-/Vorschauobjekte werfen keine Schatten (spart Draw Calls)
    if (!spieler) modell.gruppe.traverse(o => { if (o.isMesh) o.castShadow = false; });
    szene.add(modell.gruppe);

    // Startpose: Höhleneingang (Blick Richtung Stadt) oder explizit
    const hohl = hoehlen && hoehlen.hoehlen ? hoehlen.hoehlen[art] : null;
    const startPos = pos ? new THREE.Vector3(pos[0], pos[1], pos[2])
      : (hohl ? hohl.ausgang.clone() : new THREE.Vector3(0, 60, 200));
    let startYaw;
    if (kurs !== undefined) startYaw = -kurs * Math.PI / 180;
    else startYaw = yawNachMitte(startPos);

    const flug = erzeugeFlug({ hohen, stadt, startPos, startYaw });
    flug.setzeFluegelQuelle(() => modell.fluegelPunkte());   // Gebäudekollision mit den schlagenden Flügeln

    // Schutzschimmer (Wiedereinstieg) + Treffer-Blitz
    const schutzFarbe = art === "feuer" ? 0xffa050 : 0x7fe8ff;
    // Hülle, die nur am Rand leuchtet (Fresnel) – eine gefüllte additive Kugel wirkte wie eine Sonne um den Drachen
    const schutz = new THREE.Mesh(
      new THREE.SphereGeometry(5.2, 24, 16),
      new THREE.ShaderMaterial({
        uniforms: { uFarbe: { value: new THREE.Color(schutzFarbe) }, uDeck: { value: 0 } },
        vertexShader: `varying vec3 vN; varying vec3 vV;
          void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform vec3 uFarbe; uniform float uDeck; varying vec3 vN; varying vec3 vV;
          void main() { float r = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2); gl_FragColor = vec4(uFarbe * r * uDeck * 2.2, 1.0); }`,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    schutz.visible = false; schutz.renderOrder = 12;
    szene.add(schutz);
    const blitz = new THREE.Mesh(
      new THREE.SphereGeometry(3.2, 10, 8),
      new THREE.MeshBasicMaterial({
        color: 0xffe8c0, transparent: true, opacity: 0.0,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    blitz.visible = false; blitz.renderOrder = 12;
    szene.add(blitz);

    const d = {
      id, art, team: team || art, steuerung, spieler, spielerId,
      fernLage: null,                 // "fern": letzte Lage-Meldung des Clients
      flug, modell, gruppe: modell.gruppe,
      eingabe: eingabe ? { ...eingabe } : { nicken: 0, kurve: 0, rolle: 0, boost: false, spucken: false },
      eingabeFn,                       // (dt, zeit, d) -> Eingabe (ersetzt feste Eingabe, z.B. KI)
      letzteEingabe: null,             // die in diesem Drachen tatsächlich gewirkte
                                       // Eingabe (feste oder per eingabeFn) – main.js
                                       // braucht sie z.B. für die Strahl-Quellen
      begrenztVorrat,                 // wahr: Tank/Glut des Spielers zählen mit
      gesundheit: GESUNDHEIT_MAX, lebt: true,
      schutzBis: -1,
      unverwundbar: false,               // Test-/Vorschauobjekte ohne Kampfschaden
      todZeit: -100,
      aufprallZeit: -100,              // Zeitpunkt des Aufpralls (Sturz endet);
                                       // der Wiedereinstieg zählt 5 s AB HIER
      letztesErgebnis: null,             // fz des letzten Schritts (Kamera/Tests)
      rolleGeloest: false,               // Rollen-Wunsch in diesem Schritt übernommen
      phase: "flug",
      zeitPhase: 0,                    // Zeit in der aktuellen Phase
      sturzVel: new THREE.Vector3(),
      sturzDreh: new THREE.Vector3(),
      schutzMesh: schutz, blitzMesh: blitz, blitzBis: -1,
      letzteSchuetze: null,            // Drache-ID des letzten Schadensverursachers
      letzterTrefferZeit: -100,
      abhebenZeit: Infinity,           // Sim-Zeit des Selbst-Abhebens (KI)
      nestYaw: 0,
    };
    drachen.push(d);
    // Modell sofort in die Startlage bringen
    modell.gruppe.position.copy(startPos);
    modell.gruppe.rotation.set(0, startYaw, 0);
    return d;
  }

  function finde(id) { return drachen.find(d => d.id === id) || null; }
  function spielerDrache() { return drachen.find(d => d.spieler) || null; }

  /** Drache entfernen (Modell + Meshs aus der Szene). */
  function entferne(id) {
    const i = drachen.findIndex(d => d.id === id);
    if (i < 0) return false;
    const d = drachen[i];
    szene.remove(d.gruppe); szene.remove(d.schutzMesh); szene.remove(d.blitzMesh); d.schutzMesh.geometry.dispose(); d.blitzMesh.geometry.dispose();
    d.gruppe.traverse(o => { if (o.isSkinnedMesh && o.skeleton) o.skeleton.dispose(); });      // Knochentextur je Drache (25.12.). Die Materialien bleiben: mit dem letzten verschwände auch sein Schattierer, und die nächste Runde stockte
    drachen.splice(i, 1);
    return true;
  }

  // ------------------------------------------------------------ Tod / Sturz
  function sterbe(d, zeit) {
    if (!d.lebt) return;
    d.lebt = false;
    d.phase = "sturz";
    d.zeitPhase = zeit;
    d.todZeit = zeit;
    d.gesundheit = 0;
    const fz = d.flug.info();
    // Trudelstart: etwas Schwung von der Flugbahn, dann fallen
    d.sturzVel.set(
      Math.sin(-fz.kurs * Math.PI / 180) * fz.tempo * 0.3,
      Math.min(2, Math.sin(fz.nicken * Math.PI / 180) * fz.tempo * 0.3),
      Math.cos(-fz.kurs * Math.PI / 180) * fz.tempo * 0.3
    );
    d.sturzDreh.set(2 + Math.random() * 2, (Math.random() - 0.5) * 3, 3 + Math.random() * 2);
    d.schutzMesh.visible = false;
  }

  function rauchWolke(d, staerke = 1) {
    // Rauch (Feuer) bzw. Dampf (Wasser) hinter dem stürzenden Drachen
    const p = d.gruppe.position;
    const feuer = d.art === "feuer";
    for (let i = 0; i < 3; i++) {
      partikel.dampf.spawn({
        x: p.x + (Math.random() - 0.5) * 2, y: p.y + (Math.random() - 0.5) * 1.5,
        z: p.z + (Math.random() - 0.5) * 2,
        vx: (Math.random() - 0.5) * 1.6, vy: feuer ? 1.2 + Math.random() : 1.6 + Math.random() * 1.4,
        vz: (Math.random() - 0.5) * 1.6,
        groesse: 1.2 + Math.random() * 1.0, grow: 2.6, leben: 1.6 + Math.random() * 1.2,
        r: feuer ? 0.32 : 0.9, g: feuer ? 0.3 : 0.93, b: feuer ? 0.28 : 0.96,
        r1: feuer ? 0.2 : 0.8, g1: feuer ? 0.19 : 0.83, b1: feuer ? 0.18 : 0.86,
        deckkraft: feuer ? 0.5 : 0.55, fadeStart: 0.3, ohneKollision: true,
      });
    }
    if (feuer && Math.random() < 0.5) {
      partikel.feuer.spawn({
        x: p.x, y: p.y, z: p.z,
        vx: (Math.random() - 0.5) * 2, vy: 1 + Math.random() * 2, vz: (Math.random() - 0.5) * 2,
        groesse: 0.5 + Math.random() * 0.4, grow: 1.2, leben: 0.35 + Math.random() * 0.25,
        r: 1, g: 0.7, b: 0.3, r1: 0.7, g1: 0.15, b1: 0.03,
        deckkraft: 0.7, fadeStart: 0.3, ohneKollision: true,
      });
    }
  }

  function aufschlagStaub(d) {
    const p = d.gruppe.position;
    const gh = hohen.hill(p.x, p.z);
    const imWasser = gh <= WASSER_HOEHE;
    if (imWasser) {
      // Spritzerkrone
      for (let i = 0; i < 22; i++) {
        const a = (i / 22) * Math.PI * 2;
        const sp = 5 + Math.random() * 6;
        partikel.gischt.spawn({
          x: p.x, y: 0.2, z: p.z,
          vx: Math.cos(a) * sp, vy: 5 + Math.random() * 6, vz: Math.sin(a) * sp,
          groesse: 0.5 + Math.random() * 0.5, grow: 0.5, leben: 0.7 + Math.random() * 0.6,
          r: 0.8, g: 0.9, b: 0.97, r1: 0.88, g1: 0.94, b1: 1,
          deckkraft: 0.9, fadeStart: 0.5, ohneKollision: true,
        });
      }
    } else {
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 3 + Math.random() * 5;
        partikel.dampf.spawn({
          x: p.x, y: gh + 0.4, z: p.z,
          vx: Math.cos(a) * sp, vy: 1.5 + Math.random() * 2.5, vz: Math.sin(a) * sp,
          groesse: 1.4 + Math.random() * 1.2, grow: 2.8, leben: 1.4 + Math.random() * 1.0,
          r: 0.72, g: 0.66, b: 0.58, r1: 0.6, g1: 0.56, b1: 0.5,
          deckkraft: 0.55, fadeStart: 0.3, ohneKollision: true,
        });
      }
    }
  }

  // ------------------------------------------------------------ Bruchlandung (Claude 26.12.2026)
  // Wer abgeschossen aufschlägt, rutscht mit seinem Schwung weiter und bleibt liegen, bis er im Nest wieder erwacht. Am Spiel ändert das nichts (niemand trifft ihn mehr, die Frist
  // zählt wie bisher ab dem Aufprall); Furche, Bresche und Staub zeichnet bruchlandung.js.
  const _rv = new THREE.Vector3(), _rq = new THREE.Quaternion(), _re = new THREE.Euler(0, 0, 0, "YXZ");
  function beginneRutschen(d) {
    const v = d.sturzVel, flach = Math.hypot(v.x, v.z), y = flach > 0.5 ? Math.atan2(v.x, v.z) : d.gruppe.rotation.y;
    d.rutsch = { yaw: y, tempo: Math.min(30, flach * 1.25 + Math.abs(v.y) * 0.35 + 4), t: 0, schief: d.id % 2 ? 0.42 : -0.42, mauer: false, drin: false }; const h = stadt.kollidiert ? stadt.kollidiert(d.gruppe.position) : null; if (h && h.kasten !== undefined && h.art !== "mauer") { d.rutsch.drin = true; d.rutsch.tempo = Math.max(17, d.rutsch.tempo); }      // durchs Dach gefallen: Er bricht durch die Wand wieder hinaus, statt unsichtbar im Haus zu liegen
  }
  function rutsche(d, dt) {
    const r = d.rutsch, p = d.gruppe.position; if (!r) return; r.t += dt; const sx = Math.sin(r.yaw), sz = Math.cos(r.yaw);
    const da = hohen.hill(p.x, p.z), vorn = hohen.hill(p.x + sx * 4, p.z + sz * 4), hang = (vorn - da) / 4, nass = da <= WASSER_HOEHE;
    if (r.tempo > 0) {
      r.tempo = Math.max(0, r.tempo - (nass ? 5 + r.tempo * 1.6 : 9.5 + 11 * hang) * dt); if (vorn > da + 5) r.tempo = 0;      // vor einer Felswand bleibt er liegen
      p.x += sx * r.tempo * dt; p.z += sz * r.tempo * dt;
      const h = stadt.kollidiert ? stadt.kollidiert(p) : null;
      if (r.drin) { if (h && h.art !== "mauer") r.tempo = Math.max(9, r.tempo); else r.drin = false; }
      else { if (h && h.art === "mauer" && !r.mauer) { r.mauer = true; r.tempo *= 0.72; }
        const v = stadt.kollidiert ? stadt.kollidiert(_rv.set(p.x + sx * 4, p.y, p.z + sz * 4)) : null; if (v && v.art !== "mauer" && r.tempo > 0) { p.x -= sx * r.tempo * dt; p.z -= sz * r.tempo * dt; r.tempo = 0; } }      // der Kopf schlägt gegen die Hauswand, der Leib bleibt davor liegen
    }
    p.y = nass ? Math.max(WASSER_HOEHE - 5, p.y - dt * (0.5 + r.t * 0.5)) : Math.max(da, WASSER_HOEHE) + 1.2 + 0.5 * Math.max(0, 1 - r.t * 3);
    // aus dem Trudeln auf den Bauch, leicht zur Seite gekippt, längs zur Rutschrichtung und an den Hang geschmiegt; beim Pflügen ruckt er
    const ruck = Math.min(1, r.tempo / 12) * 0.05; _rq.setFromEuler(_re.set(-Math.atan(hang) + Math.sin(r.t * 31) * ruck, r.yaw + r.schief * Math.min(1, r.t * 0.8), r.schief * 0.75 + Math.sin(r.t * 23) * ruck, "YXZ")); d.gruppe.quaternion.slerp(_rq, Math.min(1, dt * 7));
  }

  /** ein Schritt des Falls; wahr, sobald er aufschlägt */
  function stuerze(d, dt) {
    d.sturzVel.y -= 12 * dt;
    d.gruppe.position.addScaledVector(d.sturzVel, dt);
    d.gruppe.rotation.x += d.sturzDreh.x * dt;
    d.gruppe.rotation.y += d.sturzDreh.y * dt;
    d.gruppe.rotation.z += d.sturzDreh.z * dt;
    rauchWolke(d, 1); if (d.modell.tot) d.modell.tot(dt);
    const gh = hohen.hill(d.gruppe.position.x, d.gruppe.position.z);
    const boden = Math.max(gh, WASSER_HOEHE) + 1.2;
    if (d.gruppe.position.y > boden) return false;
    d.gruppe.position.y = boden; aufschlagStaub(d); beginneRutschen(d); d.sturzDreh.set(0, 0, 0); return true;
  }

  // ------------------------------------------------------------ Ausklang (Claude 26.12.2026, nur Bild, nur im Browser)
  // Nach dem Abpfiff rechnet niemand mehr. Die Lebenden fliegen aus ihrer letzten Lage weich in einen Bogen über der Stadt, Abgeschossene fallen zu Ende und bleiben liegen
  // (vorher hingen sie in der Luft). halter(d) = wer d im Griff hat: Die Beute hängt weiter an ihm.
  const ausklang = new Map(), _ab = new THREE.Vector3();
  function auslauf(dt, halter = () => null) {
    const schub = new Map(); for (const d of drachen) {
      if (!d.gruppe.visible || d.unverwundbar) continue; const g = d.gruppe, p = g.position, e = d.letztesErgebnis; let a = ausklang.get(d);
      if (d.phase === "sturz" || d.netzPhase === "s") {
        if (!a) { a = {}; ausklang.set(d, a); if (d.steuerung === "fern" || d.netzPhase === "s") { const v = e ? Math.min(40, e.tempo) * 0.3 : 5, y = e ? e.yaw : g.rotation.y; d.sturzVel.set(Math.sin(y) * v, -6, Math.cos(y) * v); d.sturzDreh.set(2.6, 0.5, 3.4); } }
        if (stuerze(d, dt)) { if (d.netzPhase) d.netzPhase = "t"; if (d.phase === "sturz") d.phase = "todt"; } continue;
      }
      if (d.phase === "todt" || d.netzPhase === "t") { if (d.modell.tot) d.modell.tot(dt, true); rutsche(d, dt); continue; }
      if (!d.lebt || d.phase !== "flug" || (d.netzPhase && d.netzPhase !== "f") || halter(d)) continue;
      if (!a) { const w = e ? e.rollwinkel || 0 : 0; a = { yaw: e ? e.yaw : g.rotation.y, pitch: e ? e.pitch : 0, roll: Math.atan2(Math.sin(w), Math.cos(w)), tempo: e ? e.tempo : 22 }; ausklang.set(d, a); }
      const boden = Math.max(hohen.hill(p.x, p.z), hohen.hill(p.x + Math.sin(a.yaw) * 30, p.z + Math.cos(a.yaw) * 30), WASSER_HOEHE) + 32, soll = Math.min(0.55, Math.max(0, (boden - p.y) * 0.04));
      a.tempo += (22 - a.tempo) * Math.min(1, dt * 0.6); a.pitch += (soll - a.pitch) * Math.min(1, dt * 1.6); a.roll += (-0.2 - a.roll) * Math.min(1, dt * 1.5); a.yaw += 0.14 * dt;
      _ab.copy(p); const c = Math.cos(a.pitch); p.x += Math.sin(a.yaw) * c * a.tempo * dt; p.y += Math.sin(a.pitch) * a.tempo * dt; p.z += Math.cos(a.yaw) * c * a.tempo * dt;
      if (stadt.kollidiert && stadt.kollidiert(p)) p.y += 18 * dt; p.y = Math.max(p.y, Math.max(hohen.hill(p.x, p.z), WASSER_HOEHE) + 5); schub.set(d, p.clone().sub(_ab));
      g.rotation.set(-a.pitch, a.yaw, a.roll); d.letztesErgebnis = { pos: p, yaw: a.yaw, pitch: a.pitch, rollwinkel: a.roll, kurs: (-a.yaw * 180 / Math.PI + 360) % 360, nicken: 0, tempo: a.tempo, boostAktiv: false, steigt: false };
      d.modell.aktualisiere(dt, { tempo: a.tempo, nicken: 0, boost: false, steigt: false, pitch: a.pitch, yaw: a.yaw, rolleRichtung: 0, spucken: false, ...(griffPose ? griffPose(d) : null) });
    }
    for (const d of drachen) { const h = halter(d), s = h && schub.get(h); if (s) { d.gruppe.position.add(s); d.modell.aktualisiere(dt, { tempo: 14, nicken: 0, boost: false, steigt: false, pitch: 0, yaw: d.gruppe.rotation.y, rolleRichtung: 0, spucken: false, ...(griffPose ? griffPose(d) : null) }); } }
  }

  // ------------------------------------------------------------ Wiedereinstieg
  function wiedereinstieg(d, zeit) {
    setzeNest(d, zeit);
    d.gesundheit = GESUNDHEIT_MAX;
    d.lebt = true;
    d.aufprallZeit = -100;
    d.gruppe.visible = true;
  }

  // ------------------------------------------------------------ Nest-Phase (Etappe 5a)
  /** Drache in sein Nest setzen (Rundenbeginn / Wiedereinstieg). KI hebt
   *  nach 0–2 s selbst ab, der Spieler per Tipp/Taste (abheben()). */
  function setzeNest(d, zeit, { abhebenIn } = {}) {
    const hohl = hoehlen && hoehlen.hoehlen ? hoehlen.hoehlen[d.art] : null;
    // eigener Platz im Horst: Spieler zuerst, dann nach id (Claude 10.12.: vorher saßen alle in einem Nest)
    let pos = d.gruppe.position.clone();
    if (hohl) {
      // ausgeblendete Drachen (Spieler bei „nur KI“) belegen keinen Platz (Claude 10.12.: sonst saß Wasser näher am Markt)
      const team = drachen.filter(x => x.art === d.art && (x === d || (x.gruppe.visible && !(x.phase === "todt" && zeit - x.zeitPhase > LIEGEN_PLATZ)))).sort((a, b) => (b.spieler ? 1 : 0) - (a.spieler ? 1 : 0) || a.id - b.id);
      const plaetze = hohl.nester || [hohl.nest];
      pos = plaetze[Math.max(0, team.indexOf(d)) % plaetze.length];
    }
    const yaw = yawNachMitte(pos);
    d.nestYaw = yaw; d.modell.griffRuhe();
    d.flug.setze({ pos: [pos.x, pos.y, pos.z], kurs: (-yaw * 180 / Math.PI + 360) % 360 });
    d.gruppe.position.copy(pos);
    d.gruppe.rotation.set(0, yaw, 0);
    d.phase = "nest";
    d.zeitPhase = zeit;
    d.abhebenZeit = abhebenIn !== undefined ? zeit + abhebenIn
      : (d.steuerung === "ki"
          ? zeit + NEST_ABHEBEN_MIN + Math.random() * (NEST_ABHEBEN_MAX - NEST_ABHEBEN_MIN)
          : Infinity);
    return d;
  }

  /** Abheben aus dem Nest: kräftiger, leicht steigender Start heraus. */
  function abheben(d, zeit) {
    if (d.phase !== "nest") return false;
    const vor = 14;   // m vor dem Nest starten (schon raus aus dem Maul)
    const pos = d.gruppe.position;
    const x = pos.x + Math.sin(d.nestYaw) * vor;
    const z = pos.z + Math.cos(d.nestYaw) * vor;
    d.flug.setze({
      pos: [x, pos.y + 1.5, z],
      kurs: (-d.nestYaw * 180 / Math.PI + 360) % 360,
      tempo: 34, pitch: 0.16,          // kräftiger, leicht steigender Start aus der Höhle
    });
    d.phase = "flug";
    d.zeitPhase = zeit;
    d.abhebenZeit = Infinity;
    d.schutzBis = Math.max(d.schutzBis, zeit + NEST_SCHUTZ);
    return true;
  }

  // ------------------------------------------------------------ Katapult (Etappe 5a)
  /** Drache parkt am Katapult (bewegt sich nicht, ist aber angreifbar).
   *  abhebenIn (s): KI hebt nach dieser Wartezeit selbst ab. */
  function parkiere(d, katapultPos, { abhebenIn } = {}) {
    const yaw = Math.atan2(-katapultPos.x, -katapultPos.z);   // Blick zur Stadt
    d.nestYaw = yaw;
    const x = katapultPos.x + 10, z = katapultPos.z - 6;      // seitlich daneben
    const y = katapultPos.y + 6;
    d.flug.setze({ pos: [x, y, z], kurs: (-yaw * 180 / Math.PI + 360) % 360 });
    d.gruppe.position.set(x, y, z);
    d.gruppe.rotation.set(0, yaw, 0);
    d.phase = "geparkt";
    d.zeitPhase = -100;               // keine Höhlen-Kollision hier
    d.abhebenZeit = abhebenIn !== undefined ? jetzt + abhebenIn : Infinity;
    return d;
  }

  /** Abheben vom Platz (Nest oder Katapult-Parkposition). */
  function abhebenHier(d, zeit = jetzt) {   // ohne Zeit (katapult.js reset) wurde schutzBis zu NaN: nie mehr Heilung (22.12.)
    if (d.phase !== "geparkt") return false;
    const pos = d.gruppe.position;
    d.flug.setze({
      pos: [pos.x + Math.sin(d.nestYaw) * 10, pos.y + 2, pos.z + Math.cos(d.nestYaw) * 10],
      kurs: (-d.nestYaw * 180 / Math.PI + 360) % 360,
    });
    d.phase = "flug";
    d.zeitPhase = zeit;
    d.abhebenZeit = Infinity;
    d.schutzBis = Math.max(d.schutzBis, zeit + 1.5);
    // Claude 11.12.: erst wieder ans Katapult, wenn er die Zone verlassen hat
    // (sonst parkte ihn das geladene Katapult sofort wieder – Abheben ohne Schuss ging nie)
    d.katapultSperre = true;
    return true;
  }

  /** Nest-Status je Drache (Tests/HUD). */
  function nestInfo() {
    return drachen.map(d => ({
      id: d.id, phase: d.phase,
      abhebenIn: d.phase === "nest" && isFinite(d.abhebenZeit)
        ? +Math.max(0, d.abhebenZeit - jetzt).toFixed(2) : null,
      pos: d.gruppe.position.toArray().map(v => +v.toFixed(1)),
    }));
  }
  let jetzt = 0;   // Sim-Zeit des letzten Schritts (für nestInfo)

  // ------------------------------------------------------------ Simulationsschritt
  const _vorwaerts = new THREE.Vector3();

  /** ferngesteuerter Drache: Lage übernehmen, Modell folgen lassen,
   *  Schutz-/Blitz-Meshs wie im Flugphyik-Zweig pflegen. */
  function aktualisiereFern(d, dt, zeit) {
    const fl = d.fernLage;
    const spucken = !!(fl && fl.spucken) && !(griffPose && griffPose(d));
    // Strahl-Quellen in kern.js werten letzteEingabe.spucken aus
    d.letzteEingabe = { nicken: 0, kurve: 0, rolle: 0, boost: false, spucken };
    if (fl && Array.isArray(fl.pos) && fl.pos.length === 3) {
      d.gruppe.position.set(fl.pos[0], fl.pos[1], fl.pos[2]);
      d.gruppe.rotation.set(-fl.pitch, fl.yaw, fl.roll);
      // Flug-interner Zustand folgt mit (Sterbe-Impuls, Abheben, Quellen-Tempo)
      d.flug.setze({ pos: fl.pos, kurs: (-fl.yaw * 180 / Math.PI + 360) % 360,
        tempo: fl.tempo, pitch: fl.pitch });
      d.letztesErgebnis = { pos: d.gruppe.position, yaw: fl.yaw, pitch: fl.pitch,
        rollwinkel: fl.roll, kurs: (-fl.yaw * 180 / Math.PI + 360) % 360,
        nicken: 0, tempo: fl.tempo, boostAktiv: false, steigt: false };
      if (d.netzTot) { if (d.modell.tot) d.modell.tot(dt, d.netzPhase === "t"); if (d.netzPhase === "s") rauchWolke(d, 1); }      // abgeschossen: schlaff statt flügelschlagend
      else d.modell.aktualisiere(dt, { tempo: fl.tempo, nicken: 0, boost: false, steigt: false,
        pitch: fl.pitch, yaw: fl.yaw, rolleRichtung: 0, spucken, schwebt: fl.tempo < 1, sturz: fl.pitch < -0.8 && fl.tempo > 46, ...(griffPose ? griffPose(d) : null) });
    }
    schutzUndBlitz(d, zeit);
  }

  /** Schutzschimmer + Treffer-Blitz aktualisieren (Flug- und Fern-Zweig). */
  function schutzUndBlitz(d, zeit) {
    const schutzUebrig = d.schutzBis - zeit;
    if (schutzUebrig > 0) {
      d.schutzMesh.visible = true;
      d.schutzMesh.position.copy(d.gruppe.position);
      d.schutzMesh.material.uniforms.uDeck.value = (0.3 + 0.1 * Math.sin(zeit * 9) + 0.05 * Math.sin(zeit * 23))
        * Math.min(1, schutzUebrig / 0.6);   // am Ende ausblenden
      d.schutzMesh.scale.setScalar(1 + 0.04 * Math.sin(zeit * 6));
    } else {
      d.schutzMesh.visible = false;
    }
    if (zeit < d.blitzBis) {
      d.blitzMesh.visible = true;
      d.blitzMesh.position.copy(d.gruppe.position);
      const t = (d.blitzBis - zeit) / 0.14;
      d.blitzMesh.material.opacity = 0.5 * t;
      d.blitzMesh.scale.setScalar(1 + (1 - t) * 0.7);
    } else {
      d.blitzMesh.visible = false;
    }
  }

  /** ferngesteuerte Lage setzen (Mehrspieler-Server, Etappe 6b1). */
  function setzeFernLage(d, lage) { d.fernLage = lage; }
  let eingabeFilter = null, griffPose = null;      // griff.js: Eingaben unter Last; Haltung (greift/gepackt) fürs Modell

  function aktualisiere(dt, zeit) {
    jetzt = zeit; if (ausklang.size) ausklang.clear();
    // Claude 23.12.: Erst entscheiden ALLE KIs, dann bewegen sich alle. Vorher dachte und flog einer nach dem anderen – wer später in der
    // Liste steht (Feuer), sah die Gegner schon an ihrer neuen Stelle und zielte jeden Schritt knapp 0,5 m genauer (39 % statt 50 % Siege).
    for (const d of drachen) d.entscheidung = d.eingabeFn && d.lebt && d.phase === "flug" && d.steuerung !== "fern" ? d.eingabeFn(dt, zeit, d) || null : undefined;
    for (const d of drachen) {
      // ---- Katapult-Parkposition (Etappe 5a): stillstehen, kein Schaden
      // durch Flugphysik; Kampfschaden bleibt möglich (kampf.js)
      if (d.phase === "geparkt" && d.lebt) {
        // Die KI-Entscheidung weiterlaufen lassen (Katapult: zielen/feuern);
        // das Ergebnis wird nicht geflogen (der Drache steht).
        if (d.eingabeFn) {
          const e = d.eingabeFn(dt, zeit, d);
          if (e) d.letzteEingabe = e;
        }
        d.modell.aktualisiere(dt, { tempo: 0, nicken: 0, boost: false,
          steigt: false, pitch: 0, yaw: d.nestYaw, rolleRichtung: 0, spucken: false });
        schutzUndBlitz(d, zeit);      // Treffer am Katapult blitzen auch; der Schild blieb sonst in der Luft hängen (24.12.)
        if (zeit >= d.abhebenZeit) abhebenHier(d, zeit);
        continue;
      }
      // ---- Nest-Phase: unverwundbar, keine Bewegung; KI hebt selbst ab
      if (d.phase === "nest" && d.lebt) {
        d.modell.aktualisiere(dt, { tempo: 0, nicken: 0, boost: false,
          steigt: false, pitch: 0, yaw: d.nestYaw, rolleRichtung: 0, spucken: false });
        schutzUndBlitz(d, zeit);
        if (zeit >= d.abhebenZeit) abheben(d, zeit);
        continue;
      }
      // ---- Wiedereinstieg: 5 s nach dem Aufprall (Absturz + Aufprall + 5 s),
      //      in der eigenen Höhle
      if (!d.lebt && d.aufprallZeit > 0 &&
          zeit - d.aufprallZeit >= WIEDEREINSTIEG_WARTEN) {
        wiedereinstieg(d, zeit);
        continue;
      }
      // ---- Phasen außerhalb des Fliegens
      if (d.phase === "sturz") {
        if (stuerze(d, dt)) {
          d.phase = "todt";
          d.zeitPhase = zeit;
          d.aufprallZeit = zeit;   // Wiedereinstieg: 5 s AB DEM Aufprall
        }
        d.blitzMesh.visible = false;
        continue;
      }
      if (d.phase === "todt") {
        d.blitzMesh.visible = false; if (d.modell.tot) d.modell.tot(dt, true); rutsche(d, dt);
        if (zeit - d.zeitPhase > LIEGEN) {
          d.phase = "wartet";
          d.zeitPhase = zeit;
          d.gruppe.visible = false;
        }
        continue;
      }
      if (d.phase === "wartet") {
        d.blitzMesh.visible = false;
        continue;   // der Wiedereinstieg zählt oben über die Aufprallzeit
      }

      // ---- Flugphase, ferngesteuert (Etappe 6b1): keine Flugphysik –
      //      Lage kommt aus der letzten Client-Meldung (d.fernLage).
      //      Der Einzelspieler-Weg (unten) bleibt unverändert.
      if (d.steuerung === "fern") {
        aktualisiereFern(d, dt, zeit);
        continue;
      }

      // ---- Flugphase: Eingabe bestimmen und Flugphysik rechnen
      let eingabe = d.eingabe;
      if (d.eingabeFn) { eingabe = (d.entscheidung !== undefined ? d.entscheidung : d.eingabeFn(dt, zeit, d)) || eingabe; d.entscheidung = undefined; }
      if (eingabeFilter) eingabe = eingabeFilter(d, eingabe);      // Greifen (griff.js): unter Last nur abwärts, als Beute gar nicht
      d.letzteEingabe = eingabe;
      d.flug.setzeSimZeit(zeit);
      const fz = d.flug.aktualisiere(dt, eingabe);
      d.letztesErgebnis = fz;
      d.rolleGeloest = !!fz.rolleGeloest;

      d.gruppe.position.copy(fz.pos);
      // langsam/schwebend neigt sich der Körper nur halb, der Kopf zielt den Rest (flug.js: pitchKoerper/kopfExtra)
      d.gruppe.rotation.set(-(fz.pitchKoerper ?? fz.pitch), fz.yaw, fz.rollwinkel);

      // Höhlen sind feste Hindernisse: aus dem Zylinder drücken.
      // Ausgenommen die erste Sekunde nach dem Wiedereinstieg – sonst
      // würde der frisch wiederaufgestiegene Drache sofort aus dem Maul
      // gedrückt (er soll selbst hinausfliegen).
      if (hoehlen && zeit - d.zeitPhase > 1.2) {
        const h = hoehlen.kollidiert(fz.pos);
        if (h) {
          const dx = fz.pos.x - h.kollisionsMitte.x, dz = fz.pos.z - h.kollisionsMitte.z;
          const len = Math.hypot(dx, dz) || 0.001;
          const ziel = h.kollisionsRadius + 3.5;
          if (len < ziel) {
            fz.pos.x = h.kollisionsMitte.x + (dx / len) * ziel;
            fz.pos.z = h.kollisionsMitte.z + (dz / len) * ziel;
            d.gruppe.position.copy(fz.pos);
          }
        }
        // die einzelnen Felsmassen des Portals (Pfeiler, Sturz, Füllmassen)
        if (hoehlen.ausdruecken && hoehlen.ausdruecken(fz.pos)) d.gruppe.position.copy(fz.pos);
      }

      d.modell.aktualisiere(dt, {
        tempo: fz.tempo, nicken: eingabe.nicken || 0,
        boost: fz.boostAktiv, steigt: fz.steigt, pitch: fz.pitch,
        yaw: fz.yaw, rolleRichtung: fz.rolleRichtung, spucken: !!(eingabe && eingabe.spucken),
        schwebt: !!fz.schwebt, surft: !!fz.surft, sturz: !!fz.sturz, kopfExtra: fz.kopfExtra || 0, ...(griffPose ? griffPose(d) : null),
      });

      schutzUndBlitz(d, zeit);
    }
  }

  // ------------------------------------------------------------ Abfragen
  /** Kugeln für die Strahlen-Kollision (nur lebende Drachen). */
  function kugeln(außerId) {
    const out = [];
    for (const d of drachen) {
      if (!d.lebt || d.id === außerId) continue;
      out.push({ pos: d.gruppe.position, radius: KUGEL[d.art], id: d.id, art: d.art });
    }
    return out;
  }

  function uebersicht(zeitAktuell) {
    return drachen.map(d => ({
      id: d.id, art: d.art, team: d.team, steuerung: d.steuerung,
      pos: d.gruppe.position.toArray().map(v => +v.toFixed(1)),
      gesundheit: Math.round(d.gesundheit), lebt: d.lebt,
      schutz: Math.max(0, +(d.schutzBis - zeitAktuell).toFixed(1)),
      phase: d.phase,
      // Sekunden bis zum Wiedereinstieg (nur solange tot; zählt ab dem
      // Aufprall – vorher läuft die 5-s-Frist noch nicht)
      wiedereinstiegIn: d.lebt ? null
        : +(d.aufprallZeit > 0
            ? Math.max(0, WIEDEREINSTIEG_WARTEN - (zeitAktuell - d.aufprallZeit))
            : WIEDEREINSTIEG_WARTEN).toFixed(1),
    }));
  }

  return {
    drachen, hinzu, finde, entferne, aktualisiere, kugeln, uebersicht,
    sterbe, wiedereinstieg, auslauf, spielerDrache, setzeNest, abheben, nestInfo,
    parkiere, abhebenHier, setzeFernLage,
    setzeGriff: (filter, pose) => { eingabeFilter = filter; griffPose = pose; },
    spielerId: () => { const s = spielerDrache(); return s ? s.id : null; },
    konstanten: { GESUNDHEIT_MAX, WIEDEREINSTIEG_WARTEN, SCHUTZ_DAUER },
    // Test-/Debug-Hilfen
    schutzZeit: (d) => d.schutzBis,
  };
}