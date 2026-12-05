// Folgen: explizit (a_n = …) und rekursiv (a_{n+1} = …, Anfangswerte a_1 = …), Glieder exakt,
// Typ, Grenzwert, Monotonie, Reihe. Reine Logik, keine UI.
import {
  type Expr, EngineError, ZERO, ONE, NEG1, num, sym, add, mul, pow, parse, simplify, expand, subst, freeSymbols, key,
  derivative, compile, evalNumber, toLatex, numberToLatex, recognize, limitNumeric, toPolynomial, solvePolynomial,
} from "../engine/index.ts";
import { type Rat, rat, rExpr } from "../engine/poly.ts";
import { type Section, type Item, emptyPlot, messageOf } from "./types.ts";

const S = (e: Expr): Expr => simplify(expand(e));
const isNum = (e: Expr): e is Extract<Expr, { t: "num" }> => e.t === "num";
const relName = (X: string, j: number): string => `${X}__m${j < 0 ? -j : "p" + j}`;

/** `a_{n+2}` → `a_{nplus2}` (der Parser erlaubt im Index nur Buchstaben und Ziffern). */
export function prepareSequenceLine(l: string): string {
  return l.replace(/([A-Za-z])_\{\s*n\s*([+-])\s*(\d+)\s*\}/g, (_m, X: string, sg: string, d: string) => `${X}_{n${sg === "+" ? "plus" : "minus"}${d}}`);
}

const NAME = /^([A-Za-z])_(n|nplus(\d+)|nminus(\d+))$/;
function offsetOf(name: string): { X: string; off: number } | null {
  const m = NAME.exec(name);
  if (!m) return null;
  return { X: m[1], off: m[2] === "n" ? 0 : m[3] !== undefined ? Number(m[3]) : -Number(m[4]) };
}

/** Enthält die Eingabe eine Folgenzeile (a_n = …, a_{n+1} = …)? */
export function hasSequenceLine(src: string): boolean {
  return src.split("\n").some((l) => /^\s*[A-Za-z]_(\{\s*n\s*([+-]\s*\d+)?\s*\}|n)\s*=/.test(l));
}

interface Spec {
  X: string;
  kind: "explicit" | "recursive";
  /** explizit: Term in n; rekursiv: rechte Seite mit relativen Namen */
  body: Expr;
  /** rekursiv: Offset der linken Seite (a_{n+k}) und Ordnung */
  k: number;
  order: number;
  init: Map<number, Expr>;
  start: number;
  lhsLatex: string;
  /** rechte Seite so, wie sie eingegeben wurde (für die Anzeige) */
  rhsOrig: Expr;
}

