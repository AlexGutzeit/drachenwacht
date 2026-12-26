// film.js – der Film zur Runde (Alex 25.12.2026: „Film auch eine sehr coole Idee“). Reine Zeichnung, nur im Browser, ohne jede Wirkung aufs Spiel.
// Während der Runde läuft ein kurzes Band mit (20 Lagen je Sekunde: Drachen, Strahlen, Häuser, Tornados, Ei, Feuerbälle). Passiert etwas Großes, wird der
// Ausschnitt davor und danach aufgehoben; nur die besten bleiben. Nach der Runde stellt der Film diese Lagen mit den vorhandenen Drachen und Bildmodulen nach –
// mit eigener Kamera (sie kennt die Bahn im Voraus und stellt sich dorthin, wo freie Sicht ist) und Zeitlupe im entscheidenden Augenblick.
import * as THREE from "three";

const TAKT = 1 / 20, VOR = 4.6;                     // s je Lage; so weit reicht das Band zurück
const BEHALTEN = 10, ZEIGEN = 6;                    // so viele Szenen bleiben im Speicher bzw. kommen in den Film
const NACH = { abschuss: 2.8, duell: 2.8, aufschlag: 2.6, tornado: 4.4, kirche: 7.5, haus: 3.4, knall: 2.0, ei: 2.0, feuerball: 2.8, kampf: 2.2 };
const WERT = { abschuss: 50, duell: 75, aufschlag: 62, tornado: 92, kirche: 96, haus: 22, knall: 42, ei: 64, feuerball: 34, kampf: 30 };
const HOECHSTENS = { haus: 2, feuerball: 1, kampf: 3, knall: 2, kirche: 1, tornado: 2 };      // ein Film über Drachen, nicht über Hütten
const NACHZUEGLER = 0.6;                            // s nach dem Abpfiff, in denen der letzte Treffer noch zählt (im Mehrspieler kommt er kurz danach an)
const ZUSTAND = ["heil", "brennt", "zerstoert", "aufbau"];
const klemme = (x, a, b) => Math.max(a, Math.min(b, x)), weich = (a, b, x) => { const t = klemme((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), OBEN = V(0, 1, 0);

/** m = Zugriff auf das laufende Spiel (main.js), alles als Funktionen: Der Mehrspieler baut die Welt je Runde neu. */
export function erzeugeFilm(m) {
  // ================================================================ Aufnahme
  let uhr = 0, akk = 0, zu = false, abpfiff = null, grenze = false, band = [], offen = [], szenen = [], anAus = true, letzteLage = null, wellenZahl = 0;
  const lebte = new Map(), stand = new Map(), phase = new Map(), zuletztHaus = [];

  /** Was dem Modell zuletzt aufgetragen wurde (Tempo, Neigung, Griffhaltung …) – genau das braucht der Film, um es nachzustellen */
  function hoerZu(d) {
    const o = d.modell; if (o._film) return; const alt = o.aktualisiere, tot = o.tot; o._film = true;
    o.aktualisiere = (dt, z) => { d._filmZ = z; return alt(dt, z); };
    if (tot) o.tot = (dt, liegt) => { d._filmZ = null; return tot(dt, liegt); };
  }
  const drei = (v) => [v.x, v.y, v.z];

  function haeuserLage() {
    const H = m.stadt().haeuser, n = H.length; let a = letzteLage && letzteLage.h, neu = !a || a.z.length !== n;
    if (!neu) for (let i = 0; i < n; i++) { const h = H[i]; if (!h.brennbar) continue; const k = i * 4; if (ZUSTAND[a.z[i]] !== h.zustand || Math.abs(a.f[k] - (h.feuer || 0)) > 0.015 || Math.abs(a.f[k + 1] - h.gesundheit) > 0.02 || Math.abs(a.f[k + 2] - (h.aufbau || 0)) > 0.01 || Math.abs(a.f[k + 3] - (h.russ || 0)) > 0.03) { neu = true; break; } }
    if (!neu) return a;      // meist ändert sich zwischen zwei Lagen nichts Sichtbares – dieselbe Liste weiterverwenden
    a = { z: new Uint8Array(n), f: new Float32Array(n * 4) };
    H.forEach((h, i) => { a.z[i] = Math.max(0, ZUSTAND.indexOf(h.zustand)); a.f.set([h.feuer || 0, h.gesundheit ?? 1, h.aufbau || 0, h.russ || 0], i * 4); });
    return a;
  }

  function lage() {
    const k = m.kern(), G = k.griffSys, kat = k.katapultSys.info(), ei = m.eiSichtbar() ? k.eiSys.info() : null;
    return { t: uhr, h: haeuserLage(), ereignisse: [],
      d: k.verwaltung.drachen.map((d) => { const e = d.letztesErgebnis, sp = G.gesprengt(d), o = G.opferVon(d); return { d, p: drei(d.gruppe.position), q: d.gruppe.quaternion.toArray(), z: d._filmZ || null, da: d.gruppe.visible !== false && !(d.unverwundbar && !d.lebt),
        lebt: d.lebt, phase: d.phase, np: d.netzPhase, nt: d.netzTot, g: d.gesundheit, e: e ? { yaw: e.yaw, pitch: e.pitch, tempo: e.tempo, rollwinkel: e.rollwinkel || 0, sturz: e.sturz, surft: e.surft } : null,
        spuckt: !!(d.letzteEingabe && d.letzteEingabe.spucken), sp: sp ? drei(sp) : null, o: o ? o.id : null, w: o ? (G.griffAn(o) || {}).wehr || 0 : 0 }; }),
      q: k.strahlQuellen.filter((q) => q.aktiv).map((q) => { const v = q.unbegrenzt ? null : k.strahlen.vorrat(q.id); return { id: q.id, art: q.art, p: drei(q.pos), r: drei(q.richtung), v: q.vel ? drei(q.vel) : [0, 0, 0], tempo: q.tempo, duell: q.duell, leer: !!v && (q.art === "wasser" ? v.tank : v.glut) <= 0.005 }; }),
      to: k.tornadoSys.tornados(), kat: { f: kat.fb, b: kat.bereit, l: kat.ladung }, ei: ei ? { zustand: ei.zustand, traeger: ei.traeger, pos: ei.pos } : null };
  }

  /** Nach jedem Rechenschritt der Runde */
  function nimmAuf(dt) {
    if (!anAus || spielt || zu) return; const k = m.kern(); for (const d of k.verwaltung.drachen) hoerZu(d);
    const jetzt = grenze || (abpfiff && !abpfiff.gesehen);      // Der Siegabschuss und der Abpfiff fallen in denselben Schritt: diese Lage muss aufs Band
    uhr += dt; akk += dt; if (akk < TAKT - 1e-6 && !jetzt) return; akk = jetzt ? 0 : akk - TAKT; if (akk > TAKT) akk = 0;
    const L = lage(); letzteLage = L; band.push(L); if (!abpfiff || !abpfiff.gesehen || uhr - abpfiff.t < NACHZUEGLER) sucheMomente(L, k); if (abpfiff) abpfiff.gesehen = true;
    for (const s of offen) { const o = s.folge && L.d.find((x) => x.d === s.folge);      // Abgeschossene bis zum Aufschlag begleiten
      if (o) { if (!s.auf && (o.phase === "todt" || o.np === "t")) { s.auf = uhr; s.bis = uhr + 2.0; } else if (!s.auf && !o.lebt) s.bis = Math.min(s.t + 9, Math.max(s.bis, uhr + 0.5)); else if (o.lebt && !s.auf) s.folge = null; } }
    for (let i = offen.length - 1; i >= 0; i--) if (uhr >= offen[i].bis) { behalte(offen[i]); offen.splice(i, 1); }
    let ab = uhr - VOR; for (const s of offen) ab = Math.min(ab, s.von); let weg = 0; while (weg < band.length && band[weg].t < ab) weg++; if (weg > 20) band.splice(0, weg);
    if (grenze) { grenze = false; const z = merkeLagen(); laufeAus(); stelleLagen(z); for (const s of offen) { s.bis = Math.min(s.bis, uhr); behalte(s); } offen = []; band = []; letzteLage = null; lebte.clear(); stand.clear(); zuletztHaus.length = 0; }
    if (abpfiff && !offen.length && uhr - abpfiff.t >= NACHZUEGLER) { zu = true; band = []; letzteLage = null; }
  }
  /** Was noch offen ist, ohne Bild zu Ende spielen: Die Welt läuft nur aus (drachen.js auslauf), gerechnet wird nichts mehr */
  function laufeAus() { const g = grenze; grenze = false; for (let i = 0; i < 270 && offen.length && !zu; i++) { m.bild.nachBild(); m.auslauf(1 / 30); nimmAuf(1 / 30); } grenze = g; }
  const merkeLagen = () => m.kern().verwaltung.drachen.map((d) => ({ d, p: d.gruppe.position.clone(), q: d.gruppe.quaternion.clone(), da: d.gruppe.visible, lebt: d.lebt, phase: d.phase, g: d.gesundheit, np: d.netzPhase, nt: d.netzTot, e: d.letztesErgebnis, ein: d.letzteEingabe }));
  function stelleLagen(z) { for (const o of z) { const d = o.d; if (d.modell.griffRuhe) d.modell.griffRuhe(); d.gruppe.position.copy(o.p); d.gruppe.quaternion.copy(o.q); d.gruppe.visible = o.da; d.lebt = o.lebt; d.phase = o.phase; d.gesundheit = o.g; d.netzPhase = o.np; d.netzTot = o.nt; d.letztesErgebnis = o.e; d.letzteEingabe = o.ein; } }

  function sucheMomente(L, k) {
    // Luftkampf: Wer binnen einer Sekunde kräftig einsteckt, hat einen Gegner im Nacken
    { const vor = band[band.length - 21]; if (vor) for (const o of L.d) { const v = vor.d.find((x) => x.d === o.d); if (!v || !o.lebt || !v.lebt || o.phase !== "flug" || v.g - o.g < 13 || uhr - (stand.get(o.d) ?? -99) < 9) continue; const wer = schuetze(o.d, L, k, true); if (!wer) continue; stand.set(o.d, uhr);
      const ich = m.spieler(); moment("kampf", { ort: o.p, wer, opfer: o.d, text: wer === ich ? `Du nimmst ${name(o.d)} unter Beschuss.` : o.d === ich ? `${name(wer)} nimmt dich unter Beschuss.` : `${name(wer)} gegen ${name(o.d)}`, extra: (v.g - o.g) * 0.4 + (wer === ich ? 14 : o.d === ich ? 6 : 0) }); } }
    for (const o of L.d) { const war = lebte.get(o.d); lebte.set(o.d, o.lebt); if (war && !o.lebt && o.da && !o.d.unverwundbar) { const wer = schuetze(o.d, L, k); moment("abschuss", { ort: o.p, wer, opfer: o.d, text: m.abschussText(o.d) || ausServer(o.d) || `${name(o.d)} ist abgeschossen.`, extra: (wer && wer === m.spieler() ? 32 : 0) + (o.d === m.spieler() ? 12 : 0) }); } }
    k.stadt.haeuser.forEach((h, i) => { const z = L.h.z[i], v = zuletztHaus[i]; zuletztHaus[i] = z; if (v === 1 && z === 2) { const kirche = h.art === "kirche"; moment(kirche ? "kirche" : "haus", { ort: drei(h.position), haus: h, text: kirche ? "Der Kirchturm fällt." : h.art === "rathaus" ? "Das Rathaus stürzt ein." : "Ein Haus stürzt ein.", extra: h.art === "rathaus" ? 34 : 0 }); } });
    const w = k.tornadoSys.druckwellen(); if (w.length > wellenZahl) { const x = w[w.length - 1]; moment("tornado", { ort: [x.x, x.y, x.z], text: "Zwei Tornados prallen aufeinander.", extra: x.wucht < 1 ? -30 : 0 }); } wellenZahl = w.length;
    if (L.ei) { const vor = stand.get("ei"); if (vor && vor.zustand !== "abgeliefert" && L.ei.zustand === "abgeliefert") { const d = k.verwaltung.finde(vor.traeger); moment("ei", { ort: L.ei.pos, wer: d, text: d ? `${name(d)} bringt das Ei ins Nest.` : "Das Ei ist im Nest." }); } stand.set("ei", L.ei); }
  }

  /** Wer hat ihn geholt? Die Abschussliste weiß es; Mitspieler haben sie nicht – dort der Gegner, dessen Strahl zuletzt am dichtesten an ihm vorbeiging. */
  function schuetze(opfer, L, k, nurStrahl = false) {
    const l = k.kampf.abschuesse(), a = l[l.length - 1]; if (!nurStrahl && !k.istNetz() && a && a.opfer.id === opfer.id && a.schuetze) return a.schuetze.id == null ? null : k.verwaltung.finde(a.schuetze.id) || null;
    let wer = null, best = 9; for (const b of band.slice(-30)) { const o = b.d.find((x) => x.d === opfer); if (!o) continue; for (const q of b.q) { const d = b.d.find((x) => x.d.id === q.id); if (!d || d.d.team === opfer.team) continue; const v = V(...o.p).sub(V(...q.p)), r = V(...q.r), s = v.dot(r); if (s < 0 || s > 75) continue; const ab = Math.sqrt(Math.max(0, v.lengthSq() - s * s)); if (ab < best) { best = ab; wer = d.d; } } }
    return wer;
  }

  /** Der Treffer, mit dem die Runde endet, gehört immer in den Film (Zuschlag) */
  function moment(typ, o) {
    if (!anAus || spielt || zu || uhr < 1 || (abpfiff && abpfiff.gesehen && uhr - abpfiff.t > NACHZUEGLER)) return; const p = WERT[typ] + (o.extra || 0) + (abpfiff && (typ === "abschuss" || typ === "ei") ? 45 : 0), ort = V(...o.ort);
    const nah = offen.find((s) => uhr - s.t < 3.4 && s.ort.distanceTo(ort) < 130);      // gehört zum selben Geschehen: eine Szene, die stärkere Sache führt
    if (nah) { nah.p = Math.max(nah.p, p) + 0.35 * Math.min(nah.p, p); if (p > WERT[nah.typ] + nah.extra) Object.assign(nah, { typ, t: uhr, ort, wer: o.wer || null, opfer: o.opfer || null, haus: o.haus || null, folge: typ === "abschuss" ? o.opfer : null, auf: 0, text: o.text, extra: o.extra || 0 }); nah.bis = Math.max(nah.bis, nah.t + NACH[nah.typ]); return; }
    offen.push({ typ, t: uhr, von: Math.max(0, uhr - VOR + 0.2), bis: uhr + NACH[typ], p, ort, wer: o.wer || null, opfer: o.opfer || null, haus: o.haus || null, folge: typ === "abschuss" ? o.opfer : null, auf: 0, text: o.text, extra: o.extra || 0, rest: m.restzeit() });
  }

  /** Beste Szenen zuerst; die dritte Hütte in Folge zählt weniger als der erste Duellsieg */
  function rang(liste, grenze = false) { const zahl = {}, aus = [], rest = [...liste]; while (rest.length) { let b = 0, w = -1; rest.forEach((s, i) => { const x = s.p * Math.pow(0.74, zahl[s.typ] || 0); if (x > w) { w = x; b = i; } }); const s = rest.splice(b, 1)[0]; if (grenze && (zahl[s.typ] || 0) >= (HOECHSTENS[s.typ] || 9)) continue; zahl[s.typ] = (zahl[s.typ] || 0) + 1; aus.push(s); } return aus; }
  function behalte(s) { s.bilder = band.filter((b) => b.t >= s.von && b.t <= s.bis + 0.01); if (s.bilder.length < 30) return; s.von = s.bilder[0].t; s.bis = s.bilder[s.bilder.length - 1].t; szenen.push(s); if (szenen.length > BEHALTEN) szenen = rang(szenen).slice(0, BEHALTEN); }
  /** Rundenende: Die letzte Lage kommt noch aufs Band, und offene Szenen laufen im Schlussbild aus (main.js endszene ruft weiter nimmAuf) */
  function schliesse() { if (!zu && !abpfiff) abpfiff = { t: uhr, gesehen: false }; }
  /** Ende einer Teilrunde (Goldenes Ei): Die nächste beginnt woanders – das Band wird hier abgeschnitten */
  function abschnitt() { if (!zu && !abpfiff) grenze = true; }
  function neu() { beende(false); zu = grenze = false; abpfiff = gehoert = kronen = kronenVon = null; nahe = []; uhr = akk = 0; band = []; offen = []; szenen = []; letzteLage = null; wellenZahl = 0; lebte.clear(); stand.clear(); zuletztHaus.length = 0; }
  /** Ton, Staub und Funken eines Ereignisses gehören mit aufs Band (als Aufruf – er sucht die Drachen dann dort, wo sie im Film sind) */
  function merke(fn) { if (!spielt && letzteLage) letzteLage.ereignisse.push(fn); }
  const name = (d) => m.name(d);
  /** Mehrspieler: Die Abschussmeldung des Servers kommt kurz nach dem Abschuss */
  function nachtrag(text) { const s = [...offen].reverse().find((x) => x.typ === "abschuss" && uhr - x.t < 1.5 && x.opfer && m.istOpfer(text, x.opfer)); if (s && text) s.text = text; else if (text) gehoert = { text, t: uhr }; }
  let gehoert = null; const ausServer = (d) => (gehoert && uhr - gehoert.t < 1.5 && m.istOpfer(gehoert.text, d) ? gehoert.text : null);      // … oder kurz davor

  // ================================================================ Bahnen (die Kamera kennt die Zukunft)
  const platz = (s, t) => klemme(Math.round((t - s.von) / TAKT), 0, s.bilder.length - 1);
  function wo(s, d, t) { const x = klemme((t - s.von) / TAKT, 0, s.bilder.length - 1), i = Math.floor(x), a = s.bilder[i].d.find((o) => o.d === d), b = (s.bilder[Math.min(i + 1, s.bilder.length - 1)].d.find((o) => o.d === d)) || a; if (!a) return s.ort.clone(); const A = V(...a.p), B = V(...b.p); return A.distanceTo(B) > 12 ? A : A.lerp(B, x - i); }
  /** geglättete Bahn: Flügelschlag und Zittern gehen nicht auf die Kamera über */
  function weg(s, d, t) { const p = V(); let n = 0; const m0 = wo(s, d, t); for (let k = -4; k <= 4; k++) { const tt = klemme(t + k * 0.09, s.von, s.bis), q = wo(s, d, tt); if (q.distanceTo(m0) > 45) continue; const g = 5 - Math.abs(k); p.addScaledVector(q, g); n += g; } return n ? p.divideScalar(n) : m0; }
  function richt(s, d, t) { const a = weg(s, d, Math.max(s.von, t - 0.45)), b = weg(s, d, Math.min(s.bis, t + 0.45)), v = b.sub(a); if (v.lengthSq() < 0.6 || v.lengthSq() > 9000) { const o = s.bilder[platz(s, t)].d.find((x) => x.d === d), y = o && o.e ? o.e.yaw : 0; return V(Math.sin(y), 0, Math.cos(y)); } return v.normalize(); }
  const quer = (r) => { const q = V().crossVectors(r, OBEN); return q.lengthSq() < 0.02 ? V(1, 0, 0) : q.normalize(); };

  // ---- Platz für die Kamera
  const grund = (x, z) => Math.max(m.hoehe(x, z), 0);
  function hebe(p, luft = 2.6) { p.y = Math.max(p.y, grund(p.x, p.z) + luft); for (let i = 0; i < 9 && m.stadt().kollidiert(p); i++) p.y += 3; return p; }
  /** 0…1: wie viel von der Sichtlinie frei ist */
  function sicht(a, b) { const n = 12; for (let i = 1; i < n; i++) { const f = i / n, x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f, z = a.z + (b.z - a.z) * f; if (y < grund(x, z) + 0.6) return 0; if (i < n - 2 && m.stadt().kollidiert({ x, y, z })) return 0; } return 1; }
  // Bäume im Blick: Kronen als Zylinder (nur beim Aufstellen der Kamera geprüft)
  let kronen = null, kronenVon = null, nahe = [];
  function sucheKronen(ort, weite) { const st = m.stadt(); if (kronenVon !== st) { kronenVon = st; kronen = m.kronen(); } nahe = kronen.filter((b) => (b.x - ort.x) ** 2 + (b.z - ort.z) ** 2 < weite * weite); }
  function verstellt(a, b, to) { const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1; for (const w of to) { const f = klemme(((w.x - a.x) * dx + (w.z - a.z) * dz) / l2, 0, 1); if (Math.hypot(a.x + dx * f - w.x, a.z + dz * f - w.z) < 13 + (w.radius || 0)) return true; } for (const k of nahe) { const f = ((k.x - a.x) * dx + (k.z - a.z) * dz) / l2; if (f < -0.02 || f > 0.96) continue; const y = a.y + (b.y - a.y) * f; if (y < k.y + k.h && Math.hypot(a.x + dx * f - k.x, a.z + dz * f - k.z) < k.r) return true; } return false; }
  /** Abstand zum nächsten Drachen (die Kamera soll nicht in einem stecken) */
  function drachenNah(s, p, t) { const L = s.bilder[platz(s, t)], N = s.bilder[Math.min(platz(s, t) + 1, s.bilder.length - 1)]; let ab = 1e9, wer = null; for (const o of L.d) { if (!o.da) continue; const n = N.d.find((x) => x.d === o.d) || o, w = Math.hypot(p.x - (o.p[0] + n.p[0]) / 2, p.y - (o.p[1] + n.p[1]) / 2, p.z - (o.p[2] + n.p[2]) / 2); if (w < ab) { ab = w; wer = o; } } return { ab, wer }; }
  /** Beste von mehreren Aufstellungen: freie Sicht über die ganze Einstellung, passender Abstand; bei Gleichstand die erste */
  function beste(s, kams, von, bis) { let b = kams[0], w = -1; { const l = b((von + bis) / 2); sucheKronen(l.z, Math.min(190, l.p.distanceTo(l.z) + 30)); } for (const k of kams) { let n = 0; for (let i = 0; i <= 7; i++) { const tt = von + (bis - von) * i / 7, l = k(tt), ab = l.p.distanceTo(l.z); n += sicht(l.p, l.z) * (verstellt(l.p, l.z, s.typ === "tornado" ? [] : s.bilder[platz(s, tt)].to) ? 0.25 : 1) * (ab > (l.weit || 90) ? 0.5 : ab < 6 ? 0.4 : 1) * (drachenNah(s, l.p, tt).ab < 9 ? 0.1 : 1); } if (n > w + 0.01) { w = n; b = k; } } return b; }
  const winkelListe = (a, n = 12) => Array.from({ length: n }, (_, i) => a + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * (Math.PI * 2 / n));
  const blickweite = (ab, breit) => klemme(2 * Math.atan(breit / 2 / Math.max(ab, 1)) * 57.3, 20, 62);

  // ---- Einstellungsarten; jede liefert für einen Zeitpunkt {p, z, w}: Standort, Blickziel, Öffnungswinkel
  const folge = (s, d, { hinten = 13, hoch = 3.6, seite = 5, voraus = 9, w = 58 }) => (t) => { const p = weg(s, d, t), r = richt(s, d, t), q = quer(r); return { p: hebe(p.clone().addScaledVector(r, -hinten).addScaledVector(q, seite).addScaledVector(OBEN, hoch)), z: p.addScaledVector(r, voraus), w }; };
  const schulter = (s, a, o, seite) => (t) => { const p = weg(s, a, t), z = weg(s, o, t), r = z.clone().sub(p), ab = r.length() || 1; r.divideScalar(ab); const q = quer(r); return { p: hebe(p.clone().addScaledVector(r, -11.5).addScaledVector(q, 5.5 * seite).addScaledVector(OBEN, 3.4)), z: p.lerp(z, Math.min(0.75, 22 / ab + 0.25)), w: 54, weit: 170 }; };
  const kreis = (s, d, { r = 19, hoch = 3, w0 = 0, dreh = 0.5, von, bis, w = 46 }) => (t) => { const z = d.isVector3 ? d.clone() : weg(s, d, t), f = (t - von) / (bis - von || 1), a = w0 + dreh * f, R = r * (1.1 - 0.2 * f); return { p: hebe(V(z.x + Math.sin(a) * R, z.y + hoch, z.z + Math.cos(a) * R)), z, w }; };
  const zwei = (s, a, b, { seite = 1, nah = 1, hoch = 0.16, von, bis }) => { const m0 = weg(s, a, (von + bis) / 2).sub(weg(s, b, (von + bis) / 2)), q0 = quer(m0.setY(0).lengthSq() < 0.1 ? V(1, 0, 0) : m0.normalize()).multiplyScalar(seite); return (t) => { const A = weg(s, a, t), B = weg(s, b, t), ab = klemme(A.distanceTo(B), 10, 70), f = (t - von) / (bis - von || 1), z = A.add(B).multiplyScalar(0.5), R = (ab * 0.62 + 13) * nah * (1.08 - 0.16 * f); return { p: hebe(z.clone().addScaledVector(q0, R).addScaledVector(OBEN, R * hoch)), z, w: 60, weit: 110 }; }; };
  const stativ = (p, ziel, breit = 26, enge = 0) => { hebe(p); return (t) => { const z = ziel(t); return { p: p.clone(), z, w: breit ? Math.max(enge, blickweite(p.distanceTo(z), breit)) : enge, weit: 230 }; }; };
  const rund = (ort, r, hoch, w) => { const p = V(ort.x + Math.sin(w) * r, 0, ort.z + Math.cos(w) * r); p.y = Math.max(ort.y, grund(p.x, p.z)) + hoch; return p; };

  /** Drehbuch einer Szene: Einstellungen {von, bis, kam, lupen}. Zwischen zweien darf Zeit fehlen (langer Fall). */
  function drehbuch(s) {
    const E = [], T = s.t, gib = (von, bis, kams, lupen = []) => { von = Math.max(von, s.von); bis = Math.min(bis, s.bis); if (bis - von < 0.45) return; const k = kams(von, bis); E.push({ s, von, bis, kam: Array.isArray(k) ? beste(s, k, von, bis) : k, lupen }); };
    const lebend = (d, t) => { const o = d && s.bilder[platz(s, t)].d.find((x) => x.d === d); return !!o && o.da; }, W = lebend(s.wer, T) ? s.wer : null, O = lebend(s.opfer, T) ? s.opfer : null, seite = Math.floor(T * 7) % 2 ? 1 : -1;
    const lupe = (t, vor = 0.35, nach = 0.95, tempo = 0.24) => ({ t, vor, nach, tempo });
    if (s.typ === "abschuss" && O) {
      const nah = W && wo(s, W, T).distanceTo(wo(s, O, T)) < 130, a = nah ? wo(s, W, T).sub(wo(s, O, T)) : richt(s, O, T), w0 = Math.atan2(a.x, a.z) + seite * 1.15;
      if (nah) gib(T - 3.9, T - 0.75, () => [schulter(s, W, O, seite), schulter(s, W, O, -seite)]);
      else gib(T - 3.4, T - 0.75, () => [folge(s, O, { hinten: -17, hoch: 2, seite: 6 * seite, voraus: 0, w: 50 }), folge(s, O, { seite: 6 * seite })]);
      gib(T - 0.75, T + 1.35, (von, bis) => [0, 0.7, -0.7, 2.2, 3.6].map((x) => kreis(s, O, { w0: w0 + x, dreh: -0.55 * seite, von, bis, hoch: 1.5 })), [lupe(T)]);
      if (s.auf) { const ort = wo(s, O, s.auf + 0.3), her = ort.clone().sub(wo(s, O, s.auf - 0.8)), v = Math.atan2(her.x, her.z);      // unten steht schon jemand: er sieht ihn kommen, krachen und rutschen
        gib(Math.max(T + 1.35, s.auf - 1.9), s.auf + 1.9, (von, bis) => [30, 38, 24].flatMap((r) => winkelListe(v + 0.75 * seite, 8).map((w) => stativ(rund(ort, r, 2.6, w), (t) => weg(s, O, t).add(V(0, 0.6, 0)), 30, 30))), [lupe(s.auf, 0.12, 0.75, 0.32)]); }
      else gib(T + 1.35, s.bis, () => folge(s, O, { hinten: 16, hoch: 9, seite: 4 * seite, voraus: 0 }));
    } else if (s.typ === "kampf" && W && O) {
      gib(T - 3.2, T - 0.3, () => [schulter(s, W, O, seite), schulter(s, W, O, -seite)]);
      gib(T - 0.3, s.bis, (von, bis) => [folge(s, O, { hinten: -16, hoch: 1.5, seite: 6 * seite, voraus: -6, w: 56 }), zwei(s, W, O, { seite, von, bis }), zwei(s, W, O, { seite: -seite, von, bis }), folge(s, O, { hinten: -16, hoch: 5, seite: -6 * seite, voraus: -6, w: 56 })], [lupe(T + 0.7, 0.4, 0.4, 0.4)]);
    } else if (s.typ === "duell" && W && O) {
      gib(T - 4.2, T - 1.5, (von, bis) => [zwei(s, W, O, { seite, von, bis }), zwei(s, W, O, { seite: -seite, von, bis }), zwei(s, W, O, { seite, von, bis, hoch: 0.5 })]);
      gib(T - 1.5, T - 0.35, () => [schulter(s, W, O, seite), schulter(s, W, O, -seite)]);
      gib(T - 0.35, s.bis, (von, bis) => [zwei(s, W, O, { seite, nah: 1.25, von, bis }), zwei(s, W, O, { seite: -seite, nah: 1.25, von, bis }), zwei(s, W, O, { seite, nah: 1.3, von, bis, hoch: 0.6 })], [lupe(T, 0.1, 1.0, 0.22)]);
    } else if (s.typ === "aufschlag" && O) {
      const v = richt(s, O, T - 0.4), w = Math.atan2(v.x, v.z);
      gib(T - 3.7, T - 1.1, (von, bis) => [0.6, 2.4, -1.2, 4].map((x) => kreis(s, O, { r: 21, w0: w + x, dreh: 0.6 * seite, von, bis, hoch: 4 })));
      gib(T - 1.1, s.bis, () => [30, 40].flatMap((r) => winkelListe(w + 0.8 * seite, 8).map((x) => stativ(rund(s.ort, r, 2.6, x), (t) => weg(s, O, Math.min(t, T + 0.8)), 30, 32))), [lupe(T, 0.3, 0.9)]);
    } else if (s.typ === "tornado") {
      const hoch = s.ort.clone(); hoch.y = grund(s.ort.x, s.ort.z) + 34; const mitte = (r, h, w) => winkelListe(w, 10).map((x) => stativ(rund(s.ort, r, h, x), () => hoch.clone(), 0, 58)), w = Math.atan2(-s.ort.x, -s.ort.z);
      gib(T - 4.2, T - 0.7, () => mitte(165, 34, w)); gib(T - 0.7, s.bis, () => mitte(105, 9, w + 0.9 * seite), [lupe(T, 0.05, 1.1, 0.3)]);
    } else if (s.typ === "kirche" || s.typ === "haus" || s.typ === "feuerball") {
      const h = s.haus, hoehe = h ? h.hoehe : 8, z = s.ort.clone(); z.y += hoehe * (h && h.art === "kirche" ? 0.42 : 0.3); const w = Math.atan2(-s.ort.x, -s.ort.z), R = s.typ === "kirche" ? 62 : s.typ === "haus" ? 27 + hoehe * 0.6 : 50, um = (r, hh, w) => winkelListe(w, 12).map((x) => stativ(rund(s.ort, r, hh, x), () => z.clone(), 0, s.typ === "kirche" ? 56 : 50));
      if (s.typ === "kirche") { gib(T - 1.6, T + 1.9, () => um(R * 1.25, 20, w)); gib(T + 1.9, s.bis, () => um(R * 0.85, 5, w + 0.8 * seite), [lupe(T + 3.6, 1.2, 1.6, 0.5)]); }
      else gib(T - 2.2, s.bis, () => um(R, 7, w), [lupe(T, 0.1, 0.9, 0.4)]);
    } else if (s.typ === "knall" && W) {
      gib(T - 3.4, T - 0.7, () => [folge(s, W, { hinten: -15, hoch: 1.5, seite: 5 * seite, voraus: 0, w: 56 }), folge(s, W, { seite: 5 * seite })]);
      const p = wo(s, W, T + 0.2), r = richt(s, W, T + 0.2), q = quer(r); gib(T - 0.7, s.bis, () => [1, -1].flatMap((x) => [15, 22].map((ab) => stativ(p.clone().addScaledVector(q, ab * x * seite).add(V(0, 2, 0)), (t) => weg(s, W, t), 30, 34))), [lupe(T + 0.12, 0.3, 0.45, 0.2)]);
    } else if (W) gib(T - 3.2, s.bis, (von, bis) => [0.4, 2.2, -1.4, 3.6].map((x) => kreis(s, W, { r: 20, w0: x, dreh: 0.8 * seite, von, bis, hoch: 4, w: 52 })), [lupe(T, 0.2, 0.6, 0.45)]);
    else gib(T - 2, s.bis, (von, bis) => kreis(s, s.ort, { r: 34, hoch: 9, von, bis }));
    return E;
  }

  // ================================================================ Vorführung
  let spielt = false, plan = [], nr = -1, t = 0, i0 = -1, alte = null, zurueck = null, schnitt = false, fertig = null, blende = 1, zeitBild = 0, titelRest = 0, hausAlt = null; const griff = { paare: new Map(), sprung: new Map() };
  const _p = V(), _q = new THREE.Quaternion(), _a = V(), _b = V(), _c = V(), _d = V();

  const auswahl = () => rang(szenen, true).slice(0, ZEIGEN).sort((a, b) => a.t - b.t);
  const da = () => szenen.length + offen.length > 0;
  /** Wer spielt wen? Beim Goldenen Ei stehen je Teilrunde neue KI-Drachen da; für die von damals springt je einer derselben Art ein. */
  function besetze(s) {
    const frei = new Set(m.kern().verwaltung.drachen), alle = [...new Set(s.bilder.flatMap((b) => b.d.map((o) => o.d)))], R = new Map(), ID = new Map(); for (const d of alle) if (frei.delete(d)) R.set(d, d);
    for (const d of alle) if (!R.has(d)) { const e = [...frei].find((x) => x.art === d.art && !x.spieler); if (e) { frei.delete(e); R.set(d, e); hoerZu(e); } }
    for (const [d, e] of R) ID.set(d.id, e); s.rolle = R; s.rolleId = ID;
  }
  /** Drache zu einer Kennung von damals */
  const werIst = (id) => { const s = spielt && plan[nr] && plan[nr].s, d = s && s.rolleId && s.rolleId.get(id); return d || m.kern().verwaltung.finde(id); };

  function starte(nachher) {
    if (spielt || !da()) return false; laufeAus(); zu = true; band = []; letzteLage = null; if (!szenen.length) return false; const k = m.kern(); fertig = nachher || null; plan = [];
    const kam = m.kamera; zurueck = { fov: kam.fov, h: haeuserLage(), to: k.tornadoSys.tornados(), ei: m.eiSichtbar() ? k.eiSys.info() : null, d: merkeLagen() };
    for (const s of auswahl()) { besetze(s); const E = drehbuch(s); E.forEach((e, i) => { e.erste = i === 0; plan.push(e); }); } if (!plan.length) return false;
    // Vorspann: über die Stadt hinweg, während der Titel steht
    const s = plan[0].s, R = 175, w0 = Math.atan2(-s.ort.x, -s.ort.z) + 2.2, stadt = V(0, 16, 0); plan.unshift({ s, von: s.von, bis: Math.min(s.bis, s.von + 1.9), erste: true, titel: true, tempo: 0.55, lupen: [], kam: (t) => { const f = (t - s.von) / 1.9, a = w0 + f * 0.16, r = R - 26 * f; return { p: hebe(V(Math.sin(a) * r, 52 - 9 * f, Math.cos(a) * r), 8), z: stadt.clone(), w: 50 }; } });
    spielt = true; nr = -1; alte = null; hausAlt = null; blende = 1; m.ui.zeige(true); naechste(false); return true;
  }

  /** nächste Einstellung (ganzeSzene = Überspringen: bis zur nächsten Szene) */
  function naechste(ganzeSzene) {
    const s = nr >= 0 ? plan[nr].s : null, titel = nr >= 0 && plan[nr].titel; do nr++; while (ganzeSzene && !titel && nr < plan.length && plan[nr].s === s); if (nr >= plan.length) { beende(true); return; }
    const e = plan[nr], sprung = e.erste || e.s !== s || Math.abs(e.von - t) > 0.12; if (sprung) { t = e.von; i0 = platz(e.s, t) - 1; springe(e); } if (e.erste) { blende = 1; m.ui.text(e.titel ? null : e.s.text, e.titel ? "" : e.s.rest, e.titel ? m.titel() : null); }
    e.wackel = Math.random() * 100; stelleKamera(e, 0);
  }

  /** Zeitsprung: Bildmodule vergessen, wo eben noch jemand war (sonst zögen Furchen, Strahlen und Einstürze quer durchs Bild) */
  function springe(e) {
    schnitt = true; const k = m.kern(); k.strahlen.raeume(); const L = e.s.bilder[platz(e.s, t)]; for (const o of k.verwaltung.drachen) if (o.modell.griffRuhe) o.modell.griffRuhe();
    m.bild.schnittVor(); haeuserSetzen(L.h, true); k.tornadoSys.schnitt(L.to); k.katapultSys.schnitt(); stelle(e.s, t, 0); m.bild.schnittNach();
  }

  function haeuserSetzen(h, alles) {
    if (!h || (h === hausAlt && !alles)) return; const H = m.stadt().haeuser, B = m.kern().brennen, v = alles ? null : hausAlt; hausAlt = h;
    H.forEach((x, i) => { if (!x.brennbar || i >= h.z.length) return; const k = i * 4, z = ZUSTAND[h.z[i]]; if (v && v.z[i] === h.z[i] && v.f[k] === h.f[k] && v.f[k + 1] === h.f[k + 1] && v.f[k + 2] === h.f[k + 2] && v.f[k + 3] === h.f[k + 3]) return; if (alles || (z === "brennt" && x.zustand !== "brennt")) { x.zustand = "heil"; x.feuer = 0; x.bauRest = undefined; }      /* eine Ruine fängt sonst nicht wieder Feuer; ohne Löschdampf */ x.russ = h.f[k + 3]; B.setzeHaus(x.id, { zustand: z, feuer: h.f[k], gesundheit: h.f[k + 1], aufbau: h.f[k + 2] }); x.russ = h.f[k + 3]; });
  }

  /** Alles so hinstellen, wie es zum Zeitpunkt tt stand; liefert die Strahlquellen */
  function stelle(s, tt, dt) {
    const k = m.kern(), x = klemme((tt - s.von) / TAKT, 0, s.bilder.length - 1), i = Math.min(Math.floor(x), s.bilder.length - 1), f = x - i, L = s.bilder[i], N = s.bilder[Math.min(i + 1, s.bilder.length - 1)], VO = s.bilder[Math.max(0, i - 1)], UE = s.bilder[Math.min(i + 2, s.bilder.length - 1)];
    griff.paare.clear(); griff.sprung.clear(); const gesehen = new Set();
    for (const o of L.d) { const d = s.rolle.get(o.d); if (!d) continue; gesehen.add(d); const n = N.d.find((y) => y.d === o.d) || o, a = VO.d.find((y) => y.d === o.d) || o, u = UE.d.find((y) => y.d === o.d) || n, g = d.gruppe;
      _b.set(...o.p); _c.set(...n.p); if (_b.distanceTo(_c) > 12) { g.position.copy(_b); g.quaternion.fromArray(o.q); } else { _a.set(...a.p); _d.set(...u.p); if (_a.distanceTo(_b) > 12) _a.copy(_b); if (_d.distanceTo(_c) > 12) _d.copy(_c); const f2 = f * f, f3 = f2 * f;      // Catmull-Rom: in der Zeitlupe sonst sichtbar eckig
        g.position.set(0, 0, 0).addScaledVector(_a, -0.5 * f3 + f2 - 0.5 * f).addScaledVector(_b, 1.5 * f3 - 2.5 * f2 + 1).addScaledVector(_c, -1.5 * f3 + 2 * f2 + 0.5 * f).addScaledVector(_d, 0.5 * f3 - 0.5 * f2); g.quaternion.fromArray(o.q).slerp(_q.fromArray(n.q), f); }
      g.visible = o.da; d.lebt = o.lebt; d.phase = o.phase; d.gesundheit = o.g; d.netzPhase = o.np; d.netzTot = o.nt; d.schutzMesh.visible = d.blitzMesh.visible = false; d.letzteEingabe = { nicken: 0, kurve: 0, rolle: 0, boost: false, spucken: o.spuckt };
      const m0 = (p, q) => p + (q - p) * f; d.letztesErgebnis = o.e ? { ...o.e, pos: g.position, tempo: n.e ? m0(o.e.tempo, n.e.tempo) : o.e.tempo } : null;
      if (o.sp && dt) griff.sprung.set(d, V(...o.sp)); if (o.o != null) { const b = werIst(o.o); if (b) griff.paare.set(d.id, { o: b.id, wehr: o.w }); }
      if (!o.da) continue; if (o.z) d.modell.aktualisiere(dt, { ...o.z }); else if (d.modell.tot) d.modell.tot(dt, o.phase === "todt" || o.np === "t"); }
    for (const d of k.verwaltung.drachen) if (!gesehen.has(d)) { d.gruppe.visible = false; d.schutzMesh.visible = d.blitzMesh.visible = false; }
    if (i !== i0) { haeuserSetzen(L.h, false); k.tornadoSys.uebernehme(L.to); k.katapultSys.uebernehmeNetz(L.kat.f, L.kat); if (L.ei) k.eiSys.setze(L.ei); if (dt) for (let j = i0 + 1; j <= i; j++) for (const fn of s.bilder[j] ? s.bilder[j].ereignisse : []) fn(); i0 = i; }
    // Strahlen setzen am Maul an, wie es jetzt gerade steht; verkeilte Strahlen treffen sich weiter am selben Punkt
    const Q = []; for (const q of L.q) { if (q.leer) continue; const n = N.q.find((y) => y.id === q.id) || q, d = werIst(q.id), pos = V(...q.p).lerp(_c.set(...n.p), f), r = V(...q.r).lerp(_c.set(...n.r), f).normalize(); let lang = q.duell === undefined ? undefined : q.duell + ((n.duell ?? q.duell) - q.duell) * f;
      if (d) { d.modell.maulAnker.updateWorldMatrix(true, false); d.modell.maulAnker.getWorldPosition(_a); if (_a.distanceTo(pos) < 5) { if (lang !== undefined) { const ziel = _b.copy(pos).addScaledVector(r, lang); r.copy(ziel).sub(_a); lang = r.length(); r.normalize(); } pos.copy(_a); } }
      Q.push({ spieler: false, id: d ? d.id : q.id, art: q.art, aktiv: true, pos, richtung: r, tempo: q.tempo, vel: V(...q.v).lerp(_c.set(...n.v), f), unbegrenzt: true, ...(lang === undefined ? null : { duell: lang }) }); }
    return Q;
  }

  /** Zeitlupe: weich hinein und wieder heraus */
  function tempo(e) { let v = e.tempo || 1; for (const l of e.lupen) { const x = t - l.t, k = weich(-l.vor - 0.3, -l.vor, x) * (1 - weich(l.nach, l.nach + 0.35, x)); v *= 1 - (1 - l.tempo) * k; } return v; }

  const _m4 = new THREE.Matrix4();
  const _aus = V();
  function stelleKamera(e, dt) {
    const K = m.kamera, l = e.kam(t); if (!dt) _aus.set(0, 0, 0);
    { const n = drachenNah(e.s, l.p, t), fehlt = 10 - n.ab; if (fehlt > 0) { _b.set(...n.wer.p); _a.copy(l.p).sub(_b); if (_a.lengthSq() < 0.1) _a.set(0, 1, 0); _a.y = Math.abs(_a.y) + 1; _a.normalize().multiplyScalar(fehlt); } else _a.set(0, 0, 0); _aus.lerp(_a, dt ? Math.min(1, dt * 7) : 1); l.p.add(_aus); hebe(l.p, 2); }      // fliegt einer durchs Bild, weicht sie nach oben aus
 zeitBild += dt; const u = zeitBild + e.wackel, b = m.beben(dt), a = 0.05 + b * 0.55;      // ein Hauch Handkamera; Einschläge rütteln daran
    l.p.x += a * (Math.sin(u * 1.7) + 0.5 * Math.sin(u * 3.9) + b * Math.sin(u * 41)); l.p.y += a * (Math.sin(u * 2.1 + 1) + b * Math.sin(u * 47 + 2)); l.p.z += a * (Math.cos(u * 1.4) + b * Math.sin(u * 37 + 4)); l.z.y += b * 0.6 * Math.sin(u * 44);
    K.up.set(0, 1, 0); K.position.copy(l.p); K.quaternion.setFromRotationMatrix(_m4.lookAt(l.p, l.z, K.up)); K.near = 0.5; const w = m.hochkant() ? Math.min(88, l.w * 1.6) : l.w; K.fov = w; K.updateProjectionMatrix(); K.updateMatrixWorld(true); mitte.copy(l.z);
  }
  const mitte = V();

  /** ein Bild des Films; dtEcht = vergangene Zeit am Schirm */
  function bild(dtEcht) {
    if (!spielt) return; let e = plan[nr]; const dt = Math.min(dtEcht, 0.1) * tempo(e), n = Math.max(1, Math.ceil(dt / (1 / 60) - 0.01)), h = dt / n;
    for (let j = 0; j < n; j++) { m.bild.nachBild(); t += h; const Q = stelle(e.s, Math.min(t, e.bis), h); m.kern().bildSchritt(h, Q); m.bild.schritt(h, griff.sprung); }
    stelleKamera(e, dtEcht); const rest = (e.bis - t) / Math.max(0.05, tempo(e)), letzte = nr + 1 >= plan.length || plan[nr + 1].erste;
    blende = letzte && rest < 0.4 ? Math.min(1, blende + dtEcht / 0.36) : Math.max(0, blende - dtEcht / 0.5); m.ui.blende(blende);
    if (t >= e.bis - 1e-4) naechste(false);
  }

  function beende(ansEnde = true) {
    if (!spielt) return; spielt = false; const k = m.kern(), z = zurueck; zurueck = null; plan = []; m.ui.zeige(false);
    if (z) { m.bild.schnittVor(); hausAlt = null; haeuserSetzen(z.h, true); k.tornadoSys.schnitt(z.to); k.katapultSys.schnitt(); if (z.ei) k.eiSys.setze(z.ei);
      stelleLagen(z.d); k.strahlen.raeume();      // sonst zündeten die Funken der letzten Szene zu Beginn der nächsten Runde ein Haus an
      m.bild.schnittNach(); m.kamera.fov = z.fov; m.kamera.updateProjectionMatrix(); }
    griff.paare.clear(); griff.sprung.clear(); if (fertig && ansEnde) fertig(); fertig = null;
  }

  /** Griffpaare des Films für das Bild (statt griff.js) */
  const finde = (id) => m.kern().verwaltung.finde(id), G = { opferVon: (d) => { const p = griff.paare.get(d.id); return p ? finde(p.o) : null; }, griffAn: (o) => { for (const [a, p] of griff.paare) if (p.o === o.id) return { a: finde(a), o, wehr: p.wehr }; return null; } };

  return { nimmAuf, moment, merke, nachtrag, schliesse, abschnitt, neu, da, finde: werIst, starte, bild, beende, weiter: () => { if (spielt) naechste(true); }, laeuft: () => spielt, griff: G, mitte: () => mitte, holeSchnitt: () => { const s = schnitt; schnitt = false; return s; },
    /** für Prüfungen */ info: () => ({ spielt, nr, t, plan: plan.map((e) => ({ typ: e.s.typ, von: +(e.von - e.s.t).toFixed(2), bis: +(e.bis - e.s.t).toFixed(2), titel: !!e.titel, text: e.s.text })), szenen: szenen.map((s) => ({ typ: s.typ, p: Math.round(s.p), t: +s.t.toFixed(1), von: +s.von.toFixed(1), bis: +s.bis.toFixed(1), auf: s.auf ? +(s.auf - s.t).toFixed(2) : 0, n: s.bilder.length, text: s.text, rest: s.rest })), offen: offen.length, band: band.length, uhr, zu, abpfiff: abpfiff && abpfiff.t }), drehbuch, szenen: () => szenen, setzeAufnahme: (an) => { anAus = an; } };
}
