// Ausdrücke als Eingaben der Geometrie: Koordinaten, Radius oder x-Wert eines Objekts können an einen LaTeX-Ausdruck
// gebunden werden (z. B. `a+1`, `2\cos(t)`), der mit den Slidern und Konstanten der Ausdrucksliste ausgewertet wird.
import { type Expr, parse, evalNumber, freeSymbols, subst, simplify } from "../engine/index.ts";
import { exactOf } from "./exact.ts";

/** Slider und Konstanten (Name → Wert) */
export type Scope = Record<string, number>;

export interface BoundValue {
  value: number;
  /** exakter Wert, wenn alle verwendeten Namen glatte Dezimalzahlen sind */
  ex: Expr | null;
}

const MAX_LEN = 200;
const cache = new Map<string, Expr | string>();

export type ParsedBound = { ok: true; expr: Expr } | { ok: false; error: string };

/** Ausdruck prüfen: muss ein einfacher Rechenausdruck sein (keine Gleichung, Definition, Liste oder Matrix). */
export function parseBound(text: string): ParsedBound {
  const src = text.trim();
  if (!src) return { ok: false, error: "Leer" };
  if (src.length > MAX_LEN) return { ok: false, error: "Zu lang" };
  let hit = cache.get(src);
  if (hit === undefined) {
    try {
      const e = parse(src);
      hit = e.t === "rel" || e.t === "def" || e.t === "matrix" || e.t === "tuple" || e.t === "restrict" ? "Erwartet wird ein Rechenausdruck, z. B. a+1" : e;
    } catch (err) {
      hit = err instanceof Error ? err.message : "Ungültiger Ausdruck";
    }
    if (cache.size > 500) cache.clear();
    cache.set(src, hit);
  }
  return typeof hit === "string" ? { ok: false, error: hit } : { ok: true, expr: hit };
}

/** Wert des Ausdrucks mit den Namen aus `scope`; null, wenn er unlesbar ist, Namen fehlen oder das Ergebnis nicht endlich ist. */
export function evalBound(text: string, scope: Scope): BoundValue | null {
  const p = parseBound(text);
  if (!p.ok) return null;
  let value: number;
  try {
    value = evalNumber(p.expr, scope);
  } catch {
    return null;
  }
  if (!Number.isFinite(value)) return null;
  let ex: Expr | null = null;
  try {
    const map: Record<string, Expr> = {};
    let allExact = true;
    for (const s of freeSymbols(p.expr)) {
      if (!Object.prototype.hasOwnProperty.call(scope, s)) continue;
      const e = exactOf(scope[s]);
      if (e) map[s] = e;
      else allExact = false;
    }
    if (allExact) {
      const s = simplify(subst(p.expr, map));
      const v = evalNumber(s, scope);
      if (Number.isFinite(v) && Math.abs(v - value) <= 1e-9 * Math.max(1, Math.abs(value))) ex = s;
    }
  } catch {
    ex = null;
  }
  return { value, ex };
}
