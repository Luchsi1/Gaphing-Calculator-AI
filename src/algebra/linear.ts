// Auswertung von Vektor- und Matrixausdrücken auf Basis des LaTeX-AST (exakt, ohne eval).
//  (1,2,3)           Vektor           \begin{pmatrix}…\end{pmatrix}  Matrix (eine Spalte = Spaltenvektor)
//  a+b, k a, A B     Summe, Skalar-, Matrixprodukt;   a b / a\cdot b  zwei Vektoren = Skalarprodukt
//  a\times b         Kreuzprodukt (Parser-Option vectorOps)
//  A^{-1}, A^T, A^n  Inverse, Transponierte, Potenz;  |A| / \begin{vmatrix}  Determinante;  |v| Länge
//  \operatorname{det|inv|tr|rank|rref|transpose|id|dot|cross|norm|unit|proj|angle}(…)
import {
  type Expr, EngineError, ZERO, ONE, NEG1, num, sym, add, mul, pow, fn, simplify, expand, evalNumber, toLatex,
} from "../engine/index.ts";
import { type Rat, rExpr, rNum } from "../engine/poly.ts";
import type { Cx } from "./cx.ts";
import * as M from "./matrix.ts";
import * as V from "./vector.ts";

export type Val =
  | { k: "s"; e: Expr }
  | { k: "v"; items: Expr[]; col: boolean }
  | { k: "m"; rows: Expr[][] }
  | { k: "c"; z: Cx };

export type LinEnv = ReadonlyMap<string, Val>;

const S = (e: Expr): Expr => simplify(expand(e));
const CONST = new Set(["pi", "e", "tau"]);
const KIND: Record<Val["k"], string> = { s: "Zahl", v: "Vektor", m: "Matrix", c: "komplexe Zahl" };

export const scalar = (e: Expr): Val => ({ k: "s", e });

const ratOf = (e: Expr): Rat | null => (e.t === "num" ? { n: e.n, d: e.d } : null);

function toRM(rows: Expr[][], what = "Die Matrix"): M.RM {
  return rows.map((r) =>
    r.map((x) => {
      const q = ratOf(x);
      if (!q) throw new EngineError(`${what} enthält Variablen oder Wurzeln – diese Rechnung ist nur für Zahlenmatrizen (exakt rational) möglich`);
      return q;
    })
  );
}
const fromRM = (m: M.RM): Expr[][] => m.map((r) => r.map(rExpr));

/** Kann die Matrix exakt rational gerechnet werden? */
const isRational = (rows: Expr[][]): boolean => rows.every((r) => r.every((x) => x.t === "num"));

function detSymbolic(rows: Expr[][]): Expr {
  const n = rows.length;
  if (n === 1) return rows[0][0];
  if (n > 4) throw new EngineError("Symbolische Determinanten werden bis 4×4 berechnet");
  const terms: Expr[] = [];
  for (let j = 0; j < n; j++) {
    const minor = rows.slice(1).map((r) => r.filter((_, c) => c !== j));
    const sub = detSymbolic(minor);
    terms.push(mul(num(j % 2 === 0 ? 1 : -1), rows[0][j], sub));
  }
  return S(add(...terms));
}

function detOf(rows: Expr[][]): Expr {
  if (rows.length === 0 || rows.some((r) => r.length !== rows.length)) throw new EngineError("Die Determinante gibt es nur für quadratische Matrizen");
  return isRational(rows) ? rExpr(M.det(toRM(rows))) : detSymbolic(rows);
}

const asMatrix = (v: Val, rowVec = false): Expr[][] => {
  if (v.k === "m") return v.rows;
  if (v.k === "v") return rowVec ? [v.items] : v.items.map((x) => [x]);
  throw new EngineError("Hier wird ein Vektor oder eine Matrix erwartet");
};