function parseSpec(src: string): Spec {
  const lines = src.split("\n").map((l) => l.trim()).filter(Boolean);
  let X: string | null = null;
  let general: { off: number; rhs: Expr } | null = null;
  const init = new Map<number, Expr>();
  for (const raw of lines) {
    let e: Expr;
    try {
      e = parse(prepareSequenceLine(raw));
    } catch (err) {
      throw new EngineError(`${raw}: ${messageOf(err)}`);
    }
    if (e.t !== "rel" || e.ops.length !== 1 || e.ops[0] !== "=" || e.args[0].t !== "sym") continue;
    const lhs = e.args[0].name;
    const g = offsetOf(lhs);
    if (g) {
      X ??= g.X;
      if (g.X !== X) continue;
      if (general) throw new EngineError("Es darf nur eine Zeile für das allgemeine Glied geben");
      general = { off: g.off, rhs: e.args[1] };
      continue;
    }
    const m = /^([A-Za-z])_(\d+)$/.exec(lhs);
    if (m) {
      X ??= m[1];
      if (m[1] !== X) continue;
      const v = S(e.args[1]);
      if (!isNum(v)) throw new EngineError(`Der Anfangswert ${lhs} muss eine Zahl sein`);
      init.set(Number(m[2]), v);
    }
  }
  if (!X || !general) throw new EngineError("Keine Folge gefunden – Beispiel: a_n=2n+1 oder a_{n+1}=2a_n+1 und a_1=3");

  const refs = [...freeSymbols(general.rhs)].map((s) => ({ s, o: offsetOf(s) })).filter((r) => r.o && r.o.X === X);
  const free = [...freeSymbols(general.rhs)].filter((s) => s !== "n" && !offsetOf(s));
  if (free.length) throw new EngineError(`Unbekannte Größen im Bildungsgesetz: ${free.join(", ")}`);
  const lhsLatex = general.off === 0 ? `${X}_n` : `${X}_{n${general.off > 0 ? "+" : "-"}${Math.abs(general.off)}}`;

  if (refs.length === 0) {
    if (general.off !== 0) throw new EngineError("Eine explizite Folge wird als a_n = … geschrieben");
    return { X, kind: "explicit", body: general.rhs, k: 0, order: 0, init, start: 1, lhsLatex, rhsOrig: general.rhs };
  }
  const map: Record<string, Expr> = {};
  let order = 0;
  for (const r of refs) {
    const rel = (r.o as { off: number }).off - general.off;
    if (rel >= 0) throw new EngineError("Das Bildungsgesetz darf nur auf frühere Glieder verweisen");
    order = Math.max(order, -rel);
    map[r.s] = sym(relName(X, rel));
  }
  if (order > 4) throw new EngineError("Rekursionen bis zur Ordnung 4 werden unterstützt");
  const body = subst(general.rhs, map);
  const idx = [...init.keys()].sort((a, b) => a - b);
  if (idx.length === 0) throw new EngineError(`Anfangswert fehlt – z. B. ${X}_1=1`);
  const start = idx[0];
  for (let j = 0; j < order; j++) {
    if (!init.has(start + j)) throw new EngineError(`Für die Ordnung ${order} werden ${order} aufeinanderfolgende Anfangswerte gebraucht (${X}_${start + j} fehlt)`);
  }
  return { X, kind: "recursive", body, k: general.off, order, init, start, lhsLatex, rhsOrig: general.rhs };
}

/** Glieder a_from … a_to exakt. */
function exactTerms(sp: Spec, to: number): Map<number, Expr> {
  const t = new Map<number, Expr>();
  if (sp.kind === "explicit") {
    for (let m = sp.start; m <= to; m++) t.set(m, S(subst(sp.body, { n: num(m) })));
    return t;
  }
  for (const [i, v] of sp.init) if (i <= to) t.set(i, v);
  for (let m = sp.start + sp.order; m <= to; m++) {
    if (t.has(m)) continue;
    const map: Record<string, Expr> = { n: num(m - sp.k) };
    for (let j = 1; j <= sp.order; j++) {
      const prev = t.get(m - j);
      if (!prev) throw new EngineError(`Glied ${sp.X}_${m - j} nicht bestimmbar`);
      map[relName(sp.X, -j)] = prev;
    }
    const v = S(subst(sp.body, map));
    if (isNum(v) && (v.n > 10n ** 120n || -v.n > 10n ** 120n)) break;
    t.set(m, v);
  }
  return t;
}

/** Gleitkomma-Glieder a_start … a_(start+count−1). */
function numericTerms(sp: Spec, count: number): number[] {
  const out: number[] = [];
  if (sp.kind === "explicit") {
    const f = compile(sp.body, ["n"]);
    for (let i = 0; i < count; i++) out.push(f(sp.start + i));
    return out;
  }
  const vars = ["n", ...Array.from({ length: sp.order }, (_, j) => relName(sp.X, -(j + 1)))];
  const f = compile(sp.body, vars);
  const vals = new Map<number, number>();
  for (const [i, v] of sp.init) vals.set(i, evalNumber(v));
  for (let m = sp.start; m < sp.start + count; m++) {
    if (!vals.has(m)) {
      const args = [m - sp.k, ...Array.from({ length: sp.order }, (_, j) => vals.get(m - (j + 1)) as number)];
      vals.set(m, f(...args));
    }
    out.push(vals.get(m) as number);
  }
  return out;
}

/** a_{nminus1} → a_{n-1} in gedrucktem LaTeX. */
const prettyIdx = (s: string): string => s.replace(/_\{nminus(\d+)\}/g, "_{n-$1}").replace(/_\{nplus(\d+)\}/g, "_{n+$1}");

const termLatex = (X: string, m: number, v: Expr): string => `${X}_{${m}} = ${toLatex(v)}`;

