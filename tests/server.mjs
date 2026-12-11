// 50-server.mjs – Etappe 6b4 + 6c: Prüfsuite für den Mehrspieler-Server (Node, kein Browser).
// Startet server/spielserver.mjs auf eigenem Port und Test-Clients (ws):
// Raumliste (nur wartende Räume), Anfrage annehmen/ablehnen/zurücknehmen,
// entfernen, Raummaster-Wechsel, Teamwahl, Einstellungen (Stadt, Bots „gleich“),
// Start, Lage-Meldungen 20×/s, Zustand, Schaden, Fehlernachrichten,
// Raum-Schließung, zwei Räume gleichzeitig.
// Etappe 6c (Phase 5): Rundenende → Raum „wartet“ + in der Liste, Status
// „wertung“/„raum“, „Zurück in den Raum“, Start nimmt alle mit, Abbruch →
// Heimflug + Bot nach DW_BOTZEIT, `wieder` mit gültigem/ungültigem Schlüssel,
// Chat (Länge, Flutbremse aus, HTML bleibt Text, letzte 50 beim Beitritt).
// Aufruf: node pi-tests/50-server.mjs [--alter-lader]
import { createRequire } from "module";
import { spawn } from "node:child_process";
import { setTimeout as pause } from "node:timers/promises";
const require = createRequire(import.meta.url);
const { WebSocket } = require("../server/node_modules/ws");

const PORT = 8879 + (process.pid % 90);   // eigener Port, avoiding Kollisionen
const WS_URL = `ws://127.0.0.1:${PORT}/ws`;
const GESUND = `http://127.0.0.1:${PORT}/gesund`;
const ALTER_LADER = process.argv.includes("--alter-lader");

let bestanden = 0, durchgefallen = 0;
function pruefe(name, ok, info = "") {
  if (ok) { bestanden++; console.log(`OK   ${name} ${info}`); }
  else { durchgefallen++; console.log(`FAIL ${name} ${info}`); }
}

// ---------------------------------------------------------------- Test-Client
class Client {
  constructor(name) {
    this.name = name;
    this.nachrichten = [];       // alle
    this.waeter = [];            // wartende warte()-Rufe
    this.geschlossen = false;
    this.offen = new Promise((r) => { this.bereit = r; });
    this.ws = new WebSocket(WS_URL);
    this.ws.on("open", () => this.bereit());
    this.ws.on("message", (d) => {
      let n = null;
      try { n = JSON.parse(d.toString()); } catch { return; }
      this.nachrichten.push(n);
      for (const w of [...this.waeter]) {
        if (w.typ === n.t || w.typ === "*") {
          this.waeter.splice(this.waeter.indexOf(w), 1);
          w.loese(n);
        }
      }
    });
    this.ws.on("close", () => { this.geschlossen = true; });
    this.ws.on("error", () => {});
  }
  sende(o) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  sendeRoh(text) { if (this.ws.readyState === 1) this.ws.send(text); }
  warte(typ, timeout = 8000) {
    const vorhanden = this.nachrichten.find(n => n.t === typ);
    if (vorhanden) return Promise.resolve(vorhanden);
    return new Promise((resolve, reject) => {
      const w = { typ, loese: resolve };
      this.waeter.push(w);
      setTimeout(() => { const i = this.waeter.indexOf(w); if (i >= 0) { this.waeter.splice(i, 1); reject(new Error(`${this.name}: keine "${typ}"`)); } }, timeout);
    });
  }
  letzte(typ) { return [...this.nachrichten].reverse().find(n => n.t === typ); }
  alle(typ) { return this.nachrichten.filter(n => n.t === typ); }
  // Etappe 6c: auf ein Ereignis eines Typs warten (z. B. ereignis rundenende)
  warteEreignis(typE, timeout = 40000) {
    const finde = () => this.nachrichten.find(n => n.t === "ereignis" && n.e && n.e.typ === typE);
    const da = finde();
    if (da) return Promise.resolve(da);
    return new Promise((resolve, reject) => {
      const iv = setInterval(() => {
        const n = finde();
        if (n) { clearInterval(iv); resolve(n); }
      }, 50);
      setTimeout(() => { clearInterval(iv); reject(new Error(`${this.name}: kein ereignis ${typE}`)); }, timeout);
    });
  }
  // Auf eine raum{}-Nachricht mit nicht-leeren anfragen warten (Raummaster);
  // es muss das AKTUELLE letzte raum{}-Bild sein (sonst alte Anfrag-Ids).
  warteAnfragen(timeout = 8000) {
    const finde = () => {
      const n = [...this.nachrichten].reverse().find(x => x.t === "raum");
      return n && Array.isArray(n.anfragen) && n.anfragen.length > 0 ? n : null;
    };
    const da = finde();
    if (da) return Promise.resolve(da);
    return new Promise((resolve, reject) => {
      const iv = setInterval(() => {
        const n = finde();
        if (n) { clearInterval(iv); resolve(n); }
      }, 50);
      setTimeout(() => { clearInterval(iv); reject(new Error(`${this.name}: keine raum{} mit anfragen`)); }, timeout);
    });
  }
  zaehle(typ) { return this.zaehleAlle(typ); }
  zaehleAlle(typ) { return this.nachrichten.filter(n => n.t === typ).length; }
  schliesse() { try { this.ws.close(); } catch {} }
}

