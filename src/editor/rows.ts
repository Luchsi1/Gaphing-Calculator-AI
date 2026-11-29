// Ausdruckszeilen als eigene Objekte mit stabiler Kennung (Farbe, Ausblenden, Notiz) und Verlauf für Rückgängig/Wiederholen.
// Reine Logik, ohne Oberfläche. Die Kennung bleibt beim Umsortieren erhalten – darauf beziehen sich Geometrie-Objekte.

import { PALETTE } from "../graph/model.ts";

export { PALETTE };
export const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const MAX_ROWS = 2000;
export const MAX_TEXT = 20000;

export interface Row {
  id: string;
  /** LaTeX-Quelltext, einzeilig */
  text: string;
  hidden?: boolean;
  /** #rrggbb; ohne Angabe bestimmt die Zeilennummer die Farbe */
  color?: string;
  note?: string;
}

const oneLine = (t: string): string => t.replace(/[\r\n\u2028\u2029]+/g, " ");

/** Nächste freie Kennung `r<Zahl>` (größte vorhandene + 1, damit Kennungen nie wiederverwendet werden, solange die Zeile da ist). */
export function freeId(rows: readonly Row[]): string {
  let max = 0;
  for (const r of rows) {
    const m = /^r(\d+)$/.exec(r.id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `r${max + 1}`;
}

/** Erste Palettenfarbe, die noch keine Zeile hat; sonst reihum. */
export function nextColor(rows: readonly Row[]): string {
  const used = new Set(rows.map((r) => (r.color ?? "").toLowerCase()));
  return PALETTE.find((c) => !used.has(c)) ?? PALETTE[rows.length % PALETTE.length];
}

export function makeRow(rows: readonly Row[], text = ""): Row {
  return { id: freeId(rows), text: oneLine(text), color: nextColor(rows) };
}

/** Zeilen aus Text; Kennung, Farbe, Ausblenden und Notiz bleiben nach Position erhalten (neue Zeilen bekommen neue). */
export function rowsFromText(text: string, prev: readonly Row[] = []): Row[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: Row[] = [];
  lines.forEach((line, i) => {
    const p = prev[i];
    if (p) out.push({ ...p, text: line });
    else out.push(makeRow([...prev, ...out], line));
  });
  return out.slice(0, MAX_ROWS);
}

/** Quelltext für die Auswertung: ausgeblendete Zeilen werden leer, damit die Zeilennummern stimmen. */
export const sourceOf = (rows: readonly Row[]): string => rows.map((r) => (r.hidden ? "" : r.text)).join("\n");

/** Alle Zeilen als Text (für die Quelltext-Ansicht). */
export const plainText = (rows: readonly Row[]): string => rows.map((r) => r.text).join("\n");

const indexOf = (rows: readonly Row[], id: string): number => rows.findIndex((r) => r.id === id);

export function insertAfter(rows: readonly Row[], index: number, text = ""): { rows: Row[]; id: string } {
  const row = makeRow(rows, text);
  const at = Math.min(Math.max(index + 1, 0), rows.length);
  return { rows: [...rows.slice(0, at), row, ...rows.slice(at)], id: row.id };
}

/** Entfernt eine Zeile; es bleibt immer mindestens eine (leere) Zeile. */
export function removeAt(rows: readonly Row[], index: number): Row[] {
  if (index < 0 || index >= rows.length) return [...rows];
  const rest = rows.filter((_, i) => i !== index);
  return rest.length ? rest : [makeRow([], "")];
}

export function duplicateAt(rows: readonly Row[], index: number): { rows: Row[]; id: string } {
  const src = rows[index];
  if (!src) return { rows: [...rows], id: "" };
  const copy: Row = { ...src, id: freeId(rows), color: nextColor(rows) };
  return { rows: [...rows.slice(0, index + 1), copy, ...rows.slice(index + 1)], id: copy.id };
}

export function moveRow(rows: readonly Row[], from: number, to: number): Row[] {
  if (from < 0 || from >= rows.length) return [...rows];
  const t = Math.min(Math.max(to, 0), rows.length - 1);
  if (t === from) return [...rows];
  const out = [...rows];
  const [r] = out.splice(from, 1);
  out.splice(t, 0, r);
  return out;
}

const patch = (rows: readonly Row[], id: string, f: (r: Row) => Row): Row[] => rows.map((r) => (r.id === id ? f(r) : r));
export const setText = (rows: readonly Row[], id: string, text: string): Row[] => patch(rows, id, (r) => ({ ...r, text: oneLine(text).slice(0, MAX_TEXT) }));
export const toggleHidden = (rows: readonly Row[], id: string): Row[] => patch(rows, id, (r) => ({ ...r, hidden: r.hidden ? undefined : true }));
export const setColor = (rows: readonly Row[], id: string, color: string): Row[] => (COLOR_RE.test(color) ? patch(rows, id, (r) => ({ ...r, color: color.toLowerCase() })) : [...rows]);
export const setNote = (rows: readonly Row[], id: string, note: string): Row[] => patch(rows, id, (r) => ({ ...r, note: note ? note.slice(0, 2000) : undefined }));
export { indexOf as rowIndex };

// ---------- Prüfen (Laden aus Dateien) ----------
const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** Gültige Zeilen übernehmen; fehlerhafte Einträge werden verworfen, doppelte Kennungen erneuert. Null, wenn `raw` keine Liste ist. */
export function sanitizeRows(raw: unknown): Row[] | null {
  if (!Array.isArray(raw)) return null;
  const out: Row[] = [];
  const ids = new Set<string>();
  for (const r of raw.slice(0, MAX_ROWS)) {
    if (!isRecord(r) || typeof r.text !== "string") continue;
    let id = typeof r.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(r.id) && !ids.has(r.id) ? r.id : "";
    if (!id) {
      id = freeId([...out, ...[...ids].map((x) => ({ id: x, text: "" }))]);
      // freeId kennt nur r<Zahl>; bei Kollision weiter hochzählen
      while (ids.has(id)) id = `${id}x`;
    }
    ids.add(id);
    out.push({
      id,
      text: oneLine(r.text).slice(0, MAX_TEXT),
      ...(r.hidden === true ? { hidden: true } : {}),
      ...(typeof r.color === "string" && COLOR_RE.test(r.color) ? { color: r.color.toLowerCase() } : {}),
      ...(typeof r.note === "string" && r.note ? { note: r.note.slice(0, 2000) } : {}),
    });
  }
  return out.length ? out : [makeRow([], "")];
}

// ---------- Verlauf ----------
export interface RowsHistory {
  past: Row[][];
  present: Row[];
  future: Row[][];
  /** Schlüssel der letzten Tipp-Änderung (zum Zusammenfassen) und deren Zeitpunkt */
  lastKey: string | null;
  lastAt: number;
}

const LIMIT = 200;
export const COALESCE_MS = 1200;

export const initRows = (rows: Row[]): RowsHistory => ({ past: [], present: rows.length ? rows : [makeRow([], "")], future: [], lastKey: null, lastAt: 0 });

/** Neuer Zustand als eigener Schritt. */
export function commitRows(h: RowsHistory, rows: Row[]): RowsHistory {
  if (rows === h.present) return h;
  return { past: [...h.past, h.present].slice(-LIMIT), present: rows, future: [], lastKey: null, lastAt: 0 };
}

/** Tipp-Änderung: Änderungen mit gleichem Schlüssel kurz nacheinander ergeben nur einen Rückgängig-Schritt. */
export function editRows(h: RowsHistory, rows: Row[], key: string, now: number): RowsHistory {
  if (rows === h.present) return h;
  if (h.lastKey === key && now - h.lastAt < COALESCE_MS) return { ...h, present: rows, future: [], lastAt: now };
  return { past: [...h.past, h.present].slice(-LIMIT), present: rows, future: [], lastKey: key, lastAt: now };
}

export function undoRows(h: RowsHistory): RowsHistory {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], lastKey: null, lastAt: 0 };
}

export function redoRows(h: RowsHistory): RowsHistory {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), lastKey: null, lastAt: 0 };
}
