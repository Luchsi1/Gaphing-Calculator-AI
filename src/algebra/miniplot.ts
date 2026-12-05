// Pixel-Layout für die kleinen Zeichnungen im Rechner (Zahlenebene, Vektorpfeile, Folgenglieder) – ohne UI.
import type { PlotSpec } from "./types.ts";

export type PItem =
  | { k: "line"; x1: number; y1: number; x2: number; y2: number; cls: "grid" | "axis" | "arrow" | "hline" }
  | { k: "circle"; cx: number; cy: number; r: number; cls: "unit" | "dot" }
  | { k: "text"; x: number; y: number; text: string; anchor: "start" | "middle" | "end" };

export interface Layout {
  width: number;
  height: number;
  items: PItem[];
}

/** „Schöner“ Tickabstand 1·10ⁿ, 2·10ⁿ oder 5·10ⁿ. */
export function niceStep(range: number, target = 5): number {
  if (!(range > 0) || !Number.isFinite(range)) return 1;
  const raw = range / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / mag;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag;
}

const fmt = (v: number, step: number): string => {
  const digits = Math.max(0, -Math.floor(Math.log10(step)) + (step < 1 ? 0 : 0));
  const s = Math.abs(v) < step * 1e-9 ? "0" : v.toFixed(Math.min(6, digits));
  return s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
};

export function layoutPlot(spec: PlotSpec, width = 380, height = 260, pad = 30): Layout {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of spec.points) (xs.push(p.x), ys.push(p.y));
  for (const a of spec.arrows) (xs.push(a.x1, a.x2), ys.push(a.y1, a.y2));
  for (const r of spec.circles) (xs.push(-r, r), ys.push(-r, r));
  for (const h of spec.hlines) ys.push(h);
  if (xs.length === 0) xs.push(0, 1);
  if (ys.length === 0) ys.push(0, 1);
  let x0 = Math.min(...xs);
  let x1 = Math.max(...xs);
  let y0 = Math.min(...ys);
  let y1 = Math.max(...ys);
  if (spec.discrete) {
    x0 -= 0.5;
    x1 += 0.5;
    if (y0 > 0 && y1 - y0 > 0.2 * Math.abs(y1)) y0 = 0;
    if (y1 < 0 && y1 - y0 > 0.2 * Math.abs(y0)) y1 = 0;
  } else {
    x0 = Math.min(x0, 0);
    x1 = Math.max(x1, 0);
    y0 = Math.min(y0, 0);
    y1 = Math.max(y1, 0);
  }
  if (x1 - x0 < 1e-9) (x0 -= 1, x1 += 1);
  if (y1 - y0 < 1e-9) (y0 -= 1, y1 += 1);
  const mx = (x1 - x0) * 0.1;
  const my = (y1 - y0) * 0.1;
  x0 -= mx;
  x1 += mx;
  y0 -= my;
  y1 += my;

  const w = width - 2 * pad;
  const h = height - 2 * pad;
  let sx = w / (x1 - x0);
  let sy = h / (y1 - y0);
  if (spec.equal) {
    const s = Math.min(sx, sy);
    const cxm = (x0 + x1) / 2;
    const cym = (y0 + y1) / 2;
    sx = sy = s;
    x0 = cxm - w / (2 * s);
    x1 = cxm + w / (2 * s);
    y0 = cym - h / (2 * s);
    y1 = cym + h / (2 * s);
  }
  const X = (v: number): number => pad + (v - x0) * sx;
  const Y = (v: number): number => height - pad - (v - y0) * sy;

  const items: PItem[] = [];
  const stepX = niceStep(x1 - x0, 6);
  const stepY = niceStep(y1 - y0, 5);
  const axisY = y0 <= 0 && y1 >= 0 ? Y(0) : height - pad;
  const axisX = x0 <= 0 && x1 >= 0 ? X(0) : pad;

  for (let v = Math.ceil(x0 / stepX) * stepX; v <= x1 + 1e-9; v += stepX) {
    const px = X(v);
    items.push({ k: "line", x1: px, y1: pad, x2: px, y2: height - pad, cls: "grid" });
    if (Math.abs(v) > stepX * 1e-9 || !(x0 <= 0 && x1 >= 0 && y0 <= 0 && y1 >= 0)) {
      items.push({ k: "text", x: px, y: Math.min(height - 6, axisY + 13), text: fmt(v, stepX), anchor: "middle" });
    }
  }
  for (let v = Math.ceil(y0 / stepY) * stepY; v <= y1 + 1e-9; v += stepY) {
    const py = Y(v);
    items.push({ k: "line", x1: pad, y1: py, x2: width - pad, y2: py, cls: "grid" });
    if (Math.abs(v) > stepY * 1e-9) items.push({ k: "text", x: Math.max(4, axisX - 4), y: py + 3, text: fmt(v, stepY), anchor: "end" });
  }
  if (y0 <= 0 && y1 >= 0) items.push({ k: "line", x1: pad, y1: Y(0), x2: width - pad, y2: Y(0), cls: "axis" });
  if (x0 <= 0 && x1 >= 0) items.push({ k: "line", x1: X(0), y1: pad, x2: X(0), y2: height - pad, cls: "axis" });
  for (const r of spec.circles) items.push({ k: "circle", cx: X(0), cy: Y(0), r: r * sx, cls: "unit" });
  for (const v of spec.hlines) items.push({ k: "line", x1: pad, y1: Y(v), x2: width - pad, y2: Y(v), cls: "hline" });
  for (const a of spec.arrows) {
    const ax = X(a.x1);
    const ay = Y(a.y1);
    const bx = X(a.x2);
    const by = Y(a.y2);
    items.push({ k: "line", x1: ax, y1: ay, x2: bx, y2: by, cls: "arrow" });
    const len = Math.hypot(bx - ax, by - ay);
    if (len > 6) {
      const ux = (bx - ax) / len;
      const uy = (by - ay) / len;
      const hl = Math.min(10, len * 0.4);
      for (const s of [1, -1]) {
        const hx = bx - hl * (ux * Math.cos(0.45) - s * uy * Math.sin(0.45));
        const hy = by - hl * (uy * Math.cos(0.45) + s * ux * Math.sin(0.45));
        items.push({ k: "line", x1: bx, y1: by, x2: hx, y2: hy, cls: "arrow" });
      }
    }
  }
  for (const p of spec.points) items.push({ k: "circle", cx: X(p.x), cy: Y(p.y), r: spec.discrete ? 2.6 : 3.2, cls: "dot" });
  return { width, height, items };
}
