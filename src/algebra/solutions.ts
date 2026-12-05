// Komplexe Lösungen polynomialer Gleichungen (ergänzt die reellen Lösungen im Rechner).
import { type Expr, NEG1, add, mul, toPolynomial, toLatex } from "../engine/index.ts";
import { cxLatex, cxNumLatex, cx } from "./cx.ts";
import { rat, rExpr } from "../engine/poly.ts";
import { complexRoots } from "./polyroots.ts";
import { type Section, emptyPlot } from "./types.ts";

const nameOf = (v: string): string => (v.length > 1 && !v.includes("_") ? `\\${v}` : v);

/** Abschnitt „Komplexe Lösungen“, wenn die Gleichung polynomial vom Grad ≥ 2 ist und nicht-reelle Lösungen hat; sonst null. */
export function complexSolutionSection(lhs: Expr, rhs: Expr, v: string): Section | null {
  let poly;
  try {
    poly = toPolynomial(add(lhs, mul(NEG1, rhs)), v);
  } catch {
    return null;
  }
  if (!poly || poly.length < 3) return null;
  let roots;
  try {
    roots = complexRoots(poly);
  } catch {
    return null;
  }
  if (!roots.some((r) => Math.abs(r.im) > 1e-9)) return null;
  const sec: Section = { title: "Komplexe Lösungen", items: [], notes: [] };
  const plot = emptyPlot(true);
  const name = nameOf(v);
  for (const r of roots) {
    const exact = r.z !== null;
    sec.items.push({
      latex: `${name} = ${exact ? cxLatex(r.z!) : `\\approx ${cxNumLatex({ re: r.re, im: r.im })}`}`,
      exact,
      note: r.mult === 2 ? "doppelte Lösung" : r.mult > 2 ? `${r.mult}-fache Lösung` : undefined,
    });
    plot.points.push({ x: r.re, y: r.im });
    plot.arrows.push({ x1: 0, y1: 0, x2: r.re, y2: r.im });
  }
  const rmax = Math.max(...roots.map((r) => Math.hypot(r.re, r.im)));
  if (rmax > 0) plot.circles.push(rmax);
  sec.plot = plot;
  sec.notes.push("Alle Lösungen in ℂ (reelle und nicht-reelle); die reellen stehen auch oben.");
  return sec;
}

export { cx, rat, rExpr, toLatex };
