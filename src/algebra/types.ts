// Gemeinsame Typen der Zusatztools (Rechner-Abschnitte) – ohne UI.

export interface Item {
  latex: string;
  exact: boolean;
  note?: string;
}

/** Kleine Zeichnung (Gaußsche Zahlenebene, Pfeile, Folgenglieder) – wird von `miniplot.ts` in Pixel umgerechnet. */
export interface PlotSpec {
  points: { x: number; y: number; label?: string }[];
  arrows: { x1: number; y1: number; x2: number; y2: number; label?: string }[];
  /** waagerechte Hilfslinien (z. B. Grenzwert einer Folge) */
  hlines: number[];
  /** Kreise um den Ursprung (Radius) */
  circles: number[];
  /** gleicher Maßstab auf beiden Achsen (Zahlenebene, Vektoren) */
  equal: boolean;
  /** Folgenglieder: Punkte nicht beschriften, x-Achse = Index */
  discrete?: boolean;
}

export interface Section {
  title: string;
  items: Item[];
  notes: string[];
  error?: string;
  plot?: PlotSpec;
  /** stammt aus den Zusatztools (komplexe Zahlen, Vektoren, Matrizen, Folgen) */
  extras?: boolean;
  /** Quellzeile (LaTeX), wenn ein Block mehrere Zeilen einzeln auswertet */
  source?: string;
}

export const emptyPlot = (equal: boolean): PlotSpec => ({ points: [], arrows: [], hlines: [], circles: [], equal });

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
