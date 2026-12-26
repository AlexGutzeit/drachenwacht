// drache.js – Drachenmodell aus glTF („Dragon Flying Cycle“ von RedCoreTimber, CC BY 4.0, siehe modelle/drache/license.txt)
// Wasserdrache = Original (türkis/weiß), Feuerdrache = dasselbe Modell, Textur rot-orange/cremegelb umgefärbt.
// Die Flugschleife (ein Flügelschlag in 2,5 s) läuft per AnimationMixer; Gleiten, Maul, Hals und Schwanz-Ruder
// werden pro Bild über das Skelett dazugemischt.
//
// Schnittstelle (unverändert gegenüber dem prozeduralen Vorgänger):
//   erzeugeDrache({art}) → { gruppe, aktualisiere(dt, z), setzeSichtbar, setzePose, gelenkInfo,
//                            fluegelspitzen, schwanzInfo, maulAnker, maulOffen(), art }
// Konvention: Kopf zeigt +Z, linker Flügel = +X (aus Sicht des Drachen), oben = +Y.

import * as THREE from "three";
import { GLTFLoader } from "../vendor/addons/loaders/GLTFLoader.js";
import { clone as klonSkelett } from "../vendor/addons/utils/SkeletonUtils.js";
import { erzeugeGriffHaltung, HALT } from "./drachengriff.js";      // Zugreifen, Umklammern, Flügel anlegen (24.12.)
import { bekleideHaut, baueMaulschein } from "./drachenhaut.js";   // Schuppen, Durchlicht, nass/rußig (Claude 23.12., nur Zeichnung)

const MASSSTAB = 6;               // Modell ~2,15 m lang → ~13 m
const CLIP_HZ = 1 / 2.5;          // ein Flügelschlag pro Clip-Durchlauf
const GLEIT_ZEIT = 0.54;          // Anteil der Schleife: Flügel ausgebreitet, waagrecht
const POSE_ZEIT = { abschlag: 0.5, aufschlag: 0.1, gleiten: GLEIT_ZEIT };
const KOPF_VORZEICHEN = -1;       // Kopfgelenk: lokale Z-Achse zeigt zur Seite (+X) → negativ = Schnauze hoch
const HALS_HEBEN = 0.9;           // rad, auf die Halsglieder verteilt (Kopf schaut nach vorn statt nach unten)

// ---------------------------------------------------------------- Vorlage einmal laden
const vorlage = await new GLTFLoader().loadAsync(new URL("../modelle/drache/scene.gltf", import.meta.url).href);
const clipFlug = vorlage.animations[0];
const animiert = new Set(clipFlug.tracks.map(t => t.name.split(".")[0]));
const texturen = {};
const IM_BROWSER = typeof window !== "undefined" && !(typeof process !== "undefined" && process.versions && process.versions.node);

// Claude 23.12.2026: Aufs Spiel wirken nur Flügelpunkte (Kollision) und Kopf (Strahl). Diese Knochenketten rechnet jeder Schritt; Beine, Zehen, Arme, Finger und Schwanz
// sind reines Bild und werden je Bild einmal nachgezogen (zier(), nur im Browser). Zusammen mit den weggelassenen doppelten Matrixläufen halbiert das den ganzen Rechenschritt.
const SPIEL_KNOCHEN = (() => { const s = new Set(); vorlage.scene.traverse(o => { if (/^(wing[235]_[LR]|head1|(lower|upper)_jew1)(_\d+)?$/.test(o.name)) for (let k = o; k; k = k.parent) s.add(k.name); }); return s; })();
const [clipSpiel, clipZier] = nurZeichnung(() => { const f = (spiel) => new THREE.AnimationClip(clipFlug.name, clipFlug.duration, clipFlug.tracks.filter(t => SPIEL_KNOCHEN.has(t.name.split(".")[0]) === spiel)); return [f(true), f(false)]; });

