// Kleine Hilfen für exakte Rechnung mit Ausdrücken (Expr), gemeinsam für Geometrie und Funktionsanbindung.
import { type Expr, num, add, mul, pow, simplify, rationalOf, NEG1 } from "../engine/index.ts";

export const S = simplify;
export const plus = (a: Expr, b: Expr): Expr => S(add(a, b));
export const sub = (a: Expr, b: Expr): Expr => S(add(a, mul(NEG1, b)));
export const times = (a: Expr, b: Expr): Expr => S(mul(a, b));
export const div = (a: Expr, b: Expr): Expr => S(mul(a, pow(b, NEG1)));
export const sqrtE = (a: Expr): Expr => S(pow(a, num(1, 2)));
export const neg = (a: Expr): Expr => S(mul(NEG1, a));
export const isZeroE = (e: Expr): boolean => e.t === "num" && e.n === 0n;

/** Exakte Darstellung einer Zahl, falls sie eine Dezimalzahl mit höchstens 6 Nachkommastellen ist. */
export function exactOf(x: number): Expr | null {
  if (!Number.isFinite(x) || Math.abs(x) >= 1e6) return null;
  const r = Math.round(x * 1e6);
  return Math.abs(x - r / 1e6) < 1e-12 ? rationalOf(x) : null;
}

/** Exakt, wenn möglich, sonst die beste rationale Näherung (für Rechnungen, deren Ergebnis dann als Näherung gilt). */
export const exactOrApprox = (x: number): Expr => exactOf(x) ?? rationalOf(x);
