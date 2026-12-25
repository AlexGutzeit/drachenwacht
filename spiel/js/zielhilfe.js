// zielhilfe.js – Zielmarke für den eigenen Strahl
// (Etappe 3a, in den Einstellungen abschaltbar, Standard an).
//
// Wasser: leuchtender Ring an der Stelle, wo der ballistische Bogen
// auffläuft – mit DERSELBEN Rechnung wie die Partikel (gleiche
// Geschwindigkeits-/Gravitationskonstanten, gleiche Kollisionsprüfung).
// Feuer: Ring am Ende des Kegels bzw. am ersten Hindernis entlang der
// Blickrichtung. Blass beim Fliegen, kräftig beim Spucken. Trifft der
// Strahl einen Drachen, sitzt der Ring auf ihm.

import * as THREE from "three";
import { strahlTempo, STRAHL_SCHWERKRAFT, STRAHL_LEBEN_MAX } from "./strahl-werte.js";
// Claude 10.12.: beide Strahlen gleich (strahl-werte.js) – Ring für Wasser UND Feuer entlang derselben Bahn,
// nur die Schwerkraft gespiegelt (Wasser sinkt, Feuer steigt).

// Claude 12.12. abends (Alex: „Man sieht den Zielring äußerst selten und zielt eher nach Gefühl“). Ursachen des alten
// Rings: (1) er lag FLACH – endete der Strahl in der Luft (im normalen Flug fast immer), sah man ihn von hinten nur
// als Strich; (2) 3 m groß, auf 50 m ein paar Bildpunkte; (3) blass (Deckkraft 0,16, additiv – auf hellem Himmel und
// Gras unsichtbar); (4) er wurde vom eigenen Drachen, von Gras und Dächern verdeckt – der Zielpunkt liegt aus der
// Verfolgersicht genau hinter Kopf und Flügeln.
// Jetzt eine Zielmarke wie ein Visier: steht immer zur Kamera, ist auf dem Bildschirm immer gleich groß, wird nie
// verdeckt und hat einen dunklen Rand (hebt sich von jedem Hintergrund ab).
//   voller Ring + Punkt  = der Strahl trifft dort etwas (Haus, Boden, Wasser)
//   goldener Ring        = dort ist ein Drache
//   dünner, kleiner Ring = Ende der Reichweite, der Strahl trifft dort nichts
export function erzeugeZielhilfe({ szene, kamera, pruefeKollision, holeDrachen }) {
  const mat = (farbe, deck) => new THREE.MeshBasicMaterial({ color: farbe, transparent: true, opacity: deck,
    depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const matRand = mat(0x04101a, 0.5), matHell = mat(0xd8fbff, 0.8), matPunkt = mat(0xd8fbff, 0.8);
  const ring = new THREE.Group();                                   // (Name „ring“ bleibt: main.js hängt ihn ein)
  const rand = new THREE.Mesh(new THREE.RingGeometry(0.80, 1.20, 48), matRand);
  const hell = new THREE.Mesh(new THREE.RingGeometry(0.88, 1.12, 48), matHell);
  const randD = new THREE.Mesh(new THREE.RingGeometry(0.86, 1.14, 48), matRand);      // dünnere Fassung (Reichweiten-Ende)
  const hellD = new THREE.Mesh(new THREE.RingGeometry(0.93, 1.07, 48), matHell);
  const punktRand = new THREE.Mesh(new THREE.CircleGeometry(0.21, 20), matRand);
  const punktM = new THREE.Mesh(new THREE.CircleGeometry(0.13, 20), matPunkt);
  [rand, randD, punktRand].forEach(m => { m.renderOrder = 998; });
  [hell, hellD, punktM].forEach(m => { m.renderOrder = 999; });
  ring.add(rand, hell, randD, hellD, punktRand, punktM);
  ring.visible = false;
  szene.add(ring);

  const _v = new THREE.Vector3(), _p = new THREE.Vector3();
  let punkt = null;              // aktueller Zielpunkt [x,y,z] | null
  let getroffen = false;         // trifft die Bahn etwas (true) oder endet sie in der Luft (false)?

  // Strahlbahn mit der Strahlen-Physik vorausberechnen (bis zum ersten Hindernis bzw. zum Ende der Reichweite)
  function strahlZielpunkt(art, maulPos, richtung, tempo, drachengeschw) {
    _v.copy(richtung).multiplyScalar(strahlTempo(tempo));
    if (drachengeschw) _v.add(drachengeschw);
    const g = STRAHL_SCHWERKRAFT[art] || 0;
    const dt = 0.03;
    getroffen = false;
    for (let t = dt; t <= STRAHL_LEBEN_MAX; t += dt) {
      _p.copy(maulPos).addScaledVector(_v, t);
      _p.y -= 0.5 * g * t * t;
      if (pruefeKollision(_p.x, _p.y, _p.z)) { getroffen = true; return _p.clone(); }
    }
    return _p.clone();
  }

  /** Marke an den Ort setzen: zur Kamera gedreht, auf dem Bildschirm immer gleich groß. */
  function setze(ort, art, zeit, spucken, aufDrache) {
    ring.position.copy(ort);
    ring.quaternion.copy(kamera.quaternion);
    // Größe: Halbmesser ~5,5 % der halben Bildhöhe, mindestens 18 Bildpunkte (Handy)
    const anteil = Math.max(0.055, 18 / Math.max(1, window.innerHeight / 2));
    const dist = Math.max(4, kamera.position.distanceTo(ort));
    const voll = getroffen || aufDrache;
    const puls = spucken ? 1 + 0.06 * Math.sin(zeit * 10) : 1;
    ring.scale.setScalar(dist * Math.tan(THREE.MathUtils.degToRad(kamera.fov) / 2) * anteil * (aufDrache ? 1.25 : voll ? 1 : 0.8) * puls);
    rand.visible = hell.visible = voll;
    randD.visible = hellD.visible = !voll;
    punktRand.visible = punktM.visible = voll && !aufDrache;
    const farbe = aufDrache ? 0xffc040 : art === "feuer" ? 0xffd2a0 : 0xd8fbff;
    matHell.color.setHex(farbe); matPunkt.color.setHex(farbe);
    // Deckkraft: beim Fliegen gut sichtbar, beim Spucken voll; das Reichweiten-Ende zurückhaltender
    const deck = (spucken ? 1 : 0.8) * (voll ? 1 : 0.85);
    matHell.opacity = deck; matPunkt.opacity = deck; matRand.opacity = deck * 0.55;
    ring.visible = true;
  }

  /**
   * @param {number} zeit Simulationszeit
   * @param {object} z { sichtbar: bool, spucken: bool, art, maulPos: Vector3,
   *                     maulRichtung: Vector3, tempo, drachengeschw: Vector3 }
   */
  function aktualisiere(zeit, z) {
    if (!z.sichtbar) { ring.visible = false; punkt = null; return; }
    const ziel = strahlZielpunkt(z.art, z.maulPos, z.maulRichtung, z.tempo, z.drachengeschw);
    if (!ziel) { ring.visible = false; punkt = null; return; }

    // Trifft der Strahl einen Drachen? -> Marke auf den Drachen (gold)
    const drachen = holeDrachen ? holeDrachen() : [];
    for (const d of drachen) {
      if (d.pos.distanceTo(ziel) < (d.radius || 3.6) + 1.0) {
        punkt = d.pos.toArray();
        setze(d.pos, z.art, zeit, z.spucken, true);
        return;
      }
    }
    punkt = ziel.toArray();
    setze(ziel, z.art, zeit, z.spucken, false);
  }

  function holeZielpunkt() { return punkt ? punkt.slice() : null; }

  function verstecke() { ring.visible = false; punkt = null; }

  // Claude 12.12.: nach dem Neuaufbau der Welt (Mehrspieler) wieder einhängen – der Ring lag sonst in der
  // geleerten Szene und die Zielhilfe blieb im Mehrspieler unsichtbar
  return { ring, aktualisiere, holeZielpunkt, verstecke, haengeEin: (s) => { s.add(ring); } };
}