/** Geschlossene Form a_n = … für explizite und einfache rekursive Folgen (sonst null). */
interface Closed {
  expr: Expr;
  /** Grenzwert, wenn er sich aus der Herleitung ergibt */
  limit?: Item;
}
const INF = "\\infty";
const limItem = (X: string, rhs: string, note?: string): Item => ({ latex: `\\lim_{n\\to\\infty} ${X}_n = ${rhs}`, exact: true, note });

/** Grenzwert von c·qⁿ (q rational, c = erstes Glied/ q^start). */
function geometricLimit(X: string, q: Extract<Expr, { t: "num" }>, first: Expr): Item {
  const qv = Number(q.n) / Number(q.d);
  if (Math.abs(qv) < 1) return limItem(X, "0");
  if (qv === 1) return limItem(X, toLatex(first));
  const f = evalNumber(first);
  if (qv > 1) return limItem(X, f >= 0 ? INF : `-${INF}`);
  return { latex: `\\lim_{n\\to\\infty} ${X}_n \\text{ existiert nicht}`, exact: true, note: qv === -1 ? "alternierend: die Glieder springen zwischen zwei Werten" : "alternierend und unbeschränkt" };
}

const rv = (e: Expr): number => (e.t === "num" ? Number(e.n) / Number(e.d) : NaN);

/** Grenzwert einer Summe c_i·λ_iⁿ (rationale λ_i): bestimmt durch die betragsgrößte Wurzel. */
function dominantLimit(X: string, parts: { coef: Expr; lam: Expr }[]): Item | undefined {
  const act = parts.filter((p) => rv(p.coef) !== 0 && Number.isFinite(rv(p.coef)));
  if (act.length === 0) return limItem(X, "0");
  const maxAbs = Math.max(...act.map((p) => Math.abs(rv(p.lam))));
  if (maxAbs < 1) return limItem(X, "0");
  if (maxAbs === 1) return undefined;
  const dom = act.filter((p) => Math.abs(rv(p.lam)) === maxAbs);
  if (dom.length === 1 && rv(dom[0].lam) > 0) return limItem(X, rv(dom[0].coef) > 0 ? INF : `-${INF}`, "bestimmt durch die betragsgrößte Wurzel der charakteristischen Gleichung");
  return { latex: `\\lim_{n\\to\\infty} ${X}_n \\text{ existiert nicht}`, exact: true, note: "alternierend und unbeschränkt" };
}

