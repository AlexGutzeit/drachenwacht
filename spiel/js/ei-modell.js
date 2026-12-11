// ei-modell.js – Aussehen des Goldenen Dracheneis (Logik: Modus „Goldenes Ei“).
// baueEi() → { gruppe, aktualisiere(dt), setzeLiegend(bool) }
//   Gruppe: Ursprung = Unterkante des Eis (auf den Boden setzen bzw. unter den Drachen hängen); Höhe ~1,8 m.
//   setzeLiegend(true): Lichtsäule (von weitem sichtbar) + langsames Drehen; false: getragen (nur Schimmer).
// Aufbau: Drehkörper mit Schuppenrelief im Shader-freien Normalmaterial (metallisch gold), Glutschein-Sprite,
// funkelnde Sternchen, Lichtsäule als additiver Zylinder.

import * as THREE from "three";

const HOEHE = 1.8;

let SCHEIN = null;
function scheinTextur() {
  if (SCHEIN) return SCHEIN;
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d"), v = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  v.addColorStop(0, "rgba(255,245,200,0.9)"); v.addColorStop(0.3, "rgba(255,210,90,0.45)"); v.addColorStop(1, "rgba(255,170,40,0)");
  g.fillStyle = v; g.fillRect(0, 0, 128, 128);
  SCHEIN = new THREE.CanvasTexture(c); SCHEIN.colorSpace = THREE.SRGBColorSpace;
  return SCHEIN;
}

export function baueEi() {
  const gruppe = new THREE.Group();
  // Eiform als Drehkörper: unten bauchiger, oben spitzer
  const punkte = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24, y = t * HOEHE;
    const r = Math.sin(Math.PI * t) * (0.62 - 0.14 * t) * Math.pow(1 - 0.35 * t, 0.5);
    punkte.push(new THREE.Vector2(Math.max(0.001, r), y));
  }
  const geo = new THREE.LatheGeometry(punkte, 28);
  // Schuppenrelief: Eckpunkte leicht versetzt (Reihen versetzter Schuppen)
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const w = Math.atan2(z, x), reihe = Math.floor(y / 0.16);
    const f = 1 + 0.035 * Math.abs(Math.sin(w * 7 + (reihe % 2) * 0.45 * Math.PI)) * Math.sin(Math.PI * y / HOEHE);
    pos.setXYZ(i, x * f, y, z * f);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffc640, metalness: 0.85, roughness: 0.28,
    emissive: 0xb86a10, emissiveIntensity: 0.35, flatShading: true });
  const ei = new THREE.Mesh(geo, mat);
  ei.castShadow = true;
  gruppe.add(ei);

  const schein = new THREE.Sprite(new THREE.SpriteMaterial({ map: scheinTextur(), transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending }));
  schein.position.y = HOEHE * 0.5; schein.scale.setScalar(4.2);
  gruppe.add(schein);

  // Funkeln: kleine Punkte, die um das Ei kreisen und aufblitzen
  const N = 14, fGeo = new THREE.BufferGeometry(), fPos = new Float32Array(N * 3);
  fGeo.setAttribute("position", new THREE.BufferAttribute(fPos, 3));
  const funken = new THREE.Points(fGeo, new THREE.PointsMaterial({ color: 0xfff2b0, size: 0.4, map: scheinTextur(), transparent: true,
    opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
  gruppe.add(funken);
  const fDaten = Array.from({ length: N }, () => ({ w: Math.random() * 6.28, h: Math.random() * HOEHE * 1.3,
    r: 0.8 + Math.random() * 0.6, v: 0.6 + Math.random() * 0.8 }));

  // Lichtsäule (nur liegend): von weitem sichtbar
  // (Shader: läuft nach oben aus und blendet aus, wenn die Kamera nah ist – sonst überstrahlt sie aus der Nähe alles)
  const saeuleMat = new THREE.ShaderMaterial({
    uniforms: { uDeck: { value: 0.14 } },
    vertexShader: `varying float vH; varying float vAb;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vH = uv.y; vAb = distance(cameraPosition.xz, w.xz);
        gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uDeck; varying float vH; varying float vAb;
      void main() { float a = uDeck * (1.0 - smoothstep(0.2, 1.0, vH)) * smoothstep(12.0, 45.0, vAb);
        gl_FragColor = vec4(vec3(1.0, 0.82, 0.38) * a, a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide });
  const saeule = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.4, 60, 16, 1, true), saeuleMat);
  saeule.position.y = 30;
  gruppe.add(saeule);

  let zeit = 0, liegend = true;
  // getragen etwas größer, damit man es unter dem Drachen gut erkennt
  function setzeLiegend(l) { liegend = !!l; saeule.visible = liegend; gruppe.scale.setScalar(liegend ? 1 : 1.35); }
  function aktualisiere(dt) {
    zeit += dt;
    if (liegend) ei.rotation.y += dt * 0.6;
    const puls = 0.5 + 0.5 * Math.sin(zeit * 2.4);
    mat.emissiveIntensity = 0.28 + 0.2 * puls;
    schein.material.opacity = 0.55 + 0.3 * puls;
    saeuleMat.uniforms.uDeck.value = 0.32 + 0.14 * puls;
    for (let i = 0; i < N; i++) {
      const d = fDaten[i]; d.w += dt * d.v; d.h += dt * 0.4; if (d.h > HOEHE * 1.4) d.h = 0;
      fPos[i * 3] = Math.cos(d.w) * d.r; fPos[i * 3 + 1] = d.h; fPos[i * 3 + 2] = Math.sin(d.w) * d.r;
    }
    fGeo.attributes.position.needsUpdate = true;
    funken.material.opacity = 0.6 + 0.4 * Math.sin(zeit * 9);
  }
  setzeLiegend(true);
  return { gruppe, aktualisiere, setzeLiegend };
}
