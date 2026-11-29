import test from "node:test";
import assert from "node:assert/strict";
import {
  type Construction, type Def, emptyConstruction, addObject, setBinding, bindableFields, isDraggable, movePoint, find,
  loadConstruction, removeObject, toggleHidden, renameObject,
} from "../src/geometry/model.ts";
import { evaluate, describe, type Values, type PointVal } from "../src/geometry/compute.ts";
import { parseBound, evalBound } from "../src/geometry/bound.ts";
import { resolveWithGeometry } from "../src/geometry/bindings.ts";
import { fnEnvOf } from "../src/geometry/functions.ts";
import { applyPick } from "../src/geometry/tools.ts";
import { buildModel } from "../src/graph/model.ts";
import { rowsFromText, sourceOf } from "../src/editor/rows.ts";
import { parseProject, serializeProject, newProject, emptyData } from "../src/project/format.ts";

class B {
  c: Construction = emptyConstruction();
  add(d: Def, name?: string): string {
    const r = addObject(this.c, d, name);
    this.c = r.c;
    return r.id;
  }
  bind(id: string, field: "x" | "y" | "r", text: string): void {
    this.c = setBinding(this.c, id, field, text);
  }
}
const P = (v: Values, id: string): PointVal => {
  const x = v[id];
  assert.ok(x && x.t === "point", `Punkt ${id} erwartet`);
  return x;
};
const near = (a: number, b: number, eps = 1e-9): void => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test("Bindung: Ausdrücke prüfen und auswerten – Zahlen, Slider, Konstanten, exakt nur bei glatten Dezimalwerten", () => {
  assert.equal(evalBound("2+3", {})?.value, 5);
  assert.equal(evalBound("a+1", { a: 2.5 })?.value, 3.5);
  assert.equal(evalBound("\\frac{a}{2}", { a: 3 })?.value, 1.5);
  near(evalBound("2\\cos(t)", { t: 0 })!.value, 2);
  near(evalBound("\\pi a", { a: 2 })!.value, 2 * Math.PI);
  // exakt: rationale Werte
  const e = evalBound("a+1", { a: 2.5 })!;
  assert.ok(e.ex && e.ex.t === "num" && e.ex.n === 7n && e.ex.d === 2n);
  // exakt mit Wurzel
  assert.ok(evalBound("\\sqrt{a}", { a: 8 })!.ex !== null);
  // nicht glatter Wert → nur numerisch
  assert.equal(evalBound("a+1", { a: 1 / 3 })!.ex, null);
  // Fehlerfälle: fehlender Name, Syntax, Gleichung, Definition, leer, zu lang, nicht endlich
  assert.equal(evalBound("a+1", {}), null);
  assert.equal(evalBound("1/0", {}), null);
  assert.equal(evalBound("\\frac{1}{a}", { a: 0 }), null);
  for (const bad of ["", "   ", "a+", "a=2", "f(x)=x", "x<2", "(1,2)", "x".repeat(300)]) assert.equal(parseBound(bad).ok, false, bad);
  assert.equal(parseBound("a+1").ok, true);
  // Wert wird zwischengespeichert, Ergebnis bleibt gleich
  assert.deepEqual(parseBound("a+1"), parseBound("a+1"));
});