function texturFuer(art, original) {
  if (art !== "feuer") return original;
  if (texturen.feuer) return texturen.feuer;
  // Umfärben: Türkis → Rot-Orange, Weiß/Grau → warmes Cremegelb, Dunkles bleibt dunkel (leicht warm)
  const bild = original.image;
  const c = document.createElement("canvas");
  c.width = bild.width; c.height = bild.height;
  const g = c.getContext("2d");
  g.drawImage(bild, 0, 0);
  const daten = g.getImageData(0, 0, c.width, c.height);
  const p = daten.data;
  const farbe = new THREE.Color();
  const hsl = { h: 0, s: 0, l: 0 };
  for (let i = 0; i < p.length; i += 4) {
    farbe.setRGB(p[i] / 255, p[i + 1] / 255, p[i + 2] / 255);
    farbe.getHSL(hsl);
    if (hsl.s > 0.18) {
      // Schuppen/Flügelknochen: türkis (h≈0,48) → rot-orange (h≈0,03), etwas satter
      farbe.setHSL(0.03 + (hsl.h - 0.48) * 0.25, Math.min(1, hsl.s * 1.15), hsl.l * 0.92);
    } else {
      // Bauch/Flughaut: neutral → warmes Creme
      farbe.setHSL(0.11, 0.45 * Math.min(1, hsl.l * 1.2), hsl.l * 0.97);
    }
    p[i] = farbe.r * 255; p[i + 1] = farbe.g * 255; p[i + 2] = farbe.b * 255;
  }
  g.putImageData(daten, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = original.flipY; t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = original.wrapS; t.wrapT = original.wrapT; t.anisotropy = 4;
  texturen.feuer = t;
  return t;
}

/** Zeichen-Objekte anlegen, ohne Zufallszahlen des Spiels zu verbrauchen (three zieht je Objekt eine Kennung). */
function nurZeichnung(fn) { const alt = Math.random; let z = 4711; Math.random = () => { z = (Math.imul(z, 1664525) + 1013904223) >>> 0; return z / 4294967296; }; try { return fn(); } finally { Math.random = alt; } }

// ---------------------------------------------------------------- Drache erzeugen
const AUGE_VOR = -0.10, AUGE_HOCH = 0.42, HORN_VOR = -0.40, HORN_HOCH = 0.46;      // Augenpunkt: Anteil der Strecke Kopfgelenk–Schnauzenspitze nach vorn bzw. nach oben
export function erzeugeDrache({ art = "wasser" } = {}) {
  const feuer = art === "feuer";
  const gruppe = new THREE.Group();          // Fluglage (setzt drachen.js)
  const inhalt = new THREE.Group();          // Auf und Ab im Flügeltakt
  gruppe.add(inhalt);
  const ring = nurZeichnung(() => { const g = new THREE.Group(); gruppe.add(g); g.add(inhalt); return g; });      // Ringen im Griff: versetzt und dreht nur das Bild, nach dem Zeichnen wieder auf null

  const modell = klonSkelett(vorlage.scene);
  modell.scale.setScalar(MASSSTAB);
  modell.position.y = -0.4 * MASSSTAB;       // Hüfte in den Ursprung
  inhalt.add(modell);

  const knochen = {};
  const materialien = [], haut = { nass: 0, russ: 0, regler: [] };
  modell.traverse(o => {
    if (o.isBone) knochen[o.name.replace(/_\d+$/, "")] = o;
    if (o.isMesh) {
      o.frustumCulled = false;
      o.castShadow = true;
      const m = o.material.clone();
      m.map = texturFuer(art, m.map);
      m.metalness = 0.05;
      m.roughness = 0.62;
      m.side = THREE.DoubleSide;
      if (feuer) { m.emissive = new THREE.Color(0xff5a1a); m.emissiveIntensity = 0.12; }
      haut.regler.push(bekleideHaut(m, art));
      o.material = m;
      materialien.push(m);
    }
  });
  const K = n => knochen[n];
  const ruhe = new Map();
  for (const b of Object.values(knochen)) ruhe.set(b, b.quaternion.clone());

  // ---- Animation: Flugschleife + Standbild zum Gleiten
  const mixer = new THREE.AnimationMixer(modell);
  const aktFlug = mixer.clipAction(clipSpiel);
  const aktGleit = mixer.clipAction(clipSpiel.clone());
  aktFlug.play();
  aktGleit.play(); aktGleit.timeScale = 0; aktGleit.time = GLEIT_ZEIT * clipFlug.duration;
  aktGleit.setEffectiveWeight(0);
  // Drachen nicht im Gleichtakt: Startphase je Drache verschieden
  aktFlug.time = Math.random() * clipFlug.duration;

  // ---- Maul-Anker am Kopf (Spitze der Schnauze, +Z zeigt aus dem Maul)
  modell.updateMatrixWorld(true);
  const kopf = K("head1"), maulSchein = nurZeichnung(() => baueMaulschein(art));
  const maulAnker = new THREE.Object3D();
  kopf.add(maulAnker);
  {
    // Anker an der Schnauzenspitze; +Z zeigt in Schnauzenrichtung (vom Kopfgelenk zur Spitze),
    // damit der Strahl immer dorthin geht, wohin der Kopf schaut.
    const spitzeWelt = modell.localToWorld(new THREE.Vector3(0, 0.55, 0.99));
    const spitzeLokal = kopf.worldToLocal(spitzeWelt.clone());
    maulAnker.position.copy(spitzeLokal);
    const schnauze = spitzeLokal.clone().normalize();
    maulAnker.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), schnauze);
    if (maulSchein) { maulAnker.add(maulSchein); maulAnker.updateMatrixWorld(true); const g = maulAnker.getWorldScale(new THREE.Vector3()).x || 1; maulSchein.userData.g = 1 / g; maulSchein.position.set(0, 0, -0.35 / g); }
  }
  // Augenpunkt für die Ego-Ansicht (kamera.js): zwischen den Augen, knapp über dem Schädel. Reine Rechengröße, kein Objekt
  const augeLokal = new THREE.Vector3(), augeHorn = new THREE.Vector3(), _ap = new THREE.Vector3(), _ar = new THREE.Vector3(), augeAntwort = { pos: _ap, richtung: _ar };
  { const hoch = new THREE.Vector3(0, 1, 0).applyQuaternion(modell.getWorldQuaternion(new THREE.Quaternion())), s = maulAnker.position, l = s.length(); const q = kopf.getWorldQuaternion(new THREE.Quaternion()).invert(); hoch.applyQuaternion(q); hoch.addScaledVector(s, -hoch.dot(s) / (l * l)).normalize(); augeLokal.copy(s).multiplyScalar(AUGE_VOR).addScaledVector(hoch, l * AUGE_HOCH); augeHorn.copy(s).multiplyScalar(HORN_VOR).addScaledVector(hoch, l * HORN_HOCH); }
  /** mitHoernern: das Auge etwas weiter hinten, dann ragen links und rechts die Hörner ins Bild (Einstellung, Alex 25.12.) */
  function auge(mitHoernern = false) { kopf.updateWorldMatrix(true, false); maulAnker.updateWorldMatrix(false, false); _ap.copy(mitHoernern ? augeHorn : augeLokal).applyMatrix4(kopf.matrixWorld); maulAnker.getWorldDirection(_ar); return augeAntwort; }
  const schwanzWurzel = K("tail1"), schwanzSpitze = K("tail8");
  const spitzeL = K("wing5_L"), spitzeR = K("wing5_R");
  const hals = ["neck2", "neck4", "neck6", "neck8"].map(K);
  const schwanz = ["tail2", "tail3", "tail4", "tail5", "tail6", "tail7", "tail8"].map(K);
  const kiefer = K("upper_jew1");      // Claude 24.12.: Im Modell sind die Kiefer vertauscht benannt – „upper_jew1“ ist der UNTERkiefer (nachgerechnet; vorher klappte beim Spucken die Nase hoch)

  const NACH_SPIEL = [...hals, kiefer, kopf].filter(Boolean), NACH_ZIER = [...schwanz, ...Object.values(knochen).filter(b => /^(leg\d|(index|middle|ring)_toe\d)/.test(b.name))];

  // ---- Zustand
  let greifWert = 0, beuteWert = 0, haltWert = 0, traegt = null;
  let zeit = 0, flügelHz = 1, gleitAnteil = 0, maulWert = 0, poseFix = null;
  let prevYaw = 0, prevPitch = 0, gierRateGef = 0, nickRateGef = 0, letzterGier = 0, letzterNick = 0;
  const seg = schwanz.map(() => ({ seit: 0, seitV: 0, hoch: 0, hochV: 0 }));
  const _q = new THREE.Quaternion();
  const ACHSE_Y = new THREE.Vector3(0, 1, 0), ACHSE_Z = new THREE.Vector3(0, 0, 1);
  const _dir = new THREE.Vector3(), _gq = new THREE.Quaternion();

  // Zusatzdrehung um eine LOKALE Achse eines Knochens (auf die Animation obendrauf).
  // Nicht animierte Knochen erst auf die Ruhelage zurück, sonst summiert sich die Drehung Bild für Bild.
  const zurückgesetzt = new Set();
  // Knochen, die nach dem Mischer noch gedreht werden: reine Mischer-Haltung merken und vor dem nächsten Mischen zurückschreiben. three schreibt unveränderte Werte nicht
  // neu – nach etwa 15 s Gleiten blieb das Mischergebnis gleich, die Zusatzdrehung summierte sich, und Kopf und Hals drehten durch (behoben 23.12.).
  const rein = new Map(); const merke = (liste) => { for (const b of liste) { let q = rein.get(b); if (!q) rein.set(b, q = new THREE.Quaternion()); q.copy(b.quaternion); } }, zurueck = (liste) => { for (const b of liste) { const q = rein.get(b); if (q) b.quaternion.copy(q); } };
  function dreheLokal(b, achse, winkel) {
    if (!animiert.has(b.name) && !zurückgesetzt.has(b)) { b.quaternion.copy(ruhe.get(b)); zurückgesetzt.add(b); }
    if (winkel) b.quaternion.multiply(_q.setFromAxisAngle(achse, winkel));
  }

  function setzePose(name) {
    poseFix = name || null;
    if (poseFix) {
      aktFlug.time = POSE_ZEIT[poseFix] * clipFlug.duration;
      gleitAnteil = poseFix === "gleiten" ? 1 : 0;
      aktualisiere(0, { tempo: 25, pitch: 0 });
    }
  }

  /** @param z { tempo, nicken, boost, steigt, pitch, yaw, rolleRichtung, spucken } */
  function aktualisiere(dt, z) {
    nachBild(); zeit += dt; zTot = 0;
    zurückgesetzt.clear();
    const pitch = z.pitch || 0;
    // Schweben: nie gleiten, kräftig schlagen (Schubhebel-Steuerung)
    const gleite = poseFix ? poseFix === "gleiten" : (z.surft || (!z.schwebt && !z.boost && !z.steigt && pitch < -0.045));      // auf der Druckwelle: Flügel aus und tragen lassen
    gleitAnteil += ((gleite ? 1 : 0) - gleitAnteil) * Math.min(1, dt * (poseFix ? 8 : z.surft ? 6 : 2.2));

    // Schlagfrequenz eines großen Tiers: Reiseflug ~0,85–1,2 Hz, Boost/Steigen ~1,6 Hz
    const zielHz = z.schwebt ? 1.9 : z.boost || z.steigt ? 1.6 : 0.85 + 0.35 * THREE.MathUtils.clamp(((z.tempo || 25) - 15) / 30, 0, 1);
    flügelHz += (zielHz - flügelHz) * Math.min(1, dt * 2);
    aktFlug.timeScale = poseFix ? 0 : flügelHz / CLIP_HZ * (1 - gleitAnteil * 0.85);
    aktFlug.setEffectiveWeight(1 - gleitAnteil);
    aktGleit.setEffectiveWeight(gleitAnteil);
    zurueck(NACH_SPIEL); mixer.update(dt); merke(NACH_SPIEL);

    // Körper hebt sich beim Abschlag leicht
    const phase = (aktFlug.time / clipFlug.duration) * Math.PI * 2;
    inhalt.position.y = (1 - gleitAnteil) * 0.18 * Math.sin(phase - 2.2);
    inhalt.rotation.z = gleitAnteil > 0.05 ? Math.sin(zeit * 11) * 0.006 * gleitAnteil : 0;

    // ---- Maul und Hals: beim Spucken Maul auf, Kopf leicht nach vorn-unten; Hals folgt dem Nicken
    maulWert += ((z.spucken ? 1 : 0) - maulWert) * Math.min(1, dt * 9);
    dreheLokal(kiefer, ACHSE_Z, -maulWert * 0.6);   // negativ = Unterkiefer klappt nach unten auf
    // Die Schwebe-Animation lässt den Kopf ~60° nach unten blicken → Hals anheben, damit der Kopf
    // im Flug nach vorn schaut (beim Spucken minimal tiefer, beim Nicken etwas mit).
    for (let i = 0; i < hals.length; i++) {
      const heben = HALS_HEBEN / hals.length;
      dreheLokal(hals[i], ACHSE_Z, heben + Math.sin(zeit * 2.4 - i * 0.7) * 0.012 + (z.nicken || 0) * 0.05 - maulWert * 0.03);
      dreheLokal(hals[i], ACHSE_Y, Math.sin(zeit * 1.9 - i * 0.9) * 0.015);
    }

    // Kopf stabil halten (wie ein Vogel im Flug): Schnauzenneigung gegenüber dem Körper auf den Sollwert
    // regeln, damit der Strahl nicht mit dem Flügelschlag auf und ab wedelt.
    maulAnker.getWorldDirection(_dir);      // (rechnet die Kette bis zur Szene selbst neu)
    _dir.applyQuaternion(_gq.copy(gruppe.getWorldQuaternion(_gq)).invert());
    const neigung = Math.asin(THREE.MathUtils.clamp(_dir.y, -1, 1));
    // kopfExtra: beim langsamen Fliegen zielt der Kopf über die Körperneigung hinaus (flug.js)
    const soll = (maulWert > 0.5 ? -0.2 : -0.08) + (z.nicken || 0) * 0.08 + (z.kopfExtra || 0);
    dreheLokal(kopf, ACHSE_Z, KOPF_VORZEICHEN * (soll - neigung) * 0.9);

    // ---- Schwanz als Ruder: folgt Richtungsänderungen, federt zurück, pendelt langsam (tempounabhängig)
    if (dt > 0) {
      const yaw = Number.isFinite(z.yaw) ? z.yaw : prevYaw;
      const dYaw = Math.atan2(Math.sin(yaw - prevYaw), Math.cos(yaw - prevYaw));
      prevYaw = yaw;
      const gierRate = dYaw / dt, nickRate = (pitch - prevPitch) / dt;
      prevPitch = pitch;
      gierRateGef += (gierRate - gierRateGef) * Math.min(1, dt * 2.2);
      nickRateGef += (nickRate - nickRateGef) * Math.min(1, dt * 2.2);
      const gierKick = (gierRateGef - letzterGier) / dt, nickKick = (nickRateGef - letzterNick) / dt;
      letzterGier = gierRateGef; letzterNick = nickRateGef;
      const zielSeit = THREE.MathUtils.clamp(-gierKick * 0.11, -0.3, 0.3) - (z.rolleRichtung || 0) * 0.09;
      const zielHoch = THREE.MathUtils.clamp(nickKick * 0.035, -0.14, 0.14);
      for (let i = 0; i < seg.length; i++) {
        const s = seg[i];
        const steif = 70 - i * 8, dämpf = 2 * Math.sqrt(steif) * 0.3;
        s.seitV += (steif * (zielSeit - s.seit) - dämpf * s.seitV) * dt;
        s.hochV += (steif * (zielHoch - s.hoch) - dämpf * s.hochV) * dt;
        s.seit = THREE.MathUtils.clamp(s.seit + s.seitV * dt, -0.32, 0.32);
        s.hoch = THREE.MathUtils.clamp(s.hoch + s.hochV * dt, -0.25, 0.25);
      }
    }
    zSturz = !!z.sturz; zRuhig = z.boost ? 0.7 : 1; zGreift = !!z.greift; zBeute = !!z.gepackt; zOffen += dt;
    if (feuer) for (const m of materialien) m.emissiveIntensity = 0.05 + 0.03 * Math.sin(zeit * 5);
    if (poseFix) zier();
    if (maulSchein) { maulSchein.visible = maulWert > 0.03; maulSchein.material.opacity = maulWert * (feuer ? 0.85 : 0.45) * (0.85 + 0.15 * Math.sin(zeit * 31)); maulSchein.scale.setScalar((feuer ? 2.6 : 1.9) * (0.7 + 0.3 * maulWert) * (maulSchein.userData.g || 1)); }
  }

  /** Einmal je Bild (nur im Browser, nur für sichtbare Drachen): Schwanz, Beine, Arme – gleiche Flugphase wie der Rechenschritt – und die Greifhaltung. */
  let zTot = 0, totWert = 0, zSturz = false, sturzWert = 0, zRuhig = 1, zGreift = false, zBeute = false, zOffen = 0, mZier = null, zFlug = null, zGleit = null;
  function zier() {
    if (!IM_BROWSER) return; const dt2 = Math.min(zOffen, 0.1); zOffen = 0;
    if (!mZier) nurZeichnung(() => { mZier = new THREE.AnimationMixer(modell); zFlug = mZier.clipAction(clipZier); zGleit = mZier.clipAction(clipZier.clone()); zFlug.play(); zGleit.play(); zFlug.timeScale = zGleit.timeScale = 0; zGleit.time = aktGleit.time; });
    zFlug.time = aktFlug.time; zFlug.setEffectiveWeight(1 - gleitAnteil); zGleit.setEffectiveWeight(gleitAnteil); zurueck(NACH_ZIER); mZier.update(0); merke(NACH_ZIER);
    for (let i = 0; i < schwanz.length; i++) {
      const pendel = Math.sin(zeit * (Math.PI * 2 / 2.6) - i * 0.45) * 0.022 * zRuhig;
      const pendelH = Math.sin(zeit * (Math.PI * 2 / 3.1) - i * 0.5 + 1.2) * 0.012 * zRuhig;
      dreheLokal(schwanz[i], ACHSE_Y, seg[i].seit + pendel);
      dreheLokal(schwanz[i], ACHSE_Z, seg[i].hoch + pendelH);
    }

    if (ringRest > 0 && !paar) { ringRest = Math.max(0, ringRest - dt2 * 5); vorGriff(); ring.position.copy(ringP).multiplyScalar(ringRest); ring.quaternion.copy(EINS).slerp(ringQ, ringRest); gruppe.updateMatrixWorld(true); }
    // Abgeschossen: im Fallen reißt der Fahrtwind die Flügel hin und her, am Boden liegt er ausgestreckt da
    totWert += ((zTot ? 1 : 0) - totWert) * Math.min(1, dt2 * 5); if (totWert > 0.01 && !paar) { vorGriff(); if (zTot === 2) haltung().schlaff(zeit); else { haltung().falte(0.75 + 0.35 * Math.sin(zeit * 8.3), 0.6 + 0.4 * Math.sin(zeit * 6.9 + 2)); haltung().windeDich(zeit, 0.7); } haltung().blende(totWert); }
    // Sturzflug: die Flügel liegen am Körper und zittern im Fahrtwind; beim Abfangen gehen sie auf
    sturzWert += ((zSturz ? 1 : 0) - sturzWert) * Math.min(1, dt2 * (zSturz ? 6 : 4)); if (sturzWert > 0.01 && !zGreift && !zBeute && !paar) { vorGriff(); const z1 = 0.10 + 0.025 * Math.sin(zeit * 37), z2 = 0.10 + 0.025 * Math.sin(zeit * 41 + 1); haltung().falte(z1, z2); haltung().pfeil(zeit); haltung().blende(sturzWert * sturzWert * (3 - 2 * sturzWert)); }
    // Schaf oder Bewohner in den Händen (stadtleben.js setzt es an HALT)
    haltWert += ((traegt ? 1 : 0) - haltWert) * Math.min(1, dt2 * 9); greifWert += ((zGreift ? 1 : 0) - greifWert) * Math.min(1, dt2 * 7); beuteWert += ((zBeute ? 1 : 0) - beuteWert) * Math.min(1, dt2 * (zBeute ? 8 : 3));
    if (haltWert > 0.01 || greifWert > 0.01 || beuteWert > 0.01) { vorGriff(); if (haltWert > 0.01 && !zGreift && !zBeute) { const [r, h] = MASS[traegt || zuletzt] || MASS.schaf; haltung().packe(r, h); haltung().blende(haltWert); if (traegt) zuletzt = traegt; }
      // losgelassen im freien Fall: die Flügel klappen wild auf und zu, bis er sich fängt
      if (beuteWert > 0.01 && !paar) { haltung().falte(0.55 + 0.5 * Math.sin(zeit * 11), 0.55 + 0.5 * Math.sin(zeit * 9.3 + 1)); haltung().windeDich(zeit, 1); haltung().blende(beuteWert * 0.8); } }
  }

  // ---- Zugreifen (drachengriff.js, nur Bild). Alles, was hier verbogen wird, kommt nach dem Zeichnen zurück (nachBild) – die Rechnung sieht immer die reine Flughaltung.
  const MASS = { schaf: [0.40, 0.38], mensch: [0.21, 0.17] }; let zuletzt = "schaf", _haltung = null, griffKnochen = null, griffAlt = null, verbogen = false, paar = false;      // paar: steckt gerade in einer Umklammerung (setzt main.js vor dem Zeichnen)
  const haltung = () => _haltung ||= nurZeichnung(() => erzeugeGriffHaltung({ K, raum: inhalt, maulAnker }));
  function vorGriff() {
    if (verbogen) return; verbogen = true;
    griffKnochen ||= Object.entries(knochen).filter(([n]) => /^(wing\d|neck\d|head1|(lower|upper)_jew1|arm\d|(thumb|index|middle|ring)_finger\d|leg\d|(index|middle|ring)_toe\d)/.test(n)).map(([, b]) => b); griffAlt ||= griffKnochen.map(() => new THREE.Quaternion());
    griffKnochen.forEach((b, i) => griffAlt[i].copy(b.quaternion)); gruppe.updateMatrixWorld(true);
  }
  function nachBild() { if (!verbogen) return; verbogen = false; griffKnochen.forEach((b, i) => b.quaternion.copy(griffAlt[i])); ring.position.set(0, 0, 0); ring.quaternion.identity(); ring.updateMatrixWorld(true); }
  /** Dieser Drache hält opfer umklammert: beide ringen, das Opfer liegt unter dem Bauch, seine Flügel sind angelegt. wehr 0..1 = wie weit es sich schon losgerissen hat */
  const VERSATZ = new THREE.Matrix4().makeTranslation(0, -1.95, 0.9), DREHPUNKT = new THREE.Vector3(0, -1, 0.7), _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _e1 = new THREE.Euler(), _gs = new THREE.Vector3(), _gp = new THREE.Vector3(), _gr = new THREE.Quaternion();
  function umklammert(opfer, wehr = 0, nah = true) {
    if (!IM_BROWSER || greifWert < 0.01) return; const t = zeit, w = greifWert, W = 0.75 + 0.5 * wehr;
    vorGriff(); ring.quaternion.setFromEuler(_e1.set((0.13 * Math.sin(t * 4.1) + 0.06 * Math.sin(t * 9.7)) * w * W, (0.20 * Math.sin(t * 2.7 + 1) + 0.05 * Math.sin(t * 8.3)) * w * W, (0.62 * Math.sin(t * 1.9 + 0.4) + 0.20 * Math.sin(t * 5.3)) * w * W));
    ring.position.copy(DREHPUNKT).sub(_gp.copy(DREHPUNKT).applyQuaternion(ring.quaternion)); gruppe.updateMatrixWorld(true);
    opfer.alsBeute(_m1.multiplyMatrices(ring.matrixWorld, VERSATZ), wehr);
    haltung().stossflug(0.35 * Math.sin(t * 6.1) + 0.3 * Math.sin(t * 3.7)); haltung().umklammere(opfer.raum, nah ? opfer.nacken : null); ringMerk(); haltung().blende(w);
  }
  function alsBeute(ziel, wehr) {
    vorGriff(); const w = Math.max(0.02, beuteWert); _m2.copy(gruppe.matrixWorld).invert().multiply(ziel).decompose(_gp, _gr, _gs); ring.position.copy(_gp).multiplyScalar(w); ring.quaternion.identity().slerp(_gr, w); gruppe.updateMatrixWorld(true);
    // die Flügel stemmen sich gegen die Umklammerung, kommen aber nicht auf
    const ruck = (f, p) => Math.max(0, Math.sin(zeit * f + p)) ** 3 * (0.10 + 0.35 * wehr); haltung().falte(ruck(7.1, 0), ruck(6.3, 2)); haltung().windeDich(zeit, 1); dreheLokal(kiefer, ACHSE_Z, -0.35 - 0.2 * Math.sin(zeit * 8)); haltung().blende(w); gruppe.updateMatrixWorld(true); ringMerk();
  }
  // Beim Loslassen blendet der Versatz des gemeinsamen Ringens weich aus, statt um 2 m zu springen
  const ringP = new THREE.Vector3(), ringQ = new THREE.Quaternion(), EINS = new THREE.Quaternion(); let ringRest = 0; const ringMerk = () => { ringP.copy(ring.position); ringQ.copy(ring.quaternion); ringRest = 1; };
  /** Neu im Nest oder in der Runde: keine Reste von Griff und Trudeln */
  /** Abgeschossen (Sturz, am Boden): Griffhaltung und Maulglut klingen aus. aktualisiere() läuft dann nicht mehr – beides blieb sonst eingefroren stehen (24.12.) */
  function tot(dt, liegt = false) {
    if (!IM_BROWSER) return; zTot = liegt ? 2 : 1;
    zeit += dt; zOffen += dt; zGreift = zBeute = zSturz = false; maulWert *= Math.exp(-dt * 6);
    if (maulSchein) { maulSchein.visible = maulWert > 0.03; maulSchein.material.opacity = maulWert * (feuer ? 0.85 : 0.45); }
  }
  function griffRuhe() { nachBild(); greifWert = beuteWert = haltWert = ringRest = sturzWert = totWert = zTot = 0; traegt = null; zGreift = zBeute = zSturz = false; }

  function setzeSichtbar(s) { gruppe.visible = s; }

  /** Platz zwischen den Händen (Welt) */
  function krallen(out) { inhalt.updateWorldMatrix(true, false); return out.copy(HALT).applyMatrix4(inhalt.matrixWorld); }

  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
  function ellbogen(seite) {
    K("arm1_" + seite).getWorldPosition(_a); K("arm3_" + seite).getWorldPosition(_b); K("arm5_" + seite).getWorldPosition(_c);
    const v1 = _b.clone().sub(_a).normalize(), v2 = _c.clone().sub(_b).normalize();
    return Math.acos(THREE.MathUtils.clamp(v1.dot(v2), -1, 1)) * 57.2958;
  }
  function gelenkInfo() {
    gruppe.updateMatrixWorld(true);
    return [{ seite: "links", ellbogenBeugung: +ellbogen("L").toFixed(1) }, { seite: "rechts", ellbogenBeugung: +ellbogen("R").toFixed(1) },
      { phase: +((aktFlug.time / clipFlug.duration) * Math.PI * 2).toFixed(2), gleitAnteil: +gleitAnteil.toFixed(2), poseFix, hz: +flügelHz.toFixed(2),
        maulSpalt: +K("upper_jew2").getWorldPosition(_a).distanceTo(K("lower_jew2").getWorldPosition(_b)).toFixed(2) }];
  }

  // Kollision: Flügelpunkte (Mitte und Spitze je Seite) in der AKTUELLEN Schlagstellung, als Weltversatz zur
  // Gruppenposition (der Flug addiert seine neue Position – so stimmt es auch einen Schritt später)
  const FLUEGEL_KNOCHEN = ["wing2_L", "wing3_L", "wing5_L", "wing2_R", "wing3_R", "wing5_R"].map(K).filter(Boolean);
  const _fpListe = FLUEGEL_KNOCHEN.map(() => new THREE.Vector3());
  const FLUEGEL_KETTE = []; for (const b of FLUEGEL_KNOCHEN) { const kette = []; for (let k = b; k && k !== gruppe; k = k.parent) kette.unshift(k); for (const k of kette) if (!FLUEGEL_KETTE.includes(k)) FLUEGEL_KETTE.push(k); }
  function fluegelPunkte() {
    // Claude 24.12.: jeden Knochen der Ketten einmal rechnen (getWorldPosition rechnete für jeden der sechs Punkte die ganze Kette samt Rumpf neu – gleiches Ergebnis, ein Viertel der Arbeit)
    gruppe.updateWorldMatrix(true, false); for (const k of FLUEGEL_KETTE) k.updateWorldMatrix(false, false);
    FLUEGEL_KNOCHEN.forEach((b, i) => _fpListe[i].setFromMatrixPosition(b.matrixWorld).sub(gruppe.position));
    return _fpListe;
  }

  function fluegelspitzen() {
    gruppe.updateMatrixWorld(true);
    const f = b => b.getWorldPosition(new THREE.Vector3()).toArray().map(v => +v.toFixed(2));
    return { links: f(spitzeL), rechts: f(spitzeR) };
  }

  const _sr = new THREE.Vector3(), _st = new THREE.Vector3(), _sd = new THREE.Vector3();
  function schwanzInfo() {
    gruppe.updateMatrixWorld(true);
    schwanzWurzel.getWorldPosition(_sr); schwanzSpitze.getWorldPosition(_st);
    inhalt.worldToLocal(_sr); inhalt.worldToLocal(_st);
    _sd.subVectors(_st, _sr);
    const g = 57.29578;
    return {
      seitGrad: +(Math.atan2(_sd.x, -_sd.z) * g).toFixed(1),
      // Ruhelage zeigt ~39° nach hinten-unten → Neigung relativ zur Ruhe
      hochGrad: +(Math.atan2(_sd.y, Math.hypot(_sd.x, _sd.z)) * g + 39).toFixed(1),
    };
  }

  return { gruppe, aktualisiere, auge, augeLokal, augeAnteil: [AUGE_VOR, AUGE_HOCH], maulSchein, setzeSichtbar, setzePose, gelenkInfo,
    fluegelspitzen, fluegelPunkte, schwanzInfo, krallen, setzeTraegt: (wer) => { traegt = wer || null; },
    /** für den Ton: Phase 0..1 (0,24 oben, 0,72 unten), Schläge je Sekunde (wirklich, im Gleiten gebremst), Takt, Ausschlag 0..1 */
    schlag: () => ({ phase: aktFlug.time / clipFlug.duration, jeS: poseFix ? 0 : aktFlug.timeScale / clipFlug.duration, hz: flügelHz, kraft: 1 - gleitAnteil }), zier, nachBild, griffRuhe, tot, setzePaar: (an) => { paar = an; }, umklammert, alsBeute, raum: inhalt, nacken: [K("neck4"), K("neck5")], maulAnker, maulOffen: () => maulWert, art, haut };
}
