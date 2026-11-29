import test from "node:test";
import assert from "node:assert/strict";
import {
  type Construction, type Def, emptyConstruction, addObject, loadConstruction, parseDef, movePoint, toggleHidden,
} from "../src/geometry/model.ts";
import { evaluate, describe } from "../src/geometry/compute.ts";
import { fnEnvOf } from "../src/geometry/functions.ts";
import { buildModel } from "../src/graph/model.ts";
import { createSlider } from "../src/graph/sliders.ts";
import {
  type Project, newProject, parseProject, serializeProject, sanitizeSliders, sanitizeView, latexDocument, cleanName,
  dataKey, FORMAT_VERSION, isDefaultView, uniqueName,
} from "../src/project/format.ts";
import { ProjectStore, MemoryKV } from "../src/project/store.ts";
import { SvgContext, cssColor } from "../src/project/svg.ts";
import { LIGHT, drawBackground, drawItems } from "../src/graph/draw.ts";
import { defaultView } from "../src/graph/viewport.ts";
import { renderGeometry } from "../src/geometry/render.ts";
import { rowsFromText } from "../src/editor/rows.ts";

// ---------- Hilfen ----------
function sample(): Construction {
  let c = emptyConstruction();
  const add = (d: Def, name?: string): string => {
    const r = addObject(c, d, name);
    c = r.c;
    return r.id;
  };
  const A = add({ k: "point", x: -4, y: -2 });
  const B = add({ k: "point", x: 4, y: -2 });
  const C = add({ k: "point", x: 1, y: 4 });
  const tri = add({ k: "polygon", pts: [A, B, C] });
  const m1 = add({ k: "perpbis", a: A, b: B });
  const m2 = add({ k: "perpbis", a: B, b: C });
  const O = add({ k: "intersect", a: m1, b: m2, n: 0 }, "O");
  add({ k: "circle", c: O, p: A });
  add({ k: "area", of: tri });
  add({ k: "angle", a: A, b: C, c: B });
  const P = add({ k: "onfn", fn: "f", x: 2 });
  add({ k: "tangent", p: P });
  const ln = add({ k: "line", a: A, b: C });
  add({ k: "fncurve", fn: "f", c: ln, n: 0 });
  add({ k: "fnfn", f: "f", g: "g", n: 1 });
  c = toggleHidden(c, m2);
  return c;
}

const ENV = fnEnvOf(buildModel("f(x)=x^3-3x\ng(x)=x^2").items);

/** Vergleichbare Darstellung der Auswertung (ohne BigInt): Zahlen und LaTeX-Beschreibungen */
function fingerprint(c: Construction): string {
  const vals = evaluate(c, ENV);
  return c.objects
    .map((o) => {
      const v = vals[o.id];
      const nums = !v ? "null" : v.t === "point" ? [v.x, v.y] : v.t === "measure" ? [v.value] : v.t === "circle" ? [v.cx, v.cy, v.r] : v.t === "polygon" ? v.pts.flatMap((p) => [p.x, p.y]) : v.t === "arc" ? [v.cx, v.cy, v.r] : [v.px, v.py, v.dx, v.dy];
      return `${o.id}|${o.name}|${o.hidden ? "h" : ""}|${JSON.stringify(nums)}|${describe(c, vals, o)}`;
    })
    .join("\n");
}

// ---------- Geometrie laden ----------
test("Projekt: Konstruktion übersteht Speichern und Laden unverändert (Kennungen, Namen, Auswertung)", () => {
  const c = sample();
  const back = loadConstruction(JSON.parse(JSON.stringify(c)));
  assert.deepEqual(back, c);
  assert.equal(fingerprint(back), fingerprint(c));
  // neue Objekte bekommen weiter eindeutige Kennungen
  const r = addObject(back, { k: "point", x: 0, y: 0 });
  assert.ok(!c.objects.some((o) => o.id === r.id));
});

