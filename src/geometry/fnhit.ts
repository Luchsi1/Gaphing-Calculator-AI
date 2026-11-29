// Treffererkennung für Funktionsgraphen (für die Geometrie-Werkzeuge im Graphen).
import { type View, xFromPx, yToPx } from "../graph/viewport.ts";
import type { PlotItem } from "../graph/items.ts";

const distToSeg = (px: number, py: number, a: [number, number], b: [number, number]): number => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2));
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
};

/** Explizite Funktion unter dem Zeiger (Abstand ≤ tol Pixel, auch bei steilen Kurven) samt x der nächsten Stelle. */
export function hitFunction(items: PlotItem[], v: View, px: number, py: number, tol = 9): { key: string; x: number } | null {
  let best: { key: string; x: number } | null = null;
  let bd = tol;
  for (const it of items) {
    if (it.kind !== "explicit" || !it.key || !it.probe) continue;
    let prev: [number, number] | null = null;
    for (let d = -tol; d <= tol + 1e-9; d += tol / 4) {
      const x = xFromPx(v, px + d);
      let y = NaN;
      try {
        y = it.probe(x);
      } catch {
        /* undefiniert */
      }
      const qy = yToPx(v, y);
      if (!Number.isFinite(qy)) {
        prev = null;
        continue;
      }
      const q: [number, number] = [px + d, qy];
      const dist = prev ? distToSeg(px, py, prev, q) : Math.hypot(px - q[0], py - q[1]);
      if (dist < bd) {
        bd = dist;
        best = { key: it.key, x };
      }
      prev = q;
    }
  }
  return best;
}
