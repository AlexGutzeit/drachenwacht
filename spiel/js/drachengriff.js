// drachengriff.js – Zupacken sichtbar machen (Claude 24.12.2026, Alex: „Die Hände werden nie benutzt … soll umgriffen werden, so dass dieser nicht mehr mit den Flügeln
// schlagen kann“). Nur Bild: Arme und Beine greifen über Zielpunkte (Schulter–Ellbogen–Hand), Finger und Zehen schließen sich, Flügel falten sich an den Körper.
// Die Regeln stehen in griff.js, die Grundbewegung in drache.js. Maße in Metern im Drachenraum: +Z Kopf, +X links, +Y oben.
import * as THREE from "three";

const MAUL_OBEN = 0.85, MAUL_UNTEN = 0.48;       // rad: so weit gehen die Kiefer um den Hals auf (die Knochen heißen im Modell vertauscht: „upper_jew“ ist der Unterkiefer)
const S = ["L", "R"], VZ = { L: 1, R: -1 };
const _p = new THREE.Vector3(), _q = new THREE.Vector3(), _r = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3(), _n = new THREE.Vector3(), _w = new THREE.Vector3();
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion();

/** Haltepunkt zwischen den Händen im Drachenraum – hier sitzt die Mitte von Schaf oder Bewohner */
export const HALT = new THREE.Vector3(0, -2.05, 2.55);

