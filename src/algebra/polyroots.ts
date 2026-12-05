// Alle (auch komplexe) Nullstellen eines Polynoms mit rationalen Koeffizienten.
// Exakt: rationale Wurzeln, quadratische Reste (auch komplex), alles, was `solvePolynomial` exakt kann.
// Sonst: Durand–Kerner (Näherung).
import {
  type Rat, rat, rNum, rExpr, rMul, rSub, rNeg, rDiv, polyTrim, rationalRoots, solvePolynomial, sqrtRat,
} from "../engine/poly.ts";
import { mul, simplify, expand, type Expr } from "../engine/index.ts";
import { type Cx, cx } from "./cx.ts";

export interface CRoot {
  /** exakte Darstellung, falls bekannt */
  z: Cx | null;
  re: number;
  im: number;
  mult: number;
  exact: boolean;
}

const S = (e: Expr): Expr => simplify(expand(e));

type C = { re: number; im: number };
const cMul = (a: C, b: C): C => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
const cSub = (a: C, b: C): C => ({ re: a.re - b.re, im: a.im - b.im });
const cAdd = (a: C, b: C): C => ({ re: a.re + b.re, im: a.im + b.im });
function cDiv(a: C, b: C): C {
  const d = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
}
const horner = (c: number[], x: C): C => c.reduceRight<C>((acc, k) => cAdd(cMul(acc, x), { re: k, im: 0 }), { re: 0, im: 0 });
const hornerDeriv = (c: number[], x: C): C => {
  let p: C = { re: 0, im: 0 };
  let d: C = { re: 0, im: 0 };
  for (let i = c.length - 1; i >= 0; i--) {
    d = cAdd(cMul(d, x), p);
    p = cAdd(cMul(p, x), { re: c[i], im: 0 });
  }
  return d;
};

/** Alle komplexen Nullstellen (Näherung); Koeffizienten aufsteigend (c[0] + c[1]x + …). */
export function durandKerner(coeffs: number[]): C[] {
  const lead = coeffs[coeffs.length - 1];
  const c = coeffs.map((k) => k / lead);
  const n = c.length - 1;
  if (n < 1) return [];
  const radius = 1 + Math.max(...c.slice(0, n).map(Math.abs));
  let z: C[] = Array.from({ length: n }, (_, k) => {
    const a = (2 * Math.PI * k) / n + 0.4;
    return { re: radius * 0.5 * Math.cos(a), im: radius * 0.5 * Math.sin(a) };
  });
  for (let it = 0; it < 800; it++) {
    let delta = 0;
    const next = z.map((zi, i) => {
      let denom: C = { re: 1, im: 0 };
      z.forEach((zj, j) => {
        if (j !== i) denom = cMul(denom, cSub(zi, zj));
      });
      if (denom.re === 0 && denom.im === 0) return zi;
      const step = cDiv(horner(c, zi), denom);
      delta = Math.max(delta, Math.hypot(step.re, step.im));
      return cSub(zi, step);
    });
    z = next;
    if (delta < 1e-15 * radius) break;
  }
  // Newton-Nachschärfung
  return z.map((zi) => {
    let x = zi;
    for (let k = 0; k < 4; k++) {
      const d = hornerDeriv(c, x);
      if (d.re === 0 && d.im === 0) break;
      const nx = cSub(x, cDiv(horner(c, x), d));
      if (!Number.isFinite(nx.re) || !Number.isFinite(nx.im)) break;
      x = nx;
    }
    return x;
  });
}

/** Alle komplexen Nullstellen von c[0] + c[1]x + … (mit Vielfachheit); echt komplexe zuletzt. */
export function complexRoots(coeffs: Rat[]): CRoot[] {
  const c = polyTrim(coeffs);
  const deg = c.length - 1;
  if (deg < 1) return [];
  const { roots: rr, rest } = rationalRoots(c);
  const out: CRoot[] = [];
  for (const r of rr) {
    const hit = out.find((o) => o.z && o.z.re.t === "num" && o.z.re.n === r.n && o.z.re.d === r.d);
    if (hit) hit.mult++;
    else out.push({ z: cx(rExpr(r)), re: rNum(r), im: 0, mult: 1, exact: true });
  }
  const m = rest.length - 1;
  if (m < 2) return out;

  const realPart = solvePolynomial(rest).roots;
  const realCount = realPart.reduce((s, r) => s + r.mult, 0);
  for (const r of realPart) out.push({ z: r.expr ? cx(r.expr) : null, re: r.value, im: 0, mult: r.mult, exact: r.expr !== null });
  if (realCount >= m) return out;

  if (m === 2) {
    const [c0, b, a] = rest;
    const D = rSub(rMul(b, b), rMul(rat(4n), rMul(a, c0)));
    const twoA = rMul(rat(2n), a);
    const reQ = rDiv(rNeg(b), twoA);
    const imQ = rDiv(rat(1n), rat(twoA.n < 0n ? -twoA.n : twoA.n, twoA.d));
    const im = S(mul(sqrtRat(rNeg(D)), rExpr(imQ)));
    const re = rExpr(reQ);
    const reN = rNum(reQ);
    const imN = Math.sqrt(-rNum(D)) * rNum(imQ);
    out.push({ z: cx(re, im), re: reN, im: imN, mult: 1, exact: true });
    out.push({ z: cx(re, S(mul({ t: "num", n: -1n, d: 1n }, im))), re: reN, im: -imN, mult: 1, exact: true });
    return out;
  }

  const all = durandKerner(rest.map(rNum));
  const scale = Math.max(1, ...all.map((z) => Math.hypot(z.re, z.im)));
  for (const z of all) {
    if (Math.abs(z.im) <= 1e-7 * scale) continue; // reelle Wurzeln stehen schon in `realPart`
    out.push({ z: null, re: z.re, im: z.im, mult: 1, exact: false });
  }
  return out;
}
