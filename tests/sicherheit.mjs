// Claude 12.12.2026 – Sicherheitsprüfung des Mehrspieler-Servers (ohne Browser):
// Geisterraum nach Rundenende, Namensregeln, Grenzen je Adresse, Herkunftsprüfung, Leerlauf-Grenze,
// Schrott-Nachrichten, Position unter der Erde. Jede Probe MUSS „OK“ sein.
//   node test/sicherheit.mjs
import { createRequire } from "module";
import { spawn } from "node:child_process";
import { setTimeout as pause } from "node:timers/promises";
const require = createRequire(new URL("../server/x.mjs", import.meta.url));
const { WebSocket } = require("ws");

const PORT = 9520 + (process.pid % 40);
const URL_WS = `ws://127.0.0.1:${PORT}/ws`;
const gesund = async () => (await fetch(`http://127.0.0.1:${PORT}/gesund`)).json();
let ok = 0, schlecht = 0;
const pruefe = (n, b, i = "") => { b ? ok++ : schlecht++; console.log(`${b ? "OK  " : "FAIL"} ${n} ${i}`); };

async function starteServer(env = {}) {
  const p = spawn(process.execPath, ["spielserver.mjs"], { cwd: new URL("../server", import.meta.url).pathname,
    env: { ...process.env, PORT: String(PORT), DW_TEST: "1", ...env }, stdio: ["ignore", "pipe", "pipe"] });
  process.on("exit", () => { try { p.kill(); } catch {} });
  p.aus = ""; p.stdout.on("data", d => { p.aus += d; }); p.stderr.on("data", d => { p.aus += d; });
  p.beendet = false; p.on("exit", () => { p.beendet = true; });
  for (let i = 0; i < 50; i++) { try { if ((await gesund()).ok) break; } catch {} await pause(100); }
  return p;
}
async function stoppe(p) { p.kill(); for (let i = 0; i < 30 && !p.beendet; i++) await pause(100); }
class C {
  constructor(opt) {
    this.n = []; this.zu = false; this.code = null;
    this.ws = new WebSocket(URL_WS, opt);
    this.offen = new Promise((r) => { this.ws.on("open", () => r(true)); this.ws.on("error", () => r(false)); });
    this.ws.on("message", d => { try { const x = JSON.parse(d); if (x.t !== "zustand" || this.mitZustand) this.n.push(x); } catch {} });
    this.ws.on("close", (c) => { this.zu = true; this.code = c; });
  }
  s(o) { try { this.ws.send(typeof o === "string" ? o : JSON.stringify(o)); } catch {} }
  async warte(t, ms = 4000, f = () => true) {
    const e = Date.now() + ms;
    while (Date.now() < e) { const i = this.n.findIndex(x => x.t === t && f(x)); if (i >= 0) return this.n.splice(i, 1)[0]; await pause(20); }
    return null;
  }
}

// ---------------------------------------------------------------- 1) Geisterraum
{
  const srv = await starteServer({ DW_LEERZEIT: "2", DW_BOTZEIT: "1" });
  for (let nr = 0; nr < 2; nr++) {
    const a = new C(); await a.offen;
    a.s({ t: "erstelle", name: "Geist" + nr });
    await a.warte("raum");
    a.s({ t: "einstellungen", dauerMin: 0.25, bots: { art: "gleich", plus: 0 } });
    await pause(100);
    a.s({ t: "start" });
    await a.warte("los", 15000);
    await pause(3000);
    a.ws.terminate();                       // Tab zu, 12 s vor Rundenende
  }
  await pause(20000);
  const g = await gesund();
  pruefe("Rundenende ohne Spieler: Räume sind zu", g.raeume.length === 0, JSON.stringify(g.raeume.map(r => r.zustand)));
  const b = new C(); await b.offen;
  b.s({ t: "erstelle", name: "Neu" });
  pruefe("danach lässt sich wieder ein Raum eröffnen", !!(await b.warte("raum", 3000)));
  await stoppe(srv);
}

// ---------------------------------------------------------------- 2) Namen
{
  const srv = await starteServer({});
  const a = new C(); await a.offen;
  for (const [name, was] of [["<svg onload='1/*", "HTML-Zeichen"], ["a&b", "Kaufmanns-Und"], ["Raum", "reservierter Name „Raum“"],
    ["‮abc", "Richtungswechsel-Zeichen"], ["ab​c", "unsichtbares Zeichen"], ["x".repeat(17), "17 Zeichen"], ["   ", "nur Leerzeichen"]]) {
    a.s({ t: "erstelle", name });
    const f = await a.warte("fehler", 1500);
    pruefe(`Name abgelehnt: ${was}`, !!f && /Name/.test(f.text));
  }
  a.s({ t: "erstelle", name: "Jörg Müller-Lüd" });
  const r = await a.warte("raum", 2000);
  pruefe("gewöhnlicher Name mit Umlauten/Bindestrich geht", !!r && r.spieler[0].name === "Jörg Müller-Lüd", r ? r.spieler[0].name : "");
  const b = new C(); await b.offen;
  b.s({ t: "anfragen", raum: r.id, name: "Jörg Müller-Lüd" });
  const mit = await a.warte("raum", 3000, x => x.anfragen && x.anfragen.length);
  a.s({ t: "annehmen", spieler: mit.anfragen[0].id });
  const rb = await b.warte("raum", 3000);
  const namen = rb ? rb.spieler.map(s => s.name) : [];
  pruefe("gleicher Name im Raum wird unterscheidbar", namen.length === 2 && new Set(namen).size === 2, JSON.stringify(namen));
  a.s({ t: "raumname", name: "<img src=x onerror=1>" });
  const f = await a.warte("fehler", 1500);
  pruefe("Raumname mit HTML abgelehnt", !!f && /Raumname/.test(f.text));
  await stoppe(srv);
}

// ---------------------------------------------------------------- 3) Grenzen je Adresse + Leerlauf
{
  const srv = await starteServer({ DW_RAEUME_PRO_ADRESSE: "1", DW_MAX_PRO_ADRESSE: "5", DW_RAUM_LEERLAUF: "4", DW_MAX_VERBINDUNGEN: "50" });
  const x1 = new C(), x2 = new C();
  await Promise.all([x1.offen, x2.offen]);
  x1.s({ t: "erstelle", name: "A" });
  await x1.warte("raum");
  x2.s({ t: "erstelle", name: "B" });
  const f = await x2.warte("fehler", 2000);
  pruefe("zweiter Raum von derselben Adresse abgelehnt", !!f && /schon einen offenen Raum/.test(f.text), f ? f.text : "");
  const viele = [];
  for (let i = 0; i < 8; i++) viele.push(new C());
  await pause(1200);
  const offen = viele.filter(c => !c.zu && c.ws.readyState === 1).length;
  pruefe("höchstens 5 Verbindungen je Adresse", offen === 3, `${offen} der 8 zusätzlichen offen (2 bestanden schon)`);
  pruefe("abgewiesene bekommen einen Hinweis", viele.some(c => c.zu && c.n.some(x => x.t === "fehler" && /voll/.test(x.text))));
  for (const c of viele) try { c.ws.terminate(); } catch {}
  // Leerlauf: Raum von A schließt nach 4 s ohne Regung (Prüfung läuft alle 20 s)
  await pause(26000);
  const g = await gesund();
  const e = await x1.warte("entfernt", 500);
  pruefe("wartender Raum ohne Regung wird geschlossen", g.raeume.length === 0 && !!e && e.grund === "leerlauf", `${g.raeume.length} Räume`);
  x1.s({ t: "erstelle", name: "A" });
  pruefe("der Besucher kann danach wieder eröffnen", !!(await x1.warte("raum", 2000)));
  await stoppe(srv);
}

// ---------------------------------------------------------------- 4) Herkunft der Seite
{
  const srv = await starteServer({ DW_ORIGINS: "https://spiel.example" });
  const gut = new C({ origin: "https://spiel.example" }), fremd = new C({ origin: "https://boese.example" }), ohne = new C();
  await Promise.all([gut.offen, fremd.offen, ohne.offen]);
  await pause(500);
  gut.s({ t: "liste" });
  pruefe("erlaubte Herkunft wird bedient", !!(await gut.warte("raeume", 2000)));
  pruefe("fremde Herkunft wird getrennt", fremd.zu && fremd.code === 1008, `code ${fremd.code}`);
  pruefe("ohne Herkunft wird getrennt", ohne.zu && ohne.code === 1008, `code ${ohne.code}`);
  await stoppe(srv);
}

