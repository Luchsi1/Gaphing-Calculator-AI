import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, solveEquation, scanRoots } from "../src/engine/index.ts";
import { computeWorksheet, splitBlocks } from "../src/analysis/worksheet.ts";

const solve = (src: string, R: number): number[] => {
  const e = parse(src) as { args: [never, never] };
  return solveEquation(e.args[0], e.args[1], "x", {}, [-R, R]).solutions.map((s) => s.value);
};
const latexOf = (src: string): string[] => computeWorksheet(src).flatMap((b) => b.sections.flatMap((s) => s.items.map((i) => i.latex)));

test("Suchbereich: Lösungen gehen bei größerem Bereich nicht verloren", () => {
  for (const R of [10, 100, 1e3, 1e4, 1e5, 1e7]) {
    assert.equal(solve("\\ln(x)=x-5", R).length, 2, `ln x = x−5, R=${R}`);
    assert.equal(solve("x^2=\\ln(x)+3", R).length, 2, `x² = ln x + 3, R=${R}`);
    assert.equal(solve("e^x=x+5", R).length, 2, `e^x = x+5, R=${R}`);
    assert.equal(solve("x^2\\cdot e^{x}=100000", R).length, 1, `x² eˣ = 1e5, R=${R}`);
  }
  const r = solve("\\ln(x)=x-5", 1e5).sort((a, b) => a - b);
  assert.ok(Math.abs(r[0] - 0.0067) < 1e-3 && Math.abs(r[1] - 6.9365) < 1e-3);
});

test("Suchbereich: Rundungsrauschen erzeugt keine Scheinlösungen (tan x = x)", () => {
  const r = solve("\\tan(x)=x", 10);
  assert.equal(r.length, 5);
  assert.ok(r.some((x) => x === 0));
});

test("Suchbereich: ±∞ am Überlauf zählt als Vorzeichenwechsel, Pole nicht", () => {
  assert.equal(scanRoots((x) => Math.exp(x) - 1e6, -1e7, 1e7).length, 1);
  assert.equal(scanRoots((x) => 1 / x, -10, 10).length, 0);
});

test("Suchbereich: ohne Lösung wird automatisch erweitert; viele Lösungen werden gekürzt und als periodisch erkannt", () => {
  const e = parse("e^x=1000000") as { args: [never, never] };
  const r = solveEquation(e.args[0], e.args[1], "x", {}, [-10, 10]);
  assert.equal(r.solutions.length, 1);
  assert.match(r.note ?? "", /automatisch/);
  const p = parse("\\sin(x)=0.5") as { args: [never, never] };
  const q = solveEquation(p.args[0], p.args[1], "x", {}, [-1e5, 1e5]);
  assert.equal(q.solutions.length, 40);
  assert.match(q.note ?? "", /2π-periodisch/);
  assert.match(q.note ?? "", /nächsten an 0/);
});

test("Rechenblatt: Blöcke werden an Leerzeilen getrennt", () => {
  const b = splitBlocks("x^2=4\ny=x\n\n\n2+3\n");
  assert.deepEqual(b.map((x) => [x.startLine, x.lines.length]), [[1, 2], [5, 1]]);
});

test("Ungleichungen: Intervalle exakt", () => {
  assert.deepEqual(latexOf("x^2-4>0"), ["x \\in (-\\infty,\\, -2) \\cup (2,\\, \\infty)"]);
  assert.deepEqual(latexOf("x^2-4\\le 0"), ["x \\in [-2,\\, 2]"]);
  assert.deepEqual(latexOf("\\frac{x-1}{x+2}\\ge 0"), ["x \\in (-\\infty,\\, -2) \\cup [1,\\, \\infty)"]);
  assert.deepEqual(latexOf("1<x<5"), ["x \\in (1,\\, 5)"]);
  assert.deepEqual(latexOf("(x-1)^2\\le 0"), ["x \\in \\left\\{1\\right\\}"]);
  assert.deepEqual(latexOf("(x-1)^2>0"), ["x \\in (-\\infty,\\, 1) \\cup (1,\\, \\infty)"]);
  assert.match(latexOf("x^2+1<0")[0], /keine Lösung/);
  assert.deepEqual(latexOf("x^3-3x>0"), ["x \\in (-\\sqrt{3},\\, 0) \\cup (\\sqrt{3},\\, \\infty)"]);
});

test("Ungleichungen: numerisch mit Definitionsrand und Kennzeichnung als Näherung", () => {
  const b = computeWorksheet("\\ln(x)\\le 2")[0];
  const it = b.sections[0].items[0];
  assert.equal(it.exact, false);
  assert.match(it.latex, /^x \\in \(0,\\, 7\.38906\]$/);
  assert.match(b.sections[0].notes.join(" "), /Suchbereich/);
});

test("Rechenblatt: Funktionen und Konstanten bleiben in späteren Zeilen und Blöcken gültig", () => {
  const out = latexOf("f(x)=x^2-3x\nf(2)\nf(x)=0\n\na:=\\sqrt{2}\n\nf(a)\n\nf(x):=x+1\nf(1)");
  assert.ok(out.includes("= -2"));
  assert.ok(out.includes("x = 0") && out.includes("x = 3"));
  assert.ok(out.includes("a = \\sqrt{2}"));
  assert.ok(out.includes("= -3\\sqrt{2} + 2"));
  assert.ok(out.includes("= 2")); // f neu definiert: f(1) = 2
  const bad = computeWorksheet("a:=")[0];
  assert.equal(bad.errors.length, 1);
});

test("Rechenblatt: Fehler zeigen Zeile und Position; andere Blöcke laufen weiter", () => {
  const r = computeWorksheet("2+3\n\n3x+\n\n4*5");
  assert.equal(r.length, 3);
  assert.equal(r[1].errors[0].line, 3);
  assert.equal(typeof r[1].errors[0].pos, "number");
  assert.ok(r[2].sections[0].items[0].latex.includes("20"));
});

test("Rechenblatt: Namen aus früheren Blöcken gelten für Matrizen/Vektoren; Konstanten lösen keine Zusatztools aus", () => {
  const out = latexOf("A=\\begin{pmatrix}2&1\\\\1&2\\end{pmatrix}\n\n\\operatorname{det}(A)\n\n\\operatorname{eig}(A)");
  assert.ok(out.some((l) => l.includes("\\operatorname{det}(A) = 3")));
  assert.ok(out.includes("\\lambda = 1") && out.includes("\\lambda = 3"));
  const c = latexOf("a:=2\n\nf(x)=x^2\n\nf(a)");
  assert.ok(c.includes("= 4"));
  assert.deepEqual(latexOf("n:=3\n\n\\operatorname{id}(n)").slice(-1)[0].startsWith("\\operatorname{id}(n) = \\begin{pmatrix} 1 & 0 & 0"), true);
});

test("Rechenblatt: Gleichungssystem aus mehreren Gleichungen eines Blocks", () => {
  assert.deepEqual(latexOf("x+y=3\nx-y=1"), ["x = 2,\\quad y = 1"]);
  // je Block getrennt: zwei einzelne Gleichungen
  assert.equal(computeWorksheet("x^2=4\n\ny^2=9").length, 2);
});
