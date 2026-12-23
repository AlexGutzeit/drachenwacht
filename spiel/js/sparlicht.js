// sparlicht.js – Lichtrechnung ohne vergebliche Arbeit (Claude 23.12.2026; reine Zeichnung, das Bild bleibt gleich).
// three.js rechnet jedes Punktlicht für jeden Bildpunkt voll durch, auch weit außerhalb seiner Reichweite, und schlägt den Sonnenschatten
// auch auf Flächen nach, die ohnehin von der Sonne abgewandt sind. Beides wird hier übersprungen.
import * as THREE from "three";

const T = THREE.ShaderChunk, alt = T.lights_fragment_begin;
const RE = "RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );";
let neu = alt.replace(RE, `if ( directLight.visible ) { ${RE} }`)                                     // erstes Vorkommen = Punktlichter
  .replace("getDirectionalLightInfo( directionalLight, directLight );", "getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.visible = dot( geometryNormal, directLight.direction ) > 0.0;");
// Passt der Baustein einer neuen three-Fassung nicht mehr, bleibt alles beim Alten
if (neu.indexOf("if ( directLight.visible ) {") < neu.indexOf("SpotLight spotLight;") && neu !== alt) T.lights_fragment_begin = neu;