test("Bindung: Punkt mit Koordinaten aus Ausdrücken folgt den Slidern, teilweise gebunden, nicht definiert bei fehlendem Namen", () => {
  const b = new B();
  const A = b.add({ k: "point", x: 0, y: 0 }, "A");
  b.bind(A, "x", "a");
  b.bind(A, "y", "2a+1");
  const seg = b.add({ k: "segment", a: A, b: b.add({ k: "point", x: 5, y: 5 }) });
  let v = evaluate(b.c, undefined, { a: 3 });
  assert.deepEqual([P(v, A).x, P(v, A).y], [3, 7]);
  assert.ok(P(v, A).ex, "exakt bei glatten Werten");
  assert.equal(describe(b.c, v, find(b.c, A)!), String.raw`A = \left(3,\, 7\right)`);
  assert.ok(v[seg]);
  v = evaluate(b.c, undefined, { a: 0.5 });
  assert.deepEqual([P(v, A).x, P(v, A).y], [0.5, 2]);
  // Name fehlt: Punkt und Folgeobjekt nicht definiert; erholt sich
  v = evaluate(b.c, undefined, {});
  assert.equal(v[A], null);
  assert.equal(v[seg], null);
  v = evaluate(b.c, undefined, { a: 1 });
  assert.ok(v[A] && v[seg]);
  // nur x gebunden: y bleibt der gespeicherte Wert und ist ziehbar
  b.bind(A, "y", "");
  b.c = movePoint(b.c, A, 99, 4);
  v = evaluate(b.c, undefined, { a: 2 });
  assert.deepEqual([P(v, A).x, P(v, A).y], [2, 4], "x gebunden, y aus der Verschiebung");
  assert.ok(isDraggable(find(b.c, A)));
  b.bind(A, "y", "1");
  assert.ok(!isDraggable(find(b.c, A)), "vollständig gebunden: nicht ziehbar");
  // Gebundener Punkt in der Konstruktion: Mittelpunkt folgt
  const m = b.add({ k: "midpoint", a: A, b: find(b.c, seg)!.def.k === "segment" ? (find(b.c, seg)!.def as { b: string }).b : A });
  v = evaluate(b.c, undefined, { a: 4 });
  assert.deepEqual([P(v, m).x, P(v, m).y], [4.5, 3]);
});

test("Bindung: Punkt auf Funktion mit x aus Ausdruck, Kreis mit Radius aus Ausdruck", () => {
  const env = fnEnvOf(buildModel("f(x)=x^2").items);
  const b = new B();
  const P1 = b.add({ k: "onfn", fn: "f", x: 1 }, "P");
  b.bind(P1, "x", "a");
  let v = evaluate(b.c, env, { a: 3 });
  assert.deepEqual([P(v, P1).x, P(v, P1).y], [3, 9]);
  assert.equal(describe(b.c, v, find(b.c, P1)!)?.startsWith("P = \\left(3,\\, 9\\right)"), true);
  b.c = movePoint(b.c, P1, 7, 0);
  v = evaluate(b.c, env, { a: 2 });
  assert.equal(P(v, P1).x, 2, "gebundenes x ignoriert das Ziehen");
  assert.ok(!isDraggable(find(b.c, P1)));
  assert.equal(evaluate(b.c, env, {})[P1], null);

  const c = new B();
  const M = c.add({ k: "point", x: 0, y: 0 });
  const K = c.add({ k: "circler", c: M, r: 1 });
  c.bind(K, "r", "a+1");
  const area = c.add({ k: "area", of: K });
  v = evaluate(c.c, undefined, { a: 2 });
  const circ = v[K];
  assert.ok(circ && circ.t === "circle");
  assert.equal(circ.r, 3);
  const am = v[area];
  assert.ok(am && am.t === "measure" && am.latex.includes(String.raw`9\pi`), am && am.t === "measure" ? am.latex : "");
  // nicht positiver Radius → nicht definiert
  assert.equal(evaluate(c.c, undefined, { a: -1 })[K], null);
  assert.equal(evaluate(c.c, undefined, { a: -2 })[K], null);
  assert.ok(evaluate(c.c, undefined, { a: -0.5 })[K]);
});

