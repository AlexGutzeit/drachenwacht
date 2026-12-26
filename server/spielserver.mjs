// spielserver.mjs – Etappe 6b4: Der Mehrspieler-Server (Hauptthread).
// Macht nur Netz + Raumverwaltung; je Raum rechnet ein eigener Worker
// (raum-worker.mjs) die Welt mit dem Spielkern.
// Kein Raum-Code mehr (Alex 10.12.): Räume haben einen Namen
// („Raum von <Ersteller>“), wer „Mit Freunden“ wählt sieht die offenen
// Räume und fragt an; der Raummaster lässt herein oder nicht.
// Lauscht auf 127.0.0.1 (Caddy leitet später weiter), Port aus PORT (8790),
// WebSocket unter /ws, GET /gesund liefert JSON (Räume, Spieler, Speicher).
// Protokoll: siehe server/PROTOKOLL.md.
import http from "node:http";
import { randomBytes } from "node:crypto";
import { Worker } from "node:worker_threads";
import { WebSocketServer } from "ws";
import { fileURLToPath } from "node:url";
import { VERSION } from "../spiel/js/version.js";   // Claude 12.12.: Seite und Server müssen denselben Stand haben

const PORT = Number(process.env.PORT || 8790);
const HOST = process.env.HOST || "127.0.0.1";   // Mini-PC: Hausnetz-Adresse, damit der Caddy-Container herankommt (wie hammer)
const WS_PFAD = "/ws";
const MAX_NACHRICHTEN = 4096;                       // Bytes (ws maxPayload)
const MAX_RAEUME = Number(process.env.DW_MAX_RAEUME || 2);
const LEERZEIT_S = Number(process.env.DW_LEERZEIT || 60);   // s bis leerer Raum schließt
// Etappe 6c: Verbindung weg während der Runde
const BOTZEIT_S = Number(process.env.DW_BOTZEIT || 15);          // s bis ein Bot den Drachen übernimmt
// Claude 11.12. (Alex sah Räume, aus denen er längst raus war): Lebenszeichen – alle HERZSCHLAG_MS ein Ping;
// zweimal keine Antwort (Browser antworten selbst) → Verbindung trennen. Sonst hielt eine tote Verbindung
// (Handy weg, Netzwechsel) ihren Platz im Raum stundenlang.
const HERZSCHLAG_MS = Number(process.env.DW_HERZSCHLAG_MS || 15000);
// Claude 11.12. (Alex: Chrome + DuckDuckGo am Handy, App-Wechsel → „komische Effekte“): Verbindung im Raum (vor/nach
// der Runde) weg → der Spieler bleibt LOBBY_GNADE_S mit Name/Team/Raummaster im Raum („Verbindung weg“) und kann
// mit seinem Raum-Schlüssel ohne neue Anfrage zurück (zurueckInRaum). Erst danach wird er entfernt.
const LOBBY_GNADE_S = Number(process.env.DW_LOBBY_GNADE || 90);
const LEERZEIT_RUNDE_S = Number(process.env.DW_LEERZEIT_RUNDE || 120); // s: leerer Raum während der Runde wartet
const CHATPAUSE_MS = Number(process.env.DW_CHATPAUSE ?? 1000);   // Chat-Flutbremse je Spieler (Test: 0)
const MAX_SPIELER = 12;                              // je Raum (6 je Team: so viele Nester)
const MAX_PRO_TEAM = 6;
const MAX_ANFRAGEN = 10;                             // offene Anfragen je Raum
const NACHR_MAX_PRO_SEK = 40;                       // Rate-Limit je Client
const WELT_GRENZE = 800;                            // |x|,|z| (Welt hat R 650, Puffer)
// Claude 12.12. (Sicherheitsprüfung): Grenzen je Besucher. Vorher belegten zwei Verbindungen alle Räume,
// wartende Räume liefen nie ab und beliebig viele Verbindungen von einer Adresse wurden angenommen.
const MAX_VERBINDUNGEN = Number(process.env.DW_MAX_VERBINDUNGEN || 300);       // insgesamt
const MAX_PRO_ADRESSE = Number(process.env.DW_MAX_PRO_ADRESSE || 40);          // je Adresse (Dienst: 10)
const RAEUME_PRO_ADRESSE = Number(process.env.DW_RAEUME_PRO_ADRESSE || MAX_RAEUME);   // eröffnete Räume je Adresse (Dienst: 1)
const RAUM_LEERLAUF_S = Number(process.env.DW_RAUM_LEERLAUF || 1800);          // s: wartender Raum ohne jede Regung schließt
// Hinter Caddy: echte Adresse aus X-Forwarded-For (nur mit DW_PROXY=1 – sonst könnte sie jeder fälschen)
const HINTER_PROXY = process.env.DW_PROXY === "1";
// Erlaubte Herkunft der Seite (kommagetrennt, z. B. https://spiel.example); leer = nicht prüfen (Entwicklung/Tests)
// Mit DW_VERSION_PFLICHT=1 (Dienst) muss jede Seite ihre Version nennen; sonst wird nur eine FALSCHE abgelehnt
// (Test-Clients ohne Angabe bleiben möglich).
const VERSION_PFLICHT = process.env.DW_VERSION_PFLICHT === "1";
const versionFalsch = (n) => (VERSION_PFLICHT ? n.v !== VERSION : (n.v !== undefined && n.v !== VERSION));
const VERSION_TEXT = "Es gibt eine neue Spielversion – bitte die Seite neu laden.";
const ERLAUBTE_HERKUNFT = (process.env.DW_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);

// ---------------------------------------------------------------- Räume
const raeume = new Map();       // id -> Raum (interne Id, kein Code für Menschen)
const connectionen = new Map(); // ws -> {spielerId, raumId, anfrageId, zeitfenster, anzahl}
const raumStatistik = new Map(); // id -> letzte Worker-Statistik

function neuerRaum(masterName, adresse = "") {
  let id = null;
  for (let versuch = 0; versuch < 100 && !id; versuch++) {
    const k = randomBytes(4).toString("hex");
    if (!raeume.has(k)) id = k;
  }
  if (!id) return null;
  const raum = {
    id,
    name: `Raum von ${masterName}`,
    spieler: new Map(),   // spielerId -> {id, ws, name, team, leiter}
    anfragen: new Map(),  // anfrageId -> {id, ws, name}
    zustand: "wartet",    // wartet | laeuft
    einstellungen: { modus: "stadt", dauerMin: 5, ziel: 20, stadtZaehlt: false,
      eiZiel: 3, schwierigkeit: "normal", bots: { art: "keine", plus: 0 },
      botErsatz: true },   // Alex 11.12.: Bot übernimmt bei Verbindungsabbruch – im Raum abschaltbar (opt-out)
    worker: null, seed: 0, leerTimer: null,
    // Etappe 6c:
    chat: [],             // letzte 50 Nachrichten (nur im Speicher)
    letzteWertung: null,  // Ende-Details der letzten Runde ("Letzte Wertung")
    leerTimerRunde: null, // leerer Raum während einer laufenden Runde
    adresse,              // wer ihn eröffnet hat (Grenze „Räume je Adresse“)
    regung: Date.now(),   // letzte Regung (Leerlauf-Grenze wartender Räume)
  };
  raeume.set(id, raum);
  return raum;
}

function teamGroessen(raum) {
  const g = { wasser: 0, feuer: 0 };
  for (const s of raum.spieler.values()) g[s.team]++;
  return g;
}

function kleineresTeam(raum) {
  const g = teamGroessen(raum);
  return g.wasser <= g.feuer ? "wasser" : "feuer";
}

