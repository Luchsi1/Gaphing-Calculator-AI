// Vektoren und komplexe Zahlen im Hauptgraphen: Zeilen wie \vec{v}=(2,3), \vec{u}+\vec{v}, z=3+4i, w=z^2.
// Reine Logik: wertet eine Zeile mit den bisher definierten Vektoren/komplexen Zahlen aus und liefert Zahlen zum Zeichnen.
import { parse, freeSymbols, bindParams, evalNumber, EngineError, type Expr, type DefInfo } from "../engine/index.ts";
import { evalLinear, numericItems, type Val } from "../algebra/linear.ts";
import { evalComplex, usesComplex } from "../algebra/complex.ts";
import { type Cx, cxNum } from "../algebra/cx.ts";

/** Bisher definierte Namen (von oben nach unten gesammelt). */
export interface ExtraEnv {
  vec: Map<string, Val>;
  cx: Map<string, Cx>;
}
export const newExtraEnv = (): ExtraEnv => ({ vec: new Map(), cx: new Map() });

export type ExtraResult =
  /** Pfeil vom Ursprung zur Spitze (x, y) */
  | { t: "vector"; name?: string; x: number; y: number; label: string }
  /** Punkt (re, im) in der Zahlenebene */
  | { t: "complex"; name?: string; re: number; im: number; label: string }
  /** gespeichert, aber nicht zeichenbar (z. B. 3D-Vektor, Skalar) */
  | { t: "note"; message: string }
  /** noch undefinierte Parameter (Slider möglich) */
  | { t: "pending"; missing: string[] }
  | { t: "error"; message: string };

const VEC_DEF = /^\s*\\(?:vec|mathbf|overrightarrow)\s*(?:\{\s*([^{}]+?)\s*\}|([A-Za-z]))\s*=(?!=)\s*(.+)$/;
const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/** Zahl für Beschriftungen und Meldungen: höchstens 4 Nachkommastellen, deutsches Minuszeichen. */
export function fmtNum(x: number): string {
  if (!Number.isFinite(x)) return String(x);
  const r = Math.abs(x) < 5e-5 ? 0 : Number(x.toFixed(4));
  return String(r).replace("-", "−");
}

/** Komplexe Zahl als Text: 3+4i, −7+24i, 2i … */
export function fmtComplex(re: number, im: number): string {
  const a = fmtNum(re);
  const b = fmtNum(Math.abs(im));
  const bi = b === "1" ? "i" : `${b}i`;
  if (fmtNum(im) === "0") return a;
  if (fmtNum(re) === "0") return im < 0 ? `−${bi}` : bi;
  return `${a}${im < 0 ? "−" : "+"}${bi}`;
}

function missingOf(e: Expr, params: Record<string, number>, known: (s: string) => boolean): string[] {
  const out: string[] = [];
  for (const s of freeSymbols(e)) if (!has(params, s) && !known(s) && s !== "i" && s !== "pi" && s !== "e" && s !== "tau") out.push(s);
  return out.sort();
}

const fail = (e: unknown): ExtraResult => ({ t: "error", message: e instanceof Error ? e.message : String(e) });

function vectorResult(name: string | undefined, v: Val, params: Record<string, number>, defs: Record<string, DefInfo>): ExtraResult {
  if (v.k === "s") {
    let x: number;
    try {
      x = evalNumber(v.e, params, defs);
    } catch {
      return { t: "note", message: "Ergebnis ist eine Zahl" };
    }
    return { t: "note", message: `${name ? `${name} = ` : "Ergebnis: "}${fmtNum(x)}` };
  }
  if (v.k !== "v") return { t: "error", message: v.k === "m" ? "Das Ergebnis ist eine Matrix – im Graphen nicht darstellbar" : "Das Ergebnis ist kein Vektor" };
  const n = numericItems(v.items);
  if (!n) return { t: "error", message: "Vektorkomponenten sind nicht auswertbar" };
  if (n.length !== 2) return { t: "note", message: `${n.length}D-Vektor gespeichert (nur 2D wird gezeichnet)` };
  return { t: "vector", name, x: n[0], y: n[1], label: name ?? `(${fmtNum(n[0])}, ${fmtNum(n[1])})` };
}

/**
 * Wertet eine Zeile aus, falls sie ein Vektor oder eine komplexe Zahl ist; sonst null (die übliche Graphlogik gilt).
 * `env` wird um neue Definitionen ergänzt. `expr` ist die geparste Zeile.
 */
export function evalExtraLine(raw: string, expr: Expr, params: Record<string, number>, defs: Record<string, DefInfo>, env: ExtraEnv): ExtraResult | null {
  // ---- Vektordefinition: \vec{v} = … ----
  const vm = VEC_DEF.exec(raw);
  if (vm) {
    let nameE: Expr;
    let rhs: Expr;
    try {
      nameE = parse(vm[1] ?? vm[2]);
      rhs = parse(vm[3], { vectorOps: true });
    } catch (e) {
      return fail(e);
    }
    if (nameE.t !== "sym") return { t: "error", message: "Ungültiger Vektorname" };
    const name = nameE.name;
    const m = missingOf(rhs, params, (s) => env.vec.has(s));
    if (m.length) return { t: "pending", missing: m };
    try {
      const v = evalLinear(bindParams(rhs, params, []).expr, env.vec);
      if (v.k === "v") env.vec.set(name, v);
      return vectorResult(name, v, params, defs);
    } catch (e) {
      if (e instanceof EngineError) return fail(e);
      throw e;
    }
  }

  const syms = freeSymbols(expr);
  if (syms.has("x") || syms.has("y") || syms.has("r") || syms.has("theta") || syms.has("t")) return null;
  const isRel = expr.t === "rel" && expr.ops.length === 1 && expr.ops[0] === "=" && expr.args[0].t === "sym";

  // ---- komplexe Zahl: z = …i…, z = w + 1, 3+4i, z^2 ----
  const rhsC = isRel ? (expr as Extract<Expr, { t: "rel" }>).args[1] : expr;
  const nameC = isRel ? ((expr as Extract<Expr, { t: "rel" }>).args[0] as { name: string }).name : undefined;
  const mentionsCx = [...freeSymbols(rhsC)].some((s) => env.cx.has(s));
  if (usesComplex(rhsC) || mentionsCx) {
    const m = missingOf(rhsC, params, (s) => env.cx.has(s));
    if (m.length) return { t: "pending", missing: m };
    try {
      const z = evalComplex(bindParams(rhsC, params, []).expr, env.cx);
      if (nameC) env.cx.set(nameC, z);
      const num = cxNum(z);
      if (!Number.isFinite(num.re) || !Number.isFinite(num.im)) return { t: "error", message: "Der Wert ist nicht endlich" };
      return { t: "complex", name: nameC, re: num.re, im: num.im, label: nameC ?? fmtComplex(num.re, num.im) };
    } catch (e) {
      if (e instanceof EngineError) return fail(e);
      throw e;
    }
  }

  // ---- Vektorausdruck: \vec{u}+\vec{v}, 2\vec{u}, \operatorname{proj}(u,v) … ----
  if ([...freeSymbols(expr)].some((s) => env.vec.has(s))) {
    const m = missingOf(expr, params, (s) => env.vec.has(s));
    if (m.length) return { t: "pending", missing: m };
    try {
      const v = evalLinear(bindParams(expr, params, []).expr, env.vec);
      return vectorResult(undefined, v, params, defs);
    } catch (e) {
      if (e instanceof EngineError) return fail(e);
      throw e;
    }
  }
  return null;
}

