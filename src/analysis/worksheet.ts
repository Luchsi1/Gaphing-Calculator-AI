// Rechenblatt: mehrzeilige LaTeX-Eingabe → Blöcke (durch Leerzeilen getrennt) → Ergebnisabschnitte. Reine Logik, keine UI.
//   f(x)=x^2-3x      Funktionsdefinition (auch f(x):=…), gilt in allen folgenden Zeilen
//   a:=\sqrt{2}      Konstante (exakt), gilt in allen folgenden Zeilen
//   x^2-4>0, 1<x<5   Ungleichungen (Intervallschreibweise)
//   Gleichung / System (mehrere Gleichungen in einem Block) / Ausdruck / Matrix / Vektor / komplexe Zahl / Folge
import {
  type Expr, type DefInfo, ParseError, parse, simplify, derivative, toLatex, numberToLatex, evalNumber, freeSymbols, inlineDefs, subst,
  add, mul, NEG1, compile, scanRoots, findPoles,
} from "../engine/index.ts";
import { rationalForm, solvePolynomial, polyIsZero, polyDeg } from "../engine/poly.ts";
import { scanGrid } from "../engine/roots.ts";
import type { Item, Section } from "../algebra/types.ts";
import { computeExtras, hasSequenceLine, SEQ_LINE } from "../algebra/extras.ts";
import { sectionsForExprs } from "./sections.ts";

export interface LineError {
  /** Zeilennummer im gesamten Text (ab 1) */
  line: number;
  text: string;
  message: string;
  /** Position des Fehlers in `text` (ab 0), falls bekannt */
  pos?: number;
}
export interface BlockResult {
  key: string;
  startLine: number;
  lines: string[];
  sections: Section[];
  errors: LineError[];
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const nameOf = (v: string): string => (v.length > 1 && !v.includes("_") ? `\\${v}` : v);
const DEF_OP = /^(.*?)(:=|\\coloneqq|\\coloneq|\\eqqcolon)(.*)$/;

/** Teilt den Text an Leerzeilen in Blöcke (Zeilen mit Nummer). */
export function splitBlocks(src: string): { startLine: number; lines: string[] }[] {
  const blocks: { startLine: number; lines: string[] }[] = [];
  let cur: { startLine: number; lines: string[] } | null = null;
  src.split("\n").forEach((raw, i) => {
    const t = raw.trim();
    if (!t) {
      cur = null;
      return;
    }
    if (!cur) {
      cur = { startLine: i + 1, lines: [] };
      blocks.push(cur);
    }
    cur.lines.push(t);
  });
  return blocks;
}

// ---------- Ungleichungen ----------
interface Bound {
  value: number;
  expr: Expr | null;
}
interface Interval {
  lo: Bound;
  hi: Bound;
  loIncl: boolean;
  hiIncl: boolean;
}
const NEG_INF: Bound = { value: -Infinity, expr: null };
const POS_INF: Bound = { value: Infinity, expr: null };

interface Point {
  value: number;
  expr: Expr | null;
  kind: "root" | "pole" | "domain";
}

function intersect(a: Interval[], b: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const x of a)
    for (const y of b) {
      const lo = x.lo.value > y.lo.value || (x.lo.value === y.lo.value && !x.loIncl) ? x : y;
      const hi = x.hi.value < y.hi.value || (x.hi.value === y.hi.value && !x.hiIncl) ? x : y;
      const loV = lo.lo.value;
      const hiV = hi.hi.value;
      const loIncl = x.lo.value === y.lo.value ? x.loIncl && y.loIncl : lo.loIncl;
      const hiIncl = x.hi.value === y.hi.value ? x.hiIncl && y.hiIncl : hi.hiIncl;
      if (loV < hiV || (loV === hiV && loIncl && hiIncl)) out.push({ lo: lo.lo, hi: hi.hi, loIncl, hiIncl });
    }
  return out;
}

