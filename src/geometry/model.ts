import { parseBound } from "./bound.ts";

// Konstruktions-DAG der Geometrie: freie Punkte und davon abhängige Objekte.
// Objekte stehen in Erstellungsreihenfolge im Array und dürfen nur auf frühere Objekte verweisen;
// die Reihenfolge ist damit automatisch eine topologische Ordnung (Neuberechnung von vorn nach hinten).

export type Def =
  | { k: "point"; x: number; y: number }
  | { k: "midpoint"; a: string; b: string }
  | { k: "intersect"; a: string; b: string; n: number }
  | { k: "line"; a: string; b: string }
  | { k: "segment"; a: string; b: string }
  | { k: "ray"; a: string; b: string }
  | { k: "vector"; a: string; b: string }
  | { k: "circle"; c: string; p: string }
  | { k: "circler"; c: string; r: number }
  | { k: "arc"; c: string; s: string; e: string }
  | { k: "polygon"; pts: string[] }
  | { k: "perp"; line: string; p: string }
  | { k: "parallel"; line: string; p: string }
  | { k: "perpbis"; a: string; b: string }
  | { k: "anglebis"; a: string; b: string; c: string }
  | { k: "distance"; a: string; b: string }
  | { k: "angle"; a: string; b: string; c: string }
  | { k: "area"; of: string }
  | { k: "perimeter"; of: string }
  // ---- Anbindung an Funktionsgraphen (fn = Funktionsname oder Zeilenkennung aus dem Graph-Modell) ----
  /** Punkt (x, f(x)) auf dem Graphen; x ist der ziehbare Parameter */
  | { k: "onfn"; fn: string; x: number }
  /** n-ter Schnittpunkt (nach x sortiert) des Graphen mit einer Geraden/Strecke/einem Strahl/Kreis/Bogen */
  | { k: "fncurve"; fn: string; c: string; n: number }
  /** n-ter Schnittpunkt (nach x sortiert) zweier Funktionsgraphen */
  | { k: "fnfn"; f: string; g: string; n: number }
  /** Tangente / Normale im Punkt p, der auf einer Funktion liegt (Def onfn) */
  | { k: "tangent"; p: string }
  | { k: "normal"; p: string };

export type Kind = "point" | "line" | "segment" | "ray" | "vector" | "circle" | "arc" | "polygon" | "measure";

/** Welche Art von Objekt an einer Stelle der Definition erwartet wird. */
export type Want = "point" | "dir" | "curve" | "area" | "fnpoint";

/** Bindung einzelner Zahlenfelder an LaTeX-Ausdrücke (mit Slidern/Konstanten): x, y (Punkt), x (Punkt auf Funktion), r (Kreis mit Radius). */
export interface Binding {
  x?: string;
  y?: string;
  r?: string;
}

export interface GObject {
  id: string;
  name: string;
  def: Def;
  hidden?: boolean;
  bind?: Binding;
}

export type BindField = "x" | "y" | "r";

/** Welche Felder einer Definition an Ausdrücke gebunden werden können. */
export function bindableFields(d: Def): BindField[] {
  if (d.k === "point") return ["x", "y"];
  if (d.k === "onfn") return ["x"];
  if (d.k === "circler") return ["r"];
  return [];
}

export interface Construction {
  objects: GObject[];
  nextId: number;
}

export const emptyConstruction = (): Construction => ({ objects: [], nextId: 1 });

export function kindOf(d: Def): Kind {
  switch (d.k) {
    case "point": case "midpoint": case "intersect": case "onfn": case "fncurve": case "fnfn": return "point";
    case "line": case "perp": case "parallel": case "perpbis": case "anglebis": case "tangent": case "normal": return "line";
    case "segment": return "segment";
    case "ray": return "ray";
    case "vector": return "vector";
    case "circle": case "circler": return "circle";
    case "arc": return "arc";
    case "polygon": return "polygon";
    default: return "measure";
  }
}

