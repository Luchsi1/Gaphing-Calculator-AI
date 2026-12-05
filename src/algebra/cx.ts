// Komplexe Zahlen a + b·i mit exakten reellen Ausdrücken als Real- und Imaginärteil.
// Real-/Imaginärteil sind vereinfachte Expr (rational, Wurzeln, π, Winkelfunktionen …); `i` ist hier die imaginäre Einheit.
import { sqrtRat } from "../engine/poly.ts";
import {
  type Expr, EngineError, ZERO, ONE, NEG1, num, sym, add, mul, pow, fn, simplify, expand, toLatex, evalNumber,
  numberToLatex,
} from "../engine/index.ts";

export interface Cx {
  re: Expr;
  im: Expr;
}

const S = (e: Expr): Expr => simplify(expand(e));
const isNum = (e: Expr): boolean => e.t === "num";
export const isZeroE = (e: Expr): boolean => e.t === "num" && e.n === 0n;
const sgn = (e: Expr): number => {
  if (e.t === "num") return e.n > 0n ? 1 : e.n < 0n ? -1 : 0;
  const v = evalNumber(e);
  return Math.abs(v) < 1e-12 ? 0 : v > 0 ? 1 : -1;
};

export const cx = (re: Expr, im: Expr = ZERO): Cx => ({ re, im });
export const CX0: Cx = cx(ZERO);
export const CX1: Cx = cx(ONE);
export const CXI: Cx = cx(ZERO, ONE);
export const isReal = (z: Cx): boolean => isZeroE(z.im);

export const cxAdd = (a: Cx, b: Cx): Cx => cx(S(add(a.re, b.re)), S(add(a.im, b.im)));
export const cxNeg = (a: Cx): Cx => cx(S(mul(NEG1, a.re)), S(mul(NEG1, a.im)));
export const cxSub = (a: Cx, b: Cx): Cx => cxAdd(a, cxNeg(b));
export const cxConj = (a: Cx): Cx => cx(a.re, S(mul(NEG1, a.im)));
export const cxMul = (a: Cx, b: Cx): Cx =>
  cx(
    S(add(mul(a.re, b.re), mul(NEG1, mul(a.im, b.im)))),
    S(add(mul(a.re, b.im), mul(a.im, b.re)))
  );

/** |z|² (reell, exakt). */
export const cxNorm2 = (a: Cx): Expr => S(add(mul(a.re, a.re), mul(a.im, a.im)));

export function cxInv(a: Cx): Cx {
  const d = cxNorm2(a);
  if (isZeroE(d)) throw new EngineError("Division durch null", "division-by-zero");
  const inv = pow(d, NEG1);
  return cx(S(mul(a.re, inv)), S(mul(NEG1, mul(a.im, inv))));
}
export const cxDiv = (a: Cx, b: Cx): Cx => cxMul(a, cxInv(b));

/** Betrag eines reellen Ausdrucks (exakt, ohne abs(), wenn das Vorzeichen feststeht). */
const absReal = (e: Expr): Expr => (sgn(e) >= 0 ? e : S(mul(NEG1, e)));

/** |z| = √(re² + im²) */
export function cxAbs(a: Cx): Expr {
  if (isZeroE(a.im)) return absReal(a.re);
  if (isZeroE(a.re)) return absReal(a.im);
  const n2 = cxNorm2(a);
  if (n2.t === "num" && n2.n > 0n) return sqrtRat({ n: n2.n, d: n2.d });
  return S(pow(n2, num(1, 2)));
}

/** Rationale Vielfache von π mit kleinem Nenner, deren Kosinus/Sinus bekannt sind (Vielfache von π/12 sowie π/8-frei). */
const NICE_DENOMS = [1, 2, 3, 4, 6, 12];