export function erzeugeGriffHaltung({ K, raum, maulAnker }) {
  const alt = new Map();                                        // Knochen → Drehung vor dem Griff (zum Einblenden)
  const merk = (b) => { if (!alt.has(b)) alt.set(b, b.quaternion.clone()); return b; };
  const welt = (v, aus = _w) => aus.copy(v).applyMatrix4(raum.matrixWorld), ort = (b, aus) => b.getWorldPosition(aus);
  /** Knochen um eine Weltdrehung weiterdrehen */
  function dreheWelt(b, q) { merk(b); b.parent.getWorldQuaternion(_qb); _qc.copy(_qb).invert().multiply(q).multiply(_qb); b.quaternion.premultiply(_qc); b.updateMatrixWorld(true); }
  /** Knochen so drehen, dass sein Kind in Richtung dir (Welt) liegt */
  function richte(b, kind, dir) { ort(b, _p); ort(kind, _q); _d.subVectors(_q, _p).normalize(); dreheWelt(b, _qa.setFromUnitVectors(_d, _e.copy(dir).normalize())); }
  const richteR = (b, kind, x, y, z) => { if (b && kind) richte(b, kind, _n.set(x, y, z).transformDirection(raum.matrixWorld)); };
  /** Zweigliedrig zum Ziel (Welt): a–b–c, das Knie/der Ellbogen zeigt zum Pol (Weltrichtung) */
  function greifeZu(a, b, c, ziel, pol) {
    ort(a, _p); ort(b, _q); ort(c, _r); const l1 = _p.distanceTo(_q), l2 = _q.distanceTo(_r); const zu = new THREE.Vector3().subVectors(ziel, _p), D = Math.min(zu.length(), (l1 + l2) * 0.995); zu.normalize();
    const cosA = THREE.MathUtils.clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1), quer = pol.clone().addScaledVector(zu, -pol.dot(zu)).normalize();
    richte(a, b, zu.clone().multiplyScalar(cosA).addScaledVector(quer, Math.sqrt(1 - cosA * cosA)));
    ort(b, _q); richte(b, c, new THREE.Vector3().subVectors(ziel, _q));
  }
  /** Hand/Fuß um die eigene Längsachse (b → kind) drehen, bis die Knöchelreihe von → bis in Richtung dir zeigt */
  function wende(b, kind, von, bis, dir) {
    ort(b, _p); ort(kind, _q); const l = new THREE.Vector3().subVectors(_q, _p).normalize(); ort(von, _p); ort(bis, _q); const ist = new THREE.Vector3().subVectors(_q, _p); ist.addScaledVector(l, -ist.dot(l)).normalize(); const soll = dir.clone().addScaledVector(l, -dir.dot(l)).normalize();
    dreheWelt(b, _qa.setFromAxisAngle(l, Math.atan2(new THREE.Vector3().crossVectors(ist, soll).dot(l), ist.dot(soll))));
  }
  /** Glieder um eine Weltachse krümmen */
  function kruemme(namen, achse, winkel) { for (const n of namen) { const b = K(n); if (b) dreheWelt(b, _qa.setFromAxisAngle(achse, winkel)); } }

  // ---- Flügel anlegen: Oberarm nach hinten, Unterarm nach vorn, alle Finger gebündelt nach hinten (wie eine sitzende Fledermaus). auf 0..1 = drückt sich wieder auf
  function falte(aufL = 0, aufR = 0) {
    for (const s of S) { const v = VZ[s], o = s === "L" ? aufL : aufR, F = (b, k, x, y, z) => richteR(K(b + "_" + s), K(k + "_" + s), v * (x + o * 1.1), y + o * 0.35, z);
      F("wing1", "wing2", 0.04, -0.30, -1); F("wing2", "wing3", -0.02, -0.34, 1);
      F("wing3", "wing4", -0.05, 0.02, -1); F("wing4", "wing5", -0.10, 0.10, -1); F("wing5", "wing6", -0.12, 0.12, -1);
      F("wing8", "wing9", -0.02, 0.05, -1); F("wing11", "wing12", -0.05, 0.12, -1); F("wing14", "wing15", -0.03, 0.08, -1); F("wing17", "wing18", -0.08, 0.10, -1);
      F("wing9", "wing10", -0.04, 0.12, -1); F("wing12", "wing13", -0.06, 0.18, -1); F("wing15", "wing16", -0.05, 0.14, -1); F("wing18", "wing19", -0.1, 0.12, -1);
    }
  }
  /** Abgeschossen am Boden: Hals und Kopf liegen lang gestreckt auf, ein Flügel ist abgespreizt, der andere halb gefaltet unter ihm */
  function schlaff(t) {
    const H = ["neck1", "neck2", "neck3", "neck4", "neck5", "neck6", "neck7", "neck8"]; H.forEach((n, i) => { const f = i / 7; richteR(K(n), K(H[i + 1] || "head1"), 0.30 * Math.sin(f * 2.6), 0.10 - 0.52 * f + (i > 5 ? 0.35 : 0), 1); }); richteR(K("head1"), K("upper_jew2"), 0.45, -0.10, 1); falte(0.95, 0.35);
    for (const s of S) { const v = VZ[s]; richteR(K("arm2_" + s), K("arm3_" + s), v * 1.0, -0.25, 0.5); richteR(K("arm3_" + s), K("arm4_" + s), v * 0.7, -0.35, 0.6); richteR(K("leg1_" + s), K("leg2_" + s), v * 0.9, -0.10, -0.5); richteR(K("leg2_" + s), K("leg3_" + s), v * 0.35, -0.20, -1); }
  }
  /** Sturzflug (Claude 25.12.2026): gestreckt wie ein Pfeil – Hals nach vorn, Arme an der Brust, Beine nach hinten am Schwanz */
  function pfeil(t) {
    const H = ["neck1", "neck2", "neck3", "neck4", "neck5", "neck6", "neck7", "neck8"]; H.forEach((n, i) => richteR(K(n), K(H[i + 1] || "head1"), 0.02 * Math.sin(t * 9 + i), 0.16 - 0.035 * i, 1)); richteR(K("head1"), K("upper_jew2"), 0, -0.10, 1);
    for (const s of S) { const v = VZ[s]; richteR(K("arm2_" + s), K("arm3_" + s), v * 0.35, -0.35, -1); richteR(K("arm3_" + s), K("arm4_" + s), -v * 0.10, -0.10, 1); richteR(K("leg1_" + s), K("leg2_" + s), v * 0.25, -0.22, -1); richteR(K("leg2_" + s), K("leg3_" + s), v * 0.05, 0.05 + 0.03 * Math.sin(t * 13 + v), -1); }
  }
  /** Beute: Hals nach vorn gedrückt und zur Seite gewunden, Vorderbeine und Hinterbeine strampeln. t = Zeit, wild 0..1 */
  function windeDich(t, wild = 1) {
    const H = ["neck1", "neck2", "neck3", "neck4", "neck5", "neck6", "neck7", "neck8"]; const seit = 0.55 * Math.sin(t * 3.1) + 0.25 * Math.sin(t * 7.3);
    H.forEach((n, i) => { const k = H[i + 1] || "head1", f = i / 7; richteR(K(n), K(k), seit * f * 0.9 * wild, 0.25 - 0.42 * f + 0.16 * Math.sin(t * 5.7 + i * 0.5) * wild, 1); });
    richteR(K("head1"), K("upper_jew2"), seit * 1.1, 0.30 + 0.25 * Math.sin(t * 6.1), 1);
    for (const s of S) { const v = VZ[s], ph = t * 9 + (s === "L" ? 0 : 2.4); const z = (x, y, zz) => welt(_n.set(x, y, zz), new THREE.Vector3()), pol = (x, y, zz) => new THREE.Vector3(x, y, zz).transformDirection(raum.matrixWorld);
      greifeZu(K("arm2_" + s), K("arm3_" + s), K("arm4_" + s), z(v * 0.95, -1.9 + 0.25 * Math.sin(ph), 2.9 + 0.45 * Math.cos(ph)), pol(v * 0.4, 0.1, -1));
      greifeZu(K("leg1_" + s), K("leg2_" + s), K("leg3_" + s), z(v * 0.75, -2.0 + 0.3 * Math.cos(ph * 0.9), -0.7 + 0.5 * Math.sin(ph * 0.9)), pol(v * 0.3, 0, 1)); }
  }
  /** Biss um den Hals (Alex 24.12.: „Maul auf und um den Hals herum“): Der Kopf kommt von oben und dreht sich dabei auf die Seite, sodass Ober- und Unterkiefer links und rechts am Hals
   *  anliegen. h1, h2 = Halsknochen der Beute, zwischen denen zugebissen wird; seite = Querrichtung der Beute (Welt) */
  const KETTE = ["neck8", "neck7", "neck6", "neck5", "neck4", "neck3", "neck2", "neck1"];
  function beisse(h1, h2, laengs, seite) {
    const kopf = K("head1"), oben = K("upper_jew1"), oben2 = K("upper_jew2"), unten = K("lower_jew1"), unten2 = K("lower_jew2"), H = KETTE.map(K);
    const a = ort(h1, new THREE.Vector3()), b = ort(h2, new THREE.Vector3()), ziel = a.clone().lerp(b, 0.5), hals = b.sub(a).normalize(), quer = seite.clone().addScaledVector(hals, -seite.dot(hals)).normalize(), runter = new THREE.Vector3().crossVectors(hals, quer).normalize(); if (runter.dot(ort(kopf, _p).clone().sub(ziel)) > 0) runter.negate();
    // Maul auf: beide Kiefer um die Querachse des Kopfes
    const auf = new THREE.Vector3().subVectors(ort(oben2, _p), ort(unten2, _q)).normalize(), vorn = new THREE.Vector3().subVectors(ort(maulAnker, _p), ort(kopf, _q)).normalize(), achse = new THREE.Vector3().crossVectors(vorn, auf).normalize();
    dreheWelt(oben, _qa.setFromAxisAngle(achse, MAUL_OBEN)); dreheWelt(unten, _qa.setFromAxisAngle(achse, -MAUL_UNTEN));
    const rachen = (v) => { ort(kopf, v).multiplyScalar(0.30); v.addScaledVector(ort(oben2, _r), 0.35).addScaledVector(ort(unten2, _r), 0.35); return v; }, _m = new THREE.Vector3(), _k = new THREE.Vector3();
    // Hals erst heben (Bogen nach vorn) und die Vierteldrehung auf die letzten Glieder verteilen
    H.forEach((k, i) => dreheWelt(k, _qa.setFromAxisAngle(seite, 0.10))); for (let i = 4; i >= 0; i--) { ort(H[i], _p); ort(i ? H[i - 1] : kopf, _q); _d.subVectors(_q, _p).normalize(); dreheWelt(H[i], _qa.setFromAxisAngle(_d, 0.28)); }
    for (let lauf = 0; lauf < 7; lauf++) {
      richte(kopf, maulAnker, runter); wende(kopf, maulAnker, unten2, oben2, quer);
      for (const k of H) { ort(k, _k); rachen(_m); _d.subVectors(_m, _k).normalize(); _e.subVectors(ziel, _k).normalize(); _qa.setFromUnitVectors(_d, _e); const w = 2 * Math.acos(Math.min(1, Math.abs(_qa.w))); if (w > 0.14) _qa.slerp(_qc.identity(), 1 - 0.14 / w); dreheWelt(k, _qa); }
    }
    richte(kopf, maulAnker, runter); wende(kopf, maulAnker, unten2, oben2, quer);
  }
  /** Angreifer: Arme um Brust und Flügel der Beute, Beine um ihre Hüfte, Krallen im Bauch. opfer = Raum der Beute (ihr Drachenraum), nacken = [Halsknochen, Halsknochen], dazwischen beißt er zu */
  function umklammere(opfer, nacken) {
    const O = (x, y, z) => _n.set(x, y, z).applyMatrix4(opfer.matrixWorld).clone(), R = (x, y, z) => _n.set(x, y, z).transformDirection(opfer.matrixWorld).clone(), laengs = R(0, 0, 1);
    for (const s of S) { const v = VZ[s];
      // Arme: außen um den angelegten Flügel, die Hand unter die Brust
      greifeZu(K("arm2_" + s), K("arm3_" + s), K("arm4_" + s), O(v * 1.50, -0.42, 1.95), R(v, 0.55, -0.35));
      richte(K("arm4_" + s), K("arm5_" + s), R(-v * 0.6, -1, 0.05)); richte(K("arm5_" + s), K("middle_finger1_" + s), R(-v * 1, -0.6, 0.05)); wende(K("arm5_" + s), K("middle_finger1_" + s), K("index_finger1_" + s), K("ring_finger1_" + s), laengs.clone().negate());
      kruemme(["index_finger1_", "middle_finger1_", "ring_finger1_"].map(n => n + s), laengs, -v * 0.45); kruemme(["index_finger2_", "middle_finger2_", "ring_finger2_", "index_finger3_", "middle_finger3_", "ring_finger3_"].map(n => n + s), laengs, -v * 0.55); kruemme(["thumb_finger1_" + s, "thumb_finger2_" + s], laengs, -v * 0.5);
      // Beine: um die Hüfte, Füße von der Seite in den Bauch
      greifeZu(K("leg1_" + s), K("leg2_" + s), K("leg3_" + s), O(v * 1.42, 0.05, -0.75), R(v, 0.45, 0.8));
      richte(K("leg3_" + s), K("leg5_" + s), R(-v * 0.35, -1, 0.35)); richte(K("leg5_" + s), K("leg6_" + s), R(-v * 0.6, -1, 0.3)); richte(K("leg6_" + s), K("middle_toe1_" + s), R(-v * 1, -0.7, 0.2)); wende(K("leg6_" + s), K("middle_toe1_" + s), K("index_toe1_" + s), K("ring_toe1_" + s), laengs.clone().negate());
      kruemme(["index_toe1_", "middle_toe1_", "ring_toe1_"].map(n => n + s), laengs, -v * 0.5); kruemme(["index_toe2_", "middle_toe2_", "ring_toe2_"].map(n => n + s), laengs, -v * 0.7);
    }
    if (nacken) beisse(nacken[0], nacken[1], laengs, R(1, 0, 0));
  }
  /** Flügel des Angreifers im Sturz: angezogen nach hinten oben, bremsen und schlagen unruhig. schlag -1..1 */
  function stossflug(schlag = 0) {
    for (const s of S) { const v = VZ[s], F = (b, k, x, y, z) => richteR(K(b + "_" + s), K(k + "_" + s), v * x, y + schlag * 0.45, z);
      F("wing1", "wing2", 0.80, 0.62, -0.45); F("wing2", "wing3", 0.85, 0.28, 0.40); F("wing3", "wing4", 0.42, 0.30, -1); F("wing4", "wing5", 0.30, 0.28, -1); F("wing5", "wing6", 0.18, 0.25, -1);
      F("wing8", "wing9", 0.22, 0.22, -1); F("wing11", "wing12", 0.06, 0.16, -1); F("wing14", "wing15", 0.14, 0.2, -1); F("wing17", "wing18", -0.05, 0.12, -1); }
  }
  /** Mit beiden Händen etwas Kleines fassen (Schaf, Bewohner): Handflächen von links und rechts, Finger darunter, Daumen darüber. r = halbe Breite, h = halbe Höhe; Mitte = HALT */
  function packe(r, h) {
    const O = (x, y, z) => welt(_n.set(x, y, z), new THREE.Vector3()), R = (x, y, z) => new THREE.Vector3(x, y, z).transformDirection(raum.matrixWorld), laengs = R(0, 0, 1), M = HALT, hoch = 0.14 + (0.38 - h) * 0.8;      // Finger liegen unter dem Bauch an
    for (const s of S) { const v = VZ[s], A = (n) => K(n + "_" + s), z0 = M.z + v * 0.06;
      greifeZu(A("arm2"), A("arm3"), A("arm4"), O(v * (r + 0.30), M.y + 0.42 + hoch, z0 - 0.12), R(v * 0.9, 0.2, -0.7));
      ort(A("arm4"), _p); richte(A("arm4"), A("arm5"), O(v * (r + 0.20), M.y + 0.14 + hoch, z0).sub(_p));
      richte(A("arm5"), A("middle_finger1"), R(-v * 0.10, -1, 0.10)); wende(A("arm5"), A("middle_finger1"), A("index_finger1"), A("ring_finger1"), R(0, 0, -1));
      for (const f of ["index", "middle", "ring"]) { const k = f === "index" ? 0.22 : f === "ring" ? -0.22 : 0; richte(A(f + "_finger1"), A(f + "_finger2"), R(-v * 0.55, -1, k)); richte(A(f + "_finger2"), A(f + "_finger3"), R(-v * 1, -0.55 + h * 0.2, k * 0.6)); dreheWelt(A(f + "_finger3"), _qa.setFromAxisAngle(laengs, -v * 0.75)); }
      richte(A("thumb_finger1"), A("thumb_finger2"), R(-v * 0.7, 0.75, 0.35)); dreheWelt(A("thumb_finger2"), _qa.setFromAxisAngle(laengs, v * 0.7)); }
  }
  function blende(w) { if (w < 0.999) for (const [b, q] of alt) b.quaternion.copy(_qa.copy(q).slerp(b.quaternion, Math.max(0, w))); alt.clear(); }
  return { packe, stossflug, windeDich, umklammere, richteR, greifeZu, kruemme, falte, pfeil, schlaff, blende, dreheWelt, welt, ort, K, raum, maulAnker };
}