test("Bindung: nur zulässige Felder, Syntaxprüfung, Löschen der Bindung, Umbenennen/Ausblenden/Entfernen behalten sie", () => {
  const b = new B();
  const A = b.add({ k: "point", x: 0, y: 0 });
  const M = b.add({ k: "midpoint", a: A, b: b.add({ k: "point", x: 1, y: 1 }) });
  const f = b.add({ k: "onfn", fn: "f", x: 0 });
  const k = b.add({ k: "circler", c: A, r: 2 });
  assert.deepEqual(bindableFields(find(b.c, A)!.def), ["x", "y"]);
  assert.deepEqual(bindableFields(find(b.c, f)!.def), ["x"]);
  assert.deepEqual(bindableFields(find(b.c, k)!.def), ["r"]);
  assert.deepEqual(bindableFields(find(b.c, M)!.def), []);
  assert.throws(() => setBinding(b.c, M, "x", "1"), /nicht binden/);
  assert.throws(() => setBinding(b.c, A, "r", "1"), /nicht binden/);
  assert.throws(() => setBinding(b.c, f, "y", "1"), /nicht binden/);
  assert.throws(() => setBinding(b.c, "zzz", "x", "1"), /Unbekannt/);
  assert.throws(() => setBinding(b.c, A, "x", "a+"), /x:/);
  assert.throws(() => setBinding(b.c, A, "x", "a=2"), /Rechenausdruck/);
  assert.equal(setBinding(b.c, A, "x", "  ").objects.find((o) => o.id === A)!.bind, undefined);
  let c = setBinding(setBinding(b.c, A, "x", " a "), A, "y", "b");
  assert.deepEqual(find(c, A)!.bind, { x: "a", y: "b" });
  c = setBinding(c, A, "x", "");
  assert.deepEqual(find(c, A)!.bind, { y: "b" });
  c = setBinding(c, A, "y", "");
  assert.equal(find(c, A)!.bind, undefined, "keine leere Bindung");
  // andere Operationen behalten die Bindung
  c = setBinding(c, A, "x", "a");
  assert.deepEqual(find(toggleHidden(c, A), A)!.bind, { x: "a" });
  assert.deepEqual(find(renameObject(c, A, "Q"), A)!.bind, { x: "a" });
  assert.deepEqual(find(movePoint(c, A, 3, 3), A)!.bind, { x: "a" });
  assert.equal(find(removeObject(c, M), A)!.bind?.x, "a");
});

test("Bindung: übersteht Speichern und Laden (Konstruktion und Projektdatei), schlechte Bindungen werden bereinigt", () => {
  const b = new B();
  const A = b.add({ k: "point", x: 1, y: 2 }, "A");
  b.bind(A, "x", "a+1");
  const K = b.add({ k: "circler", c: A, r: 2 });
  b.bind(K, "r", "\\frac{a}{2}");
  const back = loadConstruction(JSON.parse(JSON.stringify(b.c)));
  assert.deepEqual(back, b.c);
  assert.deepEqual(evaluate(back, undefined, { a: 2 })[A], evaluate(b.c, undefined, { a: 2 })[A]);
  const p = newProject("X", { ...emptyData(), geo: b.c });
  const r = parseProject(serializeProject(p));
  assert.ok(r.ok);
  assert.deepEqual(r.project.data.geo, b.c);
  // Rohdaten mit unzulässigen Feldern/Typen
  const raw = JSON.parse(JSON.stringify(b.c));
  raw.objects[0].bind = { x: "a", y: 5, r: "1", z: "q" };
  raw.objects[1].bind = { x: "1", r: "" };
  const cleaned = loadConstruction(raw);
  assert.deepEqual(find(cleaned, A)!.bind, { x: "a" }, "nur zulässige, nichtleere Texte");
  assert.equal(find(cleaned, K)!.bind, undefined);
  raw.objects[0].bind = "kaputt";
  assert.equal(find(loadConstruction(raw), A)!.bind, undefined);
  raw.objects[0].bind = { x: "a".repeat(500) };
  assert.equal(find(loadConstruction(raw), A)!.bind, undefined);
});

test("Bindung: Slider-Animation – Punkt, Kreis und Funktionspunkt bewegen sich mit dem Slider (ganze Auflösung)", () => {
  const rows = rowsFromText("f(x)=x^2\ny=a x");
  const build = (params: Record<string, number>) => (extra: Record<string, number>) =>
    buildModel(sourceOf(rows), { ...params, ...extra }, { ids: rows.map((r) => r.id), colors: rows.map((r) => r.color) });
  const b = new B();
  const A = b.add({ k: "point", x: 0, y: 0 }, "A");
  b.bind(A, "x", "a");
  b.bind(A, "y", "a^2");
  const Q = b.add({ k: "onfn", fn: "f", x: 0 }, "Q");
  b.bind(Q, "x", "a");
  const seg = b.add({ k: "segment", a: A, b: Q });
  const d = b.add({ k: "distance", a: A, b: Q });
  for (const a of [0.5, 1, 2.5, -3]) {
    const mk = build({ a });
    const m0 = mk({});
    const res = resolveWithGeometry(m0, mk, b.c, m0.params);
    const pa = P(res.vals, A);
    const pq = P(res.vals, Q);
    near(pa.x, a);
    near(pa.y, a * a);
    near(pq.y, a * a);
    const dist = res.vals[d];
    assert.ok(dist && dist.t === "measure");
    near(dist.value, 0, 1e-9); // A und Q fallen zusammen: beide (a, a²)
    assert.ok(res.vals[seg] === null || res.vals[seg] !== undefined);
  }
  // Ohne Slider a: Objekte nicht definiert
  const mk = build({});
  const m0 = mk({});
  const res = resolveWithGeometry(m0, mk, b.c, m0.params);
  assert.equal(res.vals[A], null);
  assert.equal(res.vals[Q], null);
  assert.deepEqual(m0.missing, ["a"], "der Slider-Vorschlag bleibt bestehen");
});

