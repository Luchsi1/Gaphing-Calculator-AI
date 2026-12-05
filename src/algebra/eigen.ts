// Eigenwerte und Eigenvektoren: exakt, wo es möglich ist (rational, 2×2, quadratische Reste), sonst numerisch.
import { type Rat, rat, rSub, rNum, rExpr } from "../engine/poly.ts";
import { EngineError } from "../engine/index.ts";
import { type Cx, type CxNum, cx, cxSub, cxNum, isZeroE } from "./cx.ts";
import { type RM, charPoly, nullspace, primitive, isSquare } from "./matrix.ts";
import { type CRoot, complexRoots } from "./polyroots.ts";

export interface EigenVector {
  /** exakte Komponenten, falls bekannt */
  exact: Cx[] | null;
  /** Näherung (immer vorhanden, wenn die Auswertung gelingt) */
  num: CxNum[];
}
export interface EigenPair {
  root: CRoot;
  vectors: EigenVector[];
}
export interface EigenResult {
  poly: Rat[];
  pairs: EigenPair[];
}

type C = CxNum;
const cmul = (a: C, b: C): C => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
const csub = (a: C, b: C): C => ({ re: a.re - b.re, im: a.im - b.im });
function cdiv(a: C, b: C): C {
  const d = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
}
const cabs = (a: C): number => Math.hypot(a.re, a.im);

/** Ein Eigenvektor numerisch: Kern von A − λI per komplexem Gauß (Näherung). */
export function numericEigenvector(A: RM, lambda: C): C[] {
  const n = A.length;
  const M: C[][] = A.map((row, i) => row.map((x, j) => ({ re: rNum(x) - (i === j ? lambda.re : 0), im: i === j ? -lambda.im : 0 })));
  const scale = Math.max(1e-12, ...M.flat().map(cabs));
  const tol = 1e-7 * scale;
  const pivots: number[] = [];
  let r = 0;
  for (let c = 0; c < n && r < n; c++) {
    let p = r;
    for (let i = r + 1; i < n; i++) if (cabs(M[i][c]) > cabs(M[p][c])) p = i;
    if (cabs(M[p][c]) <= tol) continue;
    [M[r], M[p]] = [M[p], M[r]];
    for (let i = 0; i < n; i++) {
      if (i === r) continue;
      const f = cdiv(M[i][c], M[r][c]);
      for (let j = c; j < n; j++) M[i][j] = csub(M[i][j], cmul(f, M[r][j]));
    }
    pivots.push(c);
    r++;
  }
  let free = -1;
  for (let c = n - 1; c >= 0; c--) if (!pivots.includes(c)) { free = c; break; }
  if (free < 0) free = n - 1; // λ ungenau: letzte Spalte als „frei“ nehmen
  const v: C[] = Array.from({ length: n }, () => ({ re: 0, im: 0 }));
  v[free] = { re: 1, im: 0 };
  pivots.forEach((pc, row) => {
    if (pc !== free) v[pc] = cdiv({ re: -M[row][free].re, im: -M[row][free].im }, M[row][pc]);
  });
  const big = v.reduce((m, x) => (cabs(x) > cabs(m) ? x : m), v[0]);
  return v.map((x) => cdiv(x, big));
}

function exactVectors(A: RM, z: Cx): Cx[][] | null {
  const n = A.length;
  const isRational = z.re.t === "num" && isZeroE(z.im);
  if (isRational) {
    const lam: Rat = { n: (z.re as { n: bigint }).n, d: (z.re as { d: bigint }).d };
    const B = A.map((row, i) => row.map((x, j) => (i === j ? rSub(x, lam) : x)));
    return nullspace(B).map((v) => primitive(v).map((x) => cx(rExpr(x))));
  }
  if (n === 2) {
    const a = cx(rExpr(A[0][0]));
    const b = cx(rExpr(A[0][1]));
    const c = cx(rExpr(A[1][0]));
    const d = cx(rExpr(A[1][1]));
    if (!isZeroE(b.re)) return [[b, cxSub(z, a)]];
    if (!isZeroE(c.re)) return [[cxSub(z, d), c]];
    return null;
  }
  return null;
}

export function eigen(A: RM): EigenResult {
  if (!isSquare(A)) throw new EngineError("Eigenwerte gibt es nur für quadratische Matrizen");
  if (A.length > 8) throw new EngineError("Eigenwerte werden bis 8×8 berechnet");
  const poly = charPoly(A);
  const roots = complexRoots(poly);
  const pairs: EigenPair[] = roots.map((root) => {
    const lam: C = { re: root.re, im: root.im };
    const ex = root.z ? exactVectors(A, root.z) : null;
    let vectors: EigenVector[];
    if (ex) {
      vectors = ex.map((v) => {
        let numeric: C[];
        try {
          numeric = v.map(cxNum);
        } catch {
          numeric = numericEigenvector(A, lam);
        }
        return { exact: v, num: numeric };
      });
    } else {
      vectors = [{ exact: null, num: numericEigenvector(A, lam) }];
    }
    return { root, vectors };
  });
  return { poly, pairs };
}
