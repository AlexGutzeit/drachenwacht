// luftzug.js – gemeinsame Werte für den Luftzug der Drachen (Claude 23.12.2026): vegetation.js biegt damit Gras, Büsche und Baumkronen.
import * as THREE from "three";
export const LUFT_ANZAHL = 5;
/** je Drache: x, z, Stärke 0…1, Reichweite (m) */
export const LUFT = { value: Array.from({ length: LUFT_ANZAHL }, () => new THREE.Vector4(0, 0, 0, 10)) };