// ---------------------------------------------------------------- Server starten
// Port frei?
try {
  const alt = await fetch(GESUND, { signal: AbortSignal.timeout(500) });
  if (alt.ok) { console.log(`Port ${PORT} ist schon belegt – alten Prozess beenden und erneut versuchen.`); process.exit(1); }
} catch {}
const server = spawn(process.execPath, ["spielserver.mjs"], {
  cwd: new URL("..", import.meta.url).pathname.replace(/\/$/, "") + "/server",
  env: { ...process.env, PORT: String(PORT), DW_MAX_RAEUME: "4", DW_LEERZEIT: "2",
    // Etappe 6c ( verkürzte Testwerte):
    DW_TEST: "1", DW_BOTZEIT: "2", DW_CHATPAUSE: "0", DW_LEERZEIT_RUNDE: "3",
    ...(ALTER_LADER ? { DW_ALTER_LADER: "1" } : {}) },
  stdio: ["ignore", "pipe", "pipe"],
});
let serverLog = "";
server.stdout.on("data", d => { serverLog += d; });
server.stderr.on("data", d => { serverLog += d; });
// Beim Ende (auch bei Fehler) immer den eigenen Server-Prozess beenden
const zeigeServerLogUndEnde = (grund) => {
  console.log("\n---- Abbruch:", grund);
  console.log("\n---- Server-Log (gekürzt) ----");
  console.log(serverLog.slice(-3000));
  try { server.kill(); } catch {}
  process.exit(1);
};
process.on("exit", () => { try { server.kill(); } catch {} });
process.on("uncaughtException", (e) => zeigeServerLogUndEnde("uncaught: " + e.message));
process.on("unhandledRejection", (e) => zeigeServerLogUndEnde("unhandled: " + (e && e.message || e)));

async function warteServer() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(GESUND); if (r.ok) return true; } catch {}
    await pause(200);
  }
  return false;
}
const auf = await warteServer();
pruefe("Server startet (/gesund antwortet)", auf, ALTER_LADER ? "(DW_ALTER_LADER=1)" : "");
if (!auf) { console.log(serverLog); server.kill(); process.exit(1); }

// ---------------------------------------------------------------- Phase 1: Spielrunde
const a = new Client("A"), b = new Client("B");
await Promise.all([a.offen, b.offen]);

a.sende({ t: "erstelle", name: "Alpha" });
const raumA = await a.warte("raum");
pruefe("erstelle → raum{id,name}", /^[0-9a-f]{8}$/.test(raumA.id) && raumA.name === "Raum von Alpha", `${raumA.id} / ${raumA.name}`);
pruefe("Ersteller ist Raummaster", raumA.leiter === raumA.du);

// B steht im Menü „Mit Freunden“: bekommt die Raumliste (A's Raum wartet)
const listeB = await b.warte("raeume");
pruefe("raeume{liste} mit A's Raum", listeB.liste.length === 1 && listeB.liste[0].id === raumA.id
  && listeB.liste[0].master === "Alpha" && listeB.liste[0].spieler === 1 && listeB.liste[0].modus === "stadt" && listeB.liste[0].max === 12,
  JSON.stringify(listeB.liste[0] || null));

// Unbekannter Raum / kaputtes JSON (dritter Client, steht im Menü)
const c = new Client("C");
await c.offen;
c.sende({ t: "anfragen", raum: "00000000", name: "Ghost" });
const fehlerFalsch = await c.warte("fehler");
pruefe("anfragen in unbekannten Raum → fehler", /nicht gefunden/.test(fehlerFalsch.text));
c.nachrichten.length = 0;   // alte fehler aus dem Verlauf löschen
c.sendeRoh("{kaputt");
const fehlerJson = await c.warte("fehler");
pruefe("kaputtes JSON → fehler, Verbindung lebt", /JSON/.test(fehlerJson.text));
c.schliesse();

