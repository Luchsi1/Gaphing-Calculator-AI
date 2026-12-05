import { useEffect, useMemo, useState } from "react";
import Tex from "./Tex.tsx";
import SolveSections from "./SolveSections.tsx";
import CalcInput from "./CalcInput.tsx";
import { computeWorksheet, type BlockResult, type LineError } from "./analysis/worksheet.ts";
import { appendBlock } from "./editor/calc.ts";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function ErrorLine({ e }: { e: LineError }) {
  const pos = e.pos !== undefined ? Math.max(0, Math.min(e.pos, e.text.length)) : null;
  return (
    <div className="calc-error">
      <div>
        <b>Zeile {e.line}:</b> {e.message}
        {pos !== null ? ` (Position ${pos + 1})` : ""}
      </div>
      {pos !== null && (
        <pre className="err-src">
          {e.text}
          {"\n"}
          {" ".repeat(pos)}^
        </pre>
      )}
    </div>
  );
}

function BlockCard({ block, index }: { block: BlockResult; index: number }) {
  return (
    <article className="calc-card">
      <header className="calc-q">
        <span className="calc-no" title={`ab Zeile ${block.startLine}`}>{index + 1}</span>
        <div className="calc-q-lines">
          {block.lines.map((l, i) => (
            <div key={i}>
              <Tex latex={l} inline />
            </div>
          ))}
        </div>
      </header>
      {block.errors.map((e, i) => (
        <ErrorLine key={i} e={e} />
      ))}
      <SolveSections sections={block.sections} />
    </article>
  );
}

/** Rechner: eigene LaTeX-Eingabe (mehrere Aufgaben, Definitionen), live ausgewertet. */
export default function CalcView({ text, setText, graphSrc }: { text: string; setText: (t: string) => void; graphSrc: string }) {
  const [lo, setLo] = useState<string>("-10");
  const [hi, setHi] = useState<string>("10");
  const range = useMemo<[number, number]>(() => {
    const a = Number(lo.replace(",", "."));
    const b = Number(hi.replace(",", "."));
    return Number.isFinite(a) && Number.isFinite(b) && a < b ? [a, b] : [-10, 10];
  }, [lo, hi]);
  const rangeBad = !(Number.isFinite(Number(lo.replace(",", "."))) && Number.isFinite(Number(hi.replace(",", "."))) && Number(lo.replace(",", ".")) < Number(hi.replace(",", ".")));

  // Auswertung kurz nach der letzten Eingabe (nicht bei jedem Tastendruck)
  const [shown, setShown] = useState<string>(text);
  useEffect(() => {
    const t = setTimeout(() => setShown(text), 250);
    return () => clearTimeout(t);
  }, [text]);

  const result = useMemo(() => {
    try {
      return { blocks: computeWorksheet(shown, range), crash: null as string | null };
    } catch (e) {
      return { blocks: [] as BlockResult[], crash: messageOf(e) };
    }
  }, [shown, range]);

  const graphLines = useMemo(() => graphSrc.split("\n").map((l) => l.trim()).filter(Boolean), [graphSrc]);

  return (
    <div className="calc2">
      <div className="calc-left">
        <CalcInput
          text={text}
          setText={setText}
          onExample={(t) => setText(appendBlock(text, t))}
          graphLines={graphLines}
          onImportGraph={() => setText(appendBlock(text, graphLines.join("\n")))}
        />
        <div className="calc-range">
          <span className="note" title="Gleichungen ohne Formel (z. B. ln x = x − 5) werden numerisch in diesem Bereich gesucht. Findet sich dort nichts, wird der Bereich automatisch erweitert.">
            Suchbereich für numerische Lösungen: x von
          </span>
          <input className="num" value={lo} onChange={(e: { target: { value: string } }) => setLo(e.target.value)} />
          <span className="note">bis</span>
          <input className="num" value={hi} onChange={(e: { target: { value: string } }) => setHi(e.target.value)} />
          {rangeBad && <span className="error">ungültig – es gilt [−10, 10]</span>}
        </div>
      </div>
      <div className="calc-right">
        {shown !== text && <p className="note">rechnet …</p>}
        {result.crash && <p className="error">Interner Fehler bei der Auswertung: {result.crash}</p>}
        {!result.crash && result.blocks.length === 0 && (
          <div className="calc-empty">
            <p>Noch nichts zu rechnen.</p>
            <p className="note">Links eine Aufgabe in LaTeX eingeben – oder ein Beispiel anklicken. Ergebnisse erscheinen sofort.</p>
          </div>
        )}
        {result.blocks.map((b, i) => (
          <BlockCard key={b.key} block={b} index={i} />
        ))}
      </div>
    </div>
  );
}
