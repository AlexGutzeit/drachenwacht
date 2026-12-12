// zielhilfe.js – dezente Zielmarkierung für den eigenen Strahl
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

export function erzeugeZielhilfe({ szene, kamera, pruefeKollision, holeDrachen }) {
  const ringGeo = new THREE.RingGeometry(1.0, 1.5, 28);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xaef4ff, transparent: true, opacity: 0.3,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.renderOrder = 10;
  ring.visible = false;
  szene.add(ring);

  const _v = new THREE.Vector3(), _p = new THREE.Vector3();
  let punkt = null;              // aktueller Zielpunkt [x,y,z] | null

  // Strahlbahn mit der Strahlen-Physik vorausberechnen (bis zum ersten Hindernis bzw. zum Ende der Reichweite)
  function strahlZielpunkt(art, maulPos, richtung, tempo, drachengeschw) {
    _v.copy(richtung).multiplyScalar(strahlTempo(tempo));
    if (drachengeschw) _v.add(drachengeschw);
    const g = STRAHL_SCHWERKRAFT[art] || 0;
    const dt = 0.03;
    for (let t = dt; t <= STRAHL_LEBEN_MAX; t += dt) {
      _p.copy(maulPos).addScaledVector(_v, t);
      _p.y -= 0.5 * g * t * t;
      if (pruefeKollision(_p.x, _p.y, _p.z)) return _p.clone();
    }
    return _p.clone();
  }

  const _geschw = new THREE.Vector3();

  /**
   * @param {number} zeit Simulationszeit
   * @param {object} z { sichtbar: bool, spucken: bool, art, maulPos: Vector3,
   *                     maulRichtung: Vector3, tempo, drachengeschw: Vector3 }
   */
  function aktualisiere(zeit, z) {
    if (!z.sichtbar) { ring.visible = false; punkt = null; return; }
    let ziel = null;
    ziel = strahlZielpunkt(z.art, z.maulPos, z.maulRichtung, z.tempo, z.drachengeschw);
    if (!ziel) { ring.visible = false; punkt = null; return; }

    // Trifft der Strahl einen Drachen? -> Ring auf den Drachen
    const drachen = holeDrachen ? holeDrachen() : [];
    for (const d of drachen) {
      if (d.pos.distanceTo(ziel) < (d.radius || 3.6) + 1.0) {
        ring.position.copy(d.pos);
        ring.lookAt(kamera.position);
        ringMat.color.setHex(0xffcf7a);
        ring.visible = true;
        punkt = d.pos.toArray();
        aktiviereDeckkraft(zeit, z.spucken);
        return;
      }
    }
    ringMat.color.setHex(z.art === "feuer" ? 0xffb060 : 0xaef4ff);
    // Ring flach auf die Oberfläche legen (Boden/Wasser/Dach: waagerecht)
    ring.position.copy(ziel);
    ring.position.y += 0.15;
    ring.quaternion.identity();
    ring.rotateX(-Math.PI / 2);
    ring.visible = true;
    punkt = ziel.toArray();
    aktiviereDeckkraft(zeit, z.spucken);
  }

  function aktiviereDeckkraft(zeit, spucken) {
    const basis = spucken ? 0.55 + 0.2 * Math.sin(zeit * 8) : 0.16 + 0.05 * Math.sin(zeit * 3);
    ringMat.opacity = Math.max(0.05, basis);
  }

  function holeZielpunkt() { return punkt ? punkt.slice() : null; }

  function verstecke() { ring.visible = false; punkt = null; }

  // Claude 12.12.: nach dem Neuaufbau der Welt (Mehrspieler) wieder einhängen – der Ring lag sonst in der
  // geleerten Szene und die Zielhilfe blieb im Mehrspieler unsichtbar
  return { aktualisiere, holeZielpunkt, verstecke, haengeEin: (s) => { s.add(ring); } };
}