import { useCallback, useEffect, useState } from "react";
import {
  type DockLayout, assignTile, addTile, closeTile, reveal, clampWidth, sanitizeLayout, sameLayout,
} from "./layout.ts";

function load(key: string, ids: string[], first: string | undefined): DockLayout {
  let raw: unknown = null;
  try {
    const t = window.localStorage.getItem(key);
    if (t) raw = JSON.parse(t);
  } catch {
    /* kein Speicher oder beschädigt: Standard */
  }
  return sanitizeLayout(raw, ids, first);
}

/**
 * Anordnung der Seitenleiste mit Speicherung im `localStorage` (gehört zur App, nicht zum Projekt).
 * `ids` sind die gerade verfügbaren Panels; ändern sie sich, wird die Anordnung angepasst.
 */
export function useDockLayout(key: string, ids: string[], first?: string) {
  const sig = ids.join("|");
  const [layout, setLayout] = useState<DockLayout>(() => load(key, ids, first));

  useEffect(() => {
    setLayout((l) => {
      const n = sanitizeLayout(l, ids, first);
      return sameLayout(l, n) ? l : n;
    });
    // nur wenn sich die Panel-Liste ändert
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(layout));
    } catch {
      /* Speichern ist nur eine Annehmlichkeit */
    }
  }, [key, layout]);

  const setOpen = useCallback((open: boolean) => setLayout((l) => (l.open === open ? l : { ...l, open })), []);
  const setWidth = useCallback((w: number) => setLayout((l) => (l.width === clampWidth(w) ? l : { ...l, width: clampWidth(w) })), []);
  const assign = useCallback((i: number, id: string) => setLayout((l) => assignTile(l, i, id, ids)), [sig]);
  const add = useCallback(() => setLayout((l) => addTile(l, ids)), [sig]);
  const close = useCallback((i: number) => setLayout((l) => closeTile(l, i)), []);
  const show = useCallback((id: string) => setLayout((l) => reveal(l, id, ids)), [sig]);

  return { layout, setOpen, setWidth, assign, add, close, show };
}

export type DockApi = ReturnType<typeof useDockLayout>;