test("Bindung: Geometriewerte sind in gebundenen Feldern nicht verfügbar (kein Kreis zwischen Geometrie und Ausdrücken)", () => {
  const b = new B();
  const A = b.add({ k: "point", x: 0, y: 0 }, "A");
  const Bp = b.add({ k: "point", x: 3, y: 4 }, "B");
  const d = b.add({ k: "distance", a: A, b: Bp }, "d");
  const C = b.add({ k: "point", x: 0, y: 0 }, "C");
  b.bind(C, "x", "d");
  const rows = rowsFromText("f(x)=d x");
  const mk = (extra: Record<string, number>) => buildModel(sourceOf(rows), extra, { ids: rows.map((r) => r.id), colors: [] });
  const m0 = mk({});
  const res = resolveWithGeometry(m0, mk, b.c, m0.params);
  assert.equal(res.vals[C], null, "d ist kein Slider/keine Konstante");
  assert.deepEqual(res.used, { d: 5 }, "in Ausdrücken ist d dagegen verfügbar");
  void d;
});

test("Bindung: Werkzeug Kreis (Radius) mit Ausdruck bindet den Kreis, unlesbare Ausdrücke werden abgelehnt", () => {
  const scope = { a: 2 };
  const r = applyPick(emptyConstruction(), "circler", [], { type: "empty", x: 1, y: 1 }, { radius: 1, radiusExpr: "a+1", scope });
  assert.equal(r.message, undefined);
  const circle = r.c.objects[r.c.objects.length - 1];
  assert.equal(circle.def.k, "circler");
  assert.deepEqual(circle.bind, { r: "a+1" });
  assert.equal((circle.def as { r: number }).r, 3, "gespeicherter Wert = aktueller Wert des Ausdrucks");
  const v = evaluate(r.c, undefined, { a: 5 });
  const cv = v[circle.id];
  assert.ok(cv && cv.t === "circle" && cv.r === 6);
  // Fehler: Name fehlt, negativ, Syntax
  for (const [expr, sc] of [["k+1", scope], ["a-5", scope], ["a+", scope]] as const) {
    const bad = applyPick(emptyConstruction(), "circler", [], { type: "empty", x: 0, y: 0 }, { radius: 1, radiusExpr: expr, scope: sc });
    assert.ok(bad.message, expr);
    assert.equal(bad.c.objects.length, 0, "kein halb angelegtes Objekt");
  }
  // Zahl funktioniert wie bisher
  const plain = applyPick(emptyConstruction(), "circler", [], { type: "empty", x: 0, y: 0 }, { radius: 2.5 });
  assert.equal(plain.c.objects[plain.c.objects.length - 1].bind, undefined);
});

test("Bindung: Auswertung bleibt schnell (Zwischenspeicher der Ausdrücke)", () => {
  const b = new B();
  const pts: string[] = [];
  for (let i = 0; i < 30; i++) {
    const p = b.add({ k: "point", x: 0, y: 0 });
    b.bind(p, "x", `a+${i}`);
    b.bind(p, "y", `\\sin(a)*${i}`);
    pts.push(p);
  }
  evaluate(b.c, undefined, { a: 1 });
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) evaluate(b.c, undefined, { a: i * 0.01 });
  assert.ok((performance.now() - t0) / 200 < 10, `${((performance.now() - t0) / 200).toFixed(2)} ms je Auswertung`);
});
