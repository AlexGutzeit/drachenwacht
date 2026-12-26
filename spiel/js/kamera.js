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
  const basisFov = 60; let vFov = 60; const NAH_AUSSEN = kamera.near, NAH_EGO = 0.22;
  let nah = 0, nahZiel = 0, duell = 0, duellZiel = 0;  // 0..1: beim Greifen kommt die Kamera heran und schwenkt zur Seite, damit man Krallen und Kampf sieht (24.12.)
  const _quer = new THREE.Vector3();
  let spuckHub = 0;          // 0..1: beim Spucken steigt die Kamera etwas (Claude 12.12.)
  // ---- Ego-Ansicht (Claude 25.12.2026, Alex: „Ich würde das Spiel auch gerne aus der Ego-Perspektive des Drachens spielen können“): Blick aus den Augen. Die Verfolgerkamera rechnet immer
  // mit (ihre Lage liegt in vPos/vQuat), dazwischen wird weich überblendet – Greifen, Absturz, Nest und Katapult zeigt das Spiel weiter von außen.
  let egoSoll = false, ego = 0, vDa = false; const vPos = new THREE.Vector3(), vQuat = new THREE.Quaternion(), aVersatz = new THREE.Vector3(), _e = new THREE.Vector3(), _g = new THREE.Quaternion(), _k = new THREE.Quaternion(), _w = new THREE.Quaternion();
  let kopfGier = 0, kopfNick = 0; const SEITE = new THREE.Vector3(1, 0, 0), VORN = new THREE.Vector3(0, 0, 1), HOCH_ACHSE = new THREE.Vector3(0, 1, 0), WENDE = new THREE.Quaternion().setFromAxisAngle(HOCH_ACHSE, Math.PI); let augeDa = false;
  /** auge = { pos, richtung } (Welt): Augenpunkt und Blick des Kopfes */
  function egoSicht(dt, z, gruppe, auge) {
    const innen = egoSoll && !!auge && !z.fest && nahZiel < 0.05 && (z.nestYaw === null || z.nestYaw === undefined);
    ego = Math.min(1, Math.max(0, ego + (innen ? dt / 0.55 : -dt / 0.40))); if (!auge && !augeDa) ego = 0; if (ego <= 0) { augeDa = false; return; }
    // Das Auge sitzt fest am Kopf (hinge es nach, sähe man in scharfen Kurven in den eigenen Schädel); beruhigt wird nur die Blickrichtung – der Kopf nickt mit jedem Flügelschlag
    _g.copy(gruppe.quaternion); _k.copy(_g).invert(); if (auge) { _e.copy(auge.pos).sub(gruppe.position).applyQuaternion(_k); aVersatz.copy(_e); _e.copy(auge.richtung).applyQuaternion(_k);
      const gi = Math.atan2(_e.x, _e.z), ni = Math.asin(THREE.MathUtils.clamp(_e.y / Math.max(0.01, _e.length()), -1, 1)); kopfGier += (gi - kopfGier) * (augeDa ? 1 - Math.exp(-dt * 4) : 1); kopfNick += (ni - kopfNick) * (augeDa ? 1 - Math.exp(-dt * 1.1) : 1); augeDa = true; }      // ohne Auge (abgeschossen): vom letzten Stand aus nach außen gleiten
    // Kurvenlage nur gut zur Hälfte mitnehmen (angenehmer), Fassrolle und Looping ganz
    _w.copy(_g).multiply(_k.setFromAxisAngle(VORN, -(z.schräglage || 0) * 0.45)); /* Kopf nach links/rechts erst ab 3° mitnehmen (darunter ist es Flügelschlag); nach oben/unten langsam – im Schweben zielt der Drache mit dem Kopf */ _w.multiply(_k.setFromAxisAngle(HOCH_ACHSE, Math.sign(kopfGier) * Math.max(0, Math.abs(kopfGier) - 0.05) * 0.65)).multiply(_k.setFromAxisAngle(SEITE, -kopfNick * 0.8)); _w.multiply(WENDE);
    _e.copy(aVersatz).applyQuaternion(_g).add(gruppe.position); const s = ego * ego * (3 - 2 * ego); kamera.position.lerp(_e, s); kamera.quaternion.slerp(_w, s);
    if (z.erschuetterung > 0) { const q = z.erschuetterung * s; kamera.rotateX((Math.random() - 0.5) * q * 0.035); kamera.rotateZ((Math.random() - 0.5) * q * 0.045); }
    const fov = 74 + THREE.MathUtils.clamp((z.tempo - 25) * 0.55, -3, 16) + THREE.MathUtils.clamp((z.tempo - 56) * 0.25, 0, 9) + Math.min(10, (z.stoss || 0) * 0.13); kamera.fov += (fov - kamera.fov) * s;
  }

  /**
   * @param {number} dt
   * @param {object} zustand Flugzustand aus flug.aktualisiere
   * @param {THREE.Object3D} dracheGruppe
   */
  function aktualisiere(dt, zustand, dracheGruppe, auge = null) {
    if (vDa) { kamera.position.copy(vPos); kamera.quaternion.copy(vQuat); }      // Verfolgerkamera dort weiterführen, wo sie ohne Ego-Ansicht stünde
    const pos = zustand.pos;
    const loop = THREE.MathUtils.clamp(zustand.looping || 0, 0, 1);
    dracheGruppe.getWorldDirection(richtung); // Objekt-+Z ist die Blickrichtung des Modells
    // Falls die Gruppe noch keine Ausrichtung hat: aus yaw/pitch bauen
    // fest (Claude 24.12.): Der eigene Drache stürzt trudelnd ab – die Kamera bleibt ruhig hinter ihm (sie überschlug sich mit und schaute minutenlang in Himmel oder Boden)
    if (zustand.fest || zustand.ruhig /* weggesprengt: er überschlägt sich, die Kamera nicht */ || !Number.isFinite(richtung.x) || richtung.lengthSq() < 0.5) {
      const cp = Math.cos(zustand.pitch);
      richtung.set(Math.sin(zustand.yaw) * cp, Math.sin(zustand.pitch), Math.cos(zustand.yaw) * cp);
    }

    // Kamerapunkt deutlich hinter + über dem Drachen (Drache ~15–20 % der Bildbreite).
    // Im Looping etwas näher und weniger über dem Drachen, damit die Kamera
    // weich MIT dem Kreis swingschlägt statt weiter draußen zu hängen.
    kameraPos.copy(pos).addScaledVector(richtung, -27 + 7 * loop + 10.5 * nah);
    nah += (nahZiel - nah) * Math.min(1, dt * (nahZiel > nah ? 3.2 : 1.8)); if (nah > 0.001) kameraPos.addScaledVector(_quer.set(Math.cos(zustand.yaw), 0, -Math.sin(zustand.yaw)), 11 * nah + 13 * duell); kameraPos.addScaledVector(richtung, -5 * duell);      // Strahlenduell: seitlich versetzt, beide Drachen und der Treffpunkt im Bild
    duell += (duellZiel - duell) * Math.min(1, dt * 2.6);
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

    // Druckwelle: Die Kamera wird größtenteils mitgetragen, sonst flöge ihr der Drache bei über 100 m/s davon
    if (zustand.stossV && init) { kamera.position.addScaledVector(zustand.stossV, dt * 0.8); blick.addScaledVector(zustand.stossV, dt * 0.8); }
    // Überschall-Sturzflug: bei doppeltem Tempo hinge sie sonst 20 m weiter zurück
    if (zustand.tempo > 50 && init && !loop) { const v = (zustand.tempo - 50) * 0.7 * dt; kamera.position.addScaledVector(richtung, v); blick.addScaledVector(richtung, v); }
    if (!init && weich) {
      // Blickpunkt dort beginnen, wohin die Kamera gerade schaut; die Position gleitet unten per lerp nach
      kamera.getWorldDirection(blick); blick.multiplyScalar(30).add(kamera.position);
      init = true;
    }
    if (!init) { kamera.position.copy(kameraPos); ziel.copy(pos).addScaledVector(richtung, 26); ziel.y += 4; blick.copy(ziel); init = true; }
    else kamera.position.lerp(kameraPos, 1 - Math.exp(-dt * 4.5));

    // Blickpunkt vor und leicht über dem Drachen -> Drache sitzt unter der Bildmitte (im Nest: auf den Drachen)
    if (imNest) ziel.set(pos.x, pos.y + 2, pos.z);
    else { ziel.copy(pos).addScaledVector(richtung, 26 - 19 * nah); ziel.y += 4 - 5 * nah; if (duell > 0.001) ziel.addScaledVector(richtung, 9 * duell); }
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
    const zielFov = basisFov + THREE.MathUtils.clamp((zustand.tempo - 25) * 0.45, -2, 14) + THREE.MathUtils.clamp((zustand.tempo - 56) * 0.3, 0, 12) + Math.min(12, (zustand.stoss || 0) * 0.16);
    vFov += (zielFov - vFov) * Math.min(1, dt * 3); kamera.fov = vFov;
    vDa = ego > 0 || egoSoll; if (vDa) { vPos.copy(kamera.position); vQuat.copy(kamera.quaternion); }
    egoSicht(dt, zustand, dracheGruppe, auge);
    kamera.near = ego > 0.5 ? NAH_EGO : NAH_AUSSEN; kamera.updateProjectionMatrix();
  }

  // nach Wiedereinstieg/Teleport: sofort hinter den Drachen (weich = false)
  function zuruecksetzen(weichSchwenken = false) { init = false; vDa = false; augeDa = false; weich = weichSchwenken; kamera.up.set(0, 1, 0); }

  return { aktualisiere, zuruecksetzen, setzeNah: (w) => { nahZiel = w; }, setzeDuell: (an) => { duellZiel = an ? 1 : 0; },
    setzeEgo: (an) => { egoSoll = !!an; }, imKopf: () => ego > 0.6, egoWert: () => ego };
}