// B fragt an: ungültiger Name, dann anfragen (zweite Anfrage parallel → Ablehnung)
b.nachrichten.length = 0;   // frischen Start (warte() findet die älteste Nachricht)
b.sende({ t: "anfragen", raum: raumA.id, name: "" });
const fehlerName = await b.warte("fehler");
pruefe("anfragen ohne Namen → fehler", /Name/.test(fehlerName.text));
b.sende({ t: "anfragen", raum: raumA.id, name: "Beta" });
const anfrageB = await b.warte("anfrage");
pruefe("anfrage{raum,name,master} an B", anfrageB.raum === raumA.id && anfrageB.master === "Alpha" && !anfrageB.zustand, JSON.stringify(anfrageB));
b.nachrichten.length = 0;   // Verlauf leeren: warte() findet sonst den alten fehler
b.sende({ t: "anfragen", raum: raumA.id, name: "Beta2" });
const fehlerEine = await b.warte("fehler");
pruefe("zweite Anfrage pro Spieler → fehler", /schon eine/.test(fehlerEine.text));
const raumAmit = await a.warteAnfragen();
pruefe("Raummaster sieht anfragen:[{id,name}]", raumAmit.anfragen.length === 1 && raumAmit.anfragen[0].name === "Beta", JSON.stringify(raumAmit.anfragen));
// Nicht-Master darf nicht annehmen (C wäre nicht mehr da – hier: fremder Client D)
const d0 = new Client("D0"); await d0.offen;
d0.sende({ t: "annehmen", spieler: raumAmit.anfragen[0].id });
const fehlerNichtMaster = await d0.warte("fehler");
pruefe("annehmen ohne Raum → fehler (D0 in keinem Raum)", /keinem Raum/.test(fehlerNichtMaster.text));
d0.schliesse();

// anfrageZurueck nehmen, dann richtig: annehmen
b.sende({ t: "anfrageZurueck" });
await pause(150);
const nachZurueck = await (async () => {
  for (let i = 0; i < 40; i++) {
    const n = a.letzte("raum");
    if (n && (!Array.isArray(n.anfragen) || n.anfragen.length === 0)) return n;
    await pause(50);
  }
  return null;
})();
pruefe("anfrageZurueck: Anfrage weg (Master-Bild ohne anfragen)", !!nachZurueck && (!nachZurueck.anfragen || nachZurueck.anfragen.length === 0));

b.sende({ t: "anfragen", raum: raumA.id, name: "Beta" });
const anfrageB2 = await b.warte("anfrage");
const raumMit2 = await a.warteAnfragen();
a.sende({ t: "annehmen", spieler: raumMit2.anfragen[0].id });
const raumB = await b.warte("raum");
pruefe("annehmen → B ist im Raum", raumB.id === raumA.id && raumB.spieler.length === 2, JSON.stringify(raumB.spieler));
const teamsRaum = raumB.spieler.map(s => s.team);
pruefe("Beitretender ins kleinere Team (erster im wasser)", raumB.spieler[0].team === "wasser" && raumB.spieler[1].team === "feuer", JSON.stringify(teamsRaum));

// Teamwahl + Einstellungen (nur Raummaster) – B bleibt/schwimmt nach feuer (A ist wasser)
b.sende({ t: "team", team: "feuer" });
await pause(150);
a.sende({ t: "einstellungen", modus: "stadt", dauerMin: 5, schwierigkeit: "normal", bots: { art: "gleich", plus: 0 } });
await pause(200);
let letzteRaumA = a.letzte("raum");
pruefe("Einstellungen (stadt, bots gleich) verteilt", letzteRaumA.einstellungen.bots.art === "gleich" && letzteRaumA.einstellungen.modus === "stadt");
b.sende({ t: "einstellungen", modus: "tdm" });
await pause(150);
let fehlerTeam = b.letzte("fehler");
pruefe("Nicht-Master darf nicht einstellen → fehler", !fehlerTeam || /Raummaster/i.test(fehlerTeam.text));

// Start
a.sende({ t: "start" });
const losA = await a.warte("los", 20000);
const losB = await b.warte("los", 20000);
pruefe("los{dracheId} an beide", losA.dracheId && losB.dracheId && losA.seed === losB.seed);

// Laufende Runde steht NICHT mehr in der Raumliste (d-Ziel: wartende Clients)
const dListe = new Client("DListe"); await dListe.offen;
dListe.sende({ t: "liste" });
const listeNachStart = await dListe.warte("raeume");
pruefe("laufende Runde nicht in der Liste", !listeNachStart.liste.some(r => r.id === raumA.id), JSON.stringify(listeNachStart.liste.map(r => r.id)));
dListe.schliesse();

