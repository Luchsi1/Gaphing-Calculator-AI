import { useEffect, useRef, useState } from "react";
import Tex from "./Tex.tsx";
import type { LineInfo } from "./graph/model.ts";
import {
  type RowsHistory, insertAfter, removeAt, duplicateAt, moveRow, setText, toggleHidden, setColor, setNote, rowsFromText,
  plainText, commitRows, editRows, undoRows, redoRows, makeRow, PALETTE,
} from "./editor/rows.ts";
import { type Template, SNIPPETS, completionsAt, applyCompletion, insertSnippet } from "./editor/complete.ts";

interface Props {
  hist: RowsHistory;
  setHist: (f: (h: RowsHistory) => RowsHistory) => void;
  /** Auswertung je Zeile (gleiche Reihenfolge wie die Zeilen) */
  lines: LineInfo[];
  onAddSliders: (names: string[]) => void;
}

// Nur die benutzten Teile der Ereignisse (kompatibel mit den React-Ereignistypen)
interface KeyEv {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  preventDefault: () => void;
  currentTarget: HTMLInputElement;
}
interface PasteEv {
  clipboardData: { getData: (type: string) => string };
  preventDefault: () => void;
  currentTarget: HTMLInputElement;
}
interface PtrEv {
  pointerId: number;
  clientY: number;
  preventDefault: () => void;
  currentTarget: HTMLSpanElement;
}

interface Suggest {
  rowId: string;
  start: number;
  caret: number;
  items: string[];
  index: number;
}

/**
 * Ausdruckseditor: jede Zeile ist ein eigenes Objekt (Quelltext, Vorschau, Farbe, Ausblenden, Notiz).
 * Enter = neue Zeile, Rückschritt in leerer Zeile = löschen, Alt+↑/↓ = verschieben, Ziehen am Griff = umsortieren,
 * `\`-Befehle werden vervollständigt (Tab/Enter), Bausteinleiste fügt an der Cursorposition ein.
 */