function closedForm(sp: Spec, terms: Map<number, Expr>): Closed | null {
  const n = sym("n");
  let c: Expr | null = null;
  let limit: Item | undefined;
  if (sp.kind === "explicit") return { expr: sp.body };
  if (sp.order === 1) {
    const ref = relName(sp.X, -1);
    const poly = toPolynomial(sp.body, ref);
    if (poly && poly.length <= 2) {
      const d: Rat = poly[0] ?? rat(0n);
      const r: Rat = poly[1] ?? rat(0n);
      const a0 = terms.get(sp.start);
      if (a0 && isNum(a0)) {
        if (r.n === 1n && r.d === 1n) {
          // arithmetisch: a_n = a_s + (n − s)·d
          c = S(add(a0, mul(rExpr(d), add(n, num(-sp.start)))));
        } else if (!(r.n === 0n)) {
          const L = S(mul(rExpr(d), pow(S(add(ONE, mul(NEG1, rExpr(r)))), NEG1)));
          const C = S(add(a0, mul(NEG1, L)));
          c = S(add(L, mul(C, pow(rExpr(r), add(n, num(-sp.start))))));
          const rv = Number(r.n) / Number(r.d);
          const cv = evalNumber(C);
          if (cv === 0) limit = limItem(sp.X, toLatex(L), "konstante Folge");
          else if (Math.abs(rv) < 1) limit = limItem(sp.X, toLatex(L), "Fixpunkt der Rekursion");
          else if (rv > 1) limit = limItem(sp.X, cv > 0 ? INF : `-${INF}`);
          else limit = { latex: `\\lim_{n\\to\\infty} ${sp.X}_n \\text{ existiert nicht}`, exact: true, note: "alternierend, kein Grenzwert" };
        }
      }
    }
  } else if (sp.order === 2) {
    const r1 = relName(sp.X, -1);
    const r2 = relName(sp.X, -2);
    const p = derivative(sp.body, r1);
    const q = derivative(sp.body, r2);
    const rest = S(add(sp.body, mul(NEG1, mul(p, sym(r1))), mul(NEG1, mul(q, sym(r2)))));
    if (isNum(p) && isNum(q) && isNum(rest) && rest.n === 0n && !(q.n === 0n)) {
      const a0 = terms.get(sp.start);
      const a1 = terms.get(sp.start + 1);
      // λ² − pλ − q = 0 (rationale Wurzeln)
      const sol = solvePolynomial([rat(-q.n, q.d), rat(-p.n, p.d), rat(1n)]);
      const rr = sol.roots.filter((x) => x.expr && isNum(x.expr));
      if (a0 && a1 && isNum(a0) && isNum(a1)) {
        if (rr.length === 2 && rr[0].mult === 1 && rr[1].mult === 1) {
          const [l1, l2] = [rr[0].expr as Extract<Expr, { t: "num" }>, rr[1].expr as Extract<Expr, { t: "num" }>];
          const s = sp.start;
          const diff = S(add(l1, mul(NEG1, l2)));
          const A = S(mul(add(a1, mul(NEG1, mul(l2, a0))), pow(S(mul(pow(l1, num(s)), diff)), NEG1)));
          const B = S(mul(add(mul(l1, a0), mul(NEG1, a1)), pow(S(mul(pow(l2, num(s)), diff)), NEG1)));
          c = S(add(mul(A, pow(l1, n)), mul(B, pow(l2, n))));
          limit = dominantLimit(sp.X, [{ coef: A, lam: l1 }, { coef: B, lam: l2 }]);
        } else if (rr.length === 1 && rr[0].mult === 2) {
          const l = rr[0].expr as Extract<Expr, { t: "num" }>;
          if (l.n !== 0n) {
            const s = sp.start;
            // a_n = (A + B n) λ^n
            const B = S(mul(add(mul(a1, pow(l, num(-1))), mul(NEG1, a0)), pow(l, num(-s))));
            const A = S(add(mul(a0, pow(l, num(-s))), mul(NEG1, mul(B, num(s)))));
            c = S(mul(add(A, mul(B, n)), pow(l, n)));
            limit = dominantLimit(sp.X, [{ coef: isNum(B) && B.n !== 0n ? B : A, lam: l }]);
          }
        }
      }
    }
  }
  if (!c) return null;
  // Gegenprobe an den berechneten Gliedern
  for (const [m, v] of terms) {
    if (key(S(subst(c, { n: num(m) }))) !== key(v)) return null;
  }
  return { expr: c, limit };
}

/** Exakter Grenzwert über die Engine (null, wenn sich kein exakter Wert ergibt). */
function exactLimitOf(X: string, expr: Expr): Item | null {
  try {
    const r = simplify({ t: "lim", v: "n", to: sym("infty"), dir: "", body: expr });
    if (r.t !== "lim") return limItem(X, toLatex(r));
  } catch {
    /* kein exakter Grenzwert */
  }
  return null;
}

function numericLimit(vals: number[]): { kind: "conv" | "inf" | "none"; value: number } {
  const lastFinite = [...vals].reverse().find((v) => Number.isFinite(v));
  const overflow = vals.some((v) => !Number.isFinite(v));
  if (lastFinite === undefined) return { kind: "none", value: NaN };
  // Überlauf (∞ − ∞ = NaN, …): das Vorzeichen kommt vom letzten endlichen Glied
  if (overflow || Math.abs(lastFinite) > 1e12) {
    return Math.abs(lastFinite) > 1e12 ? { kind: "inf", value: lastFinite > 0 ? Infinity : -Infinity } : { kind: "none", value: NaN };
  }
  const last = vals[vals.length - 1];
  const tail = vals.slice(-50);
  const spread = Math.max(...tail) - Math.min(...tail);
  if (spread <= 1e-9 * (1 + Math.abs(last))) return { kind: "conv", value: last };
  const mid = vals[Math.floor(vals.length / 2)];
  const mono = vals.slice(-200).every((v, i, a) => i === 0 || (last > 0 ? v >= a[i - 1] : v <= a[i - 1]));
  if (mono && Math.abs(last) >= 1e5 && Math.abs(last) >= 1.5 * Math.abs(mid)) return { kind: "inf", value: last > 0 ? Infinity : -Infinity };
  return { kind: "none", value: NaN };
}

