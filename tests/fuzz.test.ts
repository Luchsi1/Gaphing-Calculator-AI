// Zufallstests mit festem Startwert: Parser darf nie abstürzen, Vereinfachen/Ableiten/LaTeX-Ausgabe müssen
// den Wert erhalten. Bei einem Fehler zeigt die Meldung den Ausdruck, damit er sich nachstellen lässt.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, ParseError, simplify, derivative, compile, toLatex } from "../src/engine/index.ts";

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

test("Parser: beliebige Zeichenfolgen führen nie zu einem anderen Fehler als ParseError", () => {
  const r = rng(2026);
  const toks = ["x", "y", "a", "1", "2", "3.5", "+", "-", "*", "/", "^", "_", "(", ")", "{", "}", "[", "]", "\\frac", "\\sqrt", "\\sin", "\\cos", "\\ln", "\\pi", "\\theta", "\\int", "\\sum", "\\lim", "\\to", "\\infty", "\\left", "\\right", "=", "<", "\\le", ",", "|", "!", " ", "f(x)", "\\cdot", "\\{", "\\}", "0", "e"];
  let parsed = 0;
  for (let i = 0; i < 4000; i++) {
    const n = 1 + Math.floor(r() * 12);
    let src = "";
    for (let k = 0; k < n; k++) src += toks[Math.floor(r() * toks.length)] + (r() < 0.2 ? " " : "");
    try {
      const e = parse(src);
      parsed++;
      // was sich parsen lässt, lässt sich auch vereinfachen und ausgeben, und die Ausgabe ist wieder lesbar
      const tex = toLatex(simplify(e));
      assert.equal(typeof tex, "string");
    } catch (err) {
      assert.ok(err instanceof ParseError, `„${src}“ warf ${String(err)}`);
    }
  }
  assert.ok(parsed > 100, `zu wenige gültige Ausdrücke (${parsed}), der Test prüft sonst wenig`);
});

/** Zufälliger Ausdruck in LaTeX-Schreibweise über x. */
function gen(r: () => number, depth: number): string {
  if (depth <= 0 || r() < 0.2) {
    const c = ["x", "x", "1", "2", "3", "\\frac{1}{2}", "0.5"];
    return c[Math.floor(r() * c.length)];
  }
  const a = gen(r, depth - 1);
  const b = gen(r, depth - 1);
  switch (Math.floor(r() * 9)) {
    case 0: return `(${a})+(${b})`;
    case 1: return `(${a})-(${b})`;
    case 2: return `(${a})\\cdot(${b})`;
    case 3: return `\\frac{${a}}{${b}}`;
    case 4: return `(${a})^{${Math.floor(r() * 4)}}`;
    case 5: return `\\sin(${a})`;
    case 6: return `\\cos(${a})`;
    case 7: return `\\exp(${a})`;
    default: return `\\sqrt{(${a})^2+1}`;
  }
}

const XS = [-2.3, -0.7, 0.4, 1.3, 2.9];
const close = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));

test("Vereinfachen und LaTeX-Ausgabe erhalten den Wert; Ableitung stimmt mit dem Differenzenquotienten überein", () => {
  const r = rng(7);
  let checked = 0, derivChecked = 0;
  for (let i = 0; i < 600; i++) {
    const src = gen(r, 3);
    const e = parse(src);
    const f = compile(e, ["x"]);
    const g = compile(simplify(e), ["x"]);
    const h = compile(parse(toLatex(simplify(e))), ["x"]);
    const d = compile(derivative(e, "x"), ["x"]);
    for (const x of XS) {
      const y = f(x);
      if (!Number.isFinite(y) || Math.abs(y) > 1e6) continue; // Pole/Überlauf: nicht vergleichbar
      checked++;
      const ys = g(x);
      assert.ok(close(ys, y, 1e-7), `simplify: ${src} bei x=${x}: ${ys} ≠ ${y}`);
      const yh = h(x);
      assert.ok(close(yh, y, 1e-7), `LaTeX-Rundlauf: ${src} → ${toLatex(simplify(e))} bei x=${x}: ${yh} ≠ ${y}`);
      // Differenzenquotient nur, wo die Funktion in der Umgebung glatt und gut bestimmt ist
      const eps = 1e-5;
      const lo = f(x - eps), hi = f(x + eps);
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || Math.abs(lo) > 1e4 || Math.abs(hi) > 1e4) continue;
      const num = (hi - lo) / (2 * eps);
      if (Math.abs(num) > 1e4) continue;
      derivChecked++;
      const an = d(x);
      assert.ok(close(an, num, 1e-3), `Ableitung: ${src} bei x=${x}: ${an} ≠ ${num}`);
    }
  }
  assert.ok(checked > 1000 && derivChecked > 800, `zu wenige Vergleiche (${checked}/${derivChecked})`);
});

test("Graphmodell: zufällige Zeilen mit Vektoren und komplexen Zahlen werfen nie", async () => {
  const { buildModel } = await import("../src/graph/model.ts");
  const r = rng(31337);
  const toks = ["\\vec{v}", "\\vec{u}", "z", "w", "i", "=", "+", "-", "\\cdot", "2", "3", "(1,2)", "(a,2)", "(1,2,3)", "\\frac{1}{2}", "^2", "\\overline{z}", "|z|", "\\operatorname{dot}(u,v)", "\\sqrt{-1}", "\\pi", "x", "a", "\\times", "(", ")", "\\begin{pmatrix}1\\\\2\\end{pmatrix}"];
  for (let i = 0; i < 1500; i++) {
    const lines: string[] = [];
    for (let l = 0; l < 4; l++) {
      let s = "";
      for (let k = 0, n = 1 + Math.floor(r() * 6); k < n; k++) s += toks[Math.floor(r() * toks.length)];
      lines.push(s);
    }
    const src = lines.join("\n");
    try {
      const m = buildModel(src, { a: 2 });
      for (const it of m.items) it.draw({ ...(await import("../src/graph/viewport.ts")).defaultView() });
    } catch (err) {
      assert.fail(`buildModel warf bei „${src.replace(/\n/g, " ⏎ ")}“: ${String(err)}`);
    }
  }
});