export default function ExprEditor({ hist, setHist, lines, onAddSliders }: Props) {
  const rows = hist.present;
  const [bulk, setBulk] = useState<boolean>(false);
  const [openNotes, setOpenNotes] = useState<string[]>([]);
  const [suggest, setSuggest] = useState<Suggest | null>(null);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const items = useRef<Record<string, HTMLLIElement | null>>({});
  const lastFocus = useRef<string | null>(null);
  const pending = useRef<{ id: string; caret: number } | null>(null);
  const [focusTick, setFocusTick] = useState<number>(0);

  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  /** Fokus (und Cursor) nach dem nächsten Rendern setzen */
  const focusLater = (id: string, caret: number | "end" = "end"): void => {
    pending.current = { id, caret: caret === "end" ? Number.MAX_SAFE_INTEGER : caret };
    setFocusTick((n) => n + 1);
  };
  useEffect(() => {
    const p = pending.current;
    if (!p) return;
    const el = inputs.current[p.id];
    if (!el) return;
    pending.current = null;
    el.focus();
    const c = Math.min(p.caret, el.value.length);
    el.setSelectionRange(c, c);
  }, [focusTick, rows]);

  const edit = (id: string, value: string): void => setHist((h) => editRows(h, setText(h.present, id, value), `t:${id}`, Date.now()));
  const commit = (next: typeof rows): void => setHist((h) => commitRows(h, next));
  const indexOfId = (id: string): number => rowsRef.current.findIndex((r) => r.id === id);

  const updateSuggest = (id: string, value: string, caret: number): void => {
    const c = completionsAt(value, caret);
    setSuggest(c ? { rowId: id, start: c.start, caret, items: c.items, index: 0 } : null);
  };

  const accept = (name: string): void => {
    const s = suggest;
    if (!s) return;
    const row = rowsRef.current.find((r) => r.id === s.rowId);
    if (!row) return;
    const r = applyCompletion(row.text, s.caret, s.start, name);
    commit(setText(rowsRef.current, s.rowId, r.text));
    setSuggest(null);
    focusLater(s.rowId, r.caret);
  };

  const addRowAfter = (index: number): void => {
    const r = insertAfter(rowsRef.current, index);
    commit(r.rows);
    focusLater(r.id);
  };

  const onKey = (e: KeyEv, id: string): void => {
    const i = indexOfId(id);
    const el = e.currentTarget;
    if (suggest && suggest.rowId === id) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const n = suggest.items.length;
        setSuggest({ ...suggest, index: (suggest.index + (e.key === "ArrowDown" ? 1 : n - 1)) % n });
        return;
      }
      if (e.key === "Tab" || e.key === "Enter") {
        e.preventDefault();
        accept(suggest.items[suggest.index]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSuggest(null);
        return;
      }
    }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === "z" || e.key === "Z")) {
      e.preventDefault();
      setHist(e.shiftKey ? redoRows : undoRows);
    } else if (mod && (e.key === "y" || e.key === "Y")) {
      e.preventDefault();
      setHist(redoRows);
    } else if (e.key === "Enter") {
      e.preventDefault();
      addRowAfter(i);
    } else if (e.key === "Backspace" && el.value === "" && rowsRef.current.length > 1) {
      e.preventDefault();
      const next = removeAt(rowsRef.current, i);
      commit(next);
      focusLater(next[Math.max(0, i - 1)].id);
    } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      const to = i + (e.key === "ArrowUp" ? -1 : 1);
      if (to >= 0 && to < rowsRef.current.length) {
        commit(moveRow(rowsRef.current, i, to));
        focusLater(id, el.selectionStart ?? "end");
      }
    } else if (e.key === "ArrowUp" && i > 0) {
      e.preventDefault();
      focusLater(rowsRef.current[i - 1].id, el.selectionStart ?? "end");
    } else if (e.key === "ArrowDown" && i < rowsRef.current.length - 1) {
      e.preventDefault();
      focusLater(rowsRef.current[i + 1].id, el.selectionStart ?? "end");
    }
  };

  const onPaste = (e: PasteEv, id: string): void => {
    const text = e.clipboardData.getData("text");
    if (!/[\r\n]/.test(text)) return;
    // mehrzeiliger Text: eine Zeile pro Zeile einfügen
    e.preventDefault();
    const el = e.currentTarget;
    const cur = rowsRef.current;
    const i = indexOfId(id);
    const a = el.selectionStart ?? el.value.length;
    const b = el.selectionEnd ?? a;
    const parts = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
    const first = el.value.slice(0, a) + parts[0];
    const last = parts[parts.length - 1] + el.value.slice(b);
    let next = setText(cur, id, parts.length === 1 ? first + el.value.slice(b) : first);
    let at = i;
    for (let k = 1; k < parts.length; k++) {
      const r = insertAfter(next, at, k === parts.length - 1 ? last : parts[k]);
      next = r.rows;
      at++;
    }
    commit(next);
    focusLater(next[at].id);
  };

  // Bausteinleiste: an der Cursorposition der zuletzt bearbeiteten Zeile einfügen
  const insert = (snip: Template): void => {
    const cur = rowsRef.current;
    let id = lastFocus.current && cur.some((r) => r.id === lastFocus.current) ? lastFocus.current : cur[cur.length - 1].id;
    const el = inputs.current[id];
    const row = cur.find((r) => r.id === id);
    if (!row) return;
    const a = el ? el.selectionStart ?? row.text.length : row.text.length;
    const b = el ? el.selectionEnd ?? a : a;
    const r = insertSnippet(row.text, a, b, snip);
    commit(setText(cur, id, r.text));
    lastFocus.current = id;
    focusLater(id, r.caret);
  };

  // ----- Umsortieren per Zeiger (funktioniert ohne HTML5-Ziehen und Ablegen, das in Tauri/WebView2 unter Windows blockiert sein kann) -----
  const rowAt = (clientY: number): number => {
    const cur = rowsRef.current;
    for (let i = 0; i < cur.length; i++) {
      const el = items.current[cur[i].id];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientY < r.top + r.height / 2) return i;
    }
    return cur.length - 1;
  };
  const dragRef = useRef<{ from: number; over: number } | null>(null);
  const onHandleDown = (e: PtrEv, index: number): void => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { from: index, over: index };
    setDrag(dragRef.current);
  };
  const onHandleMove = (e: PtrEv): void => {
    const d = dragRef.current;
    if (!d) return;
    const over = rowAt(e.clientY);
    if (over !== d.over) {
      dragRef.current = { from: d.from, over };
      setDrag(dragRef.current);
    }
  };
  const onHandleUp = (): void => {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (d && d.over !== d.from) commit(moveRow(rowsRef.current, d.from, d.over));
  };

  const toggleNote = (id: string): void => setOpenNotes((n) => (n.includes(id) ? n.filter((x) => x !== id) : [...n, id]));

  return (
    <div className="editor">
      <div className="editor-bar">
        <h1>Ausdrücke</h1>
        <button onClick={() => addRowAfter(rows.length - 1)} title="Neue Zeile am Ende">+ Zeile</button>
        <button onClick={() => setHist(undoRows)} disabled={!hist.past.length} title="Rückgängig (Strg+Z)">↶</button>
        <button onClick={() => setHist(redoRows)} disabled={!hist.future.length} title="Wiederholen (Strg+Y)">↷</button>
        <button className={bulk ? "on" : ""} onClick={() => setBulk((b) => !b)} title="Alle Zeilen als Text bearbeiten (z. B. zum Einfügen vieler Zeilen)">
          Quelltext
        </button>
      </div>
      {!bulk && (
        <div className="snippets">
          {SNIPPETS.map((s) => (
            <button key={s.label} title={s.title} onMouseDown={(e: { preventDefault: () => void }) => e.preventDefault()} onClick={() => insert(s)}>
              {s.label}
            </button>
          ))}
        </div>
      )}
      {bulk ? (
        <textarea
          className="bulk"
          value={plainText(rows)}
          spellCheck={false}
          onChange={(e: { target: { value: string } }) => {
            const v = e.target.value;
            setHist((h) => editRows(h, rowsFromText(v, h.present), "bulk", Date.now()));
          }}
        />
      ) : (
        <ul className="rows">
          {rows.map((r, i) => {
            const l: LineInfo | undefined = lines[i];
            const kind = r.hidden ? "hidden" : l ? l.kind : "empty";
            const showNote = openNotes.includes(r.id) || !!r.note;
            const over = drag && drag.over === i && drag.from !== i;
            return (
              <li
                key={r.id}
                ref={(el: HTMLLIElement | null) => {
                  items.current[r.id] = el;
                }}
                className={`row ${kind}${over ? (drag && drag.from < i ? " drop-after" : " drop-before") : ""}${drag && drag.from === i ? " dragging" : ""}`}
              >
                <span
                  className="handle"
                  title="Ziehen zum Umsortieren (oder Alt+↑/↓)"
                  onPointerDown={(e: PtrEv) => onHandleDown(e, i)}
                  onPointerMove={onHandleMove}
                  onPointerUp={onHandleUp}
                  onPointerCancel={onHandleUp}
                >
                  ⋮⋮
                </span>
                <input
                  type="color"
                  className="colorbtn"
                  value={r.color ?? PALETTE[i % PALETTE.length]}
                  title="Farbe"
                  onChange={(e: { target: { value: string } }) => commit(setColor(rowsRef.current, r.id, e.target.value))}
                />
                <div className="rowmain">
                  <input
                    className={`expr${kind === "error" ? " bad" : ""}`}
                    ref={(el: HTMLInputElement | null) => {
                      inputs.current[r.id] = el;
                    }}
                    value={r.text}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder={i === 0 ? "z. B. f(x)=x^2 oder \\sin(x)" : ""}
                    onFocus={() => {
                      lastFocus.current = r.id;
                    }}
                    onBlur={() => setSuggest((s) => (s && s.rowId === r.id ? null : s))}
                    onChange={(e: { target: { value: string; selectionStart: number | null } }) => {
                      edit(r.id, e.target.value);
                      updateSuggest(r.id, e.target.value, e.target.selectionStart ?? e.target.value.length);
                    }}
                    onKeyDown={(e: KeyEv) => onKey(e, r.id)}
                    onPaste={(e: PasteEv) => onPaste(e, r.id)}
                  />
                  {suggest && suggest.rowId === r.id && (
                    <ul className="suggest">
                      {suggest.items.map((name, k) => (
                        <li
                          key={name}
                          className={k === suggest.index ? "on" : ""}
                          onMouseDown={(e: { preventDefault: () => void }) => {
                            e.preventDefault();
                            accept(name);
                          }}
                        >
                          <code>\{name}</code>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!r.hidden && l && l.kind !== "empty" && (
                    <div className="preview">
                      {l.latex ? <Tex latex={l.latex} inline /> : null}
                      {l.message && (
                        <div className={l.kind === "error" ? "error" : "note"}>
                          {l.message}
                          {l.kind === "error" && l.pos !== undefined ? ` (Position ${l.pos + 1})` : ""}
                        </div>
                      )}
                      {l.kind === "pending" && l.missing && (
                        <button className="small-btn" onClick={() => onAddSliders(l.missing ?? [])}>
                          Slider anlegen
                        </button>
                      )}
                    </div>
                  )}
                  {showNote && (
                    <input
                      className="notefield"
                      value={r.note ?? ""}
                      placeholder="Notiz"
                      onChange={(e: { target: { value: string } }) => commit(setNote(rowsRef.current, r.id, e.target.value))}
                    />
                  )}
                </div>
                <div className="rowbtns">
                  <button title={r.hidden ? "Einblenden" : "Ausblenden"} onClick={() => commit(toggleHidden(rowsRef.current, r.id))}>
                    {r.hidden ? "○" : "●"}
                  </button>
                  <button title="Notiz" className={showNote ? "on" : ""} onClick={() => toggleNote(r.id)}>✎</button>
                  <button
                    title="Duplizieren"
                    onClick={() => {
                      const d = duplicateAt(rowsRef.current, i);
                      commit(d.rows);
                      focusLater(d.id);
                    }}
                  >
                    ⧉
                  </button>
                  <button
                    title="Zeile löschen"
                    onClick={() => {
                      commit(removeAt(rowsRef.current, i));
                    }}
                  >
                    ✕
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length === 0 && <button onClick={() => commit([makeRow([], "")])}>Neue Zeile</button>}
    </div>
  );
}
