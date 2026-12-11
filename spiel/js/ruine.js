// ruine.js – abgebranntes Haus: aus der Hausgeometrie werden unregelmäßig abgebrochene, verkohlte Mauerreste
// (Dach und obere Wandteile fehlen), dazu Ascheboden, Schutt, umgestürzte verkohlte Balken und Glutnester.
// baueRuine(geometrie, material, { breite, tiefe, hoehe, zufall }) → { gruppe, setzeGlut(0..1) }
// Die Hausgeometrie ist nicht indiziert (haeuser.js), daher lassen sich Dreiecke einzeln weglassen.

import * as THREE from "three";

const ASCHE = new THREE.MeshStandardMaterial({ color: 0x2b2724, roughness: 1 });
const SCHUTT = new THREE.MeshStandardMaterial({ color: 0x4a4440, roughness: 1, flatShading: true });
const KOHLE = new THREE.MeshStandardMaterial({ color: 0x1c1816, roughness: 0.9, emissive: 0x000000 });
const GLUT_GEO = new THREE.IcosahedronGeometry(0.35, 0);

// deterministisches Rauschen (je Ruine eigener Versatz)
function rauschen(x, z, k) {
  const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

export function baueRuine(geometrie, material, { breite, tiefe, hoehe, zufall = Math.random }) {
  const gruppe = new THREE.Group();
  if (geometrie.index) geometrie = geometrie.toNonIndexed();      // z. B. Kirche (prozedural, indiziert)
  geometrie = verfeinere(geometrie, 1.4);                         // große Wanddreiecke würden sonst zu Riesenscherben
  const k = zufall() * 100;
  const wandHoehe = Math.min(hoehe * 0.62, 6.5);

  // Abbruchhöhe: grob je 1,5-m-Feld (zackige Kanten), weich überlagert; an den Ecken etwas höher (Ecken halten länger)
  const abbruch = (x, z) => {
    const fx = Math.floor(x / 1.5), fz = Math.floor(z / 1.5);
    const grob = rauschen(fx, fz, k);
    const ecke = Math.min(1, (Math.abs(x) / (breite / 2)) * (Math.abs(z) / (tiefe / 2)));
    return wandHoehe * (0.18 + 0.55 * grob * grob + 0.35 * ecke * ecke);
  };

  // ---- Mauerreste: Dreiecke über der Abbruchhöhe weglassen, angeschnittene auf die Abbruchkante ziehen
  const pos = geometrie.attributes.position, uv = geometrie.attributes.uv, nor = geometrie.attributes.normal;
  const P = [], U = [], N = [];
  for (let t = 0; t < pos.count; t += 3) {
    let minY = Infinity;
    for (let j = 0; j < 3; j++) minY = Math.min(minY, pos.getY(t + j));
    const cx = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3, cz = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
    const schnitt = abbruch(cx, cz);
    if (minY > schnitt) continue;
    for (let j = 0; j < 3; j++) {
      const i = t + j;
      P.push(pos.getX(i), Math.min(pos.getY(i), schnitt), pos.getZ(i));
      if (uv) U.push(uv.getX(i), uv.getY(i));
      if (nor) N.push(nor.getX(i), nor.getY(i), nor.getZ(i));
    }
  }
  const reste = new THREE.BufferGeometry();
  reste.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  if (U.length) reste.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
  if (N.length) reste.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3)); else reste.computeVertexNormals();
  // verkohlt: dunkel, Ruß nach oben stärker (Vertexfarben; mit Textur wird multipliziert, ohne Textur – prozedurale
  // Häuser mit eigenen Vertexfarben – wird die ursprüngliche Farbe abgedunkelt)
  const alteFarben = geometrie.attributes.color;
  const farben = new Float32Array(P.length);
  let v = 0;
  for (let t = 0; t < pos.count; t += 3) {
    // gleiche Auswahl wie oben (Dreiecke über der Abbruchhöhe fehlen)
    let minY = Infinity;
    for (let j = 0; j < 3; j++) minY = Math.min(minY, pos.getY(t + j));
    const cx = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3, cz = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
    if (minY > abbruch(cx, cz)) continue;
    for (let j = 0; j < 3; j++, v += 3) {
      const y = P[v + 1], r = rauschen(P[v] * 0.7, P[v + 2] * 0.7, k + 3);
      // Vertexfarben rechnen linear: ohne Textur deutlich kleinere Werte für denselben Eindruck
      const hell = material.map ? 0.42 - Math.min(0.3, y / wandHoehe * 0.3) - r * 0.08 : 0.13 - Math.min(0.07, y / wandHoehe * 0.07) - r * 0.03;
      const basis = alteFarben && !material.map ? [alteFarben.getX(t + j), alteFarben.getY(t + j), alteFarben.getZ(t + j)] : [1, 1, 1];
      farben[v] = hell * 1.02 * basis[0]; farben[v + 1] = hell * 0.95 * basis[1]; farben[v + 2] = hell * 0.9 * basis[2];
    }
  }
  reste.setAttribute("color", new THREE.Float32BufferAttribute(farben, 3));
  const restMat = material.clone();
  restMat.vertexColors = true;
  restMat.emissive = new THREE.Color(0xff5a10);
  restMat.emissiveIntensity = 0;
  const resteMesh = new THREE.Mesh(reste, restMat);
  resteMesh.castShadow = resteMesh.receiveShadow = true;
  gruppe.add(resteMesh);

  // ---- Ascheboden (etwas größer als der Grundriss, unregelmäßiger Rand)
  const bodenForm = new THREE.Shape();
  const rx = breite / 2 + 1.6, rz = tiefe / 2 + 1.6, ecken = 14;
  for (let i = 0; i < ecken; i++) {
    const a = (i / ecken) * Math.PI * 2, f = 0.85 + 0.25 * rauschen(i, 1, k);
    const x = Math.cos(a) * rx * f, z = Math.sin(a) * rz * f;
    if (i === 0) bodenForm.moveTo(x, z); else bodenForm.lineTo(x, z);
  }
  const boden = new THREE.Mesh(new THREE.ShapeGeometry(bodenForm).rotateX(Math.PI / 2), ASCHE);
  boden.position.y = 0.08;
  boden.receiveShadow = true;
  gruppe.add(boden);

  // ---- Schutthaufen (unregelmäßige Brocken) und umgestürzte, verkohlte Balken
  const brocken = new THREE.IcosahedronGeometry(1, 0);
  const anzahl = Math.round(8 + breite * tiefe / 6);
  const schuttTeile = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < anzahl; i++) {
    const g = 0.35 + zufall() * 0.9;
    p.set((zufall() - 0.5) * breite * 0.9, g * 0.3, (zufall() - 0.5) * tiefe * 0.9);
    e.set(zufall() * 3, zufall() * 3, zufall() * 3); q.setFromEuler(e);
    s.set(g * (1 + zufall()), g * 0.6, g * (1 + zufall()));
    schuttTeile.push(brocken.clone().applyMatrix4(m.compose(p, q, s)));
  }
  const schutt = new THREE.Mesh(mergeEinfach(schuttTeile), SCHUTT);
  schutt.castShadow = schutt.receiveShadow = true;
  gruppe.add(schutt);

  const balkenTeile = [];
  const balkenZahl = 3 + Math.round(zufall() * 3);
  for (let i = 0; i < balkenZahl; i++) {
    const l = 3 + zufall() * Math.max(breite, tiefe) * 0.6;
    const b = new THREE.BoxGeometry(0.35, 0.35, l);
    p.set((zufall() - 0.5) * breite * 0.7, 0.4 + zufall() * wandHoehe * 0.35, (zufall() - 0.5) * tiefe * 0.7);
    e.set(-0.25 - zufall() * 0.6, zufall() * Math.PI * 2, (zufall() - 0.5) * 0.4); q.setFromEuler(e);
    balkenTeile.push(b.applyMatrix4(m.compose(p, q, s.set(1, 1, 1))));
  }
  const kohleMat = KOHLE.clone();
  const balken = new THREE.Mesh(mergeEinfach(balkenTeile), kohleMat);
  balken.castShadow = true;
  gruppe.add(balken);

  // ---- Glutnester (leuchten, solange die Ruine glimmt)
  const glutMat = new THREE.MeshBasicMaterial({ color: 0xff7a20, transparent: true, opacity: 1, fog: true });
  const glut = new THREE.InstancedMesh(GLUT_GEO, glutMat, 10);
  for (let i = 0; i < 10; i++) {
    p.set((zufall() - 0.5) * breite * 0.85, 0.25, (zufall() - 0.5) * tiefe * 0.85);
    const g = 0.5 + zufall() * 0.9;
    glut.setMatrixAt(i, m.compose(p, q.identity(), s.set(g * 1.4, g * 0.5, g * 1.4)));
  }
  gruppe.add(glut);

  /** Glut 0..1: Glutnester, glimmende Balken und Wandunterkanten (flackern über die Zeit des Aufrufers). */
  function setzeGlut(wert, zeit = 0) {
    const f = Math.max(0, Math.min(1, wert)) * (0.8 + 0.2 * Math.sin(zeit * 7.3) * Math.sin(zeit * 2.9));
    glut.visible = f > 0.02;
    glutMat.opacity = Math.min(1, f * 1.4);
    glutMat.color.setRGB(1, 0.35 + 0.2 * f, 0.08);
    kohleMat.emissive.setRGB(0.16 * f, 0.035 * f, 0.005 * f);
    restMat.emissiveIntensity = 0.035 * f;
  }
  setzeGlut(0);

  return { gruppe, setzeGlut };
}

