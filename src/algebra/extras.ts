// Zusatztools des Rechners: komplexe Zahlen, Vektoren, Matrizen, Folgen.
// `computeExtras` erkennt aus den Eingabezeilen, ob eines dieser Werkzeuge gemeint ist, und liefert dann Abschnitte;
// sonst `null` (dann gilt die bisherige Rechnerlogik).
import {
  type Expr, EngineError, parse, freeSymbols, toLatex, numberToLatex, evalNumber, simplify, expand, num,
} from "../engine/index.ts";
import { rExpr, rNum, type Rat } from "../engine/poly.ts";
import { type Section, type Item, type PlotSpec, emptyPlot, messageOf } from "./types.ts";
import {
  type Cx, cx, cxLatex, cxNum, cxNumLatex, cxPolarLatex, cxAbs, cxArg, cxConj, isReal, realCx,
} from "./cx.ts";
import { evalComplex, usesComplex, cxRoots } from "./complex.ts";
import {
  type Val, type LinEnv, ALG_FUNCS, LINE_FUNCS, evalLinear, valLatex, numericItems, scalar,
} from "./linear.ts";
import * as M from "./matrix.ts";
import * as V from "./vector.ts";
import { eigen } from "./eigen.ts";
import { hasSequenceLine, analyzeSequence } from "./sequence.ts";
export { hasSequenceLine };

const S = (e: Expr): Expr => simplify(expand(e));
export const SEQ_LINE = /^\s*[A-Za-z]_(\{[^}]*\}|[A-Za-z0-9]+)\s*=/;
const HINT_LINE = /pmatrix|bmatrix|vmatrix|\\operatorname|\\vec|\\overline|\\bar\b|\\mathbf|\\boldsymbol/;

// ---------- Erkennung ----------
function hasLinearNode(e: Expr, top: boolean): boolean {
  switch (e.t) {
    case "matrix":
      return true;
    case "tuple":
      return !top || e.items.every((i) => freeSymbols(i).size === 0);
    case "fn":
      return ALG_FUNCS.has(e.name) || e.args.some((a) => hasLinearNode(a, false));
    case "add":
    case "mul":
      return e.args.some((a) => hasLinearNode(a, false));
    case "pow":
      return hasLinearNode(e.base, false) || hasLinearNode(e.exp, false);
    case "rel":
      return e.ops.length === 1 && e.ops[0] === "=" && e.args.some((a) => hasLinearNode(a, true));
    default:
      return false;
  }
}
const isComplexLine = (e: Expr): boolean => (e.t === "fn" && e.name === "roots") || usesComplex(e.t === "rel" ? e.args[e.args.length - 1] : e);

const approxItem = (latex: string, note?: string): Item => ({ latex, exact: false, note });

