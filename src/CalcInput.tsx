import { useEffect, useRef, useState } from "react";
import { completionsAt, applyCompletion, insertSnippet, type Snippet } from "./editor/complete.ts";
import { CALC_GROUPS, EXAMPLES } from "./editor/calc.ts";

interface Props {
  text: string;
  setText: (t: string) => void;
  /** Beispiel anhängen */
  onExample: (text: string) => void;
  /** Zeilen aus dem Graphen übernehmen (leer = nichts vorhanden) */
  graphLines: string[];
  onImportGraph: () => void;
}

/** LaTeX-Eingabe des Rechners: Bausteine, Befehlsvervollständigung, Beispiele. */
export default function CalcInput({ text, setText, onExample, graphLines, onImportGraph }: Props) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const [caret, setCaret] = useState<number>(text.length);
  const pending = useRef<number | null>(null);
  const comp = completionsAt(text, caret);

  // Cursor nach programmatischem Einfügen setzen (erst nach dem Rendern des neuen Texts)
  useEffect(() => {
    if (pending.current !== null && ref.current) {
      const c = pending.current;
      pending.current = null;
      ref.current.focus();
      ref.current.setSelectionRange(c, c);
      setCaret(c);
    }
  }, [text]);

  const sync = (): void => {
    if (ref.current) setCaret(ref.current.selectionStart);
  };
  const insert = (s: Snippet): void => {
    const el = ref.current;
    const a = el ? el.selectionStart : text.length;
    const b = el ? el.selectionEnd : text.length;
    const r = insertSnippet(text, a, b, s);
    pending.current = r.caret;
    setText(r.text);
  };
  const accept = (name: string): void => {
    if (!comp) return;
    const r = applyCompletion(text, caret, comp.start, name);
    pending.current = r.caret;
    setText(r.text);
  };
  const lines = text.split("\n").length;

  return (
    <div className="calc-input">
      <div className="calc-snippets">
        {CALC_GROUPS.map((g) => (
          <div className="toolgroup" key={g.title}>
            <b>{g.title}</b>
            {g.items.map((s) => (
              <button key={s.label + s.tex} title={s.title} onMouseDown={(e: { preventDefault: () => void }) => e.preventDefault()} onClick={() => insert(s)}>
                {s.label}
              </button>
            ))}
          </div>
        ))}
      </div>
      <textarea
        ref={ref}
        value={text}
        rows={Math.min(24, Math.max(8, lines + 2))}
        spellCheck={false}
        placeholder={"Eine Aufgabe pro Zeile, Leerzeile trennt Aufgaben.\nBeispiel:  x^2-5x+6=0"}
        onChange={(e: { target: { value: string; selectionStart: number } }) => {
          setText(e.target.value);
          setCaret(e.target.selectionStart);
        }}
        onKeyUp={sync}
        onClick={sync}
        onKeyDown={(e: { key: string; preventDefault: () => void; shiftKey: boolean }) => {
          if (e.key === "Tab" && comp && !e.shiftKey) {
            e.preventDefault();
            accept(comp.items[0]);
          }
        }}
      />
      {comp && (
        <div className="calc-complete">
          <span className="note">Tab = erster Vorschlag:</span>
          {comp.items.map((n) => (
            <button key={n} onMouseDown={(e: { preventDefault: () => void }) => e.preventDefault()} onClick={() => accept(n)}>
              \{n}
            </button>
          ))}
        </div>
      )}
      <div className="calc-examples">
        <b>Beispiele</b>
        {EXAMPLES.map((x) => (
          <button key={x.label} title={x.title} onClick={() => onExample(x.text)}>
            {x.label}
          </button>
        ))}
      </div>
      <div className="calc-actions">
        <button onClick={onImportGraph} disabled={graphLines.length === 0} title="Alle Zeilen aus dem Ausdruckspanel des Graphen anhängen">
          Zeilen aus dem Graphen übernehmen ({graphLines.length})
        </button>
        <button onClick={() => setText("")} disabled={text === ""}>Leeren</button>
      </div>
      <p className="note calc-hint">
        Eine Aufgabe pro Zeile · <b>Leerzeile</b> trennt Aufgaben · mehrere Gleichungen in einem Block = Gleichungssystem ·{" "}
        <code>f(x)=…</code> definiert eine Funktion, <code>a:=…</code> eine Konstante (gelten weiter unten) · Ungleichungen mit <code>\le</code>, <code>&lt;</code>, <code>1&lt;x&lt;5</code> ·{" "}
        <code>\</code>+Buchstaben vervollständigt Befehle.
      </p>
    </div>
  );
}