/** Alle Verweise einer Definition mit der erwarteten Objektart. */
export function refs(d: Def): { id: string; want: Want }[] {
  const P = (id: string): { id: string; want: Want } => ({ id, want: "point" });
  switch (d.k) {
    case "point": case "onfn": case "fnfn": return [];
    case "fncurve": return [{ id: d.c, want: "curve" }];
    case "tangent": case "normal": return [{ id: d.p, want: "fnpoint" }];
    case "midpoint": case "line": case "segment": case "ray": case "vector": case "perpbis": case "distance":
      return [P(d.a), P(d.b)];
    case "intersect": return [{ id: d.a, want: "curve" }, { id: d.b, want: "curve" }];
    case "circle": return [P(d.c), P(d.p)];
    case "circler": return [P(d.c)];
    case "arc": return [P(d.c), P(d.s), P(d.e)];
    case "polygon": return d.pts.map(P);
    case "perp": case "parallel": return [{ id: d.line, want: "dir" }, P(d.p)];
    case "anglebis": case "angle": return [P(d.a), P(d.b), P(d.c)];
    case "area": case "perimeter": return [{ id: d.of, want: "area" }];
  }
}

export const dependencies = (d: Def): string[] => refs(d).map((r) => r.id);

const WANT: Record<Want, Kind[]> = {
  point: ["point"],
  dir: ["line", "segment", "ray", "vector"],
  curve: ["line", "segment", "ray", "circle", "arc"],
  area: ["polygon", "circle"],
  fnpoint: ["point"],
};

export const wantAccepts = (w: Want, k: Kind): boolean => WANT[w].includes(k);

export const find = (c: Construction, id: string): GObject | undefined => c.objects.find((o) => o.id === id);

export const isFreePoint = (o: GObject | undefined): boolean => !!o && o.def.k === "point";

/** Per Ziehen veränderbar: freie Punkte (x und y) und Punkte auf Funktionen (nur x), solange nicht alle ihre Felder an Ausdrücke gebunden sind. */
export const isDraggable = (o: GObject | undefined): boolean => {
  if (!o) return false;
  if (o.def.k === "point") return !(o.bind?.x && o.bind?.y);
  if (o.def.k === "onfn") return !o.bind?.x;
  return false;
};

/** Alle Objekte, die (direkt oder indirekt) von id abhängen. */
export function dependents(c: Construction, id: string): string[] {
  const gone = new Set<string>([id]);
  const out: string[] = [];
  for (const o of c.objects) {
    if (o.id === id) continue;
    if (dependencies(o.def).some((d) => gone.has(d))) {
      gone.add(o.id);
      out.push(o.id);
    }
  }
  return out;
}

const POINT_NAMES = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const OTHER_NAMES = "abcdefghijklmnopqrstuvw";

/** Nächster freier Name: Punkte A, B, … Z, A_1, …; andere Objekte a, b, …; Messungen m_1, m_2, … */
export function freshName(c: Construction, kind: Kind): string {
  const used = new Set(c.objects.map((o) => o.name));
  if (kind === "measure") {
    for (let i = 1; ; i++) if (!used.has(`m_${i}`)) return `m_${i}`;
  }
  const letters = kind === "point" ? POINT_NAMES : OTHER_NAMES;
  for (let round = 0; ; round++) {
    for (const ch of letters) {
      const name = round === 0 ? ch : `${ch}_${round}`;
      if (!used.has(name)) return name;
    }
  }
}

function validate(c: Construction, d: Def): void {
  if (d.k === "point" && !(Number.isFinite(d.x) && Number.isFinite(d.y))) throw new Error("Punkt: Koordinaten müssen endlich sein");
  if (d.k === "circler" && !(Number.isFinite(d.r) && d.r > 0)) throw new Error("Kreis: Radius muss positiv sein");
  if (d.k === "polygon" && d.pts.length < 3) throw new Error("Polygon: mindestens drei Punkte");
  if (d.k === "intersect" && !(d.n === 0 || d.n === 1)) throw new Error("Schnittpunkt: Index muss 0 oder 1 sein");
  if (d.k === "onfn" && !(Number.isFinite(d.x) && d.fn)) throw new Error("Punkt auf Funktion: x muss endlich sein");
  if ((d.k === "fncurve" || d.k === "fnfn") && !(Number.isInteger(d.n) && d.n >= 0)) throw new Error("Schnittpunkt: Index muss eine ganze Zahl ≥ 0 sein");
  for (const r of refs(d)) {
    const o = find(c, r.id);
    if (!o) throw new Error(`Unbekanntes Objekt: ${r.id}`);
    if (!wantAccepts(r.want, kindOf(o.def)) || (r.want === "fnpoint" && o.def.k !== "onfn")) throw new Error(`Objekt ${o.name} hat hier die falsche Art`);
  }
}