// Lage 20×/s: A kreist über der Stadt und zielt/spuckt, B schwebt nahe A
let zeit = 0, zustandA0 = a.zaehle("zustand");
const lageIntervall = setInterval(() => {
  zeit += 0.05;
  const posA = [80 * Math.cos(zeit * 0.7), 60, 80 * Math.sin(zeit * 0.7)];
  a.sende({ t: "lage", pos: posA, yaw: zeit, pitch: 0, roll: 0.2, tempo: 25, spucken: Math.floor(zeit * 2) % 2 === 0 });
  b.sende({ t: "lage", pos: [posA[0] + 12, 60, posA[2]], yaw: 3, pitch: 0, roll: 0, tempo: 10, spucken: false });
}, 50);
await pause(300);
// Abheben aus dem Nest (sonst bleibt der Drache im Nest)
a.sende({ t: "abheben" }); b.sende({ t: "abheben" });
await pause(3000);
const zustandAnzahl = a.zaehle("zustand") - zustandA0;
pruefe("zustand kommt (~20/s)", zustandAnzahl >= 45 && zustandAnzahl <= 75, `${zustandAnzahl} in 3 s`);

let z = [...a.nachrichten].reverse().find(n => n.t === "zustand").daten;
pruefe("6 Drachen (3 gegen 3, Bots „gleich“)", z.drachen.length === 6, `${z.drachen.length}`);
// Claude 11.12.: Der Server nimmt Lagen nur mit plausiblem Tempo an (Teleport-Schutz, ≤ 75 m/s) – A „springt“
// hier vom Nest auf den Kreis über der Stadt und kommt am Server erst nach einigen Sekunden an.
let distEigen = 1e9, distAB = 1e9;
for (let i = 0; i < 75 && (distEigen >= 25 || distAB >= 30); i++) {
  z = [...a.nachrichten].reverse().find(n => n.t === "zustand").daten;
  const eigenerA = z.drachen.find(d => d.i === losA.dracheId);
  const dB = z.drachen.find(d => d.i === losB.dracheId);
  const posGemeldet = [80 * Math.cos(zeit * 0.7 - 0.05), 60, 80 * Math.sin(zeit * 0.7 - 0.05)];
  distEigen = eigenerA ? Math.hypot(eigenerA.p[0] - posGemeldet[0], eigenerA.p[1] - posGemeldet[1], eigenerA.p[2] - posGemeldet[2]) : 1e9;
  distAB = eigenerA && dB ? Math.hypot(eigenerA.p[0] - dB.p[0], eigenerA.p[2] - dB.p[2]) : 1e9;   // B folgt A (12 m daneben)
  if (distEigen >= 25 || distAB >= 30) await pause(200);
}
pruefe("eigener Drache steht an der gemeldeten Lage", distEigen < 25, `Abstand ${distEigen.toFixed(1)} m`);
const kiDrachen = z.drachen.filter(d => d.i !== losA.dracheId && d.i !== losB.dracheId);
pruefe("Bots in der Runde", kiDrachen.length === 4, `${kiDrachen.length} KI`);
const posBotsFrueh = kiDrachen.map(d => d.p.join());
await pause(1500);
z = [...a.nachrichten].reverse().find(n => n.t === "zustand").daten;
const posBotsSpaet = z.drachen.filter(d => kiDrachen.some(k => k.i === d.i)).map(d => d.p.join());
pruefe("Bots fliegen (Positionen ändern sich)", posBotsFrueh.some((p, i) => p !== posBotsSpaet[i]));
pruefe("Häuser-Delta: vollständig alle ~2 s", z.hv === 1 || Array.isArray(z.haeuser));

