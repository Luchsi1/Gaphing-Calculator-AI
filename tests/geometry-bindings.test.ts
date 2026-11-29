import test from "node:test";
import assert from "node:assert/strict";
import { type Construction, type Def, emptyConstruction, addObject, renameObject, validObjectName, movePoint, find, toggleHidden } from "../src/geometry/model.ts";
import { evaluate, describe } from "../src/geometry/compute.ts";
import { geoValues, resolveWithGeometry } from "../src/geometry/bindings.ts";
import { fnEnvOf } from "../src/geometry/functions.ts";
import { buildModel } from "../src/graph/model.ts";
import { rowsFromText, sourceOf } from "../src/editor/rows.ts";

class B {
  c: Construction = emptyConstruction();
  add(d: Def, name?: string): string {
    const r = addObject(this.c, d, name);
    this.c = r.c;
    return r.id;
  }
  pt(x: number, y: number, name?: string): string {
    return this.add({ k: "point", x, y }, name);
  }
}

const resolve = (src: string, c: Construction, params: Record<string, number> = {}) => {
  const rows = rowsFromText(src);
  const build = (extra: Record<string, number>) => buildModel(sourceOf(rows), { ...params, ...extra }, { ids: rows.map((r) => r.id), colors: rows.map((r) => r.color) });
  const model0 = build({});
  return { model0, res: resolveWithGeometry(model0, build, c) };
};
const y = (model: ReturnType<typeof buildModel>, i: number, x: number): number => {
  const it = model.items[i];
  assert.ok(it && it.probe, "Funktion erwartet");
  return it.probe(x);
};

test("Rückrichtung: verwendbare Geometriewerte – Messungen unter ihrem Namen, Punkte als x_A/y_A", () => {
  const b = new B();
  const A = b.pt(1, 2);
  const Bp = b.pt(4, 6);
  const C = b.pt(1, 6, "P_1"); // Name mit Index: keine Koordinaten
  const d = b.add({ k: "distance", a: A, b: Bp });
  const poly = b.add({ k: "polygon", pts: [A, Bp, C] });
  b.add({ k: "area", of: poly });
  const seg = b.add({ k: "segment", a: A, b: Bp });
  const vals = evaluate(b.c);
  const gv = geoValues(b.c, vals);
  assert.deepEqual(gv, { x_A: 1, y_A: 2, x_B: 4, y_B: 6, m_1: 5, m_2: 6 });
  void d;
  void seg;
  // ausgeblendete Objekte zählen weiter, nicht definierte nicht
  const hidden = toggleHidden(b.c, A);
  assert.equal(geoValues(hidden, evaluate(hidden)).x_A, 1);
  const c2 = movePoint(b.c, Bp, 1, 2); // gleiche Punkte: Abstand definiert (0), Polygon-Fläche 0
  assert.equal(geoValues(c2, evaluate(c2)).m_1, 0);
  const l = b.add({ k: "line", a: A, b: Bp });
  const par = b.add({ k: "intersect", a: l, b: l, n: 0 }); // parallel/identisch: nicht definiert
  const gv2 = geoValues(b.c, evaluate(b.c));
  assert.ok(!("o" + par in gv2));
});

test("Rückrichtung: Umbenennen – gültige Namen, Fehler, Auswirkungen", () => {
  for (const n of ["A", "d", "m_1", "A_12", "P_a1"]) assert.ok(validObjectName(n), n);
  for (const n of ["", "AB", "x", "y", "t", "r", "e", "1", "m_", "m_1234", "ä", "a b", "_1", "m__1", "a-b"]) assert.ok(!validObjectName(n), n);
  const b = new B();
  const A = b.pt(0, 0);
  const Bp = b.pt(3, 4);
  const d = b.add({ k: "distance", a: A, b: Bp });
  const c = renameObject(b.c, d, " d ");
  assert.equal(find(c, d)!.name, "d");
  assert.deepEqual(Object.keys(geoValues(c, evaluate(c))).sort(), ["d", "x_A", "x_B", "y_A", "y_B"]);
  assert.throws(() => renameObject(b.c, d, "A"), /vergeben/);
  assert.throws(() => renameObject(b.c, d, "x"), /Name/);
  assert.throws(() => renameObject(b.c, "zzz", "q"), /Unbekannt/);
  assert.equal(find(renameObject(b.c, d, "m_1"), d)!.name, "m_1", "der eigene Name ist erlaubt");
  // Beschreibung nennt die neuen Namen
  const c2 = renameObject(renameObject(c, A, "P"), Bp, "Q");
  const tex = describe(c2, evaluate(c2), find(c2, d)!);
  assert.ok(tex?.startsWith(String.raw`\left|PQ\right|`), tex ?? "");
  // Umbenannter Punkt: Koordinaten unter neuem Namen
  assert.ok("x_P" in geoValues(c2, evaluate(c2)) && !("x_A" in geoValues(c2, evaluate(c2))));
});

test("Rückrichtung: Ausdrücke bekommen Messwerte und Koordinaten aus der Geometrie und folgen dem Ziehen", () => {
  const b = new B();
  const A = b.pt(0, 0);
  const Bp = b.pt(3, 4);
  const d = b.add({ k: "distance", a: A, b: Bp });
  b.c = renameObject(b.c, d, "d");
  const { model0, res } = resolve("f(x)=d x\ng(x)=x_B+y_B x", b.c);
  assert.deepEqual(model0.missing.sort(), ["d", "x_B", "y_B"]);
  assert.deepEqual(res.used, { d: 5, x_B: 3, y_B: 4 });
  assert.deepEqual(res.model.missing, []);
  assert.equal(res.circular, false);
  assert.equal(y(res.model, 0, 2), 10);
  assert.equal(y(res.model, 1, 2), 3 + 8);
  // Punkt ziehen → neue Werte
  const c2 = movePoint(b.c, Bp, 6, 8);
  const r2 = resolve("f(x)=d x\ng(x)=x_B+y_B x", c2).res;
  assert.equal(r2.used.d, 10);
  assert.equal(y(r2.model, 0, 2), 20);
  assert.equal(y(r2.model, 1, 1), 6 + 8);
  // ein Name, den die Geometrie nicht kennt, bleibt fehlend (→ Slider-Vorschlag)
  const r3 = resolve("f(x)=k x+d", b.c).res;
  assert.deepEqual(r3.model.missing, ["k"]);
  assert.deepEqual(r3.used, { d: 5 });
});

test("Rückrichtung: Slider und definierte Konstanten haben Vorrang; ohne Bezug wird nichts neu gebaut", () => {
  const b = new B();
  const A = b.pt(0, 0);
  const Bp = b.pt(3, 4);
  b.c = renameObject(addObject(b.c, { k: "distance", a: A, b: Bp }).c, "o3", "d");
  // Slider d=1 gewinnt
  const s = resolve("f(x)=d x", b.c, { d: 1 });
  assert.deepEqual(s.res.used, {});
  assert.equal(y(s.res.model, 0, 2), 2);
  // Zeile d=7 (definierte Konstante) gewinnt
  const k = resolve("d=7\nf(x)=d x", b.c);
  assert.deepEqual(k.res.used, {});
  assert.equal(y(k.res.model, 0, 2), 14);
  // Ausdruck ohne Geometriebezug: dasselbe Modell, kein zweiter Aufbau
  const plain = resolve("f(x)=x^2", b.c);
  assert.equal(plain.res.model, plain.model0);
  assert.deepEqual(plain.res.used, {});
  // leere Geometrie
  const none = resolve("f(x)=d x", emptyConstruction());
  assert.deepEqual(none.res.model.missing, ["d"]);
  assert.equal(none.res.model, none.model0);
});

test("Rückrichtung: Ketten Funktion → Punkt → Wert → Funktion lösen sich über mehrere Durchgänge auf", () => {
  const b = new B();
  b.add({ k: "onfn", fn: "g", x: 3 }, "P");
  // g(x)=x^2 → y_P = 9; f(x)=y_P; Q liegt auf f (nur definiert, wenn f aufgelöst ist); h(x)=y_Q+1
  const rows = rowsFromText("g(x)=x^2\nf(x)=y_P\nh(x)=y_Q+1");
  b.add({ k: "onfn", fn: "f", x: 1 }, "Q");
  const build = (extra: Record<string, number>) => buildModel(sourceOf(rows), extra, { ids: rows.map((r) => r.id), colors: rows.map((r) => r.color) });
  const res = resolveWithGeometry(build({}), build, b.c);
  assert.deepEqual(res.used, { y_P: 9, y_Q: 9 });
  assert.equal(res.circular, false);
  assert.deepEqual(res.model.missing, []);
  const q = res.vals[b.c.objects[1].id];
  assert.ok(q && q.t === "point" && q.y === 9, "Q ist nach dem Auflösen definiert");
  assert.equal(y(res.model, 2, 5), 10);
});

test("Rückrichtung: echter Zirkelbezug kommt nicht in Gang (Parameter bleiben fehlend), sehr lange Ketten werden gemeldet", () => {
  // f(x)=1+y_P mit P auf f: nichts kann den ersten Wert liefern → y_P fehlt weiter, kein Absturz, keine Endlosschleife
  const rows = rowsFromText("f(x)=1+y_P");
  const b = new B();
  b.add({ k: "onfn", fn: "f", x: 0 }, "P");
  const build = (extra: Record<string, number>) => buildModel(sourceOf(rows), extra, { ids: rows.map((r) => r.id), colors: [] });
  const res = resolveWithGeometry(build({}), build, b.c);
  assert.deepEqual(res.model.missing, ["y_P"]);
  assert.deepEqual(res.used, {});
  assert.equal(res.circular, false);

  // Kette der Länge 3 klappt, eine Kette der Länge 9 übersteigt die Durchgänge und wird gemeldet
  const chain = (n: number) => {
    const lines = ["f_1(x)=1"];
    const g = new B();
    g.add({ k: "onfn", fn: "f_1", x: 0 }, "A");
    const names = "ABCDEFGHIJKLMNOP";
    for (let i = 2; i <= n; i++) {
      lines.push(`f_${i}(x)=y_${names[i - 2]}+1`);
      g.add({ k: "onfn", fn: `f_${i}`, x: 0 }, names[i - 1]);
    }
    const rs = rowsFromText(lines.join("\n"));
    const mk = (extra: Record<string, number>) => buildModel(sourceOf(rs), extra, { ids: rs.map((r) => r.id), colors: [] });
    return resolveWithGeometry(mk({}), mk, g.c);
  };
  const short = chain(3);
  assert.equal(short.circular, false);
  assert.equal(short.used.y_B, 2);
  assert.deepEqual(short.model.missing, []);
  const long = chain(9);
  assert.equal(long.circular, true, "nicht eingependelt");
});

test("Rückrichtung: Geschwindigkeit – Neuauflösen beim Ziehen bleibt im Bereich weniger Millisekunden", () => {
  const b = new B();
  const A = b.pt(0, 0);
  const Bp = b.pt(3, 4);
  b.c = renameObject(addObject(b.c, { k: "distance", a: A, b: Bp }).c, "o3", "d");
  const rows = rowsFromText("f(x)=d x^2\ng(x)=\\sin(x_B x)\ny=x_B+y_B");
  const params = {};
  const build = (extra: Record<string, number>) => buildModel(sourceOf(rows), { ...params, ...extra }, { ids: rows.map((r) => r.id), colors: rows.map((r) => r.color) });
  const model0 = build({});
  resolveWithGeometry(model0, build, b.c); // Aufwärmen
  const t0 = performance.now();
  for (let i = 0; i < 30; i++) {
    const c = movePoint(b.c, Bp, 3 + i * 0.1, 4);
    const r = resolveWithGeometry(model0, build, c);
    assert.equal(r.circular, false);
  }
  assert.ok((performance.now() - t0) / 30 < 150, `${((performance.now() - t0) / 30).toFixed(1)} ms je Bild`);
  void fnEnvOf;
});
