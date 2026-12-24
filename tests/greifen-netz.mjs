// Greifen im Mehrspieler (Claude 24.12.2026): zwei echte Verbindungen gegen einen eigenen Spielserver, ohne Browser.
// Prüft: von vorn zählt nicht, von hinten oben packt der Server zu und schickt es beiden, der Biss schadet nur wenig, das Opfer hängt am Angreifer
// (seine eigenen Lagemeldungen zählen nicht), Rolle links/rechts reißt es los, Festhalten hält dagegen, Loslassen über dem Boden führt zum Aufschlag, Spaß-Griffe
// (Schaf/Bewohner) kommen beim anderen an und Unsinn wird verworfen.
import { createRequire } from "module";
import { spawn } from "node:child_process";
import { setTimeout as pause } from "node:timers/promises";
const requireServer = createRequire(new URL("../server/package.json", import.meta.url).href);
const { WebSocket } = requireServer("ws");
let ok = 0, schlecht = 0;
const pruefe = (n, b, i = "") => { b ? ok++ : schlecht++; console.log(`${b ? "OK  " : "FAIL"} ${n} ${i}`); };
const PORT = 9700 + (process.pid % 40);
const server = spawn(process.execPath, ["spielserver.mjs"], { cwd: new URL("../server", import.meta.url).pathname,
  env: { ...process.env, PORT: String(PORT), DW_MAX_RAEUME: "2", DW_TEST: "1" }, stdio: ["ignore", "pipe", "pipe"] });
let log = ""; server.stdout.on("data", d => { log += d; }); server.stderr.on("data", d => { log += d; });
process.on("exit", () => { try { server.kill(); } catch {} });
for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/gesund`)).ok) break; } catch {} await pause(200); }
function client(name) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`), c = { ws, n: [], name };
  ws.on("message", d => { try { c.n.push(JSON.parse(d.toString())); } catch {} }); ws.on("error", () => {});
  c.offen = new Promise(r => ws.on("open", r)); c.s = (o) => ws.send(JSON.stringify(o));
  c.letzte = (t) => { for (let i = c.n.length - 1; i >= 0; i--) if (c.n[i].t === t) return c.n[i]; return null; };
  c.z = () => (c.letzte("zustand") || {}).daten; c.ich = () => { const z = c.z(); return z && z.drachen.find(d => d.i === c.id); };
  c.ereignisse = (typ) => c.n.filter(x => x.t === "ereignis" && x.e && x.e.typ === typ).map(x => x.e);
  return c;
}
const warte = async (fn, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await pause(30); } return false; };
const HP = (d) => d.gs ?? d.g ?? d.gesundheit;

try {
  const a = client("Greifer"), o = client("Opfer"); await a.offen; await o.offen;
  a.s({ t: "erstelle", name: "Greifer" }); await warte(() => a.letzte("raum"));
  o.s({ t: "anfragen", raum: a.letzte("raum").id, name: "Opfer" });
  await warte(() => (a.letzte("raum").anfragen || []).length); a.s({ t: "annehmen", spieler: a.letzte("raum").anfragen[0].id });
  await warte(() => o.letzte("raum") && o.letzte("raum").du);
  a.s({ t: "team", team: "wasser" }); o.s({ t: "team", team: "feuer" });
  a.s({ t: "einstellungen", modus: "tdm", dauerMin: 10, bots: { art: "keine" } }); await pause(300); a.s({ t: "start" });
  if (!await warte(() => a.letzte("los") && o.letzte("los"), 60000)) throw new Error("kein Start");
  a.id = a.letzte("los").dracheId; o.id = o.letzte("los").dracheId;
  await warte(() => a.ich() && o.ich()); await pause(1500);
  a.s({ t: "abheben" }); o.s({ t: "abheben" });
  pruefe("beide in der Luft", await warte(() => a.ich().ph === "f" && o.ich().ph === "f", 10000), `${a.ich().ph}/${o.ich().ph}`);

  // ---- gemeinsamer Takt: jeder meldet 20×/s seine Lage; Anflug mit 65 m/s zum Treffpunkt über der Stadt
  let pa = [...a.ich().p], po = [...o.ich().p], ta = 30, to = 30, ya = 0, yo = 0, na = 0, laeuft = true, fa = null, fo = null;
  const zu = (p, z, v) => { const d = [z[0] - p[0], z[1] - p[1], z[2] - p[2]], l = Math.hypot(...d), s = Math.min(1, v * 0.05 / Math.max(l, 1e-6)); return [p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s]; };
  const takt = (async () => { while (laeuft) {
    if (fa) fa(); if (fo) fo();
    a.s({ t: "lage", pos: pa, yaw: ya, pitch: na, roll: 0, tempo: ta, spucken: false }); o.s({ t: "lage", pos: po, yaw: yo, pitch: 0, roll: 0, tempo: to, spucken: false }); await pause(50);
  } })();
  const treffpunkt = [0, 110, -60], da = (p, z) => Math.hypot(p[0] - z[0], p[1] - z[1], p[2] - z[2]) < 1;
  const flugZu = async (za, zo) => { fa = () => { pa = zu(pa, za, 65); }; fo = () => { po = zu(po, zo, 65); }; const gut = await warte(() => da(pa, za) && da(po, zo), 60000); fa = fo = null; await pause(400); return gut; };
  const griffe = (c) => (c.z().griff || {}).g || [];

  // ---- 1) von vorn oben: zählt nicht (Kurs entgegengesetzt)
  await flugZu([0, 115, -54], treffpunkt); ya = Math.PI; yo = 0; await pause(300);
  await warte(() => (o.ich().s ?? 0) === 0, 1); await pause(2500);                      // Nestschutz ablaufen lassen
  a.s({ t: "greif" }); await pause(700);
  pruefe("von vorn: kein Griff", griffe(a).length === 0);

  // ---- 2) von hinten oben: Griff
  ya = 0; await flugZu([0, 115, -65], treffpunkt); await pause(300);
  const hp0 = HP(o.ich()); a.s({ t: "greif" });
  pruefe("von hinten oben: Server packt zu, beide sehen es", await warte(() => griffe(a).some(g => g[0] === a.id && g[1] === o.id) && griffe(o).some(g => g[0] === a.id && g[1] === o.id), 1500), JSON.stringify(griffe(o)));
  pruefe("Ereignis „griff“ bei beiden", a.ereignisse("griff").length === 1 && o.ereignisse("griff").length === 1);
  fa = () => { pa = [pa[0], pa[1] - 0.3, pa[2] + 1.5]; }; po = [150, 150, 150];        // das Opfer „behauptet“, woanders zu sein
  await pause(1500);
  const q = o.ich().p, r = a.ich().p, abst = Math.hypot(q[0] - r[0], q[1] - r[1], q[2] - r[2]);
  pruefe("Opfer hängt am Angreifer, eigene Lagemeldung zählt nicht", abst < 8, `${abst.toFixed(1)} m`);
  pruefe("Biss schadet, aber kaum", HP(o.ich()) < hp0 && HP(o.ich()) > hp0 - 5, `${hp0} → ${HP(o.ich())}`);

  // ---- 3a) Greiftaste befreit nicht mehr, dieselbe Seite zählt nicht, Unsinn wird verworfen
  { const w0 = griffe(o)[0] && griffe(o)[0][2]; for (let i = 0; i < 6; i++) { o.s({ t: "greif" }); o.s({ t: "ringen", s: 7 }); await pause(45); a.s({ t: "ringen", s: i % 2 ? 1 : -1 }); await pause(60); } const w1 = griffe(o)[0] && griffe(o)[0][2]; pruefe("Festhalten drückt den Balken zurück", w1 !== undefined && w1 < w0 + 0.02, `${w0} → ${w1}`); }
  // ---- 3) losreißen: schnell drücken (12×/s)
  let n = 0; while (griffe(o).length && n < 60) { o.s({ t: "ringen", s: n % 2 ? 1 : -1 }); n++; await pause(100); }
  pruefe("losgerissen durch Rolle links/rechts im Wechsel", griffe(o).length === 0 && n > 6 && n < 40, `${n} Drücke`);
  await pause(200); pruefe("Ende gemeldet („gerissen“)", o.ereignisse("griffEnde").some(e => e.wie === "gerissen"), JSON.stringify(o.ereignisse("griffEnde")));
  po = [...o.ich().p]; const hpFrei = HP(o.ich()); await pause(600);
  pruefe("danach wieder frei: kein Biss mehr", HP(o.ich()) >= hpFrei - 1, `${hpFrei} → ${HP(o.ich())}`);

  // ---- 4) Pause: gleich noch einmal zupacken geht nicht
  fa = null; await flugZu([0, 115, -65], treffpunkt); a.s({ t: "greif" }); await pause(600);
  pruefe("Pause zwischen zwei Griffen gilt", griffe(a).length === 0, JSON.stringify((a.z().griff || {}).p));

  // ---- 5) Spaß-Griff: Weitergabe und Prüfung
  a.s({ t: "spass", wer: "schaf", i: 3, an: true }); await pause(300);
  a.s({ t: "spass", wer: "schaf", i: 3, an: false, v: [1, 2, 3] }); await pause(300);
  const sp = o.ereignisse("spass");
  pruefe("Schaf hochgenommen und losgelassen kommt beim anderen an", sp.length === 2 && sp[0].d === a.id && sp[0].an === true && sp[1].an === false && sp[1].v[2] === 3, JSON.stringify(sp));
  for (const x of [{ wer: "haus", i: 1, an: true }, { wer: "schaf", i: 1e9, an: true }, { wer: "schaf", i: "<b>", an: true }]) { a.s({ t: "spass", ...x }); await pause(250); }
  a.s({ t: "spass", wer: "mensch", i: 1, an: false, v: [1e9, 0, 0] }); await pause(300);
  const sp2 = o.ereignisse("spass").slice(2);
  pruefe("Unsinn wird verworfen", sp2.every(e => e.wer === "mensch" && e.v === undefined), JSON.stringify(sp2));
  for (let i = 0; i < 60; i++) a.s({ t: "spass", wer: "schaf", i: 1, an: false }); await pause(400);
  pruefe("Fluten wird gebremst", o.ereignisse("spass").length < 10, `${o.ereignisse("spass").length} Ereignisse`);

  // ---- 6) nach der Pause: packen, stürzen, tief loslassen → Aufschlag
  await warte(() => !((a.z().griff || {}).p || []).some(x => x[0] === a.id), 40000);
  await flugZu([0, 115, -65], treffpunkt); const hp1 = HP(o.ich()); a.s({ t: "greif" });
  pruefe("zweiter Griff nach der Pause", await warte(() => griffe(a).length === 1, 1500));
  ta = 45; na = -1; fa = () => { pa = [pa[0], pa[1] - 1.9, pa[2] + 1.2]; };              // ~45 m/s, steil hinab
  let los = false; for (let i = 0; i < 100 && !los; i++) { const h = a.ich().p[1]; if (h < 48) { a.s({ t: "greif" }); los = true; } await pause(25); }
  fa = () => { pa = [pa[0], pa[1] + 1.5, pa[2] + 1]; };
  pruefe("Aufschlag nach dem Loslassen gemeldet", await warte(() => o.ereignisse("griffAufschlag").length > 0, 2500), JSON.stringify(o.ereignisse("griffAufschlag")[0] || o.ereignisse("griffEnde").slice(-1)));
  await pause(300); const hp2 = HP(o.ich());
  pruefe("Aufschlag kostet kräftig Gesundheit", hp1 - hp2 > 30, `${hp1} → ${hp2}`);
  laeuft = false; await takt; a.ws.close(); o.ws.close();
} catch (e) { schlecht++; console.log("FAIL Abbruch:", e.stack.split("\n").slice(0, 3).join(" | ")); console.log(log.slice(-1200)); }
server.kill();
console.log(`\n${ok} OK, ${schlecht} FAIL`);
process.exit(schlecht ? 1 : 0);