function monotony(vals: number[]): string {
  let up = true;
  let down = true;
  let strictUp = true;
  let strictDown = true;
  for (let i = 1; i < vals.length; i++) {
    const d = vals[i] - vals[i - 1];
    if (d < -1e-12) up = false;
    if (d > 1e-12) down = false;
    if (d <= 1e-12) strictUp = false;
    if (d >= -1e-12) strictDown = false;
  }
  if (up && down) return "konstant";
  if (strictUp) return "streng monoton wachsend";
  if (strictDown) return "streng monoton fallend";
  if (up) return "monoton wachsend";
  if (down) return "monoton fallend";
  return "nicht monoton (alternierend oder schwankend)";
}

function typeOf(sp: Spec, terms: Map<number, Expr>, closed: Expr | null): { latex: string; d?: Expr; q?: Expr; text: string } | null {
  const n = sym("n");
  if (closed) {
    const poly = toPolynomial(closed, "n");
    if (poly && poly.length <= 2) {
      const d = rExpr(poly[1] ?? rat(0n));
      return { text: d.t === "num" && d.n === 0n ? "konstante Folge" : "arithmetische Folge", latex: `d = ${toLatex(d)}`, d };
    }
    try {
      const ratio = S(mul(subst(closed, { n: add(n, ONE) }), pow(closed, NEG1)));
      if (freeSymbols(ratio).size === 0 && ratio.t === "num") return { text: "geometrische Folge", latex: `q = ${toLatex(ratio)}`, q: ratio };
    } catch {
      /* kein Quotient */
    }
  }
  // sonst Hinweis aus den ersten Gliedern
  const v = [...terms.values()];
  if (v.length >= 4) {
    const diffs = v.slice(1).map((x, i) => S(add(x, mul(NEG1, v[i]))));
    if (diffs.every((x) => key(x) === key(diffs[0]))) return null;
  }
  return null;
}

