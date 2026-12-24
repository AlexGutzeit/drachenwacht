// bewohner.js – Dorfbewohner als bewegte Figuren (Claude 23.12.2026, Alex: „die Bewohner sind echt noch nicht gut“; reine Zeichnung, nur im Browser).
// Modelle und Bewegungen: Quaternius (CC0, modelle/bewohner/LIZENZ-quaternius.txt). bewohner.bin enthält je Figur drei Feinheitsstufen und je
// Bewegungsbild 22 Knochenmatrizen. Die Matrizen liegen als Textur auf der Grafikkarte; der Schattierer beugt die Figuren selbst – 64 Leute
// kosten so nur ein paar Zeichenaufrufe. Wer wohin läuft, entscheidet stadtleben.js.
import * as THREE from "three";

const PFAD = new URL("../modelle/bewohner/", import.meta.url).href;
let laden = null;
function lade() {
  return laden ||= Promise.all([fetch(PFAD + "bewohner.bin").then(a => { if (!a.ok) throw new Error(a.status); return a.arrayBuffer(); }), new THREE.TextureLoader().loadAsync(PFAD + "bewohner.jpg")]).then(([b, tafel]) => {
    const n = new DataView(b).getUint32(0, true), kopf = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), o = 4 + n, B = kopf.bewegung;
    tafel.flipY = false; tafel.colorSpace = THREE.SRGBColorSpace; tafel.anisotropy = 4;
    const tex = (ab) => { const br = B.knochen * 3, d = new Uint16Array(b.slice(o + ab, o + ab + B.laenge * 2)), t = new THREE.DataTexture(d, br, B.bilder, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; };
    return { kopf, b, o, tafel, m: tex(B.m), f: tex(B.f) };
  });
}
const HAAR = [0x2a1a10, 0x4a2d18, 0x6e4a26, 0x8f6a3a, 0x1a1512, 0x8a8078, 0x7a3a1c].map(h => new THREE.Color(h)), STOFF = [0xf2ead8, 0xa9bccd, 0xb7c49a, 0xd9a07a, 0xcdb98a, 0xb79fb8, 0xc98f86, 0x9db0a6].map(h => new THREE.Color(h));
const REIHE = ["bauer", "baeuerin", "knecht", "magd", "bauer", "magd", "wache", "baeuerin", "knecht", "baeuerin"];

/** anzahl Personen; Rückgabe sofort, die Figuren erscheinen, sobald die Datei da ist. */
export function erzeugeBewohner({ gruppe, anzahl, zufall }) {
  const wer = Array.from({ length: anzahl }, (_, i) => ({ art: REIHE[i % REIHE.length], stoff: STOFF[Math.floor(zufall() * STOFF.length)], haar: HAAR[Math.floor(zufall() * HAAR.length)], haut: 0.72 + 0.38 * zufall(), clip: "stehen", alt: "stehen", t: zufall() * 3, tAlt: 0, misch: 1 }));
  let D = null, arten = null, weiten = [24, 75, 260], schatten = true, fehler = false;
  lade().then((d) => { D = d; baue(); }, () => { fehler = true; });
  function baue() {
    arten = {}; for (const [name, F] of Object.entries(D.kopf.figuren)) { const N = wer.filter(w => w.art === name).length; if (!N) continue;
      arten[name] = F.stufen.map((S, st) => {
        const g = new THREE.BufferGeometry(), a = (T, ab, n) => new T(D.b.slice(D.o + ab, D.o + ab + n * T.BYTES_PER_ELEMENT)), p = a(Int16Array, S.pos, S.v * 4), nn = a(Int8Array, S.nor, S.v * 4), uv = a(Uint16Array, S.uv, S.v * 2), si = a(Uint8Array, S.si, S.v * 4), sw = a(Uint8Array, S.sw, S.v * 4), ix = a(Uint16Array, S.idx, S.i);
        // Eimer an der rechten Hand (hängt in Ruhelage in Verlängerung des Arms, also bei hängendem Arm senkrecht)
        const stueck = (g, nr, fn) => { g = g.index ? g.toNonIndexed() : g; const p2 = g.attributes.position, n2 = g.attributes.normal; return Array.from({ length: p2.count }, (_, i) => ({ nr, p: fn(p2.getX(i), p2.getY(i), p2.getZ(i)), n: fn(n2.getX(i), n2.getY(i), n2.getZ(i), true) })); };
        // Griff (bau.html misst ihn aus): Mitte der geschlossenen Faust, Richtung des Stiels (zur Zeigefingerseite) und der Knöchel, alles in Ruhelage der rechten Hand
        const GR = D.kopf.griff[F.frau ? "f" : "m"], r = GR.r, gm = new THREE.Vector3(...GR.m), ga = new THREE.Vector3(...GR.a), gf = new THREE.Vector3(...GR.f).addScaledVector(ga, -ga.dot(new THREE.Vector3(...GR.f))).normalize(), gq = new THREE.Vector3().crossVectors(ga, gf);
        /** Hammer: längs des Stiels l, zu den Knöcheln k, quer q – sitzt in der Faust */
        const stiel = (l, k, q, n) => { const v = new THREE.Vector3().addScaledVector(ga, l).addScaledVector(gf, k).addScaledVector(gq, q); if (!n) v.add(gm); return v.toArray(); };
        // Gegenstände in Ruhelage (Arm waagrecht nach außen, r = Seite): bei hängendem Arm zeigt „außen“ nach unten
        const G = [...stueck(new THREE.CylinderGeometry(0.13, 0.095, 0.24, st ? 6 : 10, 1), 1, (x, y, z, n) => [x, n ? y : y - 0.345, z]),
          ...stueck(new THREE.TorusGeometry(0.125, 0.008, 3, st ? 5 : 9, Math.PI), 1, (x, y, z, n) => [x, n ? y : y * 1.75 - 0.225, z]), ...stueck(new THREE.CylinderGeometry(0.014, 0.014, 0.13, 5, 1).rotateZ(Math.PI / 2).translate(0, -0.005, 0), 1, (x, y, z) => [x, y, z]),
          ...stueck(new THREE.CylinderGeometry(0.014, 0.017, 0.40, 6, 1), 2, (x, y, z, n) => stiel(n ? y : y + 0.12, z, x, n)), ...stueck(new THREE.BoxGeometry(0.06, 0.065, 0.17), 2, (x, y, z, n) => stiel(n ? y : y + 0.30, z, x, n)),
          // Nagel zwischen den Fingern der linken Hand (Spiegelbild des Griffs)
          ...stueck(new THREE.CylinderGeometry(0.006, 0.004, 0.15, 4, 1), 2.5, (x, y, z, n) => { const v = stiel(n ? z : z + 0.045, n ? y : y + 0.05, x, n); return [-v[0], v[1], v[2]]; }),
          ...stueck(new THREE.BoxGeometry(0.15, 0.13, 3.0), 3, (x, y, z, n) => n ? [x, y, z] : [r * 0.20 + x, 1.535 + y, 0.15 + z])], E = G.length;
        const V = S.v + E, P = new Float32Array(V * 3), Q = new Float32Array(V * 3), U = new Float32Array(V * 2), SI = new Float32Array(V * 3), SW = new Float32Array(V * 3), TE = new Float32Array(V), I = new Uint16Array(S.i + E);
        for (let i = 0; i < S.v; i++) { for (let k = 0; k < 3; k++) { P[i * 3 + k] = p[i * 4 + k] / 12000; Q[i * 3 + k] = nn[i * 4 + k] / 127; SI[i * 3 + k] = si[i * 4 + k]; SW[i * 3 + k] = sw[i * 4 + k] / 255; } TE[i] = p[i * 4 + 3]; U[i * 2] = uv[i * 2] / 65535; U[i * 2 + 1] = uv[i * 2 + 1] / 65535; }
        for (let j = 0; j < E; j++) { const i = S.v + j, q = G[j]; P.set(q.p, i * 3); Q.set(q.n, i * 3); SI[i * 3] = q.nr === 3 ? 3 : q.nr === 2.5 ? 9 : 13; SW[i * 3] = 1; if (q.nr === 1) { P.set(GR.m, i * 3); SW.set(q.p, i * 3); }       /* Eimer: hängt immer senkrecht unter der Hand – Versatz steht in aGw */ TE[i] = 3 + Math.floor(q.nr); I[S.i + j] = i; } I.set(ix);
        g.setAttribute("position", new THREE.BufferAttribute(P, 3)); g.setAttribute("normal", new THREE.BufferAttribute(Q, 3)); g.setAttribute("uv", new THREE.BufferAttribute(U, 2)); g.setAttribute("aKn", new THREE.BufferAttribute(SI, 3)); g.setAttribute("aGw", new THREE.BufferAttribute(SW, 3)); g.setAttribute("aTeil", new THREE.BufferAttribute(TE, 1)); g.setIndex(new THREE.BufferAttribute(I, 1));
        const iBild = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage), iStoff = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage), iHaar = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage); g.setAttribute("iBild", iBild); g.setAttribute("iStoff", iStoff); g.setAttribute("iHaar", iHaar);
        const beuge = (m, licht) => { m.onBeforeCompile = (s) => { s.uniforms.uBew = { value: F.frau ? D.f : D.m }; s.uniforms.uFinger = { value: D.kopf.bewegung.locker };
          s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>
            attribute vec3 aKn; attribute vec3 aGw; attribute float aTeil; attribute vec4 iBild; attribute vec4 iStoff; attribute vec3 iHaar; uniform highp sampler2D uBew; uniform float uFinger; varying vec4 vStoff; varying vec3 vHaar; varying float vTeil;
            mat4 roh(float k, float z) { int x = int(k + 0.5) * 3, y = int(z + 0.5); vec4 a = texelFetch(uBew, ivec2(x, y), 0), b = texelFetch(uBew, ivec2(x + 1, y), 0), c = texelFetch(uBew, ivec2(x + 2, y), 0); return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0); }
            // Finger (ab 22, je Hand 11): Hand mal Fingerhaltung – locker, Faust um Eimer/Hammer oder offene Klammer um den Balken; die Linke bleibt locker
            mat4 knochen(float k, float z) { if (k < 21.5) return roh(k, z); float f = k - 22.0; bool re = f > 10.5; return roh(re ? 13.0 : 9.0, z) * roh(f, uFinger + (!re ? 0.0 : iBild.w > 2.5 ? 2.0 : iBild.w > 0.5 ? 1.0 : 0.0)); }
            mat4 pose(float z) { mat4 m = knochen(aKn.x, z) * aGw.x; if (aGw.y > 0.004) m += knochen(aKn.y, z) * aGw.y; if (aGw.z > 0.004) m += knochen(aKn.z, z) * aGw.z; return m; }`)
            .replace(licht ? "#include <beginnormal_vertex>" : "#include <begin_vertex>", (licht ? "" : "#include <begin_vertex>\n") + `mat4 mP = pose(iBild.x); if (iBild.z < 0.99) mP = mP * iBild.z + pose(iBild.y) * (1.0 - iBild.z); bool eimer = aTeil > 3.5 && aTeil < 4.5; if (eimer) mP = iBild.z < 0.99 ? knochen(13.0, iBild.x) * iBild.z + knochen(13.0, iBild.y) * (1.0 - iBild.z) : knochen(13.0, iBild.x); vStoff = iStoff; vHaar = iHaar; vTeil = aTeil; ` + (licht ? "vec3 objectNormal = eimer ? normal : mat3(mP) * normal;" : "transformed = (mP * vec4(position, 1.0)).xyz; if (eimer) transformed += aGw; if (aTeil > 3.5 && abs(aTeil - 3.0 - iBild.w) > 0.5) transformed = vec3(0.0);"));
          if (licht) { s.vertexShader = s.vertexShader.replace("#include <begin_vertex>", "vec3 transformed = (mP * vec4(position, 1.0)).xyz; if (eimer) transformed += aGw; if (aTeil > 3.5 && abs(aTeil - 3.0 - iBild.w) > 0.5) transformed = vec3(0.0);");
            s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec4 vStoff; varying vec3 vHaar; varying float vTeil;").replace("#include <map_fragment>", `#include <map_fragment>
              { float l = dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2)); if (vTeil < 0.5) diffuseColor.rgb = diffuseColor.rgb * 1.6 * mix(vec3(1.0), vStoff.rgb * 1.15, smoothstep(0.10, 0.42, l)); else if (vTeil < 1.5) diffuseColor.rgb *= vStoff.a; else if (vTeil < 2.5) diffuseColor.rgb = vHaar * (0.35 + 1.5 * l); else if (vTeil > 5.5) diffuseColor.rgb = vec3(0.42, 0.27, 0.14); else if (vTeil > 3.5) diffuseColor.rgb = vec3(0.20, 0.13, 0.075); }`); } };
          m.customProgramCacheKey = () => "bewohner-" + licht; return m; };
        const im = new THREE.InstancedMesh(g, beuge(new THREE.MeshStandardMaterial({ map: D.tafel, roughness: 0.86, side: THREE.DoubleSide }), true), N); im.customDepthMaterial = beuge(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }), false); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; im.receiveShadow = true; im.castShadow = st < 2 && schatten; im.count = 0; im.layers.set(1); gruppe.add(im); return { im, iBild, iStoff, iHaar, n: 0, st };
      }); }
  }
  return {
    wer, bereit: () => !!arten, fehler: () => fehler,
    beginne() { if (arten) for (const s of Object.values(arten)) for (const l of s) l.n = 0; },
    /** Person i zeichnen: Matrix, gewünschte Bewegung, Tempo der Bewegung, Eimer in der Hand, Abstand zur Kamera */
    zeige(i, matrix, clip, tempo, eimer, abstand, dt) {
      if (!arten) return; const w = wer[i], C = D.kopf.bewegung.clips, fps = D.kopf.bewegung.fps; w.t += dt * tempo; w.tAlt += dt * tempo; if (clip !== w.clip) { w.alt = w.clip; w.tAlt = w.t; const vor = C[w.alt], neu = C[clip]; const lauf = /gehen|laufen|rennen|tragen/; w.t = lauf.test(w.alt) && lauf.test(clip) ? (w.t % vor[2]) / vor[2] * neu[2] : 0; w.clip = clip; w.misch = 0; } w.misch = Math.min(1, w.misch + dt * 4.5);
      const st = abstand < weiten[0] ? 0 : abstand < weiten[1] ? 1 : 2; if (abstand > weiten[2]) return; const l = arten[w.art]?.[st]; if (!l) return; const k = l.n++, bild = (c, t) => { const [s, n, d] = C[c]; return s + Math.floor((t % d) / d * n) % n; };
      l.im.setMatrixAt(k, matrix); l.iBild.setXYZW(k, bild(w.clip, w.t), bild(w.alt, w.tAlt), w.misch, eimer); l.iStoff.setXYZW(k, w.stoff.r, w.stoff.g, w.stoff.b, w.haut); l.iHaar.setXYZ(k, w.haar.r, w.haar.g, w.haar.b); w.platzIm = l.im; w.platzNr = k; },
    fertig() { if (arten) for (const s of Object.values(arten)) for (const l of s) { l.im.count = l.n; l.im.visible = l.n > 0; if (l.n) l.im.instanceMatrix.needsUpdate = l.iBild.needsUpdate = l.iStoff.needsUpdate = l.iHaar.needsUpdate = true; } },
    /** Grafikstufe: 1 = voll … 0,4 = sparsam (früher einfachere Figuren, keine Schatten) */
    setzeAnteil(a) { weiten = a >= 1 ? [24, 75, 260] : a >= 0.7 ? [12, 45, 180] : [0, 22, 120]; schatten = a >= 1; if (arten) for (const s of Object.values(arten)) for (const l of s) l.im.castShadow = l.st < 2 && schatten; },
  };
}
