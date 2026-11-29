// Werkzeuge: eine kleine Zustandsmaschine „Klick auf Ziel -> Auswahl -> fertiges Objekt“. Reine Logik, ohne UI.
import {
  type Construction, type Def, addObject, find, kindOf, wantAccepts, setBinding, type Want,
} from "./model.ts";
import { evaluate, rawIntersections } from "./compute.ts";
import { type FnEnv, getFn, fnCurveIntersections, fnFnIntersections } from "./functions.ts";
import { type Scope, evalBound } from "./bound.ts";

export type Tool =
  | "move" | "point" | "line" | "segment" | "ray" | "circle" | "circler" | "arc" | "polygon" | "vector"
  | "midpoint" | "intersect" | "perp" | "parallel" | "perpbis" | "anglebis"
  | "pointonfn" | "tangent" | "normal"
  | "distance" | "angle" | "area" | "perimeter";

export interface ToolSpec {
  label: string;
  hint: string;
  group: "Zeichnen" | "Konstruieren" | "Messen";
  /** Erwartete Auswahl der Reihe nach; bei unordered in beliebiger Reihenfolge. */
  slots: Want[];
  unordered?: boolean;
}

export const TOOLS: Record<Tool, ToolSpec> = {
  move: { label: "Bewegen", hint: "Freie Punkte ziehen; Klick wählt Objekte aus.", group: "Zeichnen", slots: [] },
  point: { label: "Punkt", hint: "Klicke, um einen Punkt zu setzen.", group: "Zeichnen", slots: [] },
  line: { label: "Gerade", hint: "Zwei Punkte wählen oder setzen.", group: "Zeichnen", slots: ["point", "point"] },
  segment: { label: "Strecke", hint: "Zwei Punkte wählen oder setzen.", group: "Zeichnen", slots: ["point", "point"] },
  ray: { label: "Strahl", hint: "Anfangspunkt, dann ein Punkt auf dem Strahl.", group: "Zeichnen", slots: ["point", "point"] },
  vector: { label: "Vektor", hint: "Anfangs- und Endpunkt.", group: "Zeichnen", slots: ["point", "point"] },
  circle: { label: "Kreis", hint: "Mittelpunkt, dann ein Punkt auf dem Kreis.", group: "Zeichnen", slots: ["point", "point"] },
  circler: { label: "Kreis (Radius)", hint: "Mittelpunkt wählen; der Radius steht darüber.", group: "Zeichnen", slots: ["point"] },
  arc: { label: "Bogen", hint: "Mittelpunkt, Startpunkt, dann Endrichtung (gegen den Uhrzeigersinn).", group: "Zeichnen", slots: ["point", "point", "point"] },
  polygon: { label: "Polygon", hint: "Ecken nacheinander wählen; zum Schließen die erste Ecke erneut anklicken.", group: "Zeichnen", slots: [] },
  midpoint: { label: "Mittelpunkt", hint: "Zwei Punkte wählen.", group: "Konstruieren", slots: ["point", "point"] },
  intersect: { label: "Schnittpunkt", hint: "Zwei Objekte wählen (Gerade, Strecke, Strahl, Kreis, Bogen oder Funktionsgraph).", group: "Konstruieren", slots: ["curve", "curve"] },
  pointonfn: { label: "Punkt auf Funktion", hint: "Klicke auf einen Funktionsgraphen; der Punkt lässt sich entlang der Kurve ziehen.", group: "Konstruieren", slots: [] },
  tangent: { label: "Tangente", hint: "Punkt auf einer Funktion wählen oder direkt auf den Graphen klicken.", group: "Konstruieren", slots: ["fnpoint"] },
  normal: { label: "Normale", hint: "Punkt auf einer Funktion wählen oder direkt auf den Graphen klicken.", group: "Konstruieren", slots: ["fnpoint"] },
  perp: { label: "Senkrechte", hint: "Gerade (oder Strecke) und einen Punkt wählen.", group: "Konstruieren", slots: ["dir", "point"], unordered: true },
  parallel: { label: "Parallele", hint: "Gerade (oder Strecke) und einen Punkt wählen.", group: "Konstruieren", slots: ["dir", "point"], unordered: true },
  perpbis: { label: "Mittelsenkrechte", hint: "Zwei Punkte wählen.", group: "Konstruieren", slots: ["point", "point"] },
  anglebis: { label: "Winkelhalbierende", hint: "Drei Punkte: Schenkelpunkt, Scheitel, Schenkelpunkt.", group: "Konstruieren", slots: ["point", "point", "point"] },
  distance: { label: "Abstand", hint: "Zwei Punkte oder eine Strecke wählen.", group: "Messen", slots: ["point", "point"] },
  angle: { label: "Winkel", hint: "Drei Punkte: Schenkelpunkt, Scheitel, Schenkelpunkt.", group: "Messen", slots: ["point", "point", "point"] },
  area: { label: "Fläche", hint: "Polygon oder Kreis wählen.", group: "Messen", slots: ["area"] },
  perimeter: { label: "Umfang", hint: "Polygon oder Kreis wählen.", group: "Messen", slots: ["area"] },
};

/** Klickziel: Objekt, leere Fläche (x, y bereits platziert) oder Funktionsgraph (Schlüssel + x der Klickstelle). */
export type Target = { type: "object"; id: string } | { type: "empty"; x: number; y: number } | { type: "fn"; key: string; x: number };

export interface PickResult {
  c: Construction;
  picks: string[];
  /** neu erzeugte Objekte (zum Auswählen/Hervorheben) */
  created: string[];
  message?: string;
}

export interface ToolOptions {
  radius: number;
  /** Funktionen des Graph-Modells (für Punkt auf Funktion, Schnittpunkte, Tangente) */
  fns?: FnEnv;
  /** Radius als Ausdruck (z. B. `a+1`) statt Zahl: der Kreis wird an den Ausdruck gebunden */
  radiusExpr?: string;
  /** Slider/Konstanten zum Auswerten von `radiusExpr` */
  scope?: Scope;
}

/** Auswahlen von Funktionsgraphen stehen in der Auswahlliste als `fn:<Schlüssel>`. */
const FN = "fn:";

/** Aus den gesammelten Auswahlen die Definitionen der neuen Objekte bauen (ohne Schnittpunkte; die brauchen die Auswertung). */
function defsFor(tool: Tool, p: string[], opts: ToolOptions): Def[] {
  switch (tool) {
    case "line": case "segment": case "ray": case "vector": case "midpoint": case "perpbis": case "distance":
      return [{ k: tool, a: p[0], b: p[1] }];
    case "circle": return [{ k: "circle", c: p[0], p: p[1] }];
    case "circler": return [{ k: "circler", c: p[0], r: opts.radiusExpr ? evalBound(opts.radiusExpr, opts.scope ?? {})?.value ?? opts.radius : opts.radius }];
    case "arc": return [{ k: "arc", c: p[0], s: p[1], e: p[2] }];
    case "anglebis": case "angle": return [{ k: tool, a: p[0], b: p[1], c: p[2] }];
    case "perp": case "parallel": return [{ k: tool, line: p[0], p: p[1] }];
    case "area": case "perimeter": return [{ k: tool, of: p[0] }];
    case "tangent": case "normal": return [{ k: tool, p: p[0] }];
    default: return [];
  }
}

/** Welche Rollen kann die Auswahl (Objekt, Funktionsgraph) spielen? */
function wantsOfPick(c: Construction, id: string): Want[] {
  if (id.startsWith(FN)) return ["curve"];
  const o = find(c, id);
  if (!o) return [];
  const w = (["point", "dir", "curve", "area"] as Want[]).filter((x) => wantAccepts(x, kindOf(o.def)));
  if (o.def.k === "onfn") w.push("fnpoint");
  return w;
}

/** Welcher Slot des Werkzeugs ist für diese Auswahl noch frei und passt zu einer der Rollen `wants`? (-1: keiner) */
function slotFor(spec: ToolSpec, pickWants: Want[][], wants: Want[]): number {
  if (!spec.unordered) {
    const i = pickWants.length;
    return i < spec.slots.length && wants.includes(spec.slots[i]) ? i : -1;
  }
  const used = new Set<number>();
  for (const pw of pickWants) {
    const j = spec.slots.findIndex((s, idx) => !used.has(idx) && pw.includes(s));
    if (j >= 0) used.add(j);
  }
  return spec.slots.findIndex((s, idx) => !used.has(idx) && wants.includes(s));
}

/** Ordnet die Auswahl den Slots zu (bei unordered: Punkt/Linie in der Reihenfolge der Slots). */
function ordered(spec: ToolSpec, c: Construction, picks: string[]): string[] {
  if (!spec.unordered) return picks;
  const out: string[] = [];
  const left = [...picks];
  for (const s of spec.slots) {
    const i = left.findIndex((id) => wantsOfPick(c, id).includes(s));
    if (i >= 0) out.push(...left.splice(i, 1));
  }
  return out;
}

const MAX_FN_POINTS = 12;

export function applyPick(c0: Construction, tool: Tool, picksIn: string[], target: Target, opts: ToolOptions = { radius: 1 }): PickResult {
  const spec = TOOLS[tool];
  // Auswahlen, deren Objekte oder Funktionen inzwischen verschwunden sind (Rückgängig, Löschen, Text geändert), werden verworfen
  const valid = (p: string): boolean => (p.startsWith(FN) ? !opts.fns || !!getFn(opts.fns, p.slice(FN.length)) : !!find(c0, p));
  const picks0 = picksIn.every(valid) ? picksIn : picksIn.filter(valid);
  let c = c0;
  const created: string[] = [];
  const add = (d: Def): string => {
    const r = addObject(c, d);
    c = r.c;
    created.push(r.id);
    return r.id;
  };
  const reject = (message: string = spec.hint): PickResult => ({ c: c0, picks: picks0, created: [], message });

  if (tool === "move") return { c, picks: [], created };
  if (tool === "point") {
    if (target.type === "empty") add({ k: "point", x: target.x, y: target.y });
    return { c, picks: [], created };
  }
  if (tool === "pointonfn") {
    if (target.type !== "fn" || !getFn(opts.fns, target.key)) return reject();
    add({ k: "onfn", fn: target.key, x: target.x });
    return { c, picks: [], created };
  }

  if (tool === "circler" && opts.radiusExpr) {
    // Radius aus Ausdruck: Kreis anlegen und an den Ausdruck binden
    const b = evalBound(opts.radiusExpr, opts.scope ?? {});
    if (!b || !(b.value > 0)) return reject("Der Radius-Ausdruck ist nicht auswertbar oder nicht positiv (fehlen Slider oder Namen?).");
  }

  // Ziel auf eine Auswahl-ID abbilden
  let id: string | null = null;
  if (target.type === "object") {
    const o = find(c, target.id);
    if (!o) return { c: c0, picks: picks0, created: [] };
    id = o.id;
  }

  if (tool === "polygon") {
    if (target.type === "fn") return reject("Für ein Polygon werden Punkte gebraucht.");
    if (id !== null) {
      const o = find(c, id);
      if (!o || kindOf(o.def) !== "point") return reject("Für ein Polygon werden Punkte gebraucht.");
      if (id === picks0[0] && picks0.length >= 3) {
        add({ k: "polygon", pts: picks0 });
        return { c, picks: [], created };
      }
      if (picks0.includes(id)) return { c: c0, picks: picks0, created: [] };
      return { c, picks: [...picks0, id], created };
    }
    const pid = add({ k: "point", x: target.type === "empty" ? target.x : 0, y: target.type === "empty" ? target.y : 0 });
    return { c, picks: [...picks0, pid], created: [pid] };
  }

  // Abstand direkt an einer Strecke/einem Vektor
  if (tool === "distance" && id !== null && picks0.length === 0) {
    const o = find(c, id);
    if (o && (o.def.k === "segment" || o.def.k === "vector")) {
      add({ k: "distance", a: o.def.a, b: o.def.b });
      return { c, picks: [], created };
    }
  }

  const pickWants = picks0.map((p) => wantsOfPick(c, p));
  if (target.type === "fn") {
    const f = getFn(opts.fns, target.key);
    if (!f) return reject();
    if (slotFor(spec, pickWants, ["curve"]) >= 0) {
      id = FN + target.key;
      if (picks0.includes(id)) return reject("Wähle zwei verschiedene Funktionen.");
    } else if (slotFor(spec, pickWants, ["fnpoint"]) >= 0) {
      id = add({ k: "onfn", fn: target.key, x: target.x });
    } else return reject();
  } else if (id === null) {
    // leere Fläche: nur dort einen Punkt anlegen, wo ein Punkt erwartet wird
    const t = target as { type: "empty"; x: number; y: number };
    if (slotFor(spec, pickWants, ["point"]) < 0) return reject();
    id = add({ k: "point", x: t.x, y: t.y });
  } else if (slotFor(spec, pickWants, wantsOfPick(c, id)) < 0) return reject();

  const picks = [...picks0, id];
  if (picks.length < spec.slots.length) return { c, picks, created };

  const done = ordered(spec, c, picks);
  if (tool === "intersect") {
    const vals = evaluate(c, opts.fns);
    const [a, b] = done;
    const fa = a.startsWith(FN);
    const fb = b.startsWith(FN);
    if (!fa && !fb) {
      const list = rawIntersections(vals[a] ?? null, vals[b] ?? null);
      list.forEach((p, n) => {
        if (p) add({ k: "intersect", a, b, n });
      });
    } else if (fa && fb) {
      const f = getFn(opts.fns, a.slice(FN.length));
      const g = getFn(opts.fns, b.slice(FN.length));
      const count = f && g ? fnFnIntersections(f, g).length : 0;
      for (let n = 0; n < Math.min(count, MAX_FN_POINTS); n++) add({ k: "fnfn", f: a.slice(FN.length), g: b.slice(FN.length), n });
    } else {
      const key = (fa ? a : b).slice(FN.length);
      const obj = fa ? b : a;
      const f = getFn(opts.fns, key);
      const g = vals[obj];
      const ok = g && (g.t === "line" || g.t === "segment" || g.t === "ray" || g.t === "circle" || g.t === "arc");
      const count = f && ok ? fnCurveIntersections(f, g).length : 0;
      for (let n = 0; n < Math.min(count, MAX_FN_POINTS); n++) add({ k: "fncurve", fn: key, c: obj, n });
    }
    if (!created.some((cid) => ["intersect", "fncurve", "fnfn"].includes(find(c, cid)?.def.k ?? ""))) {
      return { c, picks: [], created, message: "Die Objekte schneiden sich nicht." };
    }
    return { c, picks: [], created };
  }
  for (const d of defsFor(tool, done, opts)) add(d);
  if (tool === "circler" && opts.radiusExpr) c = setBinding(c, created[created.length - 1], "r", opts.radiusExpr);
  return { c, picks: [], created };
}