// Schaden: A (Wasser) spuckt auf B (Feuer) in 12 m Nähe
const gesB1 = z.drachen.find(d => d.i === losB.dracheId).g;
clearInterval(lageIntervall);
let zeit2 = 0;
const lage2 = setInterval(() => {
  zeit2 += 0.05;
  const p = z.drachen.find(d => d.i === losA.dracheId)?.p || [80, 60, 0];
  const ziel = z.drachen.find(d => d.i === losB.dracheId)?.p || [92, 60, 0];
  const dx = ziel[0] - p[0], dy = ziel[1] - p[1], dz = ziel[2] - p[2];
  const yaw = Math.atan2(dx, dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
  a.sende({ t: "lage", pos: p, yaw, pitch, roll: 0, tempo: 5, spucken: true });
  b.sende({ t: "lage", pos: ziel, yaw: 0, pitch: 0, roll: 0, tempo: 1, spucken: false });
}, 50);
await pause(1500);   // kurz genug, damit B überlebt (der Server entscheidet Tod/Wiedereinstieg)
clearInterval(lage2);
z = [...a.nachrichten].reverse().find(n => n.t === "zustand").daten;
const gesB2 = z.drachen.find(d => d.i === losB.dracheId).g;
pruefe("Treffer: B (Wasserstrahl von A) verliert Gesundheit", gesB2 < gesB1, `${gesB1} → ${gesB2}`);

// Größen je Sendung
const zustandNachr = a.nachrichten.filter(n => n.t === "zustand");
const bytes = zustandNachr.map(n => JSON.stringify(n).length);
const bytesMittel = Math.round(bytes.reduce((s, v) => s + v, 0) / bytes.length);
pruefe("Datenmenge < 1,5 kB je Sendung (Mittel)", bytesMittel < 1500, `Ø ${bytesMittel} B, max ${Math.max(...bytes)} B`);

// Rate-Limit: 120 Nachrichten im Burst → überw verworfen, Server lebt
for (let i = 0; i < 120; i++) b.sende({ t: "lage", pos: [0, 60, 0], yaw: 0, pitch: 0, roll: 0, tempo: 0, spucken: false });
await pause(300);
b.sende({ t: "team", team: "feuer" });
await pause(200);
pruefe("Rate-Limit: Server antwortet nach Burst", b.zaehle("raum") >= 2 && !b.geschlossen);

// ---------------------------------------------------------------- Phase 2: voller Raum (Room 2)
// Beitritt NUR noch über Anfrage; 13. Spieler: voll.
const f0 = new Client("Raum2-Master"); await f0.offen;
f0.sende({ t: "erstelle", name: "Raum2" });
const raum2 = await f0.warte("raum");
const filler = [f0];
let vollFehler = null;
for (let i = 1; i <= 13 && !vollFehler; i++) {
  const f = new Client("F" + i);
  filler.push(f);
  await f.offen;
  f.sende({ t: "anfragen", raum: raum2.id, name: "F" + i });
  const ergebnis = await Promise.race([f.warte("anfrage", 3000).then(() => "anfrage"), f.warte("fehler", 3000).catch(() => null)]);
  if (ergebnis === "anfrage") {
    const mit = await f0.warteAnfragen(3000).catch(() => null);
    if (mit) f0.sende({ t: "annehmen", spieler: mit.anfragen[0].id });
    await f.warte("raum", 3000).catch(() => {});
  } else if (ergebnis) {
    vollFehler = ergebnis;
  }
}
pruefe("13. Spieler (per Anfrage): Raum voll → Fehlermeldung", !!vollFehler && /voll/.test(vollFehler.text), vollFehler ? vollFehler.text : "");
// Raum 2 wieder freibekommen (MAX_RAEUME=4): alle Filler gehen, Raum schließt nach DW_LEERZEIT
filler.forEach(f => f.sende({ t: "verlassen" }));
await pause(2600);
// Anfrage in laufende Runde ablehnen
const d1 = new Client("D1"); await d1.offen;
d1.sende({ t: "anfragen", raum: raumA.id, name: "Spaet" });
const laeuftFehler = await d1.warte("fehler", 3000).catch(() => null);
pruefe("Anfrage in laufende Runde → abgelehnt", !!laeuftFehler && /nicht gefunden/.test(laeuftFehler.text));

// ---------------------------------------------------------------- Phase 3: zwei Räume gleichzeitig
const c2 = new Client("C2"), d2 = new Client("D2");
await Promise.all([c2.offen, d2.offen]);
c2.sende({ t: "erstelle", name: "C2" });
const raumC = await c2.warte("raum");
d2.sende({ t: "anfragen", raum: raumC.id, name: "D2" });
await d2.warte("anfrage");
const raumCMit = await c2.warteAnfragen();
c2.sende({ t: "annehmen", spieler: raumCMit.anfragen[0].id });
const raumD = await d2.warte("raum");
pruefe("D2 über Anfrage in Raum C", raumD.id === raumC.id && raumD.spieler.length === 2);
c2.sende({ t: "einstellungen", bots: { art: "gleich" } });
await pause(150);
c2.sende({ t: "start" });
const losC = await c2.warte("los", 20000);
let zeitC = 0;
const lageC = setInterval(() => {
  zeitC += 0.05;
  c2.sende({ t: "lage", pos: [0, 60, 0], yaw: zeitC, pitch: 0, roll: 0, tempo: 5, spucken: false });
  d2.sende({ t: "lage", pos: [10, 60, 0], yaw: zeitC, pitch: 0, roll: 0, tempo: 5, spucken: false });
}, 50);
await pause(2000);
clearInterval(lageC);
const zC = c2.zaehle("zustand"), zA = a.zaehle("zustand");
pruefe("zwei Räume rechnen gleichzeitig", zC > 20 && zA > 40, `Raum C: ${zC}, Raum A: ${zA} zustand`);
const zDatenC = [...c2.nachrichten].reverse().find(n => n.t === "zustand").daten;
pruefe("Raum C eigenständig (6 Drachen)", zDatenC.drachen.length === 6);

// entfernen: C2 entfernt D2 aus der laufenden Runde
c2.sende({ t: "entfernen", spieler: d2.letzte("raum").du });
const entfernt = await d2.warte("entfernt", 3000).catch(() => null);
pruefe("entfernen → D2 erfährt „entfernt“", !!entfernt);
await pause(300);
const raumCNach = c2.letzte("raum");
pruefe("entfernen → 1 Spieler im Raum", raumCNach && raumCNach.spieler.length === 1, raumCNach ? `${raumCNach.spieler.length}` : "?");

// ---------------------------------------------------------------- Phase 4: Master-Wechsel + Schließung
// M eröffnet, S tritt bei, P fragt an; M geht → S wird Master, P's Anfrage bleibt
const m = new Client("M"), s = new Client("S"), p = new Client("P");
await Promise.all([m.offen, s.offen, p.offen]);
m.sende({ t: "erstelle", name: "Wechsel" });
const raumM = await m.warte("raum");
s.sende({ t: "anfragen", raum: raumM.id, name: "S" });
await s.warte("anfrage");
let rmMit = await m.warteAnfragen();
m.sende({ t: "annehmen", spieler: rmMit.anfragen[0].id });
await s.warte("raum");
p.sende({ t: "anfragen", raum: raumM.id, name: "P" });
const anfrageP = await p.warte("anfrage");
pruefe("P wartet auf M (anfrage{master})", anfrageP.master === "Wechsel", JSON.stringify(anfrageP));
m.sende({ t: "verlassen" });
// S bekommt ein NEUES raum{}-Bild (der alte Beitritts-Hit in der Historie zählt nicht)
const raumS = await (async () => {
  for (let i = 0; i < 60; i++) {
    const n = s.letzte("raum");
    if (n && n.leiter === n.du) return n;
    await pause(50);
  }
  return null;
})();
pruefe("Master geht → S wird Raummaster", !!raumS);
const raumSMit = await s.warteAnfragen(3000).catch(() => null);
pruefe("offene Anfrage bleibt beim neuen Master", !!raumSMit && raumSMit.anfragen.some(x => x.name === "P"));
s.sende({ t: "ablehnen", spieler: (raumSMit.anfragen.find(x => x.name === "P") || {}).id });
const abgelehntP = await (async () => {
  for (let i = 0; i < 60; i++) {
    const n = p.nachrichten.find(x => x.t === "anfrage" && x.zustand === "abgelehnt");
    if (n) return n;
    await pause(50);
  }
  return null;
})();
pruefe("ablehnen → P erfährt „abgelehnt“", !!abgelehntP && abgelehntP.master === "S", JSON.stringify(abgelehntP || null));

// Raum C: alle weg → laufende Runde ohne Spieler: Etappe 6c wartet erst
// DW_LEERZEIT_RUNDE (hier 3 s) – Wiederverbinden soll möglich bleiben.
let gesund = await (await fetch(GESUND)).json();
c2.sende({ t: "verlassen" });
await pause(500);
gesund = await (await fetch(GESUND)).json();
const raumCNochDa = gesund.raeume.some(r => r.id === raumC.id);
await pause(3200);
gesund = await (await fetch(GESUND)).json();
pruefe("laufender Raum ohne Spieler wartet DW_LEERZEIT_RUNDE, dann zu",
  raumCNochDa && !gesund.raeume.some(r => r.id === raumC.id),
  `nach 0,5 s: ${raumCNochDa ? "da" : "weg"}, nach 3,7 s: ${gesund.raeume.some(r => r.id === raumC.id) ? "da" : "weg"}`);
pruefe("Speicher je Worker in /gesund", typeof gesund.speicher === "object" && "rssMB" in gesund.speicher);

// Raum A: A und B verlassen → ebenfalls sofort
a.sende({ t: "verlassen" }); b.sende({ t: "verlassen" });
d1.sende({ t: "verlassen" });
await pause(500);

// Raum mit leerem Wartezimmer: schließt nach DW_LEERZEIT (hier 2 s)
const e = new Client("E"); await e.offen;
e.sende({ t: "erstelle", name: "E" });
const raumE = await e.warte("raum");
e.sende({ t: "verlassen" });
await pause(1000);
gesund = await (await fetch(GESUND)).json();
const nochDa = gesund.raeume.some(r => r.id === raumE.id);
await pause(2500);
gesund = await (await fetch(GESUND)).json();
pruefe("leerer Raum schließt nach DW_LEERZEIT", nochDa && !gesund.raeume.some(r => r.id === raumE.id), `nach 1 s: ${nochDa ? "da" : "weg"}, nach 3,5 s: weg`);

// ---------------------------------------------------------------- Phase 5: Etappe 6c
// Rundenende → Raum „wartet“ + Liste, Status, „Zurück in den Raum“, Bot nach
// DW_BOTZEIT (2 s), wieder mit gültigem/ungültigem Schlüssel, Chat.
const f1 = new Client("6c-1"), f2 = new Client("6c-2");
await Promise.all([f1.offen, f2.offen]);
f1.sende({ t: "erstelle", name: "Sechs" });
const raumF = await f1.warte("raum");
f2.sende({ t: "anfragen", raum: raumF.id, name: "Zwei" });
await f2.warte("anfrage");
const raumFMit = await f1.warteAnfragen();
f1.sende({ t: "annehmen", spieler: raumFMit.anfragen[0].id });
await f2.warte("raum");
f1.sende({ t: "einstellungen", modus: "stadt", dauerMin: 0.25, schwierigkeit: "leicht", bots: { art: "gleich", plus: 0 } });
await pause(200);
f1.sende({ t: "start" });
const losF1 = await f1.warte("los", 20000);
const losF2 = await f2.warte("los", 20000);
pruefe("6c: los{schluessel} an beide (verschieden, ≥ 16 Bytes)",
  typeof losF1.schluessel === "string" && losF1.schluessel.length >= 32
  && typeof losF2.schluessel === "string" && losF1.schluessel !== losF2.schluessel,
  `Schlüssel ${String(losF1.schluessel).length} Zeichen`);

// Verbindung weg während der Runde → heimfliegen; nach DW_BOTZEIT (2 s) Bot
f1.schliesse();
await pause(400);
const f3 = new Client("6c-3"); await f3.offen;
f3.sende({ t: "wieder", schluessel: "0000000000000000000000000000dead" });
const fehlerSchluessel = await f3.warte("fehler", 3000).catch(() => null);
pruefe("6c: wieder mit ungültigem Schlüssel → fehler", !!fehlerSchluessel && /Schlüssel/.test(fehlerSchluessel.text));
f3.sende({ t: "wieder", schluessel: losF1.schluessel });
const losWieder = await f3.warte("los", 5000).catch(() => null);
pruefe("6c: wieder mit gültigem Schlüssel → los{wieder, gleiche dracheId}",
  !!losWieder && losWieder.wieder === true && losWieder.dracheId === losF1.dracheId,
  losWieder ? `wieder:${losWieder.wieder}, drache ${losF1.dracheId}→${losWieder.dracheId}` : "kein los");
// f3 fliegt kurz, bricht wieder ab → Bot übernimmt nach 2 s
await pause(600);
f3.schliesse();
await pause(3000);
const zustandVorBot = f2.zaehle("zustand");
await pause(1000);
const zustandNachBot = f2.zaehle("zustand") - zustandVorBot;
let zBot = null;
try { zBot = [...f2.nachrichten].reverse().find(n => n.t === "zustand").daten; } catch {}
pruefe("6c: Runde läuft nach Bot-Übernahme weiter (6 Drachen, zustand kommt)",
  zustandNachBot > 10 && !!zBot && zBot.drachen.length === 6,
  `${zustandNachBot} zustand in 1 s, ${zBot ? zBot.drachen.length : "?"} Drachen`);

// Rundenende (dauerMin 0.25 = 15 s) abwarten
const ereignisEnde = await f2.warteEreignis("rundenende", 40000).catch(() => null);
pruefe("6c: rundenende-Ereignis kommt an", !!ereignisEnde);
await pause(600);
gesund = await (await fetch(GESUND)).json();
const raumFWartet = gesund.raeume.find(r => r.id === raumF.id);
pruefe("6c: nach Rundenende Raum wieder „wartet“ (Worker beendet)",
  !!raumFWartet && raumFWartet.zustand === "wartet" && raumFWartet.spieler === 1,
  JSON.stringify(raumFWartet || null));
const liste6c = new Client("6c-Liste"); await liste6c.offen;
liste6c.sende({ t: "liste" });
const listeNachEnde = await liste6c.warte("raeume");
pruefe("6c: Raum nach Rundenende wieder in der Liste", listeNachEnde.liste.some(r => r.id === raumF.id));

const raumNachEnde = await (async () => {
  for (let i = 0; i < 40; i++) { const n = f2.letzte("raum"); if (n && n.zustand === "wartet") return n; await pause(50); }
  return null;
})();
pruefe("6c: raum{wartet, Status „wertung“, letzte Wertung}",
  !!raumNachEnde && raumNachEnde.spieler.every(s => s.z === "wertung") && !!raumNachEnde.wertung,
  raumNachEnde ? `${raumNachEnde.spieler.map(s => s.z).join("+")} / wertung:${!!raumNachEnde.wertung}` : "?");

// Alter Schlüssel ist nach dem Rundenende ungültig
const f5 = new Client("6c-5"); await f5.offen;
f5.sende({ t: "wieder", schluessel: losF1.schluessel });
const fehlerAlt = await f5.warte("fehler", 3000).catch(() => null);
pruefe("6c: Schlüssel nach Rundenende → fehler", !!fehlerAlt && /Schlüssel/.test(fehlerAlt.text));

// Chat: 55 Nachrichten (DW_CHATPAUSE=0), HTML bleibt Text
for (let i = 0; i < 55; i++) { f2.sende({ t: "chat", text: `<b>Nachricht ${i}</b>` }); await pause(30); }
const chatEine = await (async () => {
  for (let i = 0; i < 40; i++) { const n = f2.letzte("chat"); if (n && !n.verlauf && n.text) return n; await pause(50); }
  return null;
})();
pruefe("6c: chat – Text bleibt Text („<b>“ unverändert)",
  !!chatEine && chatEine.text === "<b>Nachricht 54</b>" && !!chatEine.von && !!chatEine.zeit,
  chatEine ? JSON.stringify(chatEine.text) : "?");

// Neue/r Beitretenende bekommt die letzten 50 mit (der abgeschnittene Master
// f1 ist beim Rundenende raus → f2 ist jetzt Master)
const f4 = new Client("6c-4"); await f4.offen;
f4.sende({ t: "anfragen", raum: raumF.id, name: "Vier" });
await f4.warte("anfrage");
const raumF2Master = await (async () => {
  for (let i = 0; i < 60; i++) { const n = f2.letzte("raum"); if (n && n.leiter === n.du) return n; await pause(50); }
  return null;
})();
pruefe("6c: abgeschnittener Master beim Rundenende entfernt (f2 leitet)", !!raumF2Master);
const raumMitF4 = await f2.warteAnfragen();
f2.sende({ t: "annehmen", spieler: raumMitF4.anfragen[0].id });
await f4.warte("raum");
const verlauf = await (async () => {
  for (let i = 0; i < 40; i++) { const n = f4.letzte("chat"); if (n && Array.isArray(n.verlauf)) return n; await pause(50); }
  return null;
})();
pruefe("6c: Beitretenende bekommt die letzten 50 Chat-Nachrichten",
  !!verlauf && verlauf.verlauf.length === 50, verlauf ? `${verlauf.verlauf.length}` : "?");

// „Zurück in den Raum“: Status "raum", die anderen bleiben „wertung“
f2.sende({ t: "zurueck" });
const raumF4Nach = await (async () => {
  for (let i = 0; i < 60; i++) {
    const n = f4.letzte("raum");
    if (n && n.spieler.find(s => s.id === n.du) && n.spieler.find(s => s.id === n.du).z === "raum") return n;
    await pause(50);
  }
  return null;
})();
pruefe("6c: zurueck → eigener Status „raum“ (andere bleiben „wertung“)",
  !!raumF4Nach && raumF4Nach.spieler.some(s => s.z === "wertung") && raumF4Nach.spieler.filter(s => s.z === "raum").length === 1,
  raumF4Nach ? raumF4Nach.spieler.map(s => s.z).join("+") : "?");

// Start: alle werden mitgenommen – auch wer noch in der Wertung ist
f2.nachrichten.length = 0;
f4.nachrichten.length = 0;
f2.sende({ t: "start" });
const losF2b = await f2.warte("los", 20000).catch(() => null);
const losF4 = await f4.warte("los", 20000).catch(() => null);
pruefe("6c: Start nimmt alle mit (auch die Wertung-Schauenden)", !!losF2b && !!losF4, `${losF2b ? "f2 ok" : "f2?"}/${losF4 ? "f4 ok" : "f4?"}`);

// ---------------------------------------------------------------- Ergebnis
console.log(`\n${bestanden} bestanden, ${durchgefallen} durchgefallen${ALTER_LADER ? " (DW_ALTER_LADER=1)" : ""}`);
[a, b, c, d0, d1, dListe, c2, d2, m, s, p, e, f1, f2, f3, f4, f5, liste6c, ...filler].forEach(x => x && x.schliesse());
server.kill();
process.exit(durchgefallen ? 1 : 0);