function masterName(raum) {
  return [...raum.spieler.values()].find(s => s.leiter)?.name || "?";
}

/** {t:"raum", id, name, du, leiter, spieler, einstellungen, zustand[, anfragen]}
 *  – anfragen NUR für den Raummaster. */
function raumBild(raum, duId) {
  const leiter = [...raum.spieler.values()].find(s => s.leiter)?.id || null;
  // Etappe 6c: Status je Spieler ("raum" = im Raum, "wertung" = schaut die Wertung an)
  const n = { t: "raum", id: raum.id, name: raum.name, du: duId, zustand: raum.zustand,
    leiter, spieler: [...raum.spieler.values()].map(s => ({ id: s.id, name: s.name, team: s.team, z: s.status })),
    einstellungen: raum.einstellungen };
  if (raum.letzteWertung) n.wertung = raum.letzteWertung;
  if (duId === leiter) n.anfragen = [...raum.anfragen.values()].map(a => ({ id: a.id, name: a.name }));
  return n;
}

function raumAnClients(raum) {
  for (const s of raum.spieler.values()) try { s.ws.send(JSON.stringify(raumBild(raum, s.id))); } catch {}
}

/** raeume{liste} – nur Räume, die auf Mitspieler warten (wartet, nicht voll).
 *  Geht an ALLE, die in keinem Raum sind (Menü „Mit Freunden“). */
function raeumeBild() {
  const liste = [];
  for (const r of raeume.values()) {
    if (r.zustand !== "wartet" || r.spieler.size >= MAX_SPIELER) continue;
    // Claude 11.12.: leerer Raum (schließt gleich) bzw. nur Spieler mit „Verbindung weg“ – nicht anbieten
    if (![...r.spieler.values()].some(x => !x.getrennt)) continue;
    liste.push({ id: r.id, name: r.name, master: masterName(r),
      spieler: r.spieler.size, modus: r.einstellungen.modus, max: MAX_SPIELER });
  }
  return { t: "raeume", liste, v: VERSION };
}

function pusheRaeume() {
  const n = JSON.stringify(raeumeBild());
  for (const [ws, v] of connectionen) {
    if (v.raumId) continue;                       // nur noch in keinem Raum
    try { ws.send(n); } catch {}
  }
}

function sende(ws, nachricht) {
  try { ws.send(JSON.stringify(nachricht)); } catch {}
}
function fehler(ws, text) { sende(ws, { t: "fehler", text }); }

/** Anfrage beim Raummaster einreichen (Client ist in keinem Raum). */
function anfrageStellen(ws, v, raum, name) {
  const id = randomBytes(4).toString("hex");
  raum.anfragen.set(id, { id, ws, name });
  v.anfrageId = id;
  sende(ws, { t: "anfrage", raum: raum.id, raumName: raum.name, name, master: masterName(raum) });
  // Raummaster sieht die neue Anfrage in seinem raum{}-Bild
  const master = [...raum.spieler.values()].find(s => s.leiter);
  if (master) sende(master.ws, raumBild(raum, master.id));
  pusheRaeume();
}

function closeRaum(raum) {
  if (raum.leerTimer) { clearTimeout(raum.leerTimer); raum.leerTimer = null; }
  if (raum.leerTimerRunde) { clearTimeout(raum.leerTimerRunde); raum.leerTimerRunde = null; }
  if (raum.worker) { try { raum.worker.postMessage({ t: "stop" }); } catch {}
    raum.worker.terminate().catch(() => {}); raum.worker = null; }
  // Etappe 6c: Wiederverbindungs-Schlüssel + Bot-Timer verwerfen
  for (const s of raum.spieler.values()) {
    if (s.botTimer) { clearTimeout(s.botTimer); s.botTimer = null; }
    if (s.schluessel) { schlüsselMap.delete(s.schluessel); s.schluessel = null; }
    if (s.trennTimer) { clearTimeout(s.trennTimer); s.trennTimer = null; }
    if (s.raumSchluessel) { raumSchluesselMap.delete(s.raumSchluessel); s.raumSchluessel = null; }
  }
  raeume.delete(raum.id);
  raumStatistik.delete(raum.id);
  // Offene Anfragen erfahren: der Raum wurde aufgelöst
  const mn = masterName(raum);
  for (const a of raum.anfragen.values()) {
    sende(a.ws, { t: "anfrage", raum: raum.id, raumName: raum.name, name: a.name, master: mn, zustand: "aufgeloest" });
    const vc = connectionen.get(a.ws);
    if (vc) vc.anfrageId = null;
  }
  raum.anfragen.clear();
  pusheRaeume();
}

function planeLeerraum(raum) {
  // Alle Spieler weg: Raum schließt nach LEERZEIT_S (Test: DW_LEERZEIT),
  // Worker endet und gibt den Speicher frei.
  if (raum.leerTimer) clearTimeout(raum.leerTimer);
  raum.leerTimer = setTimeout(() => {
    if (raum.spieler.size === 0) closeRaum(raum);
  }, LEERZEIT_S * 1000);
}

// Etappe 6c: Raum während der Runde leer (alle Verbindungen weg) – nicht
// sofort schließen (Wiederverbinden möglich), erst nach LEERZEIT_RUNDE_S.
function planeLeerraumRunde(raum) {
  if (raum.leerTimerRunde) clearTimeout(raum.leerTimerRunde);
  raum.leerTimerRunde = setTimeout(() => {
    raum.leerTimerRunde = null;
    if (raum.zustand === "laeuft" && [...raum.spieler.values()].every(s => s.getrennt)) closeRaum(raum);
  }, LEERZEIT_RUNDE_S * 1000);
}

// Etappe 6c: Wiederverbinden – Schlüssel → {raumId, spielerId} (nur je Runde)
const schlüsselMap = new Map();
const raumSchluesselMap = new Map();   // Raum-Schlüssel (Lobby) → {raumId, spielerId}

/** Claude 11.12. (Alex: „Wer wird neuer Raummaster? Wird gewürfelt?“): nicht gewürfelt – wer am längsten im Raum
 *  ist, und zwar verbunden (nicht „Verbindung weg“). Der Wechsel wird im Chat angesagt. */
function waehleNeuenLeiter(raum) {
  if ([...raum.spieler.values()].some(x => x.leiter)) return;
  const alle = [...raum.spieler.values()];        // Map = Beitrittsreihenfolge
  const naechster = alle.find(x => !x.getrennt && x.ws) || alle[0];
  if (!naechster) return;
  naechster.leiter = true;
  if (!raum.eigenerName) raum.name = `Raum von ${naechster.name}`;      // hieß sonst weiter nach dem, der gegangen ist (24.12.)
  const nachricht = { t: "chat", von: "Raum", text: `${naechster.name} ist jetzt Raummaster.`, zeit: Date.now() };
  raum.chat.push(nachricht);
  if (raum.chat.length > 50) raum.chat.shift();
  for (const x of raum.spieler.values()) if (x.ws) sende(x.ws, nachricht);
}