// ---------------------------------------------------------------- 5) Schrott + Lage unter der Erde
{
  const srv = await starteServer({ DW_MAX_RAEUME: "9", DW_RAEUME_PRO_ADRESSE: "9" });
  const a = new C(); a.mitZustand = true; await a.offen;
  a.s({ t: "erstelle", name: "Fuzz" });
  await a.warte("raum");
  a.s({ t: "einstellungen", dauerMin: 1, bots: { art: "gleichPlus", plus: 3 }, modus: "ei" });
  a.s({ t: "start" });
  const los = await a.warte("los", 15000);
  const schrott = ["kein json", "[]", "null", "123", "{}", '{"t":1}', '{"t":"__proto__"}', '{"t":"constructor"}',
    { t: "lage" }, { t: "lage", pos: "x" }, { t: "lage", pos: [1e308, 0, 0], yaw: 0, pitch: 0, roll: 0, tempo: 0 },
    { t: "lage", pos: [0, 0, 0], yaw: "a", pitch: [], roll: {}, tempo: -1 }, { t: "einstellungen", bots: null },
    { t: "einstellungen", bots: { art: "gleich", plus: "__proto__" } }, { t: "team", team: "__proto__" },
    { t: "annehmen", spieler: {} }, { t: "entfernen", spieler: "__proto__" }, { t: "chat", text: "x".repeat(3000) },
    { t: "chat", text: 5 }, { t: "wieder", schluessel: {} }, { t: "zurueckInRaum", schluessel: "constructor" },
    { t: "raumname", name: 7 }, { t: "abheben", id: 99 }, { t: "start" }, { t: "zurueck" }, "x".repeat(5000)];
  // Claude 24.12.: Jede Runde wieder in einem Raum mit laufender Runde – vorher prüfte nur der erste Durchgang wirklich, danach hing die neue Verbindung in keinem Raum
  const antworten = []; let c = a;
  for (let runde = 0; runde < 3; runde++) {
    if (runde) { antworten.push(...c.n); if (!c.zu) c.s({ t: "verlassen" }); c = new C(); c.mitZustand = true; await c.offen; c.s({ t: "erstelle", name: "Schrott" + runde }); await c.warte("raum"); c.s({ t: "einstellungen", dauerMin: 1, bots: { art: "gleich", plus: 0 } }); c.s({ t: "start" }); await c.warte("los", 15000); }
    for (const sx of schrott) { if (c.zu) break; c.s(sx); await pause(60); }
  }
  antworten.push(...c.n);
  await pause(800);
  let lebt = false; try { lebt = (await gesund()).ok; } catch {}
  pruefe("Dienst übersteht Schrott-Nachrichten", lebt && !srv.beendet);
  const intern = antworten.filter(x => x.t === "fehler").map(x => x.text).filter(t => /rechnung:|nachricht:|start:|\/home|\/usr|\.mjs|\.js\b|at /.test(t));
  pruefe("keine internen Fehlertexte an den Client", intern.length === 0, intern.slice(0, 2).join(" | "));
  // frische Verbindung, neue Runde, Lage unter der Erde melden
  const b = new C(); b.mitZustand = true; await b.offen;
  b.s({ t: "erstelle", name: "Tief" });
  await b.warte("raum");
  b.s({ t: "einstellungen", dauerMin: 1, bots: { art: "gleich", plus: 0 } });
  b.s({ t: "start" });
  const los2 = await b.warte("los", 15000);
  await pause(500);
  b.s({ t: "abheben" });
  await pause(400);
  const z0 = await b.warte("zustand", 2000);
  const ich0 = z0.daten.drachen.find(d => d.i === los2.dracheId);
  for (let i = 0; i < 20; i++) { b.s({ t: "lage", pos: [ich0.p[0], -9, ich0.p[2]], yaw: 0, pitch: 0, roll: 0, tempo: 20, spucken: false }); await pause(50); }
  b.n.length = 0;
  const z1 = await b.warte("zustand", 2000);
  const ich = z1.daten.drachen.find(d => d.i === los2.dracheId);
  pruefe("Position unter der Erde wird auf den Boden angehoben", ich && ich.ph === "f" && ich.p[1] > 20, JSON.stringify(ich && [ich.ph, ich.p]));      // die Nester liegen auf gut 40 m – im Berg (y ≈ 1) wäre falsch
  await stoppe(srv);
}
// ---------------------------------------------------------------- 6) Versionsabgleich
{
  const { VERSION } = await import(new URL("../spiel/js/version.js", import.meta.url).href);
  const srv = await starteServer({ DW_VERSION_PFLICHT: "1" });
  const a = new C(); await a.offen;
  a.s({ t: "liste" });
  const l = await a.warte("raeume", 2000);
  pruefe("Raumliste nennt die Version des Servers", !!l && l.v === VERSION, l && l.v);
  a.s({ t: "erstelle", name: "Alt" });
  const f1 = await a.warte("fehler", 2000);
  pruefe("Seite ohne Versionsangabe wird zum Neuladen aufgefordert", !!f1 && f1.neuladen === true, f1 && f1.text);
  a.s({ t: "erstelle", name: "Alt", v: "veraltet" });
  const f2 = await a.warte("fehler", 2000);
  pruefe("Seite mit falscher Version ebenso", !!f2 && f2.neuladen === true);
  a.s({ t: "erstelle", name: "Neu", v: VERSION });
  pruefe("Seite mit passender Version darf eröffnen", !!(await a.warte("raum", 2000)));
  await stoppe(srv);
}
console.log(`\n${ok} OK, ${schlecht} FAIL`);
process.exit(schlecht ? 1 : 0);