/** Hauptwert des Arguments in (−π, π]; Vielfache von π/12 werden exakt erkannt (nachgerechnet), sonst arctan. */
export function cxArg(a: Cx): Expr {
  if (isZeroE(a.re) && isZeroE(a.im)) throw new EngineError("Das Argument von 0 ist nicht definiert");
  const sr = sgn(a.re);
  const si = sgn(a.im);
  if (si === 0) return sr > 0 ? ZERO : sym("pi");
  if (sr === 0) return S(mul(num(si, 2), sym("pi")));
  // exakte Winkel: φ = p/q·π mit r·cos φ = re und r·sin φ = im
  const nr = evalNumber(a.re);
  const ni = evalNumber(a.im);
  const phi = Math.atan2(ni, nr);
  const r = cxAbs(a);
  for (const q of NICE_DENOMS) {
    const p = Math.round((phi / Math.PI) * q);
    if (p === 0 || Math.abs(phi / Math.PI - p / q) > 1e-10) continue;
    const ang = S(mul(num(p, q), sym("pi")));
    const okRe = isZeroE(S(add(mul(r, fn("cos", ang)), mul(NEG1, a.re))));
    const okIm = isZeroE(S(add(mul(r, fn("sin", ang)), mul(NEG1, a.im))));
    if (okRe && okIm) return ang;
  }
  const q = S(fn("arctan", absReal(S(mul(a.im, pow(a.re, NEG1))))));
  if (sr > 0) return si > 0 ? q : S(mul(NEG1, q));
  return si > 0 ? S(add(sym("pi"), mul(NEG1, q))) : S(add(mul(NEG1, sym("pi")), q));
}

/** z^n für ganze n (Quadrieren/Multiplizieren, exakt). */
export function cxPowInt(a: Cx, n: number): Cx {
  if (!Number.isInteger(n) || Math.abs(n) > 4096) throw new EngineError("Exponent zu groß für die exakte Potenz");
  if (n < 0) return cxInv(cxPowInt(a, -n));
  let result = CX1;
  let base = a;
  let k = n;
  while (k > 0) {
    if (k & 1) result = cxMul(result, base);
    k >>= 1;
    if (k > 0) base = cxMul(base, base);
  }
  return result;
}

/** e^z = e^a (cos b + i sin b) */
export function cxExp(z: Cx): Cx {
  const ea = isZeroE(z.re) ? ONE : S(pow(sym("e"), z.re));
  if (isZeroE(z.im)) return cx(ea);
  const c = S(fn("cos", z.im));
  const s = S(fn("sin", z.im));
  return cx(S(mul(ea, c)), S(mul(ea, s)));
}

/** Hauptwert ln z = ln|z| + i·arg z */
export function cxLn(z: Cx): Cx {
  const r = cxAbs(z);
  if (isZeroE(r)) throw new EngineError("ln(0) ist nicht definiert");
  return cx(S(fn("ln", r)), isZeroE(z.im) && sgn(z.re) > 0 ? ZERO : cxArg(z));
}

/** z^w = exp(w·ln z) (Hauptwert); ganze Exponenten exakt, positive reelle Basis mit reellem Exponenten exakt. */
/** Hauptwert √z (exakt: √((|z|+a)/2) + sgn(b)·i·√((|z|−a)/2)). */
export function cxSqrt(z: Cx): Cx {
  if (isZeroE(z.im)) {
    if (sgn(z.re) >= 0) return cx(S(pow(z.re, num(1, 2))));
    return cx(ZERO, S(pow(S(mul(NEG1, z.re)), num(1, 2))));
  }
  const r = cxAbs(z);
  const half = num(1, 2);
  const re = S(pow(S(mul(add(r, z.re), half)), half));
  const im = S(pow(S(mul(add(r, mul(NEG1, z.re)), half)), half));
  return cx(re, sgn(z.im) > 0 ? im : S(mul(NEG1, im)));
}

export function cxPow(z: Cx, w: Cx): Cx {
  if (isReal(w) && w.re.t === "num" && w.re.d === 2n && !isReal(z)) {
    return cxPowInt(cxSqrt(z), Number(w.re.n));
  }
  if (isReal(w) && w.re.t === "num" && w.re.d === 1n && Math.abs(Number(w.re.n)) <= 4096) return cxPowInt(z, Number(w.re.n));
  if (isReal(z) && isReal(w) && sgn(z.re) > 0) return cx(S(pow(z.re, w.re)));
  if (isReal(z) && sgn(z.re) < 0 && isReal(w) && w.re.t === "num" && w.re.d === 2n) {
    // (−a)^{p/2} = (i√a)^p
    const root = cx(ZERO, S(pow(S(mul(NEG1, z.re)), num(1, 2))));
    return cxPowInt(root, Number(w.re.n));
  }
  if (isZeroE(z.re) && isZeroE(z.im)) {
    if (sgn(w.re) > 0) return CX0;
    throw new EngineError("0 hoch eine nicht positive Zahl ist nicht definiert");
  }
  if (isReal(z) && z.re.t === "sym" && z.re.name === "e") return cxExp(w);
  return cxExp(cxMul(w, cxLn(z)));
}