/** Neuen Raum-Schlüssel ausgeben (alter wird ungültig) und dem Spieler schicken. */
function gibRaumSchluessel(raum, s) {
  if (s.raumSchluessel) raumSchluesselMap.delete(s.raumSchluessel);
  s.raumSchluessel = randomBytes(16).toString("hex");
  raumSchluesselMap.set(s.raumSchluessel, { raumId: raum.id, spielerId: s.id });
  if (s.ws) sende(s.ws, { t: "raumSchluessel", schluessel: s.raumSchluessel });
}
/** Spieler endgültig aus dem Raum nehmen (ohne Verbindung) – Raummaster wandert, leerer Raum schließt später. */
function entferneSpieler(raum, id) {
  const s = raum.spieler.get(id);
  if (!s) return;
  if (s.trennTimer) { clearTimeout(s.trennTimer); s.trennTimer = null; }
  if (s.raumSchluessel) { raumSchluesselMap.delete(s.raumSchluessel); s.raumSchluessel = null; }
  raum.spieler.delete(id);
  if (raum.spieler.size > 0) {
    waehleNeuenLeiter(raum);
    raumAnClients(raum);
  } else {
    planeLeerraum(raum);
  }
  pusheRaeume();
}

/** Etappe 6c: Rundenende (oder Match-Ende beim Ei): Worker beenden, Raum
 *  wieder „wartet“ (steht wieder in der Liste), Wertung merken, alle Spieler
 *  bekommen Status „wertung“ (bis sie „Zurück in den Raum“ klicken). */
function beendeRunde(raum, wertung) {
  if (raum.worker) { try { raum.worker.postMessage({ t: "stop" }); } catch {}
    raum.worker.terminate().catch(() => {}); raum.worker = null; }
  if (raum.leerTimerRunde) { clearTimeout(raum.leerTimerRunde); raum.leerTimerRunde = null; }
  raum.zustand = "wartet";
  raum.letzteWertung = wertung || null;
  // Spieler ohne Verbindung (Abbruch, Bot übernommen) entfernen – ihr
  // Schlüssel ist mit dem Rundenende ungültig.
  for (const [id, s] of [...raum.spieler]) {
    if (s.botTimer) { clearTimeout(s.botTimer); s.botTimer = null; }
    if (s.schluessel) { schlüsselMap.delete(s.schluessel); s.schluessel = null; }
    if (!s.ws) {
      if (s.trennTimer) { clearTimeout(s.trennTimer); s.trennTimer = null; }
      if (s.raumSchluessel) { raumSchluesselMap.delete(s.raumSchluessel); s.raumSchluessel = null; }
      raum.spieler.delete(id);
      continue;
    }
    s.getrennt = false;
    s.status = "wertung";
    s.losDaten = null;
    gibRaumSchluessel(raum, s);
  }
  // Claude 12.12.: niemand mehr da (alle sind vor dem Rundenende gegangen) → Raum schließen. Vorher blieb er
  // als unsichtbarer Geisterraum für immer stehen; nach zweien hieß es „Alle 2 Räume sind belegt“.
  if (raum.spieler.size === 0) { closeRaum(raum); return; }
  raum.regung = Date.now();
  waehleNeuenLeiter(raum);
  raumAnClients(raum);
  pusheRaeume();
}

// ---------------------------------------------------------------- Worker anwerfen
function starteWorker(raum) {
  const e = raum.einstellungen;
  const spieler = [...raum.spieler.values()].map(s => ({ id: s.id, name: s.name, art: s.art, team: s.team }));
  raum.seed = randomBytes(4).readUInt32BE(0) % 1000000;
  raum.worker = new Worker(new URL("./raum-worker.mjs", import.meta.url));
  raum.worker.on("message", (n) => verarbeiteWorkerNachricht(raum, n));
  raum.worker.on("error", (err) => {
    console.error("Raum-Worker:", err && err.stack || err);
    brichRundeAb(raum);
  });
  const dieser = raum.worker;
  raum.worker.on("exit", () => {
    if (raum.worker === dieser && raeume.has(raum.id) && raum.zustand === "laeuft") {
      brichRundeAb(raum);
    }
  });
  raum.worker.postMessage({ t: "start", konfig: {
    seed: raum.seed, modus: e.modus,
    dauer: dauerSek(raum),
    ziel: e.modus === "tdm" ? e.ziel : e.eiZiel,
    stadtZaehlt: e.stadtZaehlt, schwierigkeit: e.schwierigkeit,
    bots: e.bots, spieler } });
  raum.zustand = "laeuft";
}

/** Runde wegen eines Serverfehlers abbrechen: allen Bescheid geben und ihre Verbindung vom Raum lösen (24.12.: sie hing am gelöschten Raum – „Du bist schon in einem Raum“, das Spiel stand still) */
function brichRundeAb(raum) {
  if (!raeume.has(raum.id)) return;
  for (const s of raum.spieler.values()) {
    if (!s.ws) continue;
    sende(s.ws, { t: "entfernt", grund: "fehler" });
    const vc = connectionen.get(s.ws); if (vc) { vc.raumId = null; vc.spielerId = null; }
  }
  closeRaum(raum);
}

/** Runden-Dauer in Sekunden (mit DW_TEST=1 auch kurze Test-Dauern erlaubt). */
function dauerSek(raum) {
  const e = raum.einstellungen;
  return e.modus === "tdm" ? 600 : e.dauerMin * 60;
}

function verarbeiteWorkerNachricht(raum, n) {
  if (n.t === "los") {
    // Etappe 6c: geheimer Schlüssel je Spieler + Verbindung (Wiederverbinden)
    for (const s of raum.spieler.values()) {
      const d = n.drachen.find(x => x.id === s.id);
      if (!d) continue;
      if (s.schluessel) schlüsselMap.delete(s.schluessel);
      s.schluessel = randomBytes(16).toString("hex");
      schlüsselMap.set(s.schluessel, { raumId: raum.id, spielerId: s.id });
      s.losDaten = { seed: raum.seed, modus: raum.einstellungen.modus,
        dauer: dauerSek(raum), dracheId: d.dracheId, team: s.team, art: d.art,
        namen: n.drachen.map(x => [x.dracheId, x.name]) };      // wer welchen Drachen fliegt (Ei-Anzeige, 24.12.)
      sende(s.ws, { t: "los", ...s.losDaten, schluessel: s.schluessel });
    }
  } else if (n.t === "zustand") {
    for (const s of raum.spieler.values()) if (s.ws) sende(s.ws, n);
  } else if (n.t === "ereignis") {
    for (const s of raum.spieler.values()) if (s.ws) sende(s.ws, n);
    // Etappe 6c: Rundenende/Match-Ende → Worker beenden, Raum wieder „wartet“
    if (n.e && n.e.typ === "rundenende") beendeRunde(raum, n.e.details || null);
  } else if (n.t === "startFehler") {
    brichRundeAb(raum);
  } else if (n.t === "statistik") {
    raumStatistik.set(raum.id, n);
  } else if (n.t === "fehler") {
    // nur ins Protokoll (höchstens alle 10 s je Raum) – Einzelheiten gehen die Clients nichts an
    const jetzt = Date.now();
    if (jetzt - (raum.fehlerZeit || 0) > 10000) { raum.fehlerZeit = jetzt; console.error(`Raum ${raum.id}:`, n.text); }
  }
}

// ---------------------------------------------------------------- Eingaben prüfen (nicht vertrauenswürdig!)
// Claude 12.12.: Steuerzeichen, unsichtbare/richtungswechselnde Zeichen und HTML-Zeichen sind in Namen tabu
// (die Seite setzt Namen zwar nur noch als Text ein – doppelt hält besser)
// eslint-disable-next-line no-control-regex, no-misleading-character-class
const NAME_VERBOTEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff\ufff9-\ufffb<>&"'`\\]/;
const NAME_RESERVIERT = ["raum", "server", "system", "du"];
function pruefeName(name) {
  if (typeof name !== "string") return null;
  const n = name.normalize("NFC").trim().replace(/\s+/g, " ");
  if (!n || [...n].length > 16 || n.length > 32) return null;
  if (NAME_VERBOTEN.test(n)) return null;
  if (NAME_RESERVIERT.includes(n.toLowerCase())) return null;
  return n;
}
/** Name im Raum eindeutig machen: „Alex“, „Alex 2“ … (gleiche Namen waren nicht zu unterscheiden) */
function eindeutigerName(raum, name) {
  const belegt = new Set([...raum.spieler.values()].map(s => s.name.toLowerCase()));
  if (!belegt.has(name.toLowerCase())) return name;
  for (let i = 2; i < 99; i++) {
    const k = `${[...name].slice(0, 13).join("")} ${i}`;
    if (!belegt.has(k.toLowerCase())) return k;
  }
  return name;
}
/** Raumname (Alex 11.12.: der Raummaster darf den Raum benennen): 1–28 Zeichen (24.12.: „Raum von “ + 16 Zeichen Name passte nicht in 24), ohne Steuerzeichen. */
function pruefeRaumname(name) {
  if (typeof name !== "string") return null;
  const n = name.normalize("NFC").trim().replace(/\s+/g, " ");
  if (!n || [...n].length > 28 || n.length > 56) return null;
  if (NAME_VERBOTEN.test(n)) return null;
  return n;
}
function zahl(wert, min, max) {
  return typeof wert === "number" && Number.isFinite(wert) && wert >= min && wert <= max;
}
function pruefeLage(l) {
  if (!l || typeof l !== "object") return null;
  if (!Array.isArray(l.pos) || l.pos.length !== 3) return null;
  if (!zahl(l.pos[0], -WELT_GRENZE, WELT_GRENZE) || !zahl(l.pos[1], -10, 600)
      || !zahl(l.pos[2], -WELT_GRENZE, WELT_GRENZE)) return null;
  if (!zahl(l.yaw, -1e4, 1e4) || !zahl(l.pitch, -8, 8) || !zahl(l.roll, -8, 8) || !zahl(l.tempo, 0, 300)) return null;
  return { pos: l.pos.map(v => +v.toFixed(2)), yaw: +l.yaw.toFixed(4), pitch: +l.pitch.toFixed(4),
    roll: +l.roll.toFixed(4), tempo: +Math.min(75, l.tempo).toFixed(1), spucken: l.spucken === true,
    // Etappe 6b3: Zielkreis-Eingabe für den Katapult-Zielmodus (optional)
    vn: Math.max(-1, Math.min(1, Number(l.vn) || 0)),
    vk: Math.max(-1, Math.min(1, Number(l.vk) || 0)),
    // Ausdauer 0..1 (Ringen im Griff, griff.js); fehlt sie, gilt voll
    au: typeof l.au === "number" && Number.isFinite(l.au) ? Math.max(0, Math.min(1, +l.au.toFixed(2))) : 1 };
}

// ---------------------------------------------------------------- HTTP + WebSocket
const httpServer = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/gesund") {
    let spieler = 0;
    const raumeInfo = [];
    for (const r of raeume.values()) {
      spieler += r.spieler.size;
      raumeInfo.push({ id: r.id, name: r.name, zustand: r.zustand, spieler: r.spieler.size,
        statistik: raumStatistik.get(r.id) || null });
    }
    const koerper = JSON.stringify({ ok: true, zeit: new Date().toISOString(),
      raeume: raumeInfo, spieler,
      speicher: { rssMB: Math.round(process.memoryUsage().rss / 1e6),
        worker: raumeInfo.reduce((a, r) => a + (r.statistik ? r.statistik.rssMB : 0), 0) } });
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(koerper);
  } else {
    res.writeHead(404); res.end();
  }
});

const wss = new WebSocketServer({ server: httpServer, path: WS_PFAD, maxPayload: MAX_NACHRICHTEN });

/** Adresse des Besuchers: hinter Caddy der letzte Eintrag aus X-Forwarded-For (den hängt Caddy selbst an). */
function adresseVon(req) {
  if (HINTER_PROXY) {
    const xff = String(req.headers["x-forwarded-for"] || "").split(",").map(s => s.trim()).filter(Boolean);
    if (xff.length) return xff[xff.length - 1].slice(0, 64);
  }
  return (req.socket && req.socket.remoteAddress) || "?";
}
const proAdresse = new Map();   // Adresse -> offene Verbindungen

wss.on("connection", (ws, req) => {
  // Claude 22.12.2026: als ERSTES – auch gleich abgelehnte Verbindungen können noch einen Fehler auslösen (z. B. Rahmen über
  // MAX_NACHRICHTEN). Ohne Empfänger beendet Node den ganzen Server, und alle Runden sind weg.
  ws.on("error", () => {});
  const adresse = adresseVon(req);
  // Herkunft der Seite prüfen (nur wenn DW_ORIGINS gesetzt ist): fremde Seiten sollen den Server nicht fernsteuern
  if (ERLAUBTE_HERKUNFT.length && !ERLAUBTE_HERKUNFT.includes(String(req.headers.origin || ""))) {
    try { ws.close(1008, "Herkunft nicht erlaubt"); } catch {}
    return;
  }
  const offen = proAdresse.get(adresse) || 0;
  if (connectionen.size >= MAX_VERBINDUNGEN || offen >= MAX_PRO_ADRESSE) {
    try { ws.send(JSON.stringify({ t: "fehler", text: "Der Spielserver ist gerade voll – später wieder versuchen." })); } catch {}
    try { ws.close(1013, "voll"); } catch {}
    return;
  }
  proAdresse.set(adresse, offen + 1);
  ws.once("close", () => { const n = (proAdresse.get(adresse) || 1) - 1; if (n > 0) proAdresse.set(adresse, n); else proAdresse.delete(adresse); });
  const verbund = { spielerId: null, raumId: null, anfrageId: null, anfrageRaum: null,
    zeitfenster: Date.now(), anzahl: 0, verpasst: 0, adresse };
  connectionen.set(ws, verbund);
  ws.on("pong", () => { verbund.verpasst = 0; });

  ws.on("message", (daten, isBinary) => {
    try { verarbeiteClientNachricht(ws, daten, isBinary); } catch (err) {
      console.error("Nachricht:", err && err.stack || err);
      fehler(ws, "Serverfehler – bitte noch einmal versuchen.");
    }
  });

  ws.on("close", () => {
    // Etappe 6c: Verbindung während der Runde weg → Drache fliegt heim,
    // nach BOTZEIT_S übernimmt ein Bot; Schlüssel bleibt gültig (Runde läuft).
    const raum = verbund.raumId ? raeume.get(verbund.raumId) : null;
    if (raum && raum.zustand === "laeuft" && raum.worker) {
      const s = raum.spieler.get(verbund.spielerId);
      if (s && s.ws === ws) {
        s.ws = null; s.getrennt = true;
        try { raum.worker.postMessage({ t: "abgeschnitten", id: s.id }); } catch {}
        // Alex 11.12.: abschaltbar – dann fliegt der Drache nur heim und wartet sicher im Nest
        if (raum.einstellungen.botErsatz !== false) s.botTimer = setTimeout(() => {
          s.botTimer = null;
          if (s.getrennt && raum.worker && raum.zustand === "laeuft") {
            try { raum.worker.postMessage({ t: "botUebernehmen", id: s.id }); } catch {}
          }
        }, BOTZEIT_S * 1000);
        if ([...raum.spieler.values()].every(x => x.getrennt)) planeLeerraumRunde(raum);
        connectionen.delete(ws);
        return;
      }
    }
    // Claude 11.12.: im wartenden Raum Gnadenfrist statt sofort entfernen (App-Wechsel am Handy)
    if (raum && raum.zustand === "wartet") {
      const s = raum.spieler.get(verbund.spielerId);
      if (s && s.ws === ws && LOBBY_GNADE_S > 0) {
        s.ws = null; s.getrennt = true; s.status = "weg";
        s.trennTimer = setTimeout(() => { s.trennTimer = null; entferneSpieler(raum, s.id); }, LOBBY_GNADE_S * 1000);
        trenneAnfrage(ws, verbund);
        connectionen.delete(ws);
        raumAnClients(raum);
        pusheRaeume();
        return;
      }
    }
    trenneAnfrage(ws, verbund); verlasseRaum(ws); connectionen.delete(ws); pusheRaeume();
  });
});

// Lebenszeichen (siehe HERZSCHLAG_MS): ohne Antwort auf zwei Pings → trennen (löst „close“ aus)
const herzschlag = setInterval(() => {
  for (const [ws, v] of connectionen) {
    if (v.verpasst >= 2) { try { ws.terminate(); } catch {} continue; }
    v.verpasst++;
    try { ws.ping(); } catch {}
  }
}, HERZSCHLAG_MS);
herzschlag.unref?.();

// Claude 12.12.: wartende Räume ohne jede Regung (Beitritt, Einstellung, Chat, Start …) schließen nach
// RAUM_LEERLAUF_S – sonst hält ein vergessener Tab einen der wenigen Räume beliebig lange besetzt.
const leerlauf = setInterval(() => {
  const jetzt = Date.now();
  for (const raum of [...raeume.values()]) {
    if (raum.zustand !== "wartet" || jetzt - raum.regung < RAUM_LEERLAUF_S * 1000) continue;
    for (const s of raum.spieler.values()) {
      if (!s.ws) continue;
      sende(s.ws, { t: "entfernt", grund: "leerlauf" });
      const vc = connectionen.get(s.ws);
      if (vc) { vc.raumId = null; vc.spielerId = null; }
    }
    closeRaum(raum);
  }
}, 20000);
leerlauf.unref?.();

/** Lagemeldungen (20/s, nach einem Funkloch gebündelt) zählen getrennt – sonst verdrängten sie Abheben, Greifen und Ringen */
function lageLimitet(v) { const j = Date.now(); if (j - (v.lageFenster || 0) >= 1000) { v.lageFenster = j; v.lageZahl = 0; } return ++v.lageZahl > NACHR_MAX_PRO_SEK; }
function rateLimitet(ws) {
  const v = connectionen.get(ws);
  const jetzt = Date.now();
  if (jetzt - v.zeitfenster >= 1000) { v.zeitfenster = jetzt; v.anzahl = 0; }
  v.anzahl++;
  return v.anzahl > NACHR_MAX_PRO_SEK;   // Rest verwerfen (still)
}

/** Alte Verbindung eines Spielers ablösen, der sich mit seinem Schlüssel neu meldet (Code 4001: der Client holt sie nicht zurück). */
function loeseAlteVerbindung(s) {
  const alt = s.ws, v = connectionen.get(alt);
  if (v) { v.raumId = null; v.spielerId = null; }   // ihr „close“ betrifft den Spieler nicht mehr
  s.ws = null; s.getrennt = true;
  try { alt.close(4001, "abgelöst"); } catch {}
  setTimeout(() => { try { alt.terminate(); } catch {} }, 2000).unref();
}

/** Offene Anfrage dieses Clients zurücknehmen (Connection stirbt oder Beitritt). */
function trenneAnfrage(ws, v) {
  if (!v.anfrageId || !v.anfrageRaum) return;
  const raum = raeume.get(v.anfrageRaum);
  // Claude 11.12.: Id VOR dem Zurücksetzen merken – vorher wurde mit null gelöscht, die Anfrage blieb beim
  // Raummaster stehen, obwohl der Anfragende längst weg war
  const anfrageId = v.anfrageId;
  v.anfrageId = null; v.anfrageRaum = null;
  if (!raum) return;
  if (raum.anfragen.delete(anfrageId)) {
    const master = [...raum.spieler.values()].find(s => s.leiter);
    if (master) sende(master.ws, raumBild(raum, master.id));
  }
}

function verlasseRaum(ws) {
  const v = connectionen.get(ws);
  if (!v || !v.raumId) return;
  const raum = raeume.get(v.raumId);
  if (!raum) return;
  const warErstellerLeer = raum.spieler.size === 1;
  const war = raum.spieler.get(v.spielerId);
  if (war) {
    if (war.botTimer) { clearTimeout(war.botTimer); war.botTimer = null; }
    if (war.schluessel) { schlüsselMap.delete(war.schluessel); war.schluessel = null; }
    if (war.trennTimer) { clearTimeout(war.trennTimer); war.trennTimer = null; }
    if (war.raumSchluessel) { raumSchluesselMap.delete(war.raumSchluessel); war.raumSchluessel = null; }
  }
  raum.spieler.delete(v.spielerId);
  // Claude 11.12. (Alex): bewusstes Verlassen während der Runde wie ein Abbruch behandeln – je nach Raumeinstellung
  // „Bot bei Abbruch“ übernimmt die KI den Drachen (vorher saß er unverwundbar im Nest, das Team in Unterzahl)
  const mitBot = raum.zustand === "laeuft" && raum.einstellungen.botErsatz !== false;
  if (raum.worker) try { raum.worker.postMessage({ t: "verlassen", id: v.spielerId, bot: mitBot }); } catch {}
  // Claude 11.12. (Alex: „bin über ‚verlassen‘ raus, aber ‚Du bist schon in einem Raum‘“): die Verbindung gehört
  // jetzt zu KEINEM Raum mehr – vorher blieb raumId stehen: keine Raumliste mehr (pusheRaeume überspringt
  // Verbindungen im Raum) und Erstellen/Anfragen wurde abgelehnt, bis die Seite neu geladen war.
  v.raumId = null;
  v.spielerId = null;
  if (ws.readyState === 1) sende(ws, raeumeBild());
  if (raum.spieler.size > 0) {
    // Raummaster wandern, wenn er geht – offene Anfragen bleiben bei ihm
    waehleNeuenLeiter(raum);
    raumAnClients(raum);
    pusheRaeume();
    // Claude 12.12.: sind nur noch Spieler ohne Verbindung übrig, läuft dieselbe Frist wie beim leeren Raum
    if (raum.zustand === "laeuft" && [...raum.spieler.values()].every(x => x.getrennt)) planeLeerraumRunde(raum);
  } else if (raum.zustand === "laeuft") {
    closeRaum(raum);      // Alle sind bewusst gegangen – niemand kann zurück. Der Raum rechnete noch 2 min weiter und belegte einen der wenigen Plätze (24.12.)
  } else {
    if (warErstellerLeer) pusheRaeume();
    planeLeerraum(raum);   // Raum schließt nach LEERZEIT_S (Worker bleibt bis dahin)
  }
}

