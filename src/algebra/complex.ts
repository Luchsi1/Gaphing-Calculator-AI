// Auswertung komplexer Ausdrücke (`i` = imaginäre Einheit) auf Basis des normalen LaTeX-AST.
import {
  type Expr, EngineError, ZERO, ONE, NEG1, num, sym, add, mul, fn, simplify, expand,
} from "../engine/index.ts";
import {
  type Cx, cx, CX0, CX1, CXI, realCx, isReal, isZeroE, cxAdd, cxMul, cxNeg, cxConj, cxInv, cxDiv, cxAbs, cxArg, cxPow, cxExp,
  cxLn, cxSin, cxCos, cxSinh, cxCosh,
} from "./cx.ts";

export type CxEnv = ReadonlyMap<string, Cx>;

const S = (e: Expr): Expr => simplify(expand(e));
const REAL_CONST = new Set(["pi", "e", "tau"]);
const COMPLEX_FNS = new Set(["exp", "ln", "sin", "cos", "tan", "sinh", "cosh", "tanh", "abs", "arg", "conj", "Re", "Im", "sqrt"]);

/** Enthält der Ausdruck die imaginäre Einheit (freies `i`) oder eine komplexe Funktion? */
export function usesComplex(e: Expr, bound: ReadonlySet<string> = new Set()): boolean {
  switch (e.t) {
    case "sym":
      return e.name === "i" && !bound.has("i");
    case "fn":
      return ["conj", "Re", "Im", "arg"].includes(e.name) || e.args.some((a) => usesComplex(a, bound));
    case "add":
    case "mul":
      return e.args.some((a) => usesComplex(a, bound));
    case "pow":
      return usesComplex(e.base, bound) || usesComplex(e.exp, bound);
    case "tuple":
      return e.items.some((a) => usesComplex(a, bound));
    case "rel":
      return e.args.some((a) => usesComplex(a, bound));
    case "sum":
    case "prod": {
      const b = new Set(bound).add(e.v);
      return usesComplex(e.from, bound) || usesComplex(e.to, bound) || usesComplex(e.body, b);
    }
    default:
      return false;
  }
}

export function evalComplex(e: Expr, env: CxEnv = new Map()): Cx {
  switch (e.t) {
    case "num":
      return realCx(e);
    case "sym": {
      const v = env.get(e.name);
      if (v) return v;
      if (e.name === "i") return CXI;
      if (REAL_CONST.has(e.name)) return realCx(e);
      if (e.name === "infty") throw new EngineError("∞ ist keine komplexe Zahl");
      throw new EngineError(`Unbekannte Variable ${e.name} (in der Komplexrechnung sind nur Zahlen, π, e, i und definierte Namen erlaubt)`);
    }
    case "add":
      return e.args.map((a) => evalComplex(a, env)).reduce(cxAdd, CX0);
    case "mul":
      return e.args.map((a) => evalComplex(a, env)).reduce(cxMul, CX1);
    case "pow": {
      // e^{w}: Exponentialfunktion; sonst Hauptwert
      if (e.base.t === "sym" && e.base.name === "e" && !env.has("e")) return cxExp(evalComplex(e.exp, env));
      return cxPow(evalComplex(e.base, env), evalComplex(e.exp, env));
    }
    case "fn":
      return evalFn(e.name, e.args.map((a) => evalComplex(a, env)));
    default:
      throw new EngineError("Dieser Ausdruck wird in der Komplexrechnung nicht unterstützt");
  }
}

function evalFn(name: string, a: Cx[]): Cx {
  const need = (n: number) => {
    if (a.length !== n) throw new EngineError(`${name} erwartet ${n} Argument${n === 1 ? "" : "e"}`);
  };
  if (!COMPLEX_FNS.has(name)) {
    // reelle Funktionen (floor, sign, …) nur für reelle Argumente
    need(1);
    if (!isReal(a[0])) throw new EngineError(`${name} ist für komplexe Argumente nicht unterstützt`);
    return realCx(S(fn(name, a[0].re)));
  }
  need(1);
  const z = a[0];
  switch (name) {
    case "exp":
      return cxExp(z);
    case "ln":
      return cxLn(z);
    case "sin":
      return cxSin(z);
    case "cos":
      return cxCos(z);
    case "sinh":
      return cxSinh(z);
    case "cosh":
      return cxCosh(z);
    case "tan":
      return cxDiv(cxSin(z), cxCos(z));
    case "tanh":
      return cxDiv(cxSinh(z), cxCosh(z));
    case "abs":
      return realCx(cxAbs(z));
    case "arg":
      return realCx(cxArg(z));
    case "conj":
      return cxConj(z);
    case "Re":
      return realCx(z.re);
    case "Im":
      return realCx(z.im);
    default:
      throw new EngineError(`${name} ist für komplexe Argumente nicht unterstützt`);
  }
}

/** n-te Wurzeln von w (alle n Werte, Hauptwert zuerst): r^{1/n}·e^{i(φ+2πk)/n}. */
export function cxRoots(w: Cx, n: number): Cx[] {
  if (!Number.isInteger(n) || n < 1 || n > 24) throw new EngineError("Der Wurzelgrad muss eine ganze Zahl von 1 bis 24 sein");
  if (isZeroE(w.re) && isZeroE(w.im)) return [CX0];
  const phi = cxArg(w);
  const root = cxAbs(w);
  const rn = S({ t: "pow", base: root, exp: num(1, n) });
  const out: Cx[] = [];
  for (let k = 0; k < n; k++) {
    const ang = S(mul(add(phi, mul(num(2 * k), sym("pi"))), num(1, n)));
    const c = S(fn("cos", ang));
    const s = S(fn("sin", ang));
    out.push(cx(S(mul(rn, c)), S(mul(rn, s))));
  }
  return out;
}

export { cxInv, cxNeg, ZERO, NEG1 };
