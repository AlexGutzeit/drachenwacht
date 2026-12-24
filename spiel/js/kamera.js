// kamera.js – Verfolgerkamera hinter/über dem Drachen.
// Weiche Nachführung, Sichtfeld weitet sich mit dem Tempo,
// taucht nie in Boden/Wasser, wackelt bei Kollisionen.

import * as THREE from "three";

const UP = new THREE.Vector3(0, 1, 0);

export function erzeugeKamera({ kamera, hohen }) {
  const kameraPos = new THREE.Vector3();
  const richtung = new THREE.Vector3();
  const ziel = new THREE.Vector3();
  const blick = new THREE.Vector3();
  const upZiel = new THREE.Vector3();
  let init = false;
  let weich = true;          // Spielstart: von der Startansicht aus weich hinter den Drachen schwenken (kein Sprung)
  const basisFov = 60;
  let nah = 0, nahZiel = 0;  // 0..1: beim Greifen kommt die Kamera heran und schwenkt zur Seite, damit man Krallen und Kampf sieht (24.12.)
  const _quer = new THREE.Vector3();
  let spuckHub = 0;          // 0..1: beim Spucken steigt die Kamera etwas (Claude 12.12.)

  /**
   * @param {number} dt
   * @param {object} zustand Flugzustand aus flug.aktualisiere
   * @param {THREE.Object3D} dracheGruppe
   */
  function aktualisiere(dt, zustand, dracheGruppe) {
    const pos = zustand.pos;
    const loop = THREE.MathUtils.clamp(zustand.looping || 0, 0, 1);
    dracheGruppe.getWorldDirection(richtung); // Objekt-+Z ist die Blickrichtung des Modells
    // Falls die Gruppe noch keine Ausrichtung hat: aus yaw/pitch bauen
    // fest (Claude 24.12.): Der eigene Drache stürzt trudelnd ab – die Kamera bleibt ruhig hinter ihm (sie überschlug sich mit und schaute minutenlang in Himmel oder Boden)
    if (zustand.fest || !Number.isFinite(richtung.x) || richtung.lengthSq() < 0.5) {
      const cp = Math.cos(zustand.pitch);
      richtung.set(Math.sin(zustand.yaw) * cp, Math.sin(zustand.pitch), Math.cos(zustand.yaw) * cp);
    }

    // Kamerapunkt deutlich hinter + über dem Drachen (Drache ~15–20 % der Bildbreite).
    // Im Looping etwas näher und weniger über dem Drachen, damit die Kamera
    // weich MIT dem Kreis swingschlägt statt weiter draußen zu hängen.
    kameraPos.copy(pos).addScaledVector(richtung, -27 + 7 * loop + 10.5 * nah);
    nah += (nahZiel - nah) * Math.min(1, dt * (nahZiel > nah ? 3.2 : 1.8)); if (nah > 0.001) kameraPos.addScaledVector(_quer.set(Math.cos(zustand.yaw), 0, -Math.sin(zustand.yaw)), 11 * nah);
    // Beim Spucken etwas höher: aus der Sicht genau von hinten lag der Strahl in Blickrichtung hinter Kopf und
    // Flügeln und war kaum zu sehen – von weiter oben sieht man ihn in seiner Länge bis zum Auftreffen
    spuckHub += ((zustand.spuckt ? 1 : 0) - spuckHub) * Math.min(1, dt * 3);
    kameraPos.y += (7.5 - 3.5 * nah + Math.max(0, zustand.pitch) * 3 + 4.5 * spuckHub) * (1 - loop) + 2.5 * loop;
    // Im Nest: hinter dem Drachen wäre Fels → von vorn-seitlich außerhalb der Höhle auf den Drachen schauen.
    // Beim Abheben gleitet die Kamera per lerp weich zurück hinter ihn.
    const imNest = zustand.nestYaw !== null && zustand.nestYaw !== undefined;
    if (imNest) {
      const s = Math.sin(zustand.nestYaw), c = Math.cos(zustand.nestYaw);
      kameraPos.set(pos.x + s * 19, pos.y + 5.5, pos.z + c * 19);   // gerade vor dem Höhlenmaul
    }

    // Bodenschutz
    const boden = Math.max(hohen.hill(kameraPos.x, kameraPos.z), 0) + (zustand.fest ? 24 : 2.2);      // beim Absturz über Mauern und Dächern bleiben
    if (kameraPos.y < boden) kameraPos.y = boden;

    if (!init && weich) {
      // Blickpunkt dort beginnen, wohin die Kamera gerade schaut; die Position gleitet unten per lerp nach
      kamera.getWorldDirection(blick); blick.multiplyScalar(30).add(kamera.position);
      init = true;
    }
    if (!init) { kamera.position.copy(kameraPos); ziel.copy(pos).addScaledVector(richtung, 26); ziel.y += 4; blick.copy(ziel); init = true; }
    else kamera.position.lerp(kameraPos, 1 - Math.exp(-dt * 4.5));

    // Blickpunkt vor und leicht über dem Drachen -> Drache sitzt unter der Bildmitte (im Nest: auf den Drachen)
    if (imNest) ziel.set(pos.x, pos.y + 2, pos.z);
    else { ziel.copy(pos).addScaledVector(richtung, 26 - 19 * nah); ziel.y += 4 - 5 * nah; }
    blick.lerp(ziel, 1 - Math.exp(-dt * 6));
    // Up-Vektor: im Looping dreht er MIT dem Drachen mit (der Drache ist im
    // Scheitel Kopfunter – sonst kippt/flackert die Kamera), danach weicht er
    // weich auf den Welt-Horizont zurück. Kein harter Schnitt.
    if (loop > 0.001) {
      const sp = Math.sin(zustand.pitch), cp = Math.cos(zustand.pitch);
      upZiel.set(-sp * Math.sin(zustand.yaw), cp, -sp * Math.cos(zustand.yaw)).normalize();
    } else {
      upZiel.copy(UP);
    }
    kamera.up.lerp(upZiel, 1 - Math.exp(-dt * (loop > 0.001 ? 14 : 2.2))).normalize();
    kamera.lookAt(blick);

    // Normale Kurvenlage leicht mitnehmen – NIE die Fassrolle, sonst kippt
    // der Horizont bei der Rolle mit und schnappt am Ende zurück.
    const bankNeigung = THREE.MathUtils.clamp(zustand.schräglage || 0, -0.14, 0.14);
    kamera.rotateZ(bankNeigung);

    // Erschütterung bei Kollision
    if (zustand.erschuetterung > 0) {
      const e = zustand.erschuetterung;
      kamera.position.x += (Math.random() - 0.5) * e * 0.9;
      kamera.position.y += (Math.random() - 0.5) * e * 0.9;
      kamera.rotation.z += (Math.random() - 0.5) * e * 0.05;
    }

    // FOV weitet sich mit dem Tempo
    const zielFov = basisFov + THREE.MathUtils.clamp((zustand.tempo - 25) * 0.45, -2, 14);
    kamera.fov += (zielFov - kamera.fov) * Math.min(1, dt * 3);
    kamera.updateProjectionMatrix();
  }

  // nach Wiedereinstieg/Teleport: sofort hinter den Drachen (weich = false)
  function zuruecksetzen(weichSchwenken = false) { init = false; weich = weichSchwenken; kamera.up.set(0, 1, 0); }

  return { aktualisiere, zuruecksetzen, setzeNah: (w) => { nahZiel = w; } };
}