function boundLatex(b: Bound): string {
  if (b.value === -Infinity) return "-\\infty";
  if (b.value === Infinity) return "\\infty";
  return b.expr ? toLatex(b.expr) : numberToLatex(b.value, 6);
}
function setLatex(set: Interval[]): string {
  if (set.length === 0) return "\\emptyset";
  if (set.length === 1 && set[0].lo.value === -Infinity && set[0].hi.value === Infinity) return "\\mathbb{R}";
  return set
    .map((i) =>
      i.lo.value === i.hi.value
        ? `\\left\\{${boundLatex(i.lo)}\\right\\}`
        : `${i.lo.value === -Infinity || !i.loIncl ? "(" : "["}${boundLatex(i.lo)},\\, ${boundLatex(i.hi)}${i.hi.value === Infinity || !i.hiIncl ? ")" : "]"}`
    )
    .join(" \\cup ");
}

/** Lösungsmenge von F(v) ⟨op⟩ 0 für eine Variable. */
function solveIneq(F: Expr, op: string, v: string, range: [number, number]): { set: Interval[]; exact: boolean; note?: string } {
  const f = compile(F, [v]);
  const points: Point[] = [];
  let exact = true;
  let universe: [number, number] = [-Infinity, Infinity];
  let note: string | undefined;
  const rf = rationalForm(F, v, false);
  if (rf) {
    if (polyIsZero(rf.P)) {
      const all = op === ">=" || op === "<=";
      return { set: all ? [{ lo: NEG_INF, hi: POS_INF, loIncl: false, hiIncl: false }] : [], exact: true };
    }
    const rp = polyDeg(rf.P) >= 1 ? solvePolynomial(rf.P).roots : [];
    const rq = polyDeg(rf.Q) >= 1 ? solvePolynomial(rf.Q).roots : [];
    for (const r of rq) points.push({ value: r.value, expr: r.expr, kind: "pole" });
    for (const r of rp) if (!rq.some((q) => Math.abs(q.value - r.value) <= 1e-9 * (1 + Math.abs(r.value)))) points.push({ value: r.value, expr: r.expr, kind: "root" });
    if (points.some((p) => p.expr === null)) {
      exact = false;
      note = "Nullstellen höheren Grades ohne Wurzelausdruck: numerische Näherung";
    }
  } else {
    exact = false;
    universe = range;
    const [lo, hi] = range;
    for (const r of scanRoots((x) => f(x), lo, hi)) points.push({ value: r, expr: null, kind: "root" });
    for (const r of findPoles((x) => f(x), lo, hi)) points.push({ value: r, expr: null, kind: "pole" });
    // Definitionsränder (z. B. √x): Wechsel zwischen definiert und undefiniert
    const xs = scanGrid(lo, hi, 2000);
    const fin = xs.map((x) => {
      try {
        return Number.isFinite(f(x));
      } catch {
        return false;
      }
    });
    for (let i = 0; i + 1 < xs.length; i++) {
      if (fin[i] === fin[i + 1]) continue;
      let a = xs[i];
      let b = xs[i + 1];
      const fa = fin[i];
      for (let k = 0; k < 80 && b - a > 1e-14 * Math.max(1, Math.abs(a)); k++) {
        const m = (a + b) / 2;
        let ok = false;
        try {
          ok = Number.isFinite(f(m));
        } catch {
          ok = false;
        }
        if (ok === fa) a = m;
        else b = m;
      }
      const edge = fa ? a : b;
      points.push({ value: Math.abs(edge) < 1e-10 ? 0 : edge, expr: null, kind: "domain" });
    }
    note = `Numerisch im Suchbereich [${Number(lo.toPrecision(6))}, ${Number(hi.toPrecision(6))}] – außerhalb können weitere Lösungen liegen`;
  }
  // Randpunkte dicht bei 0 (z. B. der Definitionsrand von ln x) sind der Wert 0
  for (const p of points) if (p.kind !== "root" && Math.abs(p.value) < 1e-10) p.value = 0;
  points.sort((p, q) => p.value - q.value);
  const uniq: Point[] = [];
  for (const p of points) {
    const last = uniq[uniq.length - 1];
    if (last && Math.abs(last.value - p.value) <= 1e-9 * (1 + Math.abs(p.value))) {
      if (p.kind === "pole" || (p.kind === "domain" && last.kind === "root")) uniq[uniq.length - 1] = p;
    } else uniq.push(p);
  }
  const sat = (y: number): boolean => (op === ">" ? y > 0 : op === ">=" ? y >= 0 : op === "<" ? y < 0 : op === "<=" ? y <= 0 : y !== 0);
  const bounds: Bound[] = [{ value: universe[0], expr: null }, ...uniq.map((p) => ({ value: p.value, expr: p.expr })), { value: universe[1], expr: null }];
  const set: Interval[] = [];
  const evalAt = (x: number): number => {
    try {
      return f(x);
    } catch {
      return NaN;
    }
  };
  const rep = (a: number, b: number): number =>
    Number.isFinite(a) && Number.isFinite(b) ? (a + b) / 2 : Number.isFinite(b) ? b - Math.max(1, Math.abs(b) * 0.5) : Number.isFinite(a) ? a + Math.max(1, Math.abs(a) * 0.5) : 0;
  const push = (iv: Interval): void => {
    const last = set[set.length - 1];
    // benachbarte Intervalle verschmelzen, wenn der gemeinsame Randpunkt dazugehört
    if (last && last.hi.value === iv.lo.value && last.hiIncl && iv.loIncl) {
      last.hi = iv.hi;
      last.hiIncl = iv.hiIncl;
    } else set.push(iv);
  };
  const pointSat = uniq.map((p) => p.kind === "root" && sat(0));
  for (let i = 0; i < bounds.length - 1; i++) {
    const a = bounds[i].value;
    const b = bounds[i + 1].value;
    const y = evalAt(rep(a, b));
    const inside = Number.isFinite(y) && sat(y);
    const loPoint = i > 0 ? pointSat[i - 1] : false;
    const hiPoint = i < uniq.length ? pointSat[i] : false;
    const loIncl = i === 0 ? universe[0] !== -Infinity : loPoint;
    const hiIncl = i === bounds.length - 2 ? universe[1] !== Infinity : hiPoint;
    if (inside) push({ lo: bounds[i], hi: bounds[i + 1], loIncl, hiIncl });
    else if (i > 0 && loPoint && !(set.length && set[set.length - 1].hi.value === bounds[i].value)) {
      // einzelner Punkt F = 0, der nicht an einem Intervall hängt (z. B. (x−1)² ≤ 0)
      const nextInside = (() => {
        const y2 = evalAt(rep(bounds[i].value, bounds[i + 1].value));
        return Number.isFinite(y2) && sat(y2);
      })();
      if (!nextInside) set.push({ lo: bounds[i], hi: bounds[i], loIncl: true, hiIncl: true });
    }
  }
  // letzter Randpunkt als Einzelpunkt, falls er allein erfüllt ist
  const lastIdx = uniq.length - 1;
  if (lastIdx >= 0 && pointSat[lastIdx]) {
    const b = bounds[lastIdx + 1];
    if (!set.some((iv) => (iv.lo.value <= b.value && iv.hi.value >= b.value))) set.push({ lo: b, hi: b, loIncl: true, hiIncl: true });
  }
  set.sort((p, q) => p.lo.value - q.lo.value);
  return { set, exact, note };
}