// Dreiecke an der längsten Kante teilen, bis keine Kante länger als maxKante ist (alle Attribute werden mitgeteilt)
function verfeinere(geo, maxKante) {
  const namen = Object.keys(geo.attributes).filter(n => ["position", "normal", "uv", "color"].includes(n));
  const quellen = namen.map(n => geo.attributes[n]);
  const aus = namen.map(() => []);
  const ecke = (i) => quellen.map(a => { const v = []; for (let c = 0; c < a.itemSize; c++) v.push(a.array[i * a.itemSize + c]); return v; });
  const mitte = (a, b) => a.map((va, k) => va.map((x, c) => (x + b[k][c]) / 2));
  const laenge2 = (a, b) => (a[0][0] - b[0][0]) ** 2 + (a[0][1] - b[0][1]) ** 2 + (a[0][2] - b[0][2]) ** 2;
  const max2 = maxKante * maxKante;
  const teile = (A, B, C, tiefe) => {
    const ab = laenge2(A, B), bc = laenge2(B, C), ca = laenge2(C, A), l = Math.max(ab, bc, ca);
    if (l <= max2 || tiefe > 10) { for (const E of [A, B, C]) E.forEach((v, k) => aus[k].push(...v)); return; }
    if (l === ab) { const M = mitte(A, B); teile(A, M, C, tiefe + 1); teile(M, B, C, tiefe + 1); }
    else if (l === bc) { const M = mitte(B, C); teile(A, B, M, tiefe + 1); teile(A, M, C, tiefe + 1); }
    else { const M = mitte(C, A); teile(A, B, M, tiefe + 1); teile(M, B, C, tiefe + 1); }
  };
  const n = geo.attributes.position.count;
  for (let t = 0; t + 2 < n; t += 3) teile(ecke(t), ecke(t + 1), ecke(t + 2), 0);
  const erg = new THREE.BufferGeometry();
  namen.forEach((name, k) => erg.setAttribute(name, new THREE.Float32BufferAttribute(aus[k], quellen[k].itemSize)));
  return erg;
}

// kleine Zusammenführung ohne Abhängigkeit (alle Teile nicht indiziert gemacht)
function mergeEinfach(geos) {
  const teile = geos.map(g => g.index ? g.toNonIndexed() : g);
  const anzahl = teile.reduce((n, g) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(anzahl * 3), nor = new Float32Array(anzahl * 3);
  let o = 0;
  for (const g of teile) {
    g.computeVertexNormals();
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    o += g.attributes.position.count;
  }
  const erg = new THREE.BufferGeometry();
  erg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  erg.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  return erg;
}