export function analyzeSequence(src: string): Section {
  const sec: Section = { title: "Folge", items: [], notes: [] };
  let sp: Spec;
  try {
    sp = parseSpec(src);
  } catch (e) {
    sec.error = messageOf(e);
    return sec;
  }
  const X = sp.X;
  sec.title = `Folge ${X}_n`;
  try {
    const N = 10;
    const last = sp.start + N - 1;
    const terms = exactTerms(sp, last);
    const closed = closedForm(sp, terms);

    // Bildungsgesetz
    if (sp.kind === "explicit") sec.items.push({ latex: `${sp.lhsLatex} = ${toLatex(sp.body)}`, exact: true });
    else {
      const initTxt = [...sp.init.entries()].sort((a, b) => a[0] - b[0]).map(([i, v]) => `${X}_{${i}} = ${toLatex(v)}`).join(",\\; ");
      sec.items.push({ latex: `${sp.lhsLatex} = ${prettyIdx(toLatex(sp.rhsOrig))},\\; ${initTxt}`, exact: true });
    }

    // erste Glieder
    const shown = [...terms.entries()].filter(([m]) => m <= last);
    sec.items.push({ latex: shown.map(([m, v]) => termLatex(X, m, v)).join(",\\; ") + ",\\; \\dots", exact: true, note: "erste Glieder" });

    if (closed && sp.kind === "recursive") sec.items.push({ latex: `${X}_n = ${toLatex(closed.expr)}`, exact: true, note: "geschlossene Form (an den ersten Gliedern nachgerechnet)" });
    else if (sp.kind === "recursive" && sp.order === 2) {
      const r1 = relName(X, -1);
      const r2 = relName(X, -2);
      const p = derivative(sp.body, r1);
      const q = derivative(sp.body, r2);
      if (isNum(p) && isNum(q)) sec.notes.push(`Charakteristische Gleichung: \u03bb\u00b2 = ${toLatex(p)}\u03bb + ${toLatex(q)} – die geschlossene Form wird nur für rationale Nullstellen berechnet.`);
    }

    // Typ
    const ty = typeOf(sp, terms, closed ? closed.expr : null);
    if (ty) sec.items.push({ latex: ty.latex, exact: true, note: ty.text });

    // Grenzwert
    const nums = numericTerms(sp, 400);
    let limValue: number | undefined;
    let item: Item | null = null;
    if (closed) {
      const first = terms.get(sp.start) as Expr;
      if (closed.limit) item = closed.limit;
      else if (ty?.q && isNum(ty.q)) item = geometricLimit(X, ty.q, first);
      else item = exactLimitOf(X, closed.expr);
      if (item && item.latex.endsWith(INF) === false && !item.latex.includes("existiert nicht")) {
        const mm = /= (.*)$/.exec(item.latex);
        if (mm) {
          try {
            limValue = evalNumber(parse(mm[1].replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, "($1)/($2)")));
          } catch {
            limValue = undefined;
          }
        }
      }
    }
    if (!item) {
      const lim = numericLimit(numericTerms(sp, 3000));
      if (lim.kind === "conv") {
        item = { latex: `\\lim_{n\\to\\infty} ${X}_n \\approx ${numberToLatex(lim.value, 8)}`, exact: false, note: "aus den ersten 3000 Gliedern" };
        limValue = lim.value;
      } else if (lim.kind === "inf") {
        item = { latex: `\\lim_{n\\to\\infty} ${X}_n = ${lim.value > 0 ? INF : `-${INF}`}`, exact: false, note: "numerischer Befund: die Glieder wachsen über alle Grenzen" };
      } else item = { latex: `\\lim_{n\\to\\infty} ${X}_n \\text{ nicht erkennbar}`, exact: false, note: "kein Grenzwert in den ersten 3000 Gliedern erkennbar" };
    }
    sec.items.push(item);

    // Monotonie
    sec.items.push({ latex: `\\text{${monotony(nums.slice(0, 200))}}`, exact: false, note: "Beobachtung an den ersten 200 Gliedern, kein Beweis" });

    // Summe der ersten Glieder und Reihe
    let sum: Expr = ZERO;
    for (const v of terms.values()) sum = S(add(sum, v));
    sec.items.push({ latex: `\\sum_{k=${sp.start}}^{${last}} ${X}_k = ${toLatex(sum)}`, exact: true, note: `Summe der ersten ${terms.size} Glieder` });
    if (closed) {
      const poly = toPolynomial(closed.expr, "n");
      if (poly && poly.length <= 2) {
        const first = terms.get(sp.start) as Expr;
        const d = rExpr(poly[1] ?? rat(0n));
        // S_m = m/2 · (2 a_s + (m−1) d)
        const m = sym("n");
        const Sn = S(mul(num(1, 2), m, add(mul(num(2), first), mul(add(m, NEG1), d))));
        sec.items.push({ latex: `s_n = \\sum_{k=${sp.start}}^{${sp.start === 1 ? "n" : sp.start > 1 ? `n+${sp.start - 1}` : `n-${1 - sp.start}`}} ${X}_k = ${toLatex(Sn)}`, exact: true, note: "Summenformel der arithmetischen Folge (n Glieder)" });
      } else {
        const ratio = ty?.q;
        if (ratio && isNum(ratio)) {
          const first = terms.get(sp.start) as Expr;
          const absQ = Math.abs(Number(ratio.n) / Number(ratio.d));
          if (absQ < 1) {
            const total = S(mul(first, pow(S(add(ONE, mul(NEG1, ratio))), NEG1)));
            sec.items.push({ latex: `\\sum_{k=${sp.start}}^{\\infty} ${X}_k = ${toLatex(total)}`, exact: true, note: "geometrische Reihe (|q| < 1)" });
          } else sec.items.push({ latex: `\\sum_{k=${sp.start}}^{\\infty} ${X}_k \\text{ divergiert}`, exact: true, note: "geometrische Reihe mit |q| ≥ 1" });
        }
      }
    }

    // Zeichnung
    const plotVals = nums.slice(0, 30);
    const plot = emptyPlot(false);
    plot.discrete = true;
    plotVals.forEach((v, i) => {
      if (Number.isFinite(v) && Math.abs(v) < 1e9) plot.points.push({ x: sp.start + i, y: v });
    });
    if (limValue !== undefined && Number.isFinite(limValue)) plot.hlines.push(limValue);
    if (plot.points.length) sec.plot = plot;
    if (terms.size < N) sec.notes.push("Die Glieder werden sehr groß – die Liste wurde gekürzt.");
  } catch (e) {
    sec.error = messageOf(e);
  }
  return sec;
}

export type { Item };
