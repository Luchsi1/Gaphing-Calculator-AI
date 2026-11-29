// Projektformat (JSON): Ausdrücke, Slider, Geometrie und Ansicht. Reine Logik, ohne Browser-APIs.
import { type Construction, emptyConstruction, loadConstruction, mapFnKeys } from "../geometry/model.ts";
import { type Row, PALETTE, makeRow, sanitizeRows } from "../editor/rows.ts";
import type { Slider, SliderMode } from "../graph/sliders.ts";

export const FORMAT_TAG = "mathe-app-project";
export const FORMAT_VERSION = 2;

export interface ViewState {
  cx: number;
  cy: number;
  sx: number;
  sy: number;
  xScale: "linear" | "log";
  yScale: "linear" | "log";
  showGrid: boolean;
  gridX: string;
  gridY: string;
}

export interface ProjectData {
  /** Ausdruckszeilen (LaTeX-Quelltext, Farbe, Ausblenden, Notiz) mit stabiler Kennung */
  rows: Row[];
  sliders: Slider[];
  geo: Construction;
  view: ViewState | null;
}

export interface Project {
  format: typeof FORMAT_TAG;
  version: number;
  id: string;
  name: string;
  /** ISO-Zeitstempel */
  created: string;
  modified: string;
  data: ProjectData;
}

export const emptyData = (): ProjectData => ({ rows: [makeRow([], "")], sliders: [], geo: emptyConstruction(), view: null });