const sinh = (x: Expr): Expr => S(fn("sinh", x));
const cosh = (x: Expr): Expr => S(fn("cosh", x));
const sin = (x: Expr): Expr => S(fn("sin", x));
const cos = (x: Expr): Expr => S(fn("cos", x));

export function cxSin(z: Cx): Cx {
  if (isReal(z)) return cx(sin(z.re));
  return cx(S(mul(sin(z.re), cosh(z.im))), S(mul(cos(z.re), sinh(z.im))));
}
export function cxCos(z: Cx): Cx {
  if (isReal(z)) return cx(cos(z.re));
  return cx(S(mul(cos(z.re), cosh(z.im))), S(mul(NEG1, mul(sin(z.re), sinh(z.im)))));
}
export function cxSinh(z: Cx): Cx {
  if (isReal(z)) return cx(sinh(z.re));
  return cx(S(mul(sinh(z.re), cos(z.im))), S(mul(cosh(z.re), sin(z.im))));
}
export function cxCosh(z: Cx): Cx {
  if (isReal(z)) return cx(cosh(z.re));
  return cx(S(mul(cosh(z.re), cos(z.im))), S(mul(sinh(z.re), sin(z.im))));
}

// ---------- numerisch und Ausgabe ----------
export interface CxNum {
  re: number;
  im: number;
}
export const cxNum = (z: Cx): CxNum => ({ re: evalNumber(z.re), im: evalNumber(z.im) });

/** Näherungswert a + b·i als LaTeX. */
export function cxNumLatex(z: CxNum, digits = 8): string {
  const t = (x: number) => (Math.abs(x) < 1e-12 ? 0 : x);
  const re = t(z.re);
  const im = t(z.im);
  if (im === 0) return numberToLatex(re, digits);
  const imAbs = Math.abs(im) === 1 ? "" : numberToLatex(Math.abs(im), digits);
  const imPart = `${imAbs}i`;
  if (re === 0) return `${im < 0 ? "-" : ""}${imPart}`;
  return `${numberToLatex(re, digits)} ${im < 0 ? "-" : "+"} ${imPart}`;
}

const paren = (s: string): string => `\\left(${s}\\right)`;
const isSum = (e: Expr): boolean => e.t === "add";

/** Normalform a + bi als LaTeX. */
export function cxLatex(z: Cx): string {
  const im = z.im;
  if (isZeroE(im)) return toLatex(z.re);
  const negIm = sgn(im) < 0;
  const imAbs = negIm ? S(mul(NEG1, im)) : im;
  const unit = isNum(imAbs) && (imAbs as { n: bigint; d: bigint }).n === 1n && (imAbs as { d: bigint }).d === 1n;
  const imTerm = unit ? "i" : isSum(imAbs) ? `${paren(toLatex(imAbs))} i` : `${toLatex(imAbs)}\\, i`;
  if (isZeroE(z.re)) return `${negIm ? "-" : ""}${imTerm}`;
  return `${toLatex(z.re)} ${negIm ? "-" : "+"} ${imTerm}`;
}

/** Polarform r·e^{iφ} als LaTeX (mit exaktem r und φ). */
export function cxPolarLatex(z: Cx): string {
  const r = cxAbs(z);
  const phi = cxArg(z);
  const rs = r.t === "num" && r.n === 1n && r.d === 1n ? "" : `${isSum(r) ? paren(toLatex(r)) : toLatex(r)}\\, `;
  if (isZeroE(phi)) return rs === "" ? "1" : toLatex(r);
  const ps = toLatex(phi);
  const wrapped = isSum(phi) || ps.startsWith("-") ? `\\left(${ps}\\right)` : ps;
  return `${rs}e^{i\\,${wrapped}}`;
}

/** Zahl (Expr) → komplexe Zahl ohne Imaginärteil. */
export const realCx = (e: Expr): Cx => cx(e, ZERO);
