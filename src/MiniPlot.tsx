import { useMemo } from "react";
import type { PlotSpec } from "./algebra/types.ts";
import { layoutPlot } from "./algebra/miniplot.ts";

/** Kleine Zeichnung (Zahlenebene, Vektoren, Folgenglieder) als SVG. */
export default function MiniPlot({ spec }: { spec: PlotSpec }) {
  const layout = useMemo(() => layoutPlot(spec), [spec]);
  return (
    <svg className="miniplot" viewBox={`0 0 ${layout.width} ${layout.height}`} width={layout.width} height={layout.height} role="img">
      {layout.items.map((it, i) =>
        it.k === "line" ? (
          <line key={i} className={`mp-${it.cls}`} x1={it.x1} y1={it.y1} x2={it.x2} y2={it.y2} />
        ) : it.k === "circle" ? (
          <circle key={i} className={`mp-${it.cls}`} cx={it.cx} cy={it.cy} r={it.r} />
        ) : (
          <text key={i} className="mp-text" x={it.x} y={it.y} textAnchor={it.anchor}>{it.text}</text>
        )
      )}
    </svg>
  );
}