function addVal(a: Val, b: Val): Val {
  if (a.k === "s" && b.k === "s") return scalar(S(add(a.e, b.e)));
  if (a.k === "v" && b.k === "v") return { k: "v", items: V.vecAdd(a.items, b.items), col: a.col && b.col };
  if (a.k === "m" && b.k === "m") {
    if (a.rows.length !== b.rows.length || a.rows[0].length !== b.rows[0].length) throw new EngineError("Matrizen verschiedener Formate lassen sich nicht addieren");
    return { k: "m", rows: a.rows.map((r, i) => r.map((x, j) => S(add(x, b.rows[i][j])))) };
  }
  throw new EngineError(`${KIND[a.k]} und ${KIND[b.k]} lassen sich nicht addieren`);
}

function mulVal(a: Val, b: Val): Val {
  if (a.k === "c" || b.k === "c") throw new EngineError("Komplexe Zahlen lassen sich hier nicht mit Vektoren oder Matrizen verknüpfen");
  if (a.k === "s" && b.k === "s") return scalar(S(mul(a.e, b.e)));
  if (a.k === "s" && b.k === "v") return { k: "v", items: V.vecScale(a.e, b.items), col: b.col };
  if (a.k === "v" && b.k === "s") return { k: "v", items: V.vecScale(b.e, a.items), col: a.col };
  if (a.k === "s" && b.k === "m") return { k: "m", rows: b.rows.map((r) => r.map((x) => S(mul(a.e, x)))) };
  if (a.k === "m" && b.k === "s") return { k: "m", rows: a.rows.map((r) => r.map((x) => S(mul(b.e, x)))) };
  if (a.k === "v" && b.k === "v") return scalar(V.dot(a.items, b.items));
  if (a.k === "m" && b.k === "v") {
    if (a.rows[0].length !== b.items.length) throw new EngineError(`Matrix (${a.rows.length}×${a.rows[0].length}) und Vektor (${b.items.length} Komponenten) passen nicht zusammen`);
    const items = a.rows.map((r) => S(add(ZERO, ...r.map((x, j) => mul(x, b.items[j])))));
    return items.length === 1 ? scalar(items[0]) : { k: "v", items, col: true };
  }
  if (a.k === "m" && b.k === "m") {
    const ca = a.rows[0].length;
    if (ca !== b.rows.length) throw new EngineError(`Die Formate passen nicht: ${a.rows.length}×${ca} · ${b.rows.length}×${b.rows[0].length}`);
    const rows = a.rows.map((r) => b.rows[0].map((_, j) => S(add(ZERO, ...r.map((x, k) => mul(x, b.rows[k][j]))))));
    return { k: "m", rows };
  }
  throw new EngineError(`${KIND[a.k]} mal ${KIND[b.k]} ist nicht definiert (Zeilenvektor × Matrix: den Vektor als 1×n-Matrix schreiben)`);
}

function intOf(e: Expr, what: string): number {
  if (e.t === "num" && e.d === 1n && Math.abs(Number(e.n)) <= 1e6) return Number(e.n);
  throw new EngineError(`${what} muss eine ganze Zahl sein`);
}

function powVal(base: Val, expE: Expr): Val {
  if (base.k === "s") return scalar(S(pow(base.e, expE)));
  if (base.k === "c") throw new EngineError("Komplexe Zahl: bitte die Komplexrechnung verwenden");
  if (expE.t === "sym" && expE.name === "T") return transposeVal(base);
  if (base.k === "v") throw new EngineError("Potenzen gibt es für Vektoren nicht (Skalarprodukt: a·a oder |a|²)");
  const n = intOf(expE, "Der Exponent einer Matrix");
  const rows = base.rows;
  if (!M.isSquare(toRM(rows))) throw new EngineError("Potenzen gibt es nur für quadratische Matrizen");
  return { k: "m", rows: fromRM(M.powM(toRM(rows), n)) };
}

function transposeVal(v: Val): Val {
  if (v.k === "s" || v.k === "c") return v;
  if (v.k === "v") return { k: "m", rows: v.col ? [v.items] : v.items.map((x) => [x]) };
  const t = v.rows[0].map((_, j) => v.rows.map((r) => r[j]));
  return t[0].length === 1 && t.length > 1 ? { k: "v", items: t.map((r) => r[0]), col: true } : { k: "m", rows: t };
}

const vec = (v: Val, name: string): Expr[] => {
  if (v.k === "v") return v.items;
  if (v.k === "m" && v.rows.length === 1) return v.rows[0];
  throw new EngineError(`${name} erwartet einen Vektor`);
};
const mat = (v: Val, name: string): Expr[][] => {
  if (v.k === "m") return v.rows;
  if (v.k === "v") return v.items.map((x) => [x]);
  throw new EngineError(`${name} erwartet eine Matrix`);
};
const sc = (v: Val, name: string): Expr => {
  if (v.k === "s") return v.e;
  throw new EngineError(`${name} erwartet eine Zahl`);
};
const mkVec = (items: Expr[], col = false): Val => ({ k: "v", items, col });

function matrixOrVectors(args: Val[], name: string): Expr[][] {
  if (args.length === 1) return mat(args[0], name);
  return args.map((a) => vec(a, name));
}

export const ALG_FUNCS = new Set([
  "det", "inv", "tr", "trace", "rank", "rref", "transpose", "id", "dot", "cross", "norm", "unit", "proj", "angle",
  "eig", "eigvec", "solve", "independent",
]);
/** Funktionen, die nur als ganze Zeile sinnvoll sind (liefern mehr als einen Wert). */
export const LINE_FUNCS = new Set(["eig", "eigvec", "solve", "independent", "angle"]);

function evalFnVal(name: string, a: Val[]): Val {
  const need = (n: number) => {
    if (a.length !== n) throw new EngineError(`${name} erwartet ${n} Argument${n === 1 ? "" : "e"}`);
  };
  switch (name) {
    case "abs":
      need(1);
      if (a[0].k === "v") return scalar(V.norm(a[0].items));
      if (a[0].k === "m") return scalar(detOf(a[0].rows));
      return scalar(S(fn("abs", sc(a[0], "abs"))));
    case "norm":
      need(1);
      return scalar(V.norm(vec(a[0], "norm")));
    case "unit":
      need(1);
      return mkVec(V.unit(vec(a[0], "unit")), a[0].k === "v" && a[0].col);
    case "dot":
      need(2);
      return scalar(V.dot(vec(a[0], "dot"), vec(a[1], "dot")));
    case "cross":
      need(2);
      return mkVec(V.cross(vec(a[0], "Kreuzprodukt"), vec(a[1], "Kreuzprodukt")), a[0].k === "v" && a[0].col);
    case "proj":
      need(2);
      return mkVec(V.proj(vec(a[0], "proj"), vec(a[1], "proj")), a[0].k === "v" && a[0].col);
    case "angle": {
      need(2);
      return scalar(V.angle(vec(a[0], "angle"), vec(a[1], "angle")).expr);
    }
    case "det":
      need(1);
      return scalar(detOf(mat(a[0], "det")));
    case "tr":
    case "trace": {
      need(1);
      const rows = mat(a[0], name);
      if (rows.some((r) => r.length !== rows.length)) throw new EngineError("Die Spur gibt es nur für quadratische Matrizen");
      return scalar(S(add(ZERO, ...rows.map((r, i) => r[i]))));
    }
    case "inv": {
      need(1);
      const inv = M.inverse(toRM(mat(a[0], "inv")));
      if (!inv) throw new EngineError("Die Matrix ist nicht invertierbar (Determinante 0)");
      return { k: "m", rows: fromRM(inv) };
    }
    case "rank":
      return scalar(num(M.rank(toRM(matrixOrVectors(a, "rank")))));
    case "rref":
      need(1);
      return { k: "m", rows: fromRM(M.rref(toRM(mat(a[0], "rref"))).m) };
    case "transpose":
      need(1);
      return transposeVal(a[0]);
    case "id": {
      need(1);
      const n = intOf(sc(a[0], "id"), "Die Größe");
      if (n < 1 || n > 12) throw new EngineError("Die Größe muss zwischen 1 und 12 liegen");
      return { k: "m", rows: fromRM(M.identity(n)) };
    }
    case "independent":
      throw new EngineError("independent(…) steht nur als ganze Zeile");
    default: {
      // gewöhnliche Funktionen für Zahlen (sin, ln, …)
      if (a.every((x) => x.k === "s")) return scalar(S(fn(name, ...a.map((x) => (x as { e: Expr }).e))));
      throw new EngineError(`Die Funktion ${name} ist für ${KIND[a[0].k]}en nicht definiert`);
    }
  }
}

export function evalLinear(e: Expr, env: LinEnv = new Map()): Val {
  switch (e.t) {
    case "num":
      return scalar(e);
    case "sym": {
      const v = env.get(e.name);
      if (v) {
        if (v.k === "c") throw new EngineError(`${e.name} ist eine komplexe Zahl – hier nicht verwendbar`);
        return v;
      }
      return scalar(e);
    }
    case "tuple": {
      const items = e.items.map((x) => evalLinear(x, env));
      if (items.some((x) => x.k !== "s")) throw new EngineError("Vektorkomponenten müssen Zahlen sein");
      return mkVec(items.map((x) => (x as { e: Expr }).e));
    }
    case "matrix": {
      const rows = e.rows.map((r) =>
        r.map((x) => {
          const v = evalLinear(x, env);
          if (v.k !== "s") throw new EngineError("Matrixeinträge müssen Zahlen sein");
          return v.e;
        })
      );
      const w = rows[0]?.length ?? 0;
      if (w === 0 || rows.some((r) => r.length !== w)) throw new EngineError("Alle Zeilen der Matrix brauchen gleich viele Einträge");
      if (e.delim === "v") return scalar(detOf(rows));
      if (w === 1) return mkVec(rows.map((r) => r[0]), true);
      return { k: "m", rows };
    }
    case "add":
      return e.args.map((x) => evalLinear(x, env)).reduce(addVal);
    case "mul":
      return e.args.map((x) => evalLinear(x, env)).reduce(mulVal);
    case "pow": {
      const base = evalLinear(e.base, env);
      if (e.exp.t === "sym" && e.exp.name === "T" && base.k !== "s") return transposeVal(base);
      const ex = evalLinear(e.exp, env);
      if (ex.k !== "s") throw new EngineError("Der Exponent muss eine Zahl sein");
      return powVal(base, ex.e);
    }
    case "fn":
      return evalFnVal(e.name, e.args.map((x) => evalLinear(x, env)));
    default:
      throw new EngineError("Dieser Ausdruck wird in der Vektor-/Matrixrechnung nicht unterstützt");
  }
}

// ---------- Ausgabe ----------
export function valLatex(v: Val): string {
  switch (v.k) {
    case "s":
      return toLatex(v.e);
    case "v":
      return v.col
        ? toLatex({ t: "matrix", rows: v.items.map((x) => [x]), delim: "p" })
        : toLatex({ t: "tuple", items: v.items });
    case "m":
      return toLatex({ t: "matrix", rows: v.rows, delim: "p" });
    case "c":
      return "z";
  }
}

/** Zahlenwerte der Komponenten (Näherung) oder null, wenn Variablen vorkommen. */
export function numericItems(items: Expr[]): number[] | null {
  try {
    const out = items.map((x) => evalNumber(x));
    return out.every(Number.isFinite) ? out : null;
  } catch {
    return null;
  }
}

export { ONE, NEG1, sym, rNum, CONST };