function inequalitySections(e: Extract<Expr, { t: "rel" }>, range: [number, number]): Section[] {
  const sec: Section = { title: "Lösung der Ungleichung", items: [], notes: [] };
  const free = freeSymbols(e);
  if (free.size !== 1) {
    sec.notes.push(free.size === 0 ? "Die Ungleichung enthält keine Unbekannte." : `Mehrere Unbekannte (${[...free].join(", ")}): Ungleichungen werden für eine Variable gelöst.`);
    return [sec];
  }
  const v = [...free][0];
  try {
    let set: Interval[] | null = null;
    let exact = true;
    const notes: string[] = [];
    for (let k = 0; k < e.ops.length; k++) {
      const op = e.ops[k];
      const F = add(e.args[k], mul(NEG1, e.args[k + 1]));
      const r = solveIneq(F, op, v, range);
      exact = exact && r.exact;
      if (r.note && !notes.includes(r.note)) notes.push(r.note);
      set = set === null ? r.set : intersect(set, r.set);
    }
    const shown = (set ?? []).slice(0, 24);
    sec.items.push({
      latex: shown.length === 0 ? `\\text{keine Lösung}\\quad (${nameOf(v)} \\in \\emptyset)` : `${nameOf(v)} \\in ${setLatex(shown)}`,
      exact,
    });
    if (set && set.length > shown.length) sec.notes.push(`${set.length} Teilintervalle – die ersten ${shown.length} sind angezeigt`);
    sec.notes.push(...notes);
  } catch (err) {
    sec.error = messageOf(err);
  }
  return [sec];
}

