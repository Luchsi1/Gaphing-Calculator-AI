// Exakte Matrizenrechnung über ℚ (Rat aus der Engine). Reine Funktionen, keine UI.
import { type Rat, rat, rAdd, rSub, rMul, rDiv, rNeg, rIsZero } from "../engine/poly.ts";
import { EngineError } from "../engine/index.ts";

export type RM = Rat[][];
export const R0: Rat = rat(0n);
export const R1: Rat = rat(1n);

export const zeros = (r: number, c: number): RM => Array.from({ length: r }, () => Array.from({ length: c }, () => R0));
export const identity = (n: number): RM => zeros(n, n).map((row, i) => row.map((_, j) => (i === j ? R1 : R0)));
export const transpose = (a: RM): RM => (a.length === 0 ? [] : a[0].map((_, j) => a.map((row) => row[j])));
export const isSquare = (a: RM): boolean => a.length > 0 && a.every((r) => r.length === a.length);

export function mulM(a: RM, b: RM): RM {
  if (a[0].length !== b.length) throw new EngineError(`Die Formate passen nicht: ${a.length}×${a[0].length} · ${b.length}×${b[0].length}`);
  const out = zeros(a.length, b[0].length);
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b[0].length; j++) {
      let s = R0;
      for (let k = 0; k < b.length; k++) if (!rIsZero(a[i][k]) && !rIsZero(b[k][j])) s = rAdd(s, rMul(a[i][k], b[k][j]));
      out[i][j] = s;
    }
  return out;
}

export interface Rref {
  m: RM;
  pivots: number[];
  swaps: number;
}

/** Reduzierte Zeilenstufenform (Gauß–Jordan, exakt). */
export function rref(a: RM): Rref {
  const m = a.map((r) => [...r]);
  const rows = m.length;
  const cols = rows ? m[0].length : 0;
  const pivots: number[] = [];
  let r = 0;
  let swaps = 0;
  for (let c = 0; c < cols && r < rows; c++) {
    let p = r;
    while (p < rows && rIsZero(m[p][c])) p++;
    if (p === rows) continue;
    if (p !== r) {
      [m[r], m[p]] = [m[p], m[r]];
      swaps++;
    }
    const inv = rDiv(R1, m[r][c]);
    m[r] = m[r].map((x) => rMul(x, inv));
    for (let i = 0; i < rows; i++) {
      if (i !== r && !rIsZero(m[i][c])) {
        const f = m[i][c];
        m[i] = m[i].map((x, j) => rSub(x, rMul(f, m[r][j])));
      }
    }
    pivots.push(c);
    r++;
  }
  return { m, pivots, swaps };
}

export const rank = (a: RM): number => rref(a).pivots.length;

/** Determinante (Gauß mit Zeilentausch, exakt). */
export function det(a: RM): Rat {
  if (!isSquare(a)) throw new EngineError("Die Determinante gibt es nur für quadratische Matrizen");
  const n = a.length;
  const m = a.map((r) => [...r]);
  let d = R1;
  for (let c = 0; c < n; c++) {
    let p = c;
    while (p < n && rIsZero(m[p][c])) p++;
    if (p === n) return R0;
    if (p !== c) {
      [m[c], m[p]] = [m[p], m[c]];
      d = rNeg(d);
    }
    d = rMul(d, m[c][c]);
    for (let i = c + 1; i < n; i++) {
      if (rIsZero(m[i][c])) continue;
      const f = rDiv(m[i][c], m[c][c]);
      for (let j = c; j < n; j++) m[i][j] = rSub(m[i][j], rMul(f, m[c][j]));
    }
  }
  return d;
}

/** Inverse oder `null` bei singulärer Matrix. */
export function inverse(a: RM): RM | null {
  if (!isSquare(a)) throw new EngineError("Die Inverse gibt es nur für quadratische Matrizen");
  const n = a.length;
  const aug = a.map((row, i) => [...row, ...identity(n)[i]]);
  const { m, pivots } = rref(aug);
  if (pivots.length < n || pivots[n - 1] !== n - 1) return null;
  return m.map((row) => row.slice(n));
}

/** Basis des Kerns (Lösungen von A x = 0), exakt. */
export function nullspace(a: RM): Rat[][] {
  const cols = a[0]?.length ?? 0;
  const { m, pivots } = rref(a);
  const free: number[] = [];
  for (let c = 0; c < cols; c++) if (!pivots.includes(c)) free.push(c);
  return free.map((f) => {
    const v: Rat[] = Array.from({ length: cols }, () => R0);
    v[f] = R1;
    pivots.forEach((pc, row) => {
      v[pc] = rNeg(m[row][f]);
    });
    return v;
  });
}

/** Ganzzahlig skalierter Vektor mit positivem ersten Eintrag ≠ 0 (hübsche Darstellung eines Eigenvektors). */
export function primitive(v: Rat[]): Rat[] {
  let l = 1n;
  const g = (x: bigint, y: bigint): bigint => {
    x = x < 0n ? -x : x;
    y = y < 0n ? -y : y;
    while (y) [x, y] = [y, x % y];
    return x;
  };
  for (const x of v) l = (l * x.d) / g(l, x.d);
  let ints = v.map((x) => (x.n * l) / x.d);
  let gg = 0n;
  for (const x of ints) gg = g(gg, x);
  if (gg > 1n) ints = ints.map((x) => x / gg);
  const first = ints.find((x) => x !== 0n);
  if (first !== undefined && first < 0n) ints = ints.map((x) => -x);
  return ints.map((x) => rat(x));
}

export function powM(a: RM, k: number): RM {
  if (!isSquare(a)) throw new EngineError("Potenzen gibt es nur für quadratische Matrizen");
  if (!Number.isInteger(k) || Math.abs(k) > 256) throw new EngineError("Der Exponent muss eine ganze Zahl mit Betrag ≤ 256 sein");
  let base = a;
  if (k < 0) {
    const inv = inverse(a);
    if (!inv) throw new EngineError("Die Matrix ist nicht invertierbar (Determinante 0)");
    base = inv;
    k = -k;
  }
  let result = identity(a.length);
  while (k > 0) {
    if (k & 1) result = mulM(result, base);
    k >>= 1;
    if (k > 0) base = mulM(base, base);
  }
  return result;
}

/** Koeffizienten von det(xI − A), aufsteigend (Faddeev–LeVerrier, exakt). */
export function charPoly(A: RM): Rat[] {
  if (!isSquare(A)) throw new EngineError("Eigenwerte gibt es nur für quadratische Matrizen");
  const n = A.length;
  const c: Rat[] = Array.from({ length: n + 1 }, () => R0);
  c[n] = R1;
  let M = zeros(n, n);
  for (let k = 1; k <= n; k++) {
    M = mulM(A, M);
    for (let i = 0; i < n; i++) M[i][i] = rAdd(M[i][i], c[n - k + 1]);
    const AM = mulM(A, M);
    let tr = R0;
    for (let i = 0; i < n; i++) tr = rAdd(tr, AM[i][i]);
    c[n - k] = rDiv(rNeg(tr), rat(BigInt(k)));
  }
  return c;
}

export function trace(a: RM): Rat {
  if (!isSquare(a)) throw new EngineError("Die Spur gibt es nur für quadratische Matrizen");
  return a.reduce((s, row, i) => rAdd(s, row[i]), R0);
}