test("Projekt: beschädigte Geometrie wird mit Fehlermeldung abgelehnt", () => {
  const good = JSON.parse(JSON.stringify(sample())) as { objects: { id: string; name: string; def: Record<string, unknown> }[]; nextId: number };
  const mutate = (f: (o: typeof good) => void): unknown => {
    const copy = JSON.parse(JSON.stringify(good));
    f(copy);
    return copy;
  };
  const bad: [string, unknown][] = [
    ["kein Objekt", 42],
    ["ohne Liste", {}],
    ["Liste kein Array", { objects: {} }],
    ["unbekannte Art", mutate((o) => (o.objects[0].def.k = "hack"))],
    ["Art ist __proto__", mutate((o) => (o.objects[0].def.k = "__proto__"))],
    ["Zahl fehlt", mutate((o) => delete o.objects[0].def.x)],
    ["Zahl ist Text", mutate((o) => (o.objects[0].def.x = "1"))],
    ["Verweis auf Unbekanntes", mutate((o) => (o.objects[3].def.pts = ["o1", "o2", "o99"]))],
    ["Vorwärtsverweis", mutate((o) => { const [a, b] = [o.objects[3], o.objects[0]]; o.objects[0] = a; o.objects[3] = b; })],
    ["doppelte Kennung", mutate((o) => (o.objects[1].id = o.objects[0].id))],
    ["doppelter Name", mutate((o) => (o.objects[1].name = o.objects[0].name))],
    ["Name leer", mutate((o) => (o.objects[0].name = ""))],
    ["Polygon mit zwei Ecken", mutate((o) => (o.objects[3].def.pts = ["o1", "o2"]))],
    ["falsche Objektart im Verweis", mutate((o) => { o.objects[4].def.a = "o4"; })],
    ["Tangente an freiem Punkt", { objects: [{ id: "o1", name: "A", def: { k: "point", x: 0, y: 0 } }, { id: "o2", name: "a", def: { k: "tangent", p: "o1" } }] }],
    ["Index negativ", { objects: [{ id: "o1", name: "A", def: { k: "fnfn", f: "f", g: "g", n: -1 } }] }],
    ["Unendlich", { objects: [{ id: "o1", name: "A", def: { k: "point", x: Infinity, y: 0 } }] }],
  ];
  for (const [what, raw] of bad) assert.throws(() => loadConstruction(raw), Error, what);
  assert.throws(() => parseDef({ k: "point", x: 1 }), /endliche Zahl/);
  // zu viele Objekte
  assert.throws(() => loadConstruction({ objects: new Array(6000).fill({}) }), /zu viele/);
  // Zusatzfelder (auch bösartige) werden verworfen
  const clean = parseDef({ k: "point", x: 1, y: 2, extra: "x", __proto__: { polluted: true } });
  assert.deepEqual(clean, { k: "point", x: 1, y: 2 });
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

// ---------- Projektdatei ----------
const demo = (): Project =>
  newProject("Mein Projekt", {
    rows: rowsFromText("f(x)=x^3-3x\ng(x)=x^2\ny=a x"),
    sliders: [{ ...createSlider("a"), value: 2.5 }],
    geo: sample(),
    view: { cx: 1.5, cy: -2, sx: 40, sy: 60, xScale: "linear", yScale: "log", showGrid: false, gridX: "0.5", gridY: "" },
  });

test("Projekt: Datei-Rundreise erhält alle Daten", () => {
  const p = demo();
  const r = parseProject(serializeProject(p));
  assert.ok(r.ok);
  assert.deepEqual(r.project, p);
  assert.equal(dataKey(r.project.data), dataKey(p.data));
  assert.equal(fingerprint(r.project.data.geo), fingerprint(p.data.geo));
});

test("Projekt: ungültige Dateien ergeben verständliche Fehler statt Ausnahmen", () => {
  const p = demo();
  const text = serializeProject(p);
  const err = (t: string): string => {
    const r = parseProject(t);
    assert.ok(!r.ok, t.slice(0, 40));
    return r.ok ? "" : r.error;
  };
  assert.match(err(""), /JSON/);
  assert.match(err("{"), /JSON/);
  assert.match(err("[]"), /keine Projektdatei/);
  assert.match(err('{"format":"x"}'), /keine Projektdatei/);
  assert.match(err(JSON.stringify({ ...JSON.parse(text), version: FORMAT_VERSION + 1 })), /neueren Version/);
  assert.match(err(JSON.stringify({ ...JSON.parse(text), version: "1" })), /Version/);
  assert.match(err(JSON.stringify({ ...JSON.parse(text), data: null })), /Projektdaten/);
  assert.match(err(JSON.stringify({ ...JSON.parse(text), data: { rows: 5 } })), /Ausdruckszeilen/);
  assert.match(err(JSON.stringify({ ...JSON.parse(text), data: { rows: [{ id: "r1", text: "x" }], geo: { objects: [{ id: "o1" }] } } })), /Geometrie/);
});

test("Projekt: zufällig beschädigte Dateien lösen nie eine Ausnahme aus", () => {
  const text = serializeProject(demo());
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  let okCount = 0;
  for (let i = 0; i < 600; i++) {
    let t = text;
    const kind = Math.floor(rnd() * 4);
    if (kind === 0) t = t.slice(0, Math.floor(rnd() * t.length));
    else if (kind === 1) {
      const k = Math.floor(rnd() * t.length);
      t = t.slice(0, k) + String.fromCharCode(32 + Math.floor(rnd() * 90)) + t.slice(k + 1);
    } else if (kind === 2) {
      const k = Math.floor(rnd() * t.length);
      t = t.slice(0, k) + t.slice(k + 1 + Math.floor(rnd() * 20));
    } else {
      // Werte durch Seltsames ersetzen
      t = t.replace(/(-?\d+(\.\d+)?)/, ["null", '"x"', "1e999", "-1", "[]", "{}"][Math.floor(rnd() * 6)]);
    }
    const r = parseProject(t);
    if (r.ok) {
      okCount++;
      // was durchkommt, ist auswertbar
      fingerprint(r.project.data.geo);
      renderGeometry(r.project.data.geo, evaluate(r.project.data.geo, ENV), defaultView(800, 500), new Set());
    }
  }
  assert.ok(okCount >= 0);
});

test("Projekt: Slider und Ansicht werden bereinigt", () => {
  const raw = [
    { name: "a", value: 99, min: 0, max: 10, step: 0.5, playing: true, speed: 2, mode: "pingpong", dir: -1 },
    { name: "a", value: 1, min: 0, max: 10, step: 1, speed: 1, mode: "forward", dir: 1 }, // doppelt
    { name: "b", value: 1, min: 5, max: 5, step: 1, speed: 1 }, // min ≥ max
    { name: "c", value: "x", min: -1, max: 1, step: 0, speed: 1, mode: "böse", dir: 7 },
    { name: "", value: 1, min: 0, max: 1, step: 1, speed: 1 },
    { name: "d", value: 1, min: 0, max: 1, step: -1, speed: 1 },
    { name: "e", value: 1, min: 0, max: 1, step: 1, speed: 0 },
    "kein Objekt",
    null,
  ];
  const s = sanitizeSliders(raw);
  assert.deepEqual(s.map((x) => x.name), ["a", "c"]);
  assert.equal(s[0].value, 10);
  assert.equal(s[0].playing, false, "Animation läuft nach dem Laden nicht weiter");
  assert.equal(s[0].mode, "pingpong");
  assert.equal(s[1].mode, "forward");
  assert.equal(s[1].dir, 1);
  assert.equal(s[1].value, -1);
  assert.deepEqual(sanitizeSliders("nope"), []);
  assert.equal(sanitizeView({ cx: 0, cy: 0, sx: 0, sy: 1, xScale: "linear", yScale: "linear" }), null);
  assert.equal(sanitizeView({ cx: 0, cy: NaN, sx: 1, sy: 1, xScale: "linear", yScale: "linear" }), null);
  assert.equal(sanitizeView({ cx: 0, cy: 0, sx: 1, sy: 1, xScale: "cubic", yScale: "linear" }), null);
  assert.equal(sanitizeView(5), null);
  assert.deepEqual(sanitizeView({ cx: 1, cy: 2, sx: 3, sy: 4, xScale: "log", yScale: "linear", gridX: 5 }), {
    cx: 1, cy: 2, sx: 3, sy: 4, xScale: "log", yScale: "linear", showGrid: true, gridX: "", gridY: "",
  });
  assert.equal(cleanName("  \u0007 "), "Unbenannt");
  assert.equal(cleanName("a".repeat(200)).length, 80);
});

test("Projekt: LaTeX-Export mit Zeilen und Geometrie, Name wird maskiert", () => {
  const tex = latexDocument("50% #1_a", "f(x)=x^2\n\n  y=\\sin(x)  \n", ["A = \\left(1,\\, 2\\right)"]);
  assert.ok(tex.includes("\\section*{50\\% \\#1\\_a}"));
  assert.ok(tex.includes("\\[ f(x)=x^2 \\]") && tex.includes("\\[ y=\\sin(x) \\]"));
  assert.ok(tex.includes("\\subsection*{Geometrie}") && tex.includes("\\[ A = \\left(1,\\, 2\\right) \\]"));
  assert.ok(tex.startsWith("\\documentclass") && tex.trimEnd().endsWith("\\end{document}"));
  assert.ok(!latexDocument("x", "", []).includes("Ausdrücke"));
});

// ---------- Speicher ----------
test("Projektspeicher: speichern, laden, auflisten, löschen, zuletzt geöffnet", () => {
  const kv = new MemoryKV();
  const store = new ProjectStore(kv);
  const a = newProject("Alpha", undefined, new Date("2026-01-01T10:00:00Z"));
  const b = newProject("Beta", undefined, new Date("2026-01-02T10:00:00Z"));
  assert.deepEqual(store.save(a), { ok: true });
  assert.deepEqual(store.save(b), { ok: true });
  kv.setItem("fremd", "{}"); // fremde Schlüssel werden ignoriert
  assert.deepEqual(store.list().map((m) => m.name), ["Beta", "Alpha"]);
  assert.deepEqual(store.load(a.id), a);
  assert.equal(store.load("gibtsnicht"), null);
  store.setLast(a.id);
  assert.equal(store.lastId(), a.id);
  store.remove(a.id);
  assert.equal(store.lastId(), null);
  assert.deepEqual(store.list().map((m) => m.name), ["Beta"]);
  // Änderung nach oben sortieren
  const b2 = { ...b, modified: "2026-02-01T00:00:00Z" };
  store.save(b2);
  const c = newProject("Gamma", undefined, new Date("2026-01-15T00:00:00Z"));
  store.save(c);
  assert.deepEqual(store.list().map((m) => m.name), ["Beta", "Gamma"]);
});

test("Projektspeicher: beschädigte Einträge werden übersprungen, volle Platte ändert nichts", () => {
  const kv = new MemoryKV();
  const store = new ProjectStore(kv);
  const p = newProject("Heil");
  store.save(p);
  kv.setItem("mathe-app:project:kaputt", "{nicht json");
  kv.setItem("mathe-app:project:fremd", JSON.stringify({ format: "andere" }));
  assert.deepEqual(store.list().map((m) => m.name), ["Heil"]);
  assert.equal(store.load("kaputt"), null);
  // Speicher voll: Fehlermeldung, vorhandene Daten bleiben
  const edited = { ...p, data: { ...p.data, rows: [{ ...p.data.rows[0], text: "x^2" }] } };
  kv.failAfter = 0;
  const r = store.save(edited);
  assert.ok(!r.ok && r.error.includes("voll"));
  assert.equal(store.load(p.id)?.data.rows[0].text, "");
  // die Kennung kommt aus dem Schlüssel
  kv.failAfter = null;
  store.save(p);
  const raw = JSON.parse(kv.getItem(`mathe-app:project:${p.id}`) as string);
  kv.setItem("mathe-app:project:umbenannt", JSON.stringify(raw));
  assert.equal(store.load("umbenannt")?.id, "umbenannt");
});

// ---------- SVG ----------
function xmlBalanced(svg: string): boolean {
  const stack: string[] = [];
  for (const m of svg.matchAll(/<(\/?)([A-Za-z][\w-]*)([^>]*?)(\/?)>/g)) {
    const [, closing, tag, , selfClose] = m;
    if (selfClose) continue;
    if (closing) {
      if (stack.pop() !== tag) return false;
    } else stack.push(tag);
  }
  return stack.length === 0;
}

test("SVG: Farben, Bögen, gestrichelte Linien, Zustände und Beschneidung", () => {
  assert.equal(cssColor("#2d70b355"), "rgba(45,112,179,0.333)");
  assert.equal(cssColor("#abc"), "#abc");
  const c = new SvgContext(100, 50);
  c.save();
  c.beginPath();
  c.rect(0, 0, 100, 50);
  c.clip();
  c.setLineDash([6, 5]);
  c.lineWidth = 2;
  c.strokeStyle = "#112233";
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(10, 10);
  c.stroke();
  c.restore();
  c.beginPath();
  c.arc(50, 25, 10, 0, Math.PI * 2);
  c.fillStyle = "#ff000080";
  c.globalAlpha = 0.5;
  c.fill();
  c.font = "600 13px system-ui, 'Segoe UI', sans-serif";
  c.textAlign = "center";
  c.fillText('a<b & "c"', 10, 20);
  c.beginPath();
  c.arc(50, 25, 10, 0, Math.PI / 2);
  c.stroke();
  const svg = c.toString();
  assert.ok(xmlBalanced(svg), svg);
  assert.ok(svg.includes('stroke-dasharray="6 5"') && svg.includes('<clipPath id="c1">'));
  assert.ok(svg.includes("a&lt;b &amp; &quot;c&quot;") && svg.includes('text-anchor="middle"'));
  assert.ok(svg.includes('A10 10 0 1 1') && svg.includes('A10 10 0 0 1 50 35'));
  assert.ok(!/NaN|undefined|Infinity/.test(svg));
  // nicht endliche Zahlen führen nicht zu kaputtem SVG
  const d = new SvgContext(10, 10);
  d.beginPath();
  d.moveTo(NaN, Infinity);
  d.lineTo(1, 2);
  d.stroke();
  assert.ok(!/NaN|Infinity/.test(d.toString()));
  // offene Gruppen werden am Ende geschlossen
  const e = new SvgContext(10, 10);
  e.save();
  e.beginPath();
  e.rect(0, 0, 5, 5);
  e.clip();
  assert.ok(xmlBalanced(e.toString()));
});

test("SVG: kompletter Graph samt Geometrie wird mit der vorhandenen Zeichnung ausgegeben", () => {
  const model = buildModel("f(x)=x^3-3x\nx^2+y^2=4\nr=1+\\cos(\\theta)\ny<\\frac{x}{2}-3\n\\frac{1}{x^2-1}");
  const view = defaultView(800, 500);
  const svgc = new SvgContext(view.width, view.height);
  const ctx = svgc as unknown as CanvasRenderingContext2D;
  drawBackground(ctx, view, LIGHT, { show: true, stepX: null, stepY: null });
  drawItems(ctx, view, model.items.map((it) => ({ color: it.color, shapes: it.draw(view) })));
  const c = sample();
  const scene = renderGeometry(c, evaluate(c, ENV), view, new Set());
  drawItems(ctx, view, scene.items);
  for (const l of scene.labels) {
    ctx.font = "600 13px system-ui, 'Segoe UI', sans-serif";
    ctx.fillStyle = l.color;
    ctx.fillText(l.text, l.px, l.py);
  }
  const svg = svgc.toString();
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"'));
  assert.ok(xmlBalanced(svg));
  assert.ok(!/NaN|undefined|Infinity/.test(svg), "nur endliche Zahlen");
  assert.ok((svg.match(/<path /g) ?? []).length > 20, "Raster, Achsen, Kurven und Geometrie");
  assert.ok(svg.includes("<text "), "Achsenbeschriftung");
  assert.ok(svg.length < 3_000_000);
});

test("Projekt: Standardansicht und eindeutige Namen", () => {
  const base = { cx: 0, cy: 0, sx: 50, sy: 50, xScale: "linear" as const, yScale: "linear" as const, showGrid: true, gridX: "", gridY: "" };
  assert.ok(isDefaultView(base));
  assert.ok(!isDefaultView({ ...base, cx: 0.5 }));
  assert.ok(!isDefaultView({ ...base, showGrid: false }));
  assert.ok(!isDefaultView({ ...base, yScale: "log" }));
  assert.equal(uniqueName("Neu", []), "Neu");
  assert.equal(uniqueName("Neu", ["Neu"]), "Neu 2");
  assert.equal(uniqueName("Neu", ["Neu", "Neu 2", "Neu 3"]), "Neu 4");
  assert.equal(uniqueName("  ", ["Unbenannt"]), "Unbenannt 2");
});

test("Projekt: Rundreise über den Speicher mit Auswertung der Geometrie (Funktionen, Slider, Ansicht)", () => {
  const store = new ProjectStore(new MemoryKV());
  const p = demo();
  assert.ok(store.save(p).ok);
  const back = store.load(p.id);
  assert.ok(back);
  assert.deepEqual(back.data.view, p.data.view);
  assert.deepEqual(back.data.sliders, p.data.sliders);
  assert.deepEqual(back.data.rows, p.data.rows);
  assert.equal(fingerprint(back.data.geo), fingerprint(p.data.geo));
  // geladene Konstruktion bleibt bearbeitbar (Punkt ziehen verändert abhängige Objekte wie zuvor)
  const A = p.data.geo.objects[0].id;
  const moved1 = movePoint(p.data.geo, A, -5, -1);
  const moved2 = movePoint(back.data.geo, A, -5, -1);
  assert.equal(fingerprint(moved1), fingerprint(moved2));
});