// ---------- Zeichnungen ----------
const numOr = (e: Expr): number | null => {
  try {
    const v = evalNumber(e);
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
};

function complexPlot(zs: Cx[]): PlotSpec | undefined {
  const p = emptyPlot(true);
  let rmax = 0;
  for (const z of zs) {
    const re = numOr(z.re);
    const im = numOr(z.im);
    if (re === null || im === null) return undefined;
    p.points.push({ x: re, y: im });
    p.arrows.push({ x1: 0, y1: 0, x2: re, y2: im });
    rmax = Math.max(rmax, Math.hypot(re, im));
  }
  if (rmax > 0 && zs.length > 1) p.circles.push(rmax);
  return p;
}

function vectorPlot(items: Expr[]): PlotSpec | undefined {
  if (items.length !== 2) return undefined;
  const v = numericItems(items);
  if (!v) return undefined;
  const p = emptyPlot(true);
  p.arrows.push({ x1: 0, y1: 0, x2: v[0], y2: v[1] });
  p.points.push({ x: v[0], y: v[1] });
  return p;
}

// ---------- Komplexe Zeilen ----------
function complexSection(raw: string, z: Cx, name: string | null = null): Section {
  const shown = name ?? raw;
  const label = name ?? `\\left(${raw}\\right)`;
  const sec: Section = { title: "Komplexe Zahl", items: [], notes: [] };
  sec.items.push({ latex: name ? `${name} = ${cxLatex(z)}` : `${raw} = ${cxLatex(z)}`, exact: true });
  let zn: ReturnType<typeof cxNum> | null = null;
  try {
    zn = cxNum(z);
  } catch {
    zn = null;
  }
  const plainRational = z.re.t === "num" && z.im.t === "num";
  if (zn && !plainRational) sec.items.push(approxItem(`\\approx ${cxNumLatex(zn)}`));
  if (isReal(z)) return sec;
  try {
    sec.items.push({ latex: `\\left|${label}\\right| = ${toLatex(cxAbs(z))}`, exact: true, note: "Betrag" });
    sec.items.push({ latex: `\\arg ${label} = ${toLatex(cxArg(z))}`, exact: true, note: "Argument (Hauptwert in (−π, π])" });
    sec.items.push({ latex: `${shown} = ${cxPolarLatex(z)}`, exact: true, note: "Polarform" });
    sec.items.push({ latex: `\\overline{${label}} = ${cxLatex(cxConj(z))}`, exact: true, note: "konjugiert komplexe Zahl" });
    if (zn) sec.items.push(approxItem(`\\left|${label}\\right| \\approx ${numberToLatex(Math.hypot(zn.re, zn.im), 8)},\\quad \\arg ${label} \\approx ${numberToLatex(Math.atan2(zn.im, zn.re), 8)}`));
  } catch (e) {
    sec.notes.push(messageOf(e));
  }
  const plot = complexPlot([z]);
  if (plot) sec.plot = plot;
  return sec;
}

function rootsSection(raw: string, w: Cx, n: number): Section {
  const roots = cxRoots(w, n);
  const sec: Section = { title: `${n}-te Wurzeln`, items: [], notes: [] };
  roots.forEach((z, k) => {
    sec.items.push({ latex: `z_{${k}} = ${cxLatex(z)}`, exact: true });
    let zn: ReturnType<typeof cxNum> | null = null;
    try {
      zn = cxNum(z);
    } catch {
      zn = null;
    }
    if (zn && !(z.re.t === "num" && z.im.t === "num")) sec.items.push(approxItem(`\\approx ${cxNumLatex(zn)}`));
  });
  const plot = complexPlot(roots);
  if (plot) sec.plot = plot;
  sec.notes.push(`Alle ${n} Lösungen von z^{${n}} = w, gleichmäßig auf einem Kreis verteilt.`);
  return sec;
}

// ---------- Vektor-/Matrixzeilen ----------
const RAT = (x: Rat): Expr => rExpr(x);

function describeScalar(sec: Section, e: Expr): void {
  const v = numOr(e);
  if (v !== null && e.t !== "num") sec.items.push(approxItem(`\\approx ${numberToLatex(v, 10)}`));
}

function bareFacts(sec: Section, v: Val): void {
  if (v.k === "v") {
    sec.items.push({ latex: `\\|v\\| = ${toLatex(V.norm(v.items))}`, exact: true, note: "Länge" });
    const n = numericItems([V.norm(v.items)]);
    if (n) sec.items.push(approxItem(`\\|v\\| \\approx ${numberToLatex(n[0], 8)}`));
    try {
      const u = V.unit(v.items);
      sec.items.push({ latex: `\\hat v = ${valLatex({ k: "v", items: u, col: false })}`, exact: true, note: "Einheitsvektor" });
    } catch {
      /* Nullvektor */
    }
  } else if (v.k === "m") {
    const rows = v.rows;
    const square = rows.every((r) => r.length === rows.length);
    const rational = rows.every((r) => r.every((x) => x.t === "num"));
    sec.items.push({ latex: `\\text{Format: } ${rows.length} \\times ${rows[0].length}`, exact: true });
    if (rational) {
      const rm: M.RM = rows.map((r) => r.map((x) => ({ n: (x as { n: bigint }).n, d: (x as { d: bigint }).d })));
      sec.items.push({ latex: `\\operatorname{rank} = ${M.rank(rm)}`, exact: true });
      if (square) {
        const d = M.det(rm);
        sec.items.push({ latex: `\\det = ${toLatex(RAT(d))}`, exact: true });
        sec.items.push({ latex: `\\operatorname{tr} = ${toLatex(RAT(M.trace(rm)))}`, exact: true, note: "Spur" });
        sec.items.push({ latex: `\\text{${d.n === 0n ? "nicht invertierbar (singulär)" : "invertierbar (regulär)"}}`, exact: true });
      }
    }
  }
}

function eigenSection(raw: string, A: Val, vectors: boolean): Section {
  if (A.k !== "m") throw new EngineError("Eigenwerte gibt es nur für quadratische Matrizen");
  const rows = A.rows;
  const rm: M.RM = rows.map((r) =>
    r.map((x) => {
      if (x.t !== "num") throw new EngineError("Eigenwerte werden nur für Zahlenmatrizen (exakt rational) berechnet");
      return { n: x.n, d: x.d };
    })
  );
  const res = eigen(rm);
  const sec: Section = { title: vectors ? "Eigenwerte und Eigenvektoren" : "Eigenwerte", items: [], notes: [] };
  const poly = res.poly.map((c, i) => ({ c, i })).filter((t) => t.c.n !== 0n).reverse();
  const polyLatex = poly
    .map((t, idx) => {
      const co = rNum(t.c);
      const abs = Math.abs(co);
      const coefTxt = t.c.d === 1n ? (t.c.n < 0n ? -t.c.n : t.c.n).toString() : numberToLatex(abs, 6);
      const body = t.i === 0 ? coefTxt : `${abs === 1 ? "" : coefTxt}${t.i === 1 ? "\\lambda" : `\\lambda^{${t.i}}`}`;
      return `${idx === 0 ? (co < 0 ? "-" : "") : co < 0 ? " - " : " + "}${body}`;
    })
    .join("");
  sec.items.push({ latex: `\\det(A - \\lambda I) = ${polyLatex}`, exact: true, note: "charakteristisches Polynom" });
  let allExact = true;
  const zs: Cx[] = [];
  for (const p of res.pairs) {
    const r = p.root;
    const exact = r.z !== null;
    if (!exact) allExact = false;
    const lam = r.z ? cxLatex(r.z) : cxNumLatex({ re: r.re, im: r.im });
    sec.items.push({
      latex: `\\lambda = ${exact ? "" : "\\approx "}${lam}`,
      exact,
      note: r.mult > 1 ? `${r.mult}-fach` : undefined,
    });
    zs.push(r.z ?? cx(RAT({ n: BigInt(Math.round(r.re * 1e9)), d: 1000000000n }), RAT({ n: BigInt(Math.round(r.im * 1e9)), d: 1000000000n })));
    if (vectors) {
      for (const v of p.vectors) {
        if (v.exact) sec.items.push({ latex: `v = \\begin{pmatrix} ${v.exact.map(cxLatex).join(" \\\\ ")} \\end{pmatrix}`, exact: true, note: "Eigenvektor (jedes Vielfache ebenso)" });
        else sec.items.push(approxItem(`v \\approx \\begin{pmatrix} ${v.num.map((c) => cxNumLatex(c, 5)).join(" \\\\ ")} \\end{pmatrix}`, "Eigenvektor (Näherung, auf größte Komponente 1 normiert)"));
      }
    }
  }
  if (!allExact) sec.notes.push("Nicht alle Eigenwerte lassen sich exakt angeben – sie sind als Näherung gekennzeichnet.");
  const sum = res.pairs.reduce((s, p) => s + p.root.mult * p.root.re, 0);
  void sum;
  const plot = complexPlot(zs);
  if (plot && res.pairs.some((p) => p.root.im !== 0)) sec.plot = plot;
  return sec;
}

function solveSection(A: Val, b: Val): Section {
  const sec: Section = { title: "Lineares Gleichungssystem A·x = b", items: [], notes: [] };
  const rows = A.k === "m" ? A.rows : A.k === "v" ? A.items.map((x) => [x]) : null;
  if (!rows) throw new EngineError("solve(A, b) erwartet eine Matrix A und einen Vektor b");
  const bv = b.k === "v" ? b.items : b.k === "m" && b.rows[0].length === 1 ? b.rows.map((r) => r[0]) : null;
  if (!bv || bv.length !== rows.length) throw new EngineError("Der Vektor b braucht so viele Komponenten wie A Zeilen hat");
  const toR = (e: Expr): Rat => {
    if (e.t !== "num") throw new EngineError("Das Gleichungssystem wird nur mit Zahlen (exakt rational) gelöst");
    return { n: e.n, d: e.d };
  };
  const Ar = rows.map((r) => r.map(toR));
  const br = bv.map(toR);
  const aug = Ar.map((r, i) => [...r, br[i]]);
  const rankA = M.rank(Ar);
  const rankAug = M.rank(aug);
  if (rankA < rankAug) {
    sec.items.push({ latex: "\\text{keine Lösung}", exact: true, note: `Rang A = ${rankA} < Rang (A|b) = ${rankAug}` });
    return sec;
  }
  const cols = Ar[0].length;
  const { m, pivots } = M.rref(aug);
  const x: Rat[] = Array.from({ length: cols }, () => M.R0);
  pivots.forEach((pc, row) => {
    if (pc < cols) x[pc] = m[row][cols];
  });
  if (rankA === cols) {
    sec.items.push({ latex: `x = \\begin{pmatrix} ${x.map((q) => toLatex(RAT(q))).join(" \\\\ ")} \\end{pmatrix}`, exact: true, note: "eindeutige Lösung" });
    return sec;
  }
  const basis = M.nullspace(Ar);
  const par = basis.map((_, k) => `t_{${k + 1}}`);
  sec.items.push({
    latex: `x = \\begin{pmatrix} ${x.map((q) => toLatex(RAT(q))).join(" \\\\ ")} \\end{pmatrix}${basis
      .map((v, k) => ` + ${par[k]}\\begin{pmatrix} ${v.map((q) => toLatex(RAT(q))).join(" \\\\ ")} \\end{pmatrix}`)
      .join("")}`,
    exact: true,
    note: `unendlich viele Lösungen (${basis.length} freie${basis.length === 1 ? "r Parameter" : " Parameter"})`,
  });
  return sec;
}

function lineFuncSection(raw: string, e: Extract<Expr, { t: "fn" }>, env: LinEnv): Section | null {
  const args = e.args.map((a) => evalLinear(a, env));
  switch (e.name) {
    case "eig":
      if (args.length !== 1) throw new EngineError("eig erwartet eine Matrix");
      return eigenSection(raw, args[0], false);
    case "eigvec":
      if (args.length !== 1) throw new EngineError("eigvec erwartet eine Matrix");
      return eigenSection(raw, args[0], true);
    case "solve":
      if (args.length !== 2) throw new EngineError("solve erwartet A und b");
      return solveSection(args[0], args[1]);
    case "independent": {
      const rows = args.map((a) => {
        if (a.k === "v") return a.items;
        throw new EngineError("independent erwartet Vektoren");
      });
      const rm: M.RM = rows.map((r) => r.map((x) => {
        if (x.t !== "num") throw new EngineError("Die Prüfung gilt für Zahlenvektoren");
        return { n: x.n, d: x.d };
      }));
      const r = M.rank(rm);
      const sec: Section = { title: "Lineare Unabhängigkeit", items: [], notes: [] };
      sec.items.push({ latex: `\\text{${r === rows.length ? "linear unabhängig" : "linear abhängig"}}`, exact: true, note: `Rang ${r} bei ${rows.length} Vektoren` });
      return sec;
    }
    case "angle": {
      if (args.length !== 2 || args[0].k !== "v" || args[1].k !== "v") throw new EngineError("angle erwartet zwei Vektoren");
      const a = V.angle(args[0].items, args[1].items);
      const sec: Section = { title: "Winkel zwischen Vektoren", items: [], notes: [] };
      sec.items.push({ latex: `\\varphi = ${toLatex(a.expr)}`, exact: true, note: a.exact ? "exakt" : "arccos des exakten Kosinus" });
      sec.items.push({ latex: `\\cos\\varphi = ${toLatex(a.cos)}`, exact: true });
      sec.items.push(approxItem(`\\varphi \\approx ${numberToLatex(a.deg, 8)}^\\circ \\approx ${numberToLatex(a.rad, 8)}\\ \\mathrm{rad}`));
      return sec;
    }
    default:
      return null;
  }
}

function valueSection(raw: string, e: Expr, v: Val, name: string | null = null): Section {
  const bare = e.t === "matrix" || e.t === "tuple" || e.t === "sym";
  const title = v.k === "v" ? "Vektor" : v.k === "m" ? "Matrix" : "Ergebnis";
  const sec: Section = { title, items: [], notes: [] };
  sec.items.push({ latex: name ? `${name} = ${valLatex(v)}` : `${raw} = ${valLatex(v)}`, exact: true });
  if (v.k === "s") describeScalar(sec, v.e);
  if (v.k === "v") {
    const p = vectorPlot(v.items);
    if (p) sec.plot = p;
  }
  if (bare) bareFacts(sec, v);
  else if (v.k === "v") {
    const n = numericItems(v.items);
    if (n && v.items.some((x) => x.t !== "num")) sec.items.push(approxItem(`\\approx \\left(${n.map((x) => numberToLatex(x, 8)).join(",\\ ")}\\right)`));
  }
  return sec;
}

// ---------- Hauptfunktion ----------
export function computeExtras(src: string, prelude: string[] = []): Section[] | null {
  const rawLines = src.split("\n").map((l) => l.trim()).filter(Boolean);
  const out: Section[] = [];
  let used = false;

  let lines = rawLines;
  if (hasSequenceLine(src)) {
    const seqLines = rawLines.filter((l) => SEQ_LINE.test(l));
    out.push(analyzeSequence(seqLines.join("\n")));
    lines = rawLines.filter((l) => !SEQ_LINE.test(l));
    used = true;
  }

  const env = new Map<string, Val>();
  // Definitionen früherer Blöcke (A=…, u=(1,2,3), z=3+4i) gelten still weiter
  for (const raw of prelude) {
    let e: Expr;
    try {
      e = parse(raw, { vectorOps: true });
    } catch {
      continue;
    }
    if (e.t !== "rel" || e.ops.length !== 1 || e.ops[0] !== "=" || e.args[0].t !== "sym") continue;
    const nm = e.args[0].name;
    const rhs0 = e.args[1];
    try {
      if (isComplexLine(rhs0) || [...freeSymbols(rhs0)].some((q) => env.get(q)?.k === "c")) {
        const cenv = new Map<string, Cx>();
        for (const [k, v] of env) {
          if (v.k === "c") cenv.set(k, v.z);
          else if (v.k === "s" && freeSymbols(v.e).size === 0) cenv.set(k, realCx(v.e));
        }
        env.set(nm, { k: "c", z: evalComplex(rhs0, cenv) });
      } else env.set(nm, evalLinear(rhs0, env));
    } catch {
      /* unbrauchbare Definition: ignorieren */
    }
  }
  for (const raw of lines) {
    let e: Expr;
    try {
      e = parse(raw, { vectorOps: true });
    } catch (err) {
      if (HINT_LINE.test(raw)) {
        out.push({ title: "Eingabe", items: [], notes: [], error: `${raw}: ${messageOf(err)}` });
        used = true;
      }
      continue;
    }
    const isDef = e.t === "rel" && e.ops.length === 1 && e.ops[0] === "=" && e.args[0].t === "sym";
    const name = isDef ? ((e as Extract<Expr, { t: "rel" }>).args[0] as { name: string }).name : null;
    const rhs: Expr = isDef ? (e as Extract<Expr, { t: "rel" }>).args[1] : e;
    // nur Vektoren/Matrizen/komplexe Zahlen aus früheren Zeilen lösen die Zusatztools aus (eine Konstante n:=3 allein nicht)
    const refsEnv = [...freeSymbols(rhs)].some((s) => ["v", "m", "c"].includes(env.get(s)?.k ?? ""));
    const complex = isComplexLine(rhs) || [...freeSymbols(rhs)].some((s) => env.get(s)?.k === "c");
    const linear = hasLinearNode(rhs, true) || [...freeSymbols(rhs)].some((s) => ["v", "m"].includes(env.get(s)?.k ?? ""));
    if (!complex && !linear && !(refsEnv && !isDef)) {
      continue;
    }
    used = true;
    try {
      if (complex) {
        const cenv = new Map<string, Cx>();
        for (const [k, v] of env) {
          if (v.k === "c") cenv.set(k, v.z);
          else if (v.k === "s" && freeSymbols(v.e).size === 0) cenv.set(k, realCx(v.e));
        }
        if (rhs.t === "fn" && rhs.name === "roots") {
          if (rhs.args.length !== 2) throw new EngineError("roots(w, n) erwartet die Zahl w und den Grad n");
          const n = evalComplex(rhs.args[1], cenv);
          if (!isReal(n) || n.re.t !== "num" || n.re.d !== 1n) throw new EngineError("Der Wurzelgrad n muss eine ganze Zahl sein");
          out.push(rootsSection(raw, evalComplex(rhs.args[0], cenv), Number(n.re.n)));
          continue;
        }
        const z = evalComplex(rhs, cenv);
        if (name) env.set(name, { k: "c", z });
        out.push(complexSection(raw, z, name));
      } else if (rhs.t === "fn" && LINE_FUNCS.has(rhs.name) && !isDef) {
        const sec = lineFuncSection(raw, rhs, env);
        if (sec) out.push(sec);
      } else {
        const v = evalLinear(rhs, env);
        if (name) {
          env.set(name, v);
          if (v.k === "s" && freeSymbols(v.e).size > 0) continue; // y = 2x + 1 u. Ä.: nur merken
          out.push({ ...valueSection(raw, rhs, v, name), title: v.k === "v" ? `Vektor ${name}` : v.k === "m" ? `Matrix ${name}` : `Definition ${name}` });
        } else out.push(valueSection(raw, rhs, v));
      }
    } catch (err) {
      out.push({ title: "Rechnung", items: [], notes: [], error: `${raw}: ${messageOf(err)}` });
    }
  }
  return used ? out : null;
}

export { num, scalar, cxLatex };
