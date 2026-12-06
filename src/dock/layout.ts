// Anordnung der Seitenleiste rechts: eine Spalte aus Kacheln, jede Kachel zeigt ein Panel.
// Reine Logik ohne UI (mit Tests). Neue Panels brauchen hier nichts: sie werden nur in der Panel-Liste der Oberfläche eingetragen.

export interface DockLayout {
  /** Seitenleiste ausgeklappt */
  open: boolean;
  /** Breite in Pixeln */
  width: number;
  /** Panel-Kennungen von oben nach unten; jede höchstens einmal, mindestens eine */
  tiles: string[];
}

export const MIN_WIDTH = 260;
export const MAX_WIDTH = 720;
export const DEFAULT_WIDTH = 340;

export const clampWidth = (w: number): number =>
  Number.isFinite(w) ? Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(w))) : DEFAULT_WIDTH;

/** Standard: ausgeklappt, erstes Panel in einer Kachel. */
export function defaultLayout(ids: string[], first?: string): DockLayout {
  const start = first && ids.includes(first) ? first : ids[0];
  return { open: true, width: DEFAULT_WIDTH, tiles: start === undefined ? [] : [start] };
}

/**
 * Beliebige (z. B. gespeicherte) Daten in eine gültige Anordnung bringen:
 * unbekannte und doppelte Panels fallen weg, ohne Kachel gilt der Standard.
 */
export function sanitizeLayout(raw: unknown, ids: string[], first?: string): DockLayout {
  const base = defaultLayout(ids, first);
  if (typeof raw !== "object" || raw === null) return base;
  const r = raw as Record<string, unknown>;
  const tiles: string[] = [];
  if (Array.isArray(r.tiles)) {
    for (const t of r.tiles) if (typeof t === "string" && ids.includes(t) && !tiles.includes(t)) tiles.push(t);
  }
  return {
    open: typeof r.open === "boolean" ? r.open : base.open,
    width: typeof r.width === "number" ? clampWidth(r.width) : base.width,
    tiles: tiles.length > 0 ? tiles : base.tiles,
  };
}

export const sameLayout = (a: DockLayout, b: DockLayout): boolean =>
  a.open === b.open && a.width === b.width && a.tiles.length === b.tiles.length && a.tiles.every((t, i) => t === b.tiles[i]);

/** Kachel `i` zeigt Panel `id`. Zeigt eine andere Kachel es schon, tauschen die beiden die Plätze. */
export function assignTile(l: DockLayout, i: number, id: string, ids: string[]): DockLayout {
  if (i < 0 || i >= l.tiles.length || !ids.includes(id) || l.tiles[i] === id) return l;
  const tiles = l.tiles.slice();
  const j = tiles.indexOf(id);
  if (j >= 0) tiles[j] = tiles[i];
  tiles[i] = id;
  return { ...l, tiles };
}

/** Neue Kachel unten mit dem ersten Panel, das noch nicht gezeigt wird (keins übrig: unverändert). */
export function addTile(l: DockLayout, ids: string[]): DockLayout {
  const free = ids.find((id) => !l.tiles.includes(id));
  return free === undefined ? l : { ...l, tiles: [...l.tiles, free] };
}

/** Kachel schließen; die letzte verbleibende Kachel schließen heißt: Seitenleiste einklappen (Kachel bleibt für später). */
export function closeTile(l: DockLayout, i: number): DockLayout {
  if (i < 0 || i >= l.tiles.length) return l;
  if (l.tiles.length === 1) return { ...l, open: false };
  return { ...l, tiles: l.tiles.filter((_, k) => k !== i) };
}

/** Seitenleiste öffnen und dafür sorgen, dass Panel `id` sichtbar ist (sonst ersetzt es die unterste Kachel). */
export function reveal(l: DockLayout, id: string, ids: string[]): DockLayout {
  if (!ids.includes(id)) return l;
  if (l.tiles.includes(id)) return l.open ? l : { ...l, open: true };
  return { ...l, open: true, tiles: [...l.tiles.slice(0, -1), id] };
}

export const isShown = (l: DockLayout, id: string): boolean => l.open && l.tiles.includes(id);
