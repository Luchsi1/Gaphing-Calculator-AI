import { useState } from "react";
import Tex from "./Tex.tsx";
import MiniPlot from "./MiniPlot.tsx";
import type { Section } from "./analysis/sections.ts";
import { copyText } from "./project/files.ts";

const Badge = ({ exact }: { exact: boolean }) => (
  <span className={exact ? "badge exact" : "badge approx"}>{exact ? "exakt" : "Näherung"}</span>
);

function CopyButton({ latex }: { latex: string }) {
  const [done, setDone] = useState<boolean>(false);
  return (
    <button
      className="copy-btn"
      title="LaTeX kopieren"
      onClick={() => {
        void copyText(latex).then((ok) => {
          setDone(ok);
          setTimeout(() => setDone(false), 1200);
        });
      }}
    >
      {done ? "✓" : "⧉"}
    </button>
  );
}

const isDefinition = (title: string): boolean => title === "Funktion definiert" || title === "Konstante definiert";

/** Abschnitte des Rechners: Gleichungen, Ungleichungen, Systeme, Ausdrücke, komplexe Zahlen, Vektoren, Matrizen, Folgen. */
export default function SolveSections({ sections }: { sections: Section[] }) {
  return (
    <>
      {sections.map((s, i) => (
        <section key={i} className={isDefinition(s.title) ? "sec-def" : ""}>
          <h2>{s.title}</h2>
          {s.source && (
            <div className="sec-source">
              <Tex latex={s.source} inline />
            </div>
          )}
          {s.error && <p className="error">{s.error}</p>}
          {s.items.map((it, j) => (
            <div key={j} className="solution">
              <Tex latex={it.latex} inline /> <Badge exact={it.exact} />
              {it.note && <span className="note"> {it.note}</span>}
              <CopyButton latex={it.latex} />
            </div>
          ))}
          {s.plot && <MiniPlot spec={s.plot} />}
          {s.notes.map((n, j) => (
            <p className="note" key={j}>{n}</p>
          ))}
        </section>
      ))}
    </>
  );
}