// ---------- Ausdrücke ----------
const isNumLit = (e: Expr): boolean => e.t === "num";

function expressionSections(e: Expr, range: [number, number]): Section[] {
  const out: Section[] = [];
  const notes: string[] = [];
  const free = freeSymbols(e);
  let simp: Expr | null = null;
  try {
    simp = simplify(e);
  } catch (err) {
    notes.push(messageOf(err));
  }
  const main: Section = { title: "Ergebnis", items: [], notes };
  out.push(main);
  if (simp) {
    const same = toLatex(simp) === toLatex(e);
    main.items.push({ latex: same ? toLatex(simp) : `= ${toLatex(simp)}`, exact: true, note: same ? "bereits vereinfacht" : undefined });
  }
  if (free.size === 0) {
    try {
      const v = evalNumber(e);
      if (!(simp && isNumLit(simp))) main.items.push({ latex: `\\approx ${numberToLatex(v, 12)}`, exact: false, note: "Näherungswert" });
      else if (simp && simp.t === "num" && simp.d !== 1n && Number.isFinite(v)) main.items.push({ latex: `= ${numberToLatex(v, 12)}`, exact: false, note: "Dezimalwert" });
    } catch (err) {
      notes.push(messageOf(err));
    }
  } else if (free.size === 1) {
    const v = [...free][0];
    try {
      main.items.push({ latex: `\\frac{d}{d${nameOf(v)}}\\left(${toLatex(e)}\\right) = ${toLatex(derivative(e, v))}`, exact: true, note: "Ableitung" });
    } catch (err) {
      notes.push(`Ableitung: ${messageOf(err)}`);
    }
    out.push(...sectionsForExprs([e], range));
  } else {
    notes.push(`Freie Variablen: ${[...free].join(", ")}`);
  }
  return out;
}

// ---------- Hauptfunktion ----------
export function computeWorksheet(src: string, range: [number, number] = [-10, 10]): BlockResult[] {
  const defs: Record<string, DefInfo> = {};
  const consts: Record<string, Expr> = {};
  const prelude: string[] = [];
  const results: BlockResult[] = [];

  for (const block of splitBlocks(src)) {
    const res: BlockResult = { key: `${block.startLine}`, startLine: block.startLine, lines: block.lines, sections: [], errors: [] };
    const exprs: { text: string; line: number; e: Expr }[] = [];
    const extrasLines: string[] = [];
    const fnNames = (): string[] => Object.keys(defs);
    const inline = (e: Expr): Expr => inlineDefs(subst(e, consts), defs);

    // Folgenzeilen (a_{n+1}=…, a_1=3) haben eine eigene Schreibweise und werden von den Zusatztools gelesen
    const seqBlock = hasSequenceLine(block.lines.join("\n"));
    block.lines.forEach((text, k) => {
      const line = block.startLine + k;
      if (seqBlock && SEQ_LINE.test(text)) {
        extrasLines.push(text);
        return;
      }
      const dm = DEF_OP.exec(text);
      const source = dm ? `${dm[1].trim()}=${dm[3].trim()}` : text;
      let e: Expr;
      try {
        e = parse(source, { functions: fnNames() });
      } catch (err) {
        res.errors.push({ line, text, message: messageOf(err), pos: err instanceof ParseError ? err.pos : undefined });
        return;
      }
      // Funktionsdefinition f(x)=… oder f(x):=…
      if (e.t === "def" && !dm && Object.prototype.hasOwnProperty.call(defs, e.name)) {
        // f ist schon definiert: „f(x)=0“ ist eine Gleichung über f (zum Neudefinieren f(x):=… schreiben)
        const call: Expr = { t: "fn", name: e.name, args: e.params.map((p) => ({ t: "sym", name: p }) as Expr) };
        extrasLines.push(source);
        exprs.push({ text, line, e: inline({ t: "rel", ops: ["="], args: [call, e.body] }) });
        return;
      }
      if (e.t === "def") {
        defs[e.name] = { params: e.params, body: e.body };
        res.sections.push({ title: "Funktion definiert", items: [{ latex: `${e.name}(${e.params.join(",")}) = ${toLatex(simplify(inline(e.body)))}`, exact: true }], notes: ["gilt in allen folgenden Zeilen"] });
        return;
      }
      // Konstante a := …
      if (dm && e.t === "rel" && e.ops.length === 1 && e.ops[0] === "=" && e.args[0].t === "sym") {
        const name = e.args[0].name;
        try {
          const val = simplify(inline(e.args[1]));
          consts[name] = val;
          const items: Item[] = [{ latex: `${nameOf(name)} = ${toLatex(val)}`, exact: true }];
          if (freeSymbols(val).size === 0 && !isNumLit(val)) {
            try {
              items.push({ latex: `\\approx ${numberToLatex(evalNumber(val), 12)}`, exact: false });
            } catch {
              /* kein Zahlenwert */
            }
          }
          res.sections.push({ title: "Konstante definiert", items, notes: ["gilt in allen folgenden Zeilen"] });
        } catch (err) {
          res.errors.push({ line, text, message: messageOf(err) });
        }
        prelude.push(source);
        return;
      }
      if (dm) {
        res.errors.push({ line, text, message: "Mit := lassen sich Konstanten (a:=5) und Funktionen (f(x):=x^2) definieren." });
        return;
      }
      extrasLines.push(source);
      exprs.push({ text, line, e: inline(e) });
    });

    // Zusatztools (Matrizen, Vektoren, komplexe Zahlen, Folgen) haben eigene Auswertung mit Namen aus früheren Blöcken
    if (extrasLines.length) {
      const extras = computeExtras(extrasLines.join("\n"), prelude);
      if (extras) {
        res.sections.push(...extras.map((s) => ({ ...s, extras: true })));
        for (const l of extrasLines) if (/^\s*[A-Za-z][A-Za-z0-9_]*\s*=/.test(l)) prelude.push(l);
        results.push(res);
        continue;
      }
    }

    const eqs = exprs.filter((x) => x.e.t === "rel" && x.e.ops.length === 1 && x.e.ops[0] === "=");
    if (eqs.length >= 2) {
      res.sections.push(...sectionsForExprs(eqs.map((x) => x.e), range));
    } else {
      const multi = exprs.length > 1;
      for (const { text, e } of exprs) {
        let secs: Section[];
        if (e.t === "rel" && e.ops.length === 1 && e.ops[0] === "=") secs = sectionsForExprs([e], range);
        else if (e.t === "rel" && e.ops.every((o) => ["<", "<=", ">", ">=", "!="].includes(o))) secs = inequalitySections(e, range);
        else if (e.t === "rel") secs = [{ title: "Relation", items: [], notes: ["Diese Relation wird nicht gelöst."] }];
        else secs = expressionSections(e, range);
        res.sections.push(...secs.map((s) => (multi ? { ...s, source: text } : s)));
      }
    }
    for (const l of extrasLines) if (/^\s*[A-Za-z][A-Za-z0-9_]*\s*=/.test(l)) prelude.push(l);
    results.push(res);
  }
  return results;
}