let counter = 0;
export function newId(now: number = Date.now()): string {
  counter = (counter + 1) % 1e6;
  return `p${now.toString(36)}${counter.toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

export function newProject(name: string, data: ProjectData = emptyData(), now: Date = new Date()): Project {
  const t = now.toISOString();
  return { format: FORMAT_TAG, version: FORMAT_VERSION, id: newId(now.getTime()), name: cleanName(name), created: t, modified: t, data };
}

export const cleanName = (s: string): string => {
  const t = s.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 80);
  return t || "Unbenannt";
};

export const serializeProject = (p: Project): string => JSON.stringify(p, null, 2);

// ---------- Prüfen und Bereinigen ----------
const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const MODES: SliderMode[] = ["forward", "backward", "pingpong"];

/** Gültige Slider übernehmen (laufende Animationen werden nicht fortgesetzt), fehlerhafte Einträge verwerfen. */
export function sanitizeSliders(raw: unknown): Slider[] {
  if (!Array.isArray(raw)) return [];
  const out: Slider[] = [];
  for (const r of raw.slice(0, 200)) {
    if (!isRecord(r) || typeof r.name !== "string" || !r.name || r.name.length > 40 || out.some((s) => s.name === r.name)) continue;
    if (!fin(r.min) || !fin(r.max) || !(r.max > r.min) || !fin(r.step) || r.step < 0 || !fin(r.speed) || r.speed <= 0) continue;
    const mode = MODES.includes(r.mode as SliderMode) ? (r.mode as SliderMode) : "forward";
    const value = fin(r.value) ? Math.min(r.max, Math.max(r.min, r.value)) : r.min;
    out.push({ name: r.name, value, min: r.min, max: r.max, step: r.step, playing: false, speed: r.speed, mode, dir: r.dir === -1 ? -1 : 1 });
  }
  return out;
}

export function sanitizeView(raw: unknown): ViewState | null {
  if (!isRecord(raw)) return null;
  if (!fin(raw.cx) || !fin(raw.cy) || !fin(raw.sx) || !fin(raw.sy) || !(raw.sx > 1e-12) || !(raw.sy > 1e-12) || raw.sx > 1e12 || raw.sy > 1e12) return null;
  if ((raw.xScale !== "linear" && raw.xScale !== "log") || (raw.yScale !== "linear" && raw.yScale !== "log")) return null;
  const str = (x: unknown): string => (typeof x === "string" ? x.slice(0, 24) : "");
  return {
    cx: raw.cx, cy: raw.cy, sx: raw.sx, sy: raw.sy, xScale: raw.xScale, yScale: raw.yScale,
    showGrid: raw.showGrid !== false, gridX: str(raw.gridX), gridY: str(raw.gridY),
  };
}

export type ParseResult = { ok: true; project: Project } | { ok: false; error: string };

/** Format 1 (ein Textblock) → Zeilen mit Kennung r1, r2, … und den bisherigen Farben (nach Zeilennummer). */
function rowsFromV1(src: string): Row[] {
  return src.replace(/\r\n?/g, "\n").split("\n").slice(0, 2000).map((text, i) => ({ id: `r${i + 1}`, text: text.slice(0, 20000), color: PALETTE[i % PALETTE.length] }));
}

const MAX_SRC = 2_000_000;

/** Liest ein Projekt aus Text. Fehlerhafte Teile führen zu einer verständlichen Fehlermeldung, nie zu einer Ausnahme. */
export function parseProject(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Die Datei ist kein gültiges JSON." };
  }
  if (!isRecord(raw) || raw.format !== FORMAT_TAG) return { ok: false, error: "Das ist keine Projektdatei dieser App." };
  if (!fin(raw.version) || !Number.isInteger(raw.version) || raw.version < 1) return { ok: false, error: "Die Projektdatei hat keine gültige Version." };
  if (raw.version > FORMAT_VERSION) return { ok: false, error: `Die Projektdatei stammt aus einer neueren Version (${raw.version}); diese App kennt Version ${FORMAT_VERSION}.` };
  if (!isRecord(raw.data)) return { ok: false, error: "Projektdaten fehlen." };
  const d = raw.data;
  let rows: Row[];
  const v1 = raw.version === 1;
  if (v1) {
    if (typeof d.src !== "string") return { ok: false, error: "Ausdrücke fehlen oder sind kein Text." };
    if (d.src.length > MAX_SRC) return { ok: false, error: "Die Ausdrücke sind zu lang." };
    rows = rowsFromV1(d.src);
  } else {
    const r = sanitizeRows(d.rows);
    if (!r) return { ok: false, error: "Ausdruckszeilen fehlen oder sind keine Liste." };
    rows = r;
  }
  let geo: Construction;
  try {
    geo = d.geo === undefined ? emptyConstruction() : loadConstruction(d.geo);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Geometrie ist fehlerhaft." };
  }
  // Format 1 sprach unbenannte Funktionen über die Zeilennummer an (line-<i>); jetzt über die Zeilenkennung
  if (v1) geo = mapFnKeys(geo, (k) => (/^line-\d+$/.test(k) ? `row:r${Number(k.slice(5)) + 1}` : k));
  const now = new Date().toISOString();
  const created = typeof raw.created === "string" && !Number.isNaN(Date.parse(raw.created)) ? raw.created : now;
  const modified = typeof raw.modified === "string" && !Number.isNaN(Date.parse(raw.modified)) ? raw.modified : created;
  return {
    ok: true,
    project: {
      format: FORMAT_TAG,
      version: FORMAT_VERSION,
      id: typeof raw.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id) ? raw.id : newId(),
      name: cleanName(typeof raw.name === "string" ? raw.name : ""),
      created,
      modified,
      data: { rows, sliders: sanitizeSliders(d.sliders), geo, view: sanitizeView(d.view) },
    },
  };
}

/** Gleicher Inhalt? (für Autosave: nur schreiben, wenn sich etwas geändert hat) */
export const dataKey = (d: ProjectData): string => JSON.stringify(d);

// ---------- LaTeX-Export ----------
/** Ein eigenständiges LaTeX-Dokument mit allen Zeilen als abgesetzte Formeln (und optional den Geometrie-Objekten). */
export function latexDocument(name: string, src: string, geoTex: string[] = []): string {
  const esc = (t: string): string =>
    t.replace(/[\\#$%&_{}~^]/g, (ch) => ({ "\\": "\\textbackslash{}", "~": "\\textasciitilde{}", "^": "\\textasciicircum{}" } as Record<string, string>)[ch] ?? `\\${ch}`);
  const lines = src.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const body = (xs: string[]): string => xs.map((l) => `\\[ ${l} \\]`).join("\n");
  const parts = [
    "\\documentclass[11pt]{article}",
    "\\usepackage[utf8]{inputenc}",
    "\\usepackage[T1]{fontenc}",
    "\\usepackage{amsmath,amssymb}",
    "\\begin{document}",
    `\\section*{${esc(name)}}`,
  ];
  if (lines.length) parts.push("\\subsection*{Ausdrücke}", body(lines));
  if (geoTex.length) parts.push("\\subsection*{Geometrie}", body(geoTex));
  parts.push("\\end{document}", "");
  return parts.join("\n");
}

/** Standardansicht (so startet der Graph); wird nicht als „geänderte Ansicht“ gespeichert. */
export const isDefaultView = (s: ViewState): boolean =>
  s.cx === 0 && s.cy === 0 && s.sx === 50 && s.sy === 50 && s.xScale === "linear" && s.yScale === "linear" && s.showGrid && s.gridX === "" && s.gridY === "";

/** Eindeutiger Name: „Name“, sonst „Name 2“, „Name 3“ … */
export function uniqueName(base: string, taken: string[]): string {
  const b = cleanName(base);
  if (!taken.includes(b)) return b;
  for (let i = 2; ; i++) {
    const n = `${b} ${i}`.slice(0, 84);
    if (!taken.includes(n)) return n;
  }
}