function verarbeiteClientNachricht(ws, daten, binary) {
  { const g = connectionen.get(ws), j = Date.now(); if (j - (g.grobFenster || 0) >= 1000) { g.grobFenster = j; g.grobZahl = 0; } if (++g.grobZahl > NACHR_MAX_PRO_SEK * 3) return; }      // Flut: gar nicht erst lesen
  if (binary && typeof daten !== "string") daten = daten.toString("utf8");
  let n;
  try { n = JSON.parse(daten); } catch { return fehler(ws, "Nachricht ist kein gültiges JSON."); }
  if (!n || typeof n !== "object" || typeof n.t !== "string") return fehler(ws, "Unbekanntes Nachrichtenformat.");
  const v = connectionen.get(ws);
  if (n.t === "lage" ? lageLimitet(v) : rateLimitet(ws)) return;                       // zu viele Nachrichten: verwerfen
  // Nur mit DW_TEST=1 (test/rueckkehr.mjs): Verbindungsabbruch auslösen wie ein schlafendes Handy
  if (n.t === "testTrennen" && process.env.DW_TEST === "1") { ws.terminate(); return; }
  switch (n.t) {
    case "erstelle": {
      if (versionFalsch(n)) return sende(ws, { t: "fehler", text: VERSION_TEXT, neuladen: true });
      if (v.raumId) return fehler(ws, "Du bist schon in einem Raum.");
      // Claude 24.12.: Leere Räume warten bis zu 60 s aufs Schließen. Wer seinen verließ und gleich einen neuen wollte, las „erst diesen schließen“ –
      // was gar nicht ging. Ein leerer wartender Raum macht jetzt sofort Platz.
      for (const r of [...raeume.values()]) if (r.zustand === "wartet" && (r.spieler.size === 0 || (r.adresse === v.adresse && [...r.spieler.values()].every(s => s.getrennt)))) closeRaum(r);      // … auch der eigene, aus dem man durch Neuladen herausgefallen ist
      if (raeume.size >= MAX_RAEUME) return fehler(ws, `Alle ${MAX_RAEUME} Räume sind belegt – später wieder versuchen.`);
      const name = pruefeName(n.name);
      if (!name) return fehler(ws, "Dieser Name geht nicht: 1–16 Zeichen, ohne < > & \" ' ` und \\, und nicht „Raum“, „Server“, „System“ oder „Du“.");
      // Es zählen nur Räume, in denen noch jemand von diesem Anschluss sitzt (sonst sperrte ein längst weitergegebener Raum den Eröffner aus)
      const vonHier = (r) => r.adresse === v.adresse && [...r.spieler.values()].some(s => s.getrennt || connectionen.get(s.ws)?.adresse === v.adresse);
      if ([...raeume.values()].filter(vonHier).length >= RAEUME_PRO_ADRESSE) {
        return fehler(ws, "Von deinem Anschluss gibt es schon einen offenen Raum – frag dort an oder verlasse ihn zuerst.");
      }
      const raum = neuerRaum(name, v.adresse);
      if (!raum) return fehler(ws, "Räume fehlen.");
      // Claude 11.12.: offene Anfrage woanders zurücknehmen – sonst konnte deren Raummaster annehmen und man
      // stand in zwei Räumen
      trenneAnfrage(ws, v);
      joine(ws, v, raum, name);
      break;
    }
    case "liste": {
      // Raumliste (sofort) – der Client öffnet damit „Mit Freunden“
      sende(ws, raeumeBild());
      break;
    }
    case "anfragen": {
      // Anfrage beim Raummaster stellen (Client steht in keinem Raum)
      if (versionFalsch(n)) return sende(ws, { t: "fehler", text: VERSION_TEXT, neuladen: true });
      if (v.raumId) return fehler(ws, "Du bist schon in einem Raum.");
      const raum = raeume.get(typeof n.raum === "string" ? n.raum : "");
      if (!raum || raum.zustand !== "wartet") return fehler(ws, "Raum nicht gefunden.");
      if (raum.spieler.size >= MAX_SPIELER) return fehler(ws, "Der Raum ist voll (12 Spieler).");
      const name = pruefeName(n.name);
      if (!name) return fehler(ws, "Dieser Name geht nicht: 1–16 Zeichen, ohne < > & \" ' ` und \\, und nicht „Raum“, „Server“, „System“ oder „Du“.");
      if (v.anfrageId) return fehler(ws, "Du hast schon eine offene Anfrage – erst zurücknehmen.");
      if (raum.anfragen.size >= MAX_ANFRAGEN) return fehler(ws, "Der Raum nimmt gerade keine weiteren Anfragen an.");
      anfrageStellen(ws, v, raum, name);
      v.anfrageRaum = raum.id;
      break;
    }
    case "anfrageZurueck": {
      if (!v.anfrageId || !v.anfrageRaum) return;
      const raum = raeume.get(v.anfrageRaum);
      v.anfrageId = null; v.anfrageRaum = null;
      if (!raum) return;
      if (raum.anfragen.size === 0) return;
      // Id rausuchen: wir verlieren sie – also über ws finden
      for (const [id, a] of raum.anfragen) {
        if (a.ws === ws) {
          raum.anfragen.delete(id);
          const master = [...raum.spieler.values()].find(s => s.leiter);
          if (master) sende(master.ws, raumBild(raum, master.id));
          break;
        }
      }
      break;
    }
    case "wieder": {
      // Etappe 6c: Wiederverbinden während der Runde (geheimer Schlüssel)
      if (v.raumId) return fehler(ws, "Du bist schon in einem Raum.");
      const sc = typeof n.schluessel === "string" ? n.schluessel : "";
      const eintrag = schlüsselMap.get(sc);
      const raum = eintrag ? raeume.get(eintrag.raumId) : null;
      const s = raum && eintrag ? raum.spieler.get(eintrag.spielerId) : null;
      if (!raum || raum.zustand !== "laeuft" || !raum.worker || !s) {
        return fehler(ws, "Die Runde ist inzwischen vorbei (Schlüssel abgelaufen).");
      }
      // Claude 22.12.: Den Abriss merkt der Server erst nach bis zu ~45 s (Lebenszeichen). Der geheime Schlüssel beweist, dass es
      // derselbe Spieler ist – die alte Verbindung wird abgelöst statt der Rückkehrer abgewiesen (er verlor sonst die Runde)
      if (s.ws) { loeseAlteVerbindung(s); try { raum.worker.postMessage({ t: "abgeschnitten", id: s.id }); } catch {} }
      if (s.botTimer) { clearTimeout(s.botTimer); s.botTimer = null; }
      if (raum.leerTimerRunde) { clearTimeout(raum.leerTimerRunde); raum.leerTimerRunde = null; }
      s.ws = ws; s.getrennt = false;
      v.spielerId = s.id; v.raumId = raum.id;
      try { raum.worker.postMessage({ t: "wiedergekommen", id: s.id }); } catch {}
      sende(ws, { t: "los", ...s.losDaten, schluessel: s.schluessel, wieder: true });
      sende(ws, { t: "chat", verlauf: raum.chat.slice() });
      break;
    }
    case "zurueckInRaum": {
      // Claude 11.12.: nach Verbindungsabbruch im wartenden Raum ohne neue Anfrage zurück (Raum-Schlüssel)
      if (v.raumId) return fehler(ws, "Du bist schon in einem Raum.");
      const sc = typeof n.schluessel === "string" ? n.schluessel : "";
      const e = raumSchluesselMap.get(sc);
      const raum = e ? raeume.get(e.raumId) : null;
      const s = raum ? raum.spieler.get(e.spielerId) : null;
      if (!raum || !s || raum.zustand !== "wartet") {
        sende(ws, { t: "raumWeg" });
        return;
      }
      if (s.ws) loeseAlteVerbindung(s);   // wie bei „wieder“ (22.12.)
      if (s.trennTimer) { clearTimeout(s.trennTimer); s.trennTimer = null; }
      if (raum.leerTimer) { clearTimeout(raum.leerTimer); raum.leerTimer = null; }
      trenneAnfrage(ws, v);
      s.ws = ws; s.getrennt = false; s.status = "raum";
      v.spielerId = s.id; v.raumId = raum.id;
      sende(ws, { t: "chat", verlauf: raum.chat.slice() });
      raumAnClients(raum);
      gibRaumSchluessel(raum, s);
      pusheRaeume();
      break;
    }
    default: {
      const raum = v.raumId ? raeume.get(v.raumId) : null;
      if (!raum) return n.t === "verlassen" ? undefined : fehler(ws, "Du bist in keinem Raum.");
      const du = raum.spieler.get(v.spielerId);
      if (!du) return;
      if (n.t !== "lage") raum.regung = Date.now();
      const master = du.leiter;
      switch (n.t) {
        case "annehmen": {
          // Nur Raummaster; n.spieler = Id der Anfrage
          if (!master) return fehler(ws, "Nur der Raummaster kann Anfragen annehmen.");
          if (raum.zustand === "laeuft") return fehler(ws, "Runde läuft.");
          const a = raum.anfragen.get(typeof n.spieler === "string" ? n.spieler : "");
          if (!a) return fehler(ws, "Anfrage nicht mehr vorhanden.");
          if (raum.spieler.size >= MAX_SPIELER) return fehler(ws, "Der Raum ist voll (12 Spieler).");
          raum.anfragen.delete(a.id);
          // Der Anfragende tritt bei (kleineres Team)
          const vc = connectionen.get(a.ws);
          if (vc && vc.raumId) return fehler(ws, "Der Spieler ist inzwischen in einem anderen Raum.");   // Absicherung
          if (vc) { vc.anfrageId = null; vc.anfrageRaum = null; joine(a.ws, vc, raum, a.name); }
          raumAnClients(raum);
          pusheRaeume();
          break;
        }
        case "ablehnen": {
          // Nur Raummaster; n.spieler = Id der Anfrage
          if (!master) return fehler(ws, "Nur der Raummaster kann Anfragen ablehnen.");
          const id = typeof n.spieler === "string" ? n.spieler : "";
          const a = raum.anfragen.get(id);
          if (!a) return fehler(ws, "Anfrage nicht mehr vorhanden.");
          raum.anfragen.delete(id);
          { const vc = connectionen.get(a.ws); if (vc) { vc.anfrageId = null; vc.anfrageRaum = null; } }      // sonst konnte der Gast nirgends mehr anfragen
          sende(a.ws, { t: "anfrage", raum: raum.id, raumName: raum.name, name: a.name, master: du.name, zustand: "abgelehnt" });
          raumAnClients(raum);
          pusheRaeume();
          break;
        }
        case "entfernen": {
          // Nur Raummaster; n.spieler = Id eines Mitspielers (nicht des Masters selbst)
          if (!master) return fehler(ws, "Nur der Raummaster kann Spieler entfernen.");
          const ziel = raum.spieler.get(typeof n.spieler === "string" ? n.spieler : "");
          if (!ziel || ziel === du) return fehler(ws, "Spieler nicht gefunden.");
          if (ziel.botTimer) { clearTimeout(ziel.botTimer); ziel.botTimer = null; }
          if (ziel.schluessel) { schlüsselMap.delete(ziel.schluessel); ziel.schluessel = null; }
          if (ziel.trennTimer) { clearTimeout(ziel.trennTimer); ziel.trennTimer = null; }
          if (ziel.raumSchluessel) { raumSchluesselMap.delete(ziel.raumSchluessel); ziel.raumSchluessel = null; }
          raum.spieler.delete(ziel.id);
          if (raum.worker) try { raum.worker.postMessage({ t: "verlassen", id: ziel.id }); } catch {}
          sende(ziel.ws, { t: "entfernt" });
          // Claude 11.12.: wie beim Verlassen – die Verbindung des Entfernten gehört zu keinem Raum mehr
          const vz = ziel.ws ? connectionen.get(ziel.ws) : null;
          if (vz) { vz.raumId = null; vz.spielerId = null; sende(ziel.ws, raeumeBild()); }
          if (raum.spieler.size > 0) { raumAnClients(raum); pusheRaeume(); }
          else if (raum.zustand === "laeuft") closeRaum(raum);
          break;
        }
        case "team": {
          if (raum.zustand === "laeuft") return fehler(ws, "Runde läuft.");
          if (n.team !== "wasser" && n.team !== "feuer") return fehler(ws, "Team muss wasser oder feuer sein.");
          if (teamGroessen(raum)[n.team] >= MAX_PRO_TEAM) return fehler(ws, "Dieses Team ist voll (6).");
          du.team = n.team; du.art = n.team;
          raumAnClients(raum);
          break;
        }
        case "raumname": {
          if (!master) return fehler(ws, "Nur der Raummaster darf den Raum umbenennen.");
          const neu = pruefeRaumname(n.name);
          if (!neu) return fehler(ws, "Raumname: 1–28 Zeichen, ohne < > & \" ' ` und \\.");
          raum.name = neu; raum.eigenerName = true;
          raumAnClients(raum);
          pusheRaeume();
          break;
        }
        case "einstellungen": {
          if (!master) return fehler(ws, "Nur der Raummaster darf Einstellungen ändern.");
          if (raum.zustand === "laeuft") return fehler(ws, "Runde läuft.");
          const e = raum.einstellungen;
          if (n.modus !== undefined) {
            if (!["stadt", "tdm", "ei"].includes(n.modus)) return fehler(ws, "Modus muss stadt, tdm oder ei sein.");
            e.modus = n.modus;
          }
          if (n.dauerMin !== undefined) {
            // Mit DW_TEST=1 sind auch kurze Test-Dauern erlaubt (pi-tests 50/51)
            const erlaubt = process.env.DW_TEST === "1"
              ? [0.25, 0.5, 1, 5, 10, 15, 20, 30] : [5, 10, 15, 20, 30];
            if (!erlaubt.includes(n.dauerMin)) return fehler(ws, "Rundenlänge: 5, 10, 15, 20 oder 30 Minuten.");
            e.dauerMin = n.dauerMin;
          }
          if (n.ziel !== undefined && zahl(n.ziel, 1, 99)) e.ziel = Math.round(n.ziel);
          if (n.stadtZaehlt !== undefined) e.stadtZaehlt = !!n.stadtZaehlt;
          if (n.eiZiel !== undefined && zahl(n.eiZiel, 1, 9)) e.eiZiel = Math.round(n.eiZiel);
          if (n.botErsatz !== undefined) e.botErsatz = !!n.botErsatz;
          if (n.schwierigkeit !== undefined) {
            if (!["leicht", "normal", "schwer"].includes(n.schwierigkeit)) return fehler(ws, "Unbekannte Schwierigkeit.");
            e.schwierigkeit = n.schwierigkeit;
          }
          if (n.bots !== undefined) {
            const b = n.bots;
            if (!b || !["keine", "gleich", "gleichPlus"].includes(b.art)) return fehler(ws, "Bots: keine, gleich oder gleichPlus.");
            e.bots = { art: b.art, plus: Math.min(3, Math.max(0, Math.round(Number(b.plus) || 0))) };
          }
          raumAnClients(raum);
          pusheRaeume();   // Modus steht in der Raumliste
          break;
        }
        case "start": {
          if (!master) return fehler(ws, "Nur der Raummaster kann starten.");
          if (raum.zustand === "laeuft") return fehler(ws, "Runde läuft schon.");
          if (raum.spieler.size < 1) return;
          // Claude 11.12.: Spieler mit „Verbindung weg“ fliegen nicht mit – sie verlieren ihren Platz
          for (const x of [...raum.spieler.values()]) if (x.getrennt && !x.ws) entferneSpieler(raum, x.id);
          if (raum.spieler.size < 1) return;
          const g = teamGroessen(raum);
          if (g.wasser > MAX_PRO_TEAM || g.feuer > MAX_PRO_TEAM) return fehler(ws, "Zu viele Drachen in einem Team (max. 6).");
          // Beide Teams brauchen mindestens einen Drachen – aber nur, wenn
          // keine Bots auffüllen (Etappe 6b3: „gleich“/„gleich + N“ füllen
          // ein leeres Team mit Bots, z. B. zwei Freunde gegen 3 Bots)
          const botsArt = raum.einstellungen.bots ? raum.einstellungen.bots.art : "keine";
          if (botsArt === "keine" && (g.wasser === 0 || g.feuer === 0)) {
            return fehler(ws, "Beide Teams brauchen mindestens einen Spieler (oder Bots „gleich“/„gleich + N“).");
          }
          for (const s of raum.spieler.values()) { s.art = s.team; s.status = "raum"; }
          for (const a of raum.anfragen.values()) { const vc = connectionen.get(a.ws); if (vc) { vc.anfrageId = null; vc.anfrageRaum = null; } sende(a.ws, { t: "anfrage", raum: raum.id, raumName: raum.name, name: a.name, master: du.name, zustand: "gestartet" }); }
          raum.anfragen.clear();   // nach Start niemandem mehr beitreten (6c)
          starteWorker(raum);
          raumAnClients(raum);
          pusheRaeume();           // laufende Runde steht nicht mehr in der Liste
          break;
        }
        case "lage": {
          if (raum.zustand !== "laeuft" || !raum.worker) return;
          const lage = pruefeLage(n);
          if (!lage) return;   // kaputte Lage: still verwerfen (kommt 20×/s)
          raum.worker.postMessage({ t: "lage", id: du.id, ...lage });
          break;
        }
        case "abheben": {
          if (raum.worker) raum.worker.postMessage({ t: "abheben", id: du.id });
          break;
        }
        case "greif": {
          // Greifen: zupacken oder loslassen, höchstens 25 je Sekunde, sonst still verworfen
          const j = Date.now(); if (j - (du.letzterGriff || 0) < 40) return; du.letzterGriff = j;
          if (raum.zustand === "laeuft" && raum.worker) raum.worker.postMessage({ t: "greif", id: du.id });
          break;
        }
        case "ringen": {
          // Ringen im Griff: s = -1/1 Rolle links/rechts, für Befreien wie Festhalten
          if (![1, -1, 2, -2].includes(n.s)) return;      // ±2 = sich aus dem Strahlenduell losreißen (duell.js)
          const j = Date.now(); du.ringGut = Math.min(5, (du.ringGut ?? 5) + (j - (du.letztesRingen || j)) * 0.02); du.letztesRingen = j; if (du.ringGut < 1) return; du.ringGut--;      // 20/s auf Dauer, kurze Schwälle durch Netz-Zittern erlaubt
          if (raum.zustand === "laeuft" && raum.worker) raum.worker.postMessage({ t: "ringen", id: du.id, s: n.s });
          break;
        }
        case "spass": {
          // Schaf/Bewohner hochnehmen oder loslassen (nur Bild): geprüft und an den Raum weitergereicht, höchstens 5 je Sekunde
          const j = Date.now(), k = n.an ? "letzterSpass" : "letzterSpassAus"; if (j - (du[k] || 0) < 200) return; du[k] = j;
          if ((n.wer !== "schaf" && n.wer !== "mensch") || !Number.isInteger(n.i) || n.i < 0 || n.i > 99) return;
          const v = Array.isArray(n.v) && n.v.length === 3 && n.v.every(x => typeof x === "number" && Number.isFinite(x) && Math.abs(x) <= 80) ? n.v : undefined;
          if (raum.zustand === "laeuft" && raum.worker) raum.worker.postMessage({ t: "spass", id: du.id, wer: n.wer, i: n.i, an: n.an === true, v });
          break;
        }
        case "tornadoRuf": {
          if (raum.zustand === "laeuft" && raum.worker) raum.worker.postMessage({ t: "tornadoRuf", id: du.id });
          break;
        }
        case "verlassen": {
          verlasseRaum(ws);
          break;
        }
        case "chat": {
          // Etappe 6c: Chat im Raum (und auf dem Endbildschirm)
          const roh = typeof n.text === "string" ? n.text : "";
          // eslint-disable-next-line no-control-regex
          const text = roh.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200);
          if (!text) return fehler(ws, "Nachricht fehlt (1–200 Zeichen)." );
          const jetzt = Date.now();
          if (jetzt - (du.letzteChat || 0) < CHATPAUSE_MS) {
            return fehler(ws, "Langsamer – höchstens eine Nachricht pro Sekunde.");
          }
          du.letzteChat = jetzt;
          const nachricht = { t: "chat", von: du.name, text, zeit: jetzt };
          raum.chat.push(nachricht);
          if (raum.chat.length > 50) raum.chat.shift();
          for (const s of raum.spieler.values()) if (s.ws) sende(s.ws, nachricht);
          break;
        }
        case "zurueck": {
          // Etappe 6c: „Zurück in den Raum“ vom Endbildschirm (nur zwischen den Runden)
          if (raum.zustand !== "wartet") return fehler(ws, "Die Runde läuft schon.");
          du.status = "raum";
          sende(ws, raumBild(raum, du.id));
          raumAnClients(raum);
          break;
        }
        case "testTornado":
        case "testFeuere": {
          // Nur mit DW_TEST=1 (pi-tests/51): Tornado/Feuerball im Raum auslösen
          if (process.env.DW_TEST !== "1" || !raum.worker) return;
          if (n.t === "testTornado" && n.art !== "wasser" && n.art !== "feuer") return;
          raum.worker.postMessage({ t: n.t, art: n.art, x: Number(n.x) || 0, z: Number(n.z) || 0 });
          break;
        }
        default: fehler(ws, "Unbekannte Nachricht: " + String(n.t).slice(0, 20));
      }
    }
  }
}

function joine(ws, v, raum, name) {
  name = eindeutigerName(raum, name);
  raum.regung = Date.now();
  const id = randomBytes(4).toString("hex");
  const team = kleineresTeam(raum);
  // Etappe 6c: Status je Spieler ("raum" / "wertung")
  const spieler = { id, ws, name, team, art: team, leiter: raum.spieler.size === 0,
    status: "raum", schluessel: null, getrennt: false, botTimer: null, letzteChat: 0, losDaten: null };
  raum.spieler.set(id, spieler);
  v.spielerId = id; v.raumId = raum.id;
  if (raum.leerTimer) { clearTimeout(raum.leerTimer); raum.leerTimer = null; }
  sende(ws, raumBild(raum, id));
  gibRaumSchluessel(raum, spieler);
  sende(ws, { t: "chat", verlauf: raum.chat.slice() });
  for (const s of raum.spieler.values()) if (s.ws !== ws) sende(s.ws, raumBild(raum, s.id));
  pusheRaeume();
}

httpServer.listen(PORT, HOST, () => {
  console.log(`Drachenwacht-Server auf http://${HOST}:${PORT} (WS ${WS_PFAD}, max. ${MAX_RAEUME} Räume, Version ${VERSION})`);
});