export function addObject(c: Construction, def: Def, name?: string): { c: Construction; id: string } {
  validate(c, def);
  const id = `o${c.nextId}`;
  const obj: GObject = { id, name: name && !c.objects.some((o) => o.name === name) ? name : freshName(c, kindOf(def)), def };
  return { c: { objects: [...c.objects, obj], nextId: c.nextId + 1 }, id };
}

/** Entfernt ein Objekt samt allem, was davon abhängt. */
export function removeObject(c: Construction, id: string): Construction {
  const drop = new Set([id, ...dependents(c, id)]);
  return { ...c, objects: c.objects.filter((o) => !drop.has(o.id)) };
}

/** Verschiebt einen freien Punkt (bei Punkten auf Funktionen nur x); abhängige Objekte folgen bei der nächsten Auswertung. */
export function movePoint(c: Construction, id: string, x: number, y: number): Construction {
  if (!(Number.isFinite(x) && Number.isFinite(y))) return c;
  return {
    ...c,
    objects: c.objects.map((o) => {
      if (o.id !== id) return o;
      if (o.def.k === "point") return { ...o, def: { k: "point", x, y } };
      if (o.def.k === "onfn") return { ...o, def: { ...o.def, x } };
      return o;
    }),
  };
}

export const toggleHidden = (c: Construction, id: string): Construction => ({
  ...c, objects: c.objects.map((o) => (o.id === id ? { ...o, hidden: !o.hidden } : o)),
});

// ---------- Laden (z. B. aus einer Projektdatei) ----------
type FieldType = "n" | "s" | "s[]";

const SHAPES: Record<Def["k"], Record<string, FieldType>> = {
  point: { x: "n", y: "n" },
  midpoint: { a: "s", b: "s" },
  intersect: { a: "s", b: "s", n: "n" },
  line: { a: "s", b: "s" },
  segment: { a: "s", b: "s" },
  ray: { a: "s", b: "s" },
  vector: { a: "s", b: "s" },
  circle: { c: "s", p: "s" },
  circler: { c: "s", r: "n" },
  arc: { c: "s", s: "s", e: "s" },
  polygon: { pts: "s[]" },
  perp: { line: "s", p: "s" },
  parallel: { line: "s", p: "s" },
  perpbis: { a: "s", b: "s" },
  anglebis: { a: "s", b: "s", c: "s" },
  distance: { a: "s", b: "s" },
  angle: { a: "s", b: "s", c: "s" },
  area: { of: "s" },
  perimeter: { of: "s" },
  onfn: { fn: "s", x: "n" },
  fncurve: { fn: "s", c: "s", n: "n" },
  fnfn: { f: "s", g: "s", n: "n" },
  tangent: { p: "s" },
  normal: { p: "s" },
};

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** Prüft eine unbekannte Eingabe auf eine gültige Definition (Art und Feldtypen) und gibt eine saubere Kopie zurück. */
export function parseDef(raw: unknown): Def {
  if (!isRecord(raw) || typeof raw.k !== "string" || !Object.prototype.hasOwnProperty.call(SHAPES, raw.k)) throw new Error("Unbekannte Objektart");
  const shape = SHAPES[raw.k as Def["k"]];
  const out: Record<string, unknown> = { k: raw.k };
  for (const [field, type] of Object.entries(shape)) {
    const v = raw[field];
    if (type === "n") {
      if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`Feld ${field} von ${raw.k} ist keine endliche Zahl`);
    } else if (type === "s") {
      if (typeof v !== "string" || !v || v.length > 200) throw new Error(`Feld ${field} von ${raw.k} ist kein Name`);
    } else if (!Array.isArray(v) || v.length > 1000 || !v.every((e) => typeof e === "string" && e && e.length <= 200)) {
      throw new Error(`Feld ${field} von ${raw.k} ist keine Liste von Namen`);
    }
    out[field] = type === "s[]" ? [...(v as string[])] : v;
  }
  return out as unknown as Def;
}

const MAX_OBJECTS = 5000;

/** Bindungen aus unbekannten Daten: nur zulässige Felder der Objektart, nur nichtleere Texte bis 200 Zeichen. */
function parseBind(raw: unknown, def: Def): Binding | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Binding = {};
  for (const f of bindableFields(def)) {
    const v = raw[f];
    if (typeof v === "string" && v.trim() && v.length <= 200) out[f] = v.trim();
  }
  return Object.keys(out).length ? out : undefined;
}

/** Baut eine Konstruktion aus unbekannten Daten wieder auf (Formate, Verweise und Arten werden geprüft; bei Fehlern wird geworfen). */
export function loadConstruction(raw: unknown): Construction {
  if (!isRecord(raw) || !Array.isArray(raw.objects)) throw new Error("Geometrie: Objektliste fehlt");
  if (raw.objects.length > MAX_OBJECTS) throw new Error("Geometrie: zu viele Objekte");
  let c: Construction = emptyConstruction();
  const ids = new Set<string>();
  const names = new Set<string>();
  let maxId = 0;
  for (const o of raw.objects) {
    if (!isRecord(o) || typeof o.id !== "string" || !o.id || typeof o.name !== "string" || !o.name) throw new Error("Geometrie: Objekt ohne Kennung oder Namen");
    if (ids.has(o.id) || names.has(o.name)) throw new Error(`Geometrie: doppelter Eintrag ${o.name}`);
    const def = parseDef(o.def);
    validate(c, def);
    ids.add(o.id);
    names.add(o.name);
    const m = /^o(\d+)$/.exec(o.id);
    if (m) maxId = Math.max(maxId, Number(m[1]));
    const bind = parseBind(o.bind, def);
    const obj: GObject = { id: o.id, name: o.name, def, ...(o.hidden === true ? { hidden: true } : {}), ...(bind ? { bind } : {}) };
    c = { objects: [...c.objects, obj], nextId: c.nextId };
  }
  const wanted = typeof raw.nextId === "number" && Number.isInteger(raw.nextId) ? raw.nextId : 1;
  return { objects: c.objects, nextId: Math.max(wanted, maxId + 1, 1) };
}

/** Wendet `f` auf alle Funktionsschlüssel der Konstruktion an (z. B. beim Umstellen von Zeilennummern auf Zeilenkennungen). */
export function mapFnKeys(c: Construction, f: (key: string) => string): Construction {
  return {
    ...c,
    objects: c.objects.map((o) => {
      const d = o.def;
      if (d.k === "onfn" || d.k === "fncurve") return { ...o, def: { ...d, fn: f(d.fn) } };
      if (d.k === "fnfn") return { ...o, def: { ...d, f: f(d.f), g: f(d.g) } };
      return o;
    }),
  };
}

// ---------- Umbenennen ----------
/** Namen, die in Ausdrücken schon eine Bedeutung haben (Variablen, Parameter von Kurven, Eulersche Zahl). */
const RESERVED = new Set(["x", "y", "t", "r", "e"]);

/**
 * Erlaubte Objektnamen: ein Buchstabe, optional mit Index (A, P, d, m_1, A_12). Nur solche Namen lassen sich in Ausdrücken
 * als einzelnes Symbol schreiben (mehrere Buchstaben hintereinander würden als Produkt gelesen).
 */
export const validObjectName = (name: string): boolean => /^[A-Za-z](_[A-Za-z0-9]{1,3})?$/.test(name) && !RESERVED.has(name);

export function renameObject(c: Construction, id: string, name: string): Construction {
  const n = name.trim();
  if (!find(c, id)) throw new Error("Unbekanntes Objekt");
  if (!validObjectName(n)) throw new Error("Name: ein Buchstabe, optional mit Index (z. B. P, d, m_1); x, y, t, r, e sind belegt");
  if (c.objects.some((o) => o.id !== id && o.name === n)) throw new Error(`Der Name ${n} ist schon vergeben`);
  return { ...c, objects: c.objects.map((o) => (o.id === id ? { ...o, name: n } : o)) };
}

// ---------- Bindung an Ausdrücke ----------
/** Bindet ein Feld an einen Ausdruck (leerer Text löst die Bindung). Der Ausdruck wird auf Syntax geprüft; ob alle Namen vorhanden sind, zeigt erst die Auswertung. */
export function setBinding(c: Construction, id: string, field: BindField, text: string): Construction {
  const o = find(c, id);
  if (!o) throw new Error("Unbekanntes Objekt");
  if (!bindableFields(o.def).includes(field)) throw new Error(`Das Feld ${field} lässt sich bei diesem Objekt nicht binden`);
  const t = text.trim();
  if (t) {
    const p = parseBound(t);
    if (!p.ok) throw new Error(`${field}: ${p.error}`);
  }
  const next: Binding = { ...(o.bind ?? {}) };
  if (t) next[field] = t;
  else delete next[field];
  const bind = Object.keys(next).length ? next : undefined;
  return { ...c, objects: c.objects.map((x) => (x.id === id ? { ...x, bind } : x)) };
}
