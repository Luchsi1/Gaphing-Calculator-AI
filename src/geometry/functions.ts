// Anbindung der Geometrie an Funktionsgraphen: Punkt auf Funktion, Schnittpunkte Funktion × Gerade/Kreis/Funktion,
// Tangente und Normale. Funktionen kommen aus dem Graph-Modell (explizite Kurven y = f(x)).
import { type Expr, num, add, mul, pow, sym, subst, simplify, bindParams, evalNumber, NEG1 } from "../engine/index.ts";
import { intersectCurves, tangentNormal, type Pt } from "../analysis/function.ts";
import type { PlotItem, ItemAnalysis } from "../graph/items.ts";
import type { PointVal, LineVal, CircleVal, ArcVal } from "./compute.ts";
import { sub, neg, exactOrApprox } from "./exact.ts";

export interface FnEntry {
  /** Name (f) oder Zeilenkennung (line-3) */
  key: string;
  /** Anzeigename als LaTeX */
  label: string;
  probe: (x: number) => number;
  /** y − f(x) = 0 */
  F: Expr;
  analysis: ItemAnalysis;
  params: Record<string, number>;
}

export type FnEnv = Record<string, FnEntry>;

export const getFn = (env: FnEnv | undefined, key: string): FnEntry | null =>
  env && Object.prototype.hasOwnProperty.call(env, key) ? env[key] : null;

/** Alle expliziten Funktionen des Graph-Modells (benannte unter ihrem Namen, die übrigen unter `line-<Zeile>`). */
export function fnEnvOf(items: PlotItem[]): FnEnv {
  const env: FnEnv = {};
  for (const it of items) {
    if (it.kind !== "explicit" || !it.key || !it.probe || !it.curve || !it.analysis) continue;
    env[it.key] = {
      key: it.key,
      label: /^(line-|row:)/.test(it.key) ? `\\text{Zeile }${it.line + 1}` : it.key,
      probe: it.probe,
      F: it.curve.F,
      analysis: it.analysis,
      params: it.curve.params,
    };
  }
  return env;
}

/** Exakter Funktionswert f(x0), falls ohne Näherungen berechenbar (keine freien Parameter). */
export function exactValueAt(f: FnEntry, x0: Expr): Expr | null {
  const a = f.analysis;
  try {
    const b = bindParams(a.expr, a.params, [a.v]);
    if (b.used) return null;
    const s = simplify(subst(b.expr, { [a.v]: x0 }));
    return Number.isFinite(evalNumber(s)) ? s : null;
  } catch {
    return null;
  }
}

// ---------- Schnittpunkte ----------
export type GeoCurve = LineVal | CircleVal | ArcVal;

const X = sym("x");
const Y = sym("y");
const sq = (e: Expr): Expr => pow(e, num(2));

function lineF(l: LineVal): { F: Expr; exact: boolean } {
  const e = l.ex;
  const px = e ? e.px : exactOrApprox(l.px);
  const py = e ? e.py : exactOrApprox(l.py);
  const dx = e ? e.dx : exactOrApprox(l.dx);
  const dy = e ? e.dy : exactOrApprox(l.dy);
  return { F: add(mul(dy, sub(X, px)), mul(NEG1, dx, sub(Y, py))), exact: !!e };
}

function circleF(c: CircleVal | ArcVal): { F: Expr; exact: boolean } {
  const e = c.t === "circle" ? c.ex : undefined;
  const cx = e ? e.cx : exactOrApprox(c.cx);
  const cy = e ? e.cy : exactOrApprox(c.cy);
  const r2 = e ? e.r2 : exactOrApprox(c.r * c.r);
  return { F: add(sq(sub(X, cx)), sq(sub(Y, cy)), neg(r2)), exact: !!e };
}

const BIG: [number, number] = [-100, 100];

function windowOf(g: GeoCurve): { xr: [number, number]; yr: [number, number] } {
  if (g.t === "circle" || g.t === "arc") {
    const pad = g.r * 1e-3 + 1e-6;
    return { xr: [g.cx - g.r - pad, g.cx + g.r + pad], yr: [g.cy - g.r - pad, g.cy + g.r + pad] };
  }
  if (g.t === "segment" && Number.isFinite(g.hi)) {
    const ex = g.px + g.dx * g.hi;
    const ey = g.py + g.dy * g.hi;
    const pad = g.hi * 1e-3 + 1e-6;
    return {
      xr: [Math.min(g.px, ex) - pad, Math.max(g.px, ex) + pad],
      yr: [Math.min(g.py, ey) - pad, Math.max(g.py, ey) + pad],
    };
  }
  return { xr: BIG, yr: BIG };
}

const TAU = Math.PI * 2;

function onCurve(g: GeoCurve, x: number, y: number): boolean {
  if (g.t === "arc") {
    if (g.sweep >= TAU - 1e-12) return true;
    const d = (((Math.atan2(y - g.cy, x - g.cx) - g.a0) % TAU) + TAU) % TAU;
    return d <= g.sweep + 1e-9 || d >= TAU - 1e-9;
  }
  if (g.t === "circle") return true;
  const t = (x - g.px) * g.dx + (y - g.py) * g.dy;
  return t >= g.lo - 1e-9 && t <= g.hi + 1e-9;
}

function toPoints(pts: Pt[], exactOk: boolean, keep: (x: number, y: number) => boolean): PointVal[] {
  const out: PointVal[] = [];
  for (const p of pts) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !keep(p.x, p.y)) continue;
    const v: PointVal = { t: "point", x: p.x, y: p.y };
    if (exactOk && p.exact && p.xExpr && p.yExpr) v.ex = { x: p.xExpr, y: p.yExpr };
    out.push(v);
  }
  out.sort((a, b) => a.x - b.x || a.y - b.y);
  return out.filter((p, i) => i === 0 || Math.abs(p.x - out[i - 1].x) > 1e-9 || Math.abs(p.y - out[i - 1].y) > 1e-9);
}

// Zwischenspeicher: gleiche Funktion (Identität von F) und gleiche Geometrie liefern dieselben Schnittpunkte.
const cache = new WeakMap<Expr, Map<string, PointVal[]>>();
const cacheFn = new WeakMap<Expr, WeakMap<Expr, PointVal[]>>();

const keyOf = (g: GeoCurve): string =>
  g.t === "circle" ? `c${g.cx},${g.cy},${g.r}${g.ex ? "e" : ""}` :
  g.t === "arc" ? `a${g.cx},${g.cy},${g.r},${g.a0},${g.sweep}` :
  `${g.t[0]}${g.px},${g.py},${g.dx},${g.dy},${g.lo},${g.hi}${g.ex ? "e" : ""}`;

/** Schnittpunkte des Funktionsgraphen mit einer Geraden/Strecke/einem Strahl/Kreis/Bogen, nach x sortiert (Suchbereich ±100 bzw. Umgebung von Strecke/Kreis). */
export function fnCurveIntersections(f: FnEntry, g: GeoCurve): PointVal[] {
  let per = cache.get(f.F);
  if (!per) cache.set(f.F, (per = new Map()));
  const key = keyOf(g);
  const hit = per.get(key);
  if (hit) return hit;
  const { F, exact } = g.t === "circle" || g.t === "arc" ? circleF(g) : lineF(g);
  const { xr, yr } = windowOf(g);
  let out: PointVal[] = [];
  try {
    const r = intersectCurves(f.F, F, f.params, xr, yr);
    out = toPoints(r.points, exact, (x, y) => onCurve(g, x, y));
  } catch {
    out = [];
  }
  if (per.size > 64) per.clear();
  per.set(key, out);
  return out;
}

/** Schnittpunkte zweier Funktionsgraphen, nach x sortiert (Suchbereich ±100). */
export function fnFnIntersections(f: FnEntry, g: FnEntry): PointVal[] {
  let per = cacheFn.get(f.F);
  if (!per) cacheFn.set(f.F, (per = new WeakMap()));
  const hit = per.get(g.F);
  if (hit) return hit;
  let out: PointVal[] = [];
  try {
    const r = intersectCurves(f.F, g.F, { ...g.params, ...f.params }, BIG, BIG);
    out = toPoints(r.points, true, () => true);
  } catch {
    out = [];
  }
  per.set(g.F, out);
  return out;
}

// ---------- Tangente und Normale ----------
/** Tangente bzw. Normale an den Graphen im Punkt p (auf der Funktion f); null, wenn f dort nicht differenzierbar/definiert ist. */
export function fnTangent(f: FnEntry, p: PointVal, kind: "tangent" | "normal"): LineVal | null {
  try {
    const x0 = p.ex ? p.ex.x : exactOrApprox(p.x);
    const r = tangentNormal(f.analysis.expr, f.analysis.v, f.analysis.params, x0);
    const m = r.slopeValue;
    const vertical = !Number.isFinite(m);
    const flat = !vertical && Math.abs(m) < 1e-12;
    // Richtung der Tangente (1, m) bzw. (0, 1); die Normale steht senkrecht darauf
    const td = vertical ? [0, 1] : [1, m];
    const dir = kind === "tangent" ? td : [-td[1], td[0]];
    const len = Math.hypot(dir[0], dir[1]);
    if (!(len > 0)) return null;
    const v: LineVal = { t: "line", px: p.x, py: p.y, dx: dir[0] / len, dy: dir[1] / len, lo: -Infinity, hi: Infinity };
    if (p.ex && r.exact) {
      const one = num(1);
      const zero = num(0);
      let ex: { dx: Expr; dy: Expr } | null = null;
      if (vertical) ex = kind === "tangent" ? { dx: zero, dy: one } : { dx: one, dy: zero };
      else if (flat) ex = kind === "tangent" ? { dx: one, dy: zero } : { dx: zero, dy: one };
      else if (r.slope) ex = kind === "tangent" ? { dx: one, dy: r.slope } : { dx: neg(r.slope), dy: one };
      if (ex) v.ex = { px: p.ex.x, py: p.ex.y, dx: ex.dx, dy: ex.dy };
    }
    return v;
  } catch {
    return null;
  }
}
