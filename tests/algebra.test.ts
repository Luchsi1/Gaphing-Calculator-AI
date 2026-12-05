import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, toLatex, evalNumber, simplify } from "../src/engine/index.ts";
import { rat } from "../src/engine/poly.ts";
import { evalComplex, cxRoots } from "../src/algebra/complex.ts";
import { cxLatex, cxNum, cxAbs, cxArg } from "../src/algebra/cx.ts";
import { complexRoots } from "../src/algebra/polyroots.ts";
import * as M from "../src/algebra/matrix.ts";
import { evalLinear, valLatex } from "../src/algebra/linear.ts";
import { eigen } from "../src/algebra/eigen.ts";
import { analyzeSequence } from "../src/algebra/sequence.ts";
import { computeExtras } from "../src/algebra/extras.ts";
import { computeSections } from "../src/analysis/sections.ts";
import { layoutPlot } from "../src/algebra/miniplot.ts";
import { emptyPlot } from "../src/algebra/types.ts";

const cx = (s: string) => cxLatex(evalComplex(parse(s)));
const lin = (s: string) => valLatex(evalLinear(parse(s, { vectorOps: true })));
const R = (rows: number[][]): M.RM => rows.map((r) => r.map((x) => rat(BigInt(x))));
const P = (...c: number[]) => c.map((k) => rat(BigInt(k)));
const pm = (rows: string) => `\\begin{pmatrix}${rows}\\end{pmatrix}`;

test("Parser: \\vec ist transparent, \\times bleibt ohne vectorOps eine Multiplikation", () => {
  assert.deepEqual(parse("\\vec{u}"), parse("u"));
  assert.equal(toLatex(simplify(parse("2\\times3"))), "6");
  assert.equal(parse("a\\times b", { vectorOps: true }).t, "fn");
});

test("Komplexe Zahlen: Grundrechenarten exakt", () => {
  assert.equal(cx("(1+2i)(3-i)"), "5 + 5\\, i");
  assert.equal(cx("i^{101}"), "i");
  assert.equal(cx("\\frac{3+4i}{1-2i}"), "-1 + 2\\, i");
  assert.equal(cx("\\sqrt{-4}"), "2\\, i");
  assert.equal(cx("\\sqrt{3+4i}"), "2 + i");
  assert.equal(cx("e^{i\\pi}"), "-1");
  assert.equal(cx("(1+i)^{8}"), "16");
});

test("Komplexe Zahlen: Betrag, Argument, Wurzeln", () => {
  const z = evalComplex(parse("1+i"));
  assert.equal(toLatex(cxAbs(z)), "\\sqrt{2}");
  assert.equal(toLatex(cxArg(z)), "\\frac{\\pi}{4}");
  const roots = cxRoots(evalComplex(parse("-1")), 4).map(cxNum);
  assert.equal(roots.length, 4);
  for (const r of roots) assert.ok(Math.abs(Math.hypot(r.re, r.im) - 1) < 1e-12);
  assert.throws(() => evalComplex(parse("x+i")), /Unbekannte Variable/);
});

test("Polynome: komplexe Nullstellen exakt bzw. numerisch", () => {
  const q = complexRoots(P(5, 2, 1)).map((r) => cxLatex(r.z!));
  assert.deepEqual(q, ["-1 + 2\\, i", "-1 - 2\\, i"]);
  const c = complexRoots(P(-8, 0, 0, 1));
  assert.equal(c.length, 3);
  assert.equal(cxLatex(c[0].z!), "2");
  const u = complexRoots(P(1, 0, 0, 0, 1));
  assert.equal(u.length, 4);
  for (const r of u) assert.ok(Math.abs(Math.hypot(r.re, r.im) - 1) < 1e-9);
});

test("Matrizen: Determinante, Inverse, Rang, charakteristisches Polynom", () => {
  const B = R([[1, 2, 3], [4, 5, 6], [7, 8, 10]]);
  assert.equal(M.det(B).n, -3n);
  assert.equal(M.rank(B), 3);
  assert.equal(M.rank(R([[1, 2], [2, 4]])), 1);
  const inv = M.inverse(B)!;
  assert.deepEqual(M.mulM(B, inv).map((r) => r.map((x) => `${x.n}/${x.d}`)), [["1/1", "0/1", "0/1"], ["0/1", "1/1", "0/1"], ["0/1", "0/1", "1/1"]]);
  assert.equal(M.inverse(R([[1, 2], [2, 4]])), null);
  assert.deepEqual(M.charPoly(R([[2, 1], [1, 3]])).map((x) => Number(x.n)), [5, -5, 1]);
});

test("Vektor-/Matrixausdrücke", () => {
  assert.equal(lin("(1,2,3)\\cdot(4,5,6)"), "32");
  assert.equal(lin("(1,2,3)\\times(4,5,6)"), "\\left(-3, 6, -3\\right)");
  assert.equal(lin("|(3,4)|"), "5");
  assert.equal(lin("\\operatorname{norm}((1,2,3))"), "\\sqrt{14}");
  assert.equal(lin(`${pm("1&2\\\\3&4")}${pm("5\\\\6")}`), "\\begin{pmatrix} 17 \\\\ 39 \\end{pmatrix}");
  assert.equal(lin(`\\begin{vmatrix}1&2\\\\3&4\\end{vmatrix}`), "-2");
  assert.equal(lin(`\\operatorname{det}(${pm("a&b\\\\c&d")})`), "ad - bc");
  assert.throws(() => lin("(1,2,3)+(1,2)"), /Dimension/);
  assert.throws(() => lin(`${pm("1&2\\\\2&4")}^{-1}`), /nicht invertierbar/);
  assert.throws(() => lin("(1,2)\\times(3,4)"), /3 Komponenten/);
});

