// Vektorrechnung mit exakten Ausdrücken (Wurzeln bleiben exakt).
import { type Expr, EngineError, ZERO, NEG1, num, sym, add, mul, pow, fn, simplify, expand, evalNumber } from "../engine/index.ts";

const S = (e: Expr): Expr => simplify(expand(e));
const same = (a: Expr[], b: Expr[]): void => {
  if (a.length !== b.length) throw new EngineError(`Die Vektoren haben verschiedene Dimensionen (${a.length} und ${b.length})`);
};

export const vecAdd = (a: Expr[], b: Expr[]): Expr[] => (same(a, b), a.map((x, i) => S(add(x, b[i]))));
export const vecScale = (k: Expr, a: Expr[]): Expr[] => a.map((x) => S(mul(k, x)));
export function dot(a: Expr[], b: Expr[]): Expr {
  same(a, b);
  return S(add(ZERO, ...a.map((x, i) => mul(x, b[i]))));
}
export function cross(a: Expr[], b: Expr[]): Expr[] {
  if (a.length !== 3 || b.length !== 3) throw new EngineError("Das Kreuzprodukt gibt es nur für Vektoren mit 3 Komponenten");
  const c = (i: number, j: number) => S(add(mul(a[i], b[j]), mul(NEG1, mul(a[j], b[i]))));
  return [c(1, 2), c(2, 0), c(0, 1)];
}
export const norm = (a: Expr[]): Expr => S(pow(dot(a, a), num(1, 2)));
export function unit(a: Expr[]): Expr[] {
  const n = norm(a);
  if (n.t === "num" && n.n === 0n) throw new EngineError("Der Nullvektor lässt sich nicht normieren");
  const dd = dot(a, a);
  // 1/√d = √d/d (Nenner rationalisiert)
  return vecScale(dd.t === "num" ? S(mul(n, pow(dd, NEG1))) : pow(n, NEG1), a);
}
/** Orthogonale Projektion von a auf b. */
export function proj(a: Expr[], b: Expr[]): Expr[] {
  const bb = dot(b, b);
  if (bb.t === "num" && bb.n === 0n) throw new EngineError("Auf den Nullvektor lässt sich nicht projizieren");
  return vecScale(S(mul(dot(a, b), pow(bb, NEG1))), b);
}

export interface AngleInfo {
  cos: Expr;
  rad: number;
  deg: number;
  /** exakter Winkel im Bogenmaß (Vielfache von π/12) bzw. arccos(cos) */
  expr: Expr;
  exact: boolean;
}
/** Winkel zwischen zwei Vektoren (0…180°). */
export function angle(a: Expr[], b: Expr[]): AngleInfo {
  const na = norm(a);
  const nb = norm(b);
  if ((na.t === "num" && na.n === 0n) || (nb.t === "num" && nb.n === 0n)) throw new EngineError("Der Nullvektor hat keinen Winkel");
  // cos φ = (a·b)/(|a||b|) = (a·b)·√(a²b²)/(a²b²): Nenner rationalisiert, damit bekannte Werte (√2/2, …) erkannt werden
  const q = S(mul(dot(a, a), dot(b, b)));
  const cos =
    q.t === "num" && q.n > 0n
      ? S(mul(dot(a, b), pow(q, num(1, 2)), pow(q, NEG1)))
      : S(mul(dot(a, b), pow(S(mul(na, nb)), NEG1)));
  const c = Math.max(-1, Math.min(1, evalNumber(cos)));
  const rad = Math.acos(c);
  const k = Math.round((rad / Math.PI) * 12);
  if (Math.abs(rad / Math.PI - k / 12) < 1e-10) {
    const ang = k === 0 ? ZERO : S(mul(num(k, 12), sym("pi")));
    const diff = S(add(fn("cos", ang), mul(NEG1, cos)));
    if (diff.t === "num" && diff.n === 0n) return { cos, rad, deg: (rad * 180) / Math.PI, expr: ang, exact: true };
  }
  return { cos, rad, deg: (rad * 180) / Math.PI, expr: S(fn("arccos", cos)), exact: false };
}
