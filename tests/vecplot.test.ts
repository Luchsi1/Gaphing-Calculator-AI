import { test } from "node:test";
import assert from "node:assert/strict";
import { buildModel } from "../src/graph/model.ts";
import { defaultView, xToPx, yToPx } from "../src/graph/viewport.ts";
import { fmtComplex, fmtNum } from "../src/graph/vecplot.ts";
import type { Shape } from "../src/graph/items.ts";

const view = defaultView();
const near = (a: number, b: number, tol = 1e-6): void => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);
const shapesOf = (src: string, params: Record<string, number> = {}): Shape[][] => buildModel(src, params).items.map((it) => it.draw(view));
const arrow = (sh: Shape[]): Extract<Shape, { type: "arrow" }> => sh.find((s) => s.type === "arrow") as Extract<Shape, { type: "arrow" }>;
const point = (sh: Shape[]): [number, number] => {
  const p = sh.find((s) => s.type === "points") as Extract<Shape, { type: "points" }>;
  return [p.pts[0], p.pts[1]];
};
const label = (sh: Shape[]): string => (sh.find((s) => s.type === "label") as Extract<Shape, { type: "label" }>).text;
/** Pfeilspitze in Koordinaten zurückrechnen */
const tip = (a: { x1: number; y1: number }): [number, number] => [(a.x1 - xToPx(view, 0)) / (xToPx(view, 1) - xToPx(view, 0)), (a.y1 - yToPx(view, 0)) / (yToPx(view, 1) - yToPx(view, 0))];

test("Vektor: \\vec{v}=(2,3) wird als Pfeil vom Ursprung gezeichnet und beschriftet", () => {
  const m = buildModel("\\vec{v}=(2,3)");
  assert.equal(m.lines[0].kind, "function");
  assert.equal(m.lines[0].shape, "vector");
  const sh = m.items[0].draw(view);
  const a = arrow(sh);
  near(a.x0, xToPx(view, 0));
  near(a.y0, yToPx(view, 0));
  const [x, y] = tip(a);
  near(x, 2);
  near(y, 3);
  assert.equal(label(sh), "v");
});

test("Vektorrechnung: Summe, Vielfaches, Differenz mit definierten Vektoren", () => {
  const all = shapesOf("\\vec{u}=(1,2)\n\\vec{v}=(3,-1)\n\\vec{u}+\\vec{v}\n2\\vec{u}\n\\vec{w}=\\vec{u}-\\vec{v}");
  assert.equal(all.length, 5);
  const t = (i: number): [number, number] => tip(arrow(all[i]));
  assert.deepEqual(t(2).map((v) => Math.round(v * 1e6) / 1e6), [4, 1]);
  assert.deepEqual(t(3).map((v) => Math.round(v * 1e6) / 1e6), [2, 4]);
  assert.deepEqual(t(4).map((v) => Math.round(v * 1e6) / 1e6), [-2, 3]);
  assert.equal(label(all[2]), "(4, 1)");
  assert.equal(label(all[4]), "w");
});

test("Vektor mit Slider und fehlendem Parameter", () => {
  const withA = buildModel("\\vec{v}=(a,2)", { a: 5 });
  assert.equal(withA.lines[0].shape, "vector");
  near(tip(arrow(withA.items[0].draw(view)))[0], 5);
  const without = buildModel("\\vec{v}=(a,2)");
  assert.equal(without.lines[0].kind, "pending");
  assert.deepEqual(without.missing, ["a"]);
  // Zeile a=3 definiert den Parameter
  near(tip(arrow(buildModel("a=3\n\\vec{v}=(a,2)").items[0].draw(view)))[0], 3);
});

test("Vektoren: 3D wird gespeichert, aber nicht gezeichnet; Skalarprodukt und Fehler", () => {
  const m = buildModel("\\vec{p}=(1,2,3)\n\\vec{u}=(1,2)\n\\vec{q}=(4,-2)\n\\operatorname{dot}(u,q)\n\\vec{z}=5\n\\vec{a}=(1,2)+\\vec{nope}");
  assert.equal(m.lines[0].kind, "definition");
  assert.match(m.lines[0].message ?? "", /3D/);
  assert.equal(m.lines[3].kind, "definition");
  assert.match(m.lines[3].message ?? "", /Ergebnis: 0/);
  assert.equal(m.lines[4].kind, "definition"); // Zahl als \vec: Hinweis statt Pfeil
  assert.equal(m.items.length, 2);
});

test("Komplexe Zahlen: z=3+4i, w=z^2, Konjugierte, Betrag, freie Ausdrücke", () => {
  const all = shapesOf("z=3+4i\nw=z^2\n\\overline{z}\n|z|\n1+i\ni^2");
  const px = (re: number, im: number): [number, number] => [xToPx(view, re), yToPx(view, im)];
  const pts = all.map(point);
  const eq = (i: number, re: number, im: number): void => {
    const [ex, ey] = px(re, im);
    near(pts[i][0], ex);
    near(pts[i][1], ey);
  };
  eq(0, 3, 4);
  eq(1, -7, 24);
  eq(2, 3, -4);
  eq(3, 5, 0);
  eq(4, 1, 1);
  eq(5, -1, 0);
  assert.equal(label(all[0]), "z");
  assert.equal(label(all[1]), "w");
  assert.equal(label(all[4]), "1+i");
  assert.equal(label(all[5]), "−1");
});

test("Komplexe Zahl mit Slider; unbekannte Namen melden Parameter", () => {
  const m = buildModel("z=a+2i", { a: 1.5 });
  assert.equal(m.lines[0].shape, "complex");
  near(point(m.items[0].draw(view))[0], xToPx(view, 1.5));
  const miss = buildModel("z=a+2i");
  assert.equal(miss.lines[0].kind, "pending");
  assert.deepEqual(miss.missing, ["a"]);
});

test("Bestehendes bleibt: Punkte, Parameter, Funktionen, Gleichungen ohne i", () => {
  const m = buildModel("(2,3)\na=2\nf(x)=a x\nx^2+y^2=4\nz=3\n\\frac{1}{x}");
  assert.deepEqual(m.lines.map((l) => l.kind), ["function", "parameter", "function", "function", "parameter", "function"]);
  assert.deepEqual(m.lines.map((l) => l.shape), ["point", undefined, "explicit", "implicit", undefined, "explicit"]);
  // Variablen x/y/t in einer Zeile mit i werden nicht als komplexe Zahl gedeutet
  const k = buildModel("x+i");
  assert.notEqual(k.lines[0].shape, "complex");
});

test("Formatierung der Beschriftungen", () => {
  assert.equal(fmtNum(-2), "−2");
  assert.equal(fmtNum(0.5), "0.5");
  assert.equal(fmtNum(1 / 3), "0.3333");
  assert.equal(fmtNum(-1e-9), "0");
  assert.equal(fmtComplex(3, 4), "3+4i");
  assert.equal(fmtComplex(-7, -24), "−7−24i");
  assert.equal(fmtComplex(0, 1), "i");
  assert.equal(fmtComplex(0, -2), "−2i");
  assert.equal(fmtComplex(2, 0), "2");
  assert.equal(fmtComplex(1, 1), "1+i");
});