test("Eigenwerte: reell, komplex, irrational; Eigenvektoren erfüllen A v = λ v", () => {
  const rot = eigen(R([[0, -1], [1, 0]]));
  assert.deepEqual(rot.pairs.map((p) => cxLatex(p.root.z!)), ["i", "-i"]);
  const fib = eigen(R([[1, 1], [1, 0]]));
  assert.deepEqual(fib.pairs.map((p) => p.root.z !== null), [true, true]);
  assert.ok(Math.abs(fib.pairs[1].root.re - 1.618033988749895) < 1e-12);
  const A = R([[0, 1, 0], [0, 0, 1], [1, 0, 0]]);
  for (const p of eigen(A).pairs) {
    const lam = { re: p.root.re, im: p.root.im };
    const v = p.vectors[0].num;
    for (let i = 0; i < 3; i++) {
      const av = A[i].reduce((s, x, j) => ({ re: s.re + Number(x.n) * v[j].re, im: s.im + Number(x.n) * v[j].im }), { re: 0, im: 0 });
      const lv = { re: lam.re * v[i].re - lam.im * v[i].im, im: lam.re * v[i].im + lam.im * v[i].re };
      assert.ok(Math.hypot(av.re - lv.re, av.im - lv.im) < 1e-9);
    }
  }
});

test("Folgen: Glieder, geschlossene Form, Grenzwerte", () => {
  const lat = (s: string) => analyzeSequence(s).items.map((i) => i.latex);
  assert.ok(lat("a_n=2n+1").some((l) => l.includes("\\lim") && l.endsWith("\\infty")));
  const rec = analyzeSequence("a_{n+1}=2a_n+1\na_1=3");
  assert.equal(rec.error, undefined);
  assert.ok(rec.items.some((i) => i.latex.startsWith("a_{1} = 3,\\; a_{2} = 7,\\; a_{3} = 15")));
  assert.ok(rec.items.some((i) => i.latex.startsWith("a_n = ") && i.latex.includes("2^{n")));
  const conv = analyzeSequence("a_{n+1}=\\frac{1}{2}a_n+3\na_1=0");
  assert.ok(conv.items.some((i) => i.exact && i.latex === "\\lim_{n\\to\\infty} a_n = 6"));
  const alt = analyzeSequence("a_n=(-1)^n");
  assert.ok(alt.items.some((i) => i.latex.includes("existiert nicht")));
  assert.ok(!alt.items.some((i) => i.latex.includes("\\approx")));
  const fib = analyzeSequence("a_{n+2}=a_{n+1}+a_n\na_1=1\na_2=1");
  assert.ok(fib.items.some((i) => i.latex.includes("a_{10} = 55")));
  const lin2 = analyzeSequence("a_{n+2}=5a_{n+1}-6a_n\na_0=0\na_1=1");
  assert.ok(lin2.items.some((i) => i.latex.endsWith("\\infty") && i.exact));
  assert.match(analyzeSequence("a_{n+1}=a_{n+2}\na_1=1").error ?? "", /frühere Glieder/);
});

test("Rechner: Zusatztools nur bei passender Eingabe, sonst bisheriges Verhalten", () => {
  assert.equal(computeExtras("y=2x+1\nf(x)=x^2"), null);
  assert.equal(computeExtras("x^2-4=0"), null);
  const secs = computeExtras("A=\\begin{pmatrix}2&1\\\\1&2\\end{pmatrix}\n\\operatorname{eig}(A)\nA^{-1}")!;
  assert.ok(secs.some((s) => s.title === "Eigenwerte"));
  assert.ok(secs.some((s) => s.items.some((i) => i.latex.includes("\\frac{2}{3}"))));
  assert.ok(computeSections("z=3+4i\nz^2").every((s) => s.extras));
  assert.equal(computeExtras("z=3+4i\nz^2")!.at(-1)!.items[0].latex.endsWith("-7 + 24\\, i"), true);
  const bad = computeExtras("\\operatorname{det}(\\begin{pmatrix}1&2\\end{pmatrix})")!;
  assert.ok(bad[0].error);
});

test("Gleichungen: komplexe Lösungen werden ergänzt", () => {
  const withC = computeSections("x^2+1=0");
  assert.ok(withC.some((s) => s.title === "Komplexe Lösungen"));
  assert.ok(!computeSections("x^2-4=0").some((s) => s.title === "Komplexe Lösungen"));
});

test("Zeichnung: alle Koordinaten endlich und im Bild", () => {
  const spec = emptyPlot(true);
  spec.points.push({ x: 3, y: 4 });
  spec.arrows.push({ x1: 0, y1: 0, x2: 3, y2: 4 });
  spec.circles.push(5);
  const l = layoutPlot(spec);
  for (const it of l.items) {
    const nums = it.k === "line" ? [it.x1, it.y1, it.x2, it.y2] : it.k === "circle" ? [it.cx, it.cy, it.r] : [it.x, it.y];
    assert.ok(nums.every(Number.isFinite));
  }
  const dot = l.items.find((i) => i.k === "circle" && i.cls === "dot") as { cx: number; cy: number };
  assert.ok(dot.cx > 0 && dot.cx < l.width && dot.cy > 0 && dot.cy < l.height);
  assert.ok(evalNumber(parse("1")) === 1);
});
