import { useMemo, useRef, useState } from "react";
import Tex from "./Tex.tsx";
import { type Construction, type BindField, kindOf, removeObject, toggleHidden, renameObject, bindableFields, setBinding } from "./geometry/model.ts";
import { geoValues } from "./geometry/bindings.ts";
import { type Values, describe } from "./geometry/compute.ts";
import { GEO_COLORS } from "./geometry/render.ts";
import { type History, commit, exampleConstruction } from "./geometry/history.ts";

interface Props {
  history: History;
  setHistory: (f: (h: History) => History) => void;
  vals: Values;
  /** Slider und Konstanten, die in gebundenen Feldern verwendet werden können */
  scope: Record<string, number>;
  selected: string[];
  setSelected: (s: string[] | ((p: string[]) => string[])) => void;
}

/** Liste der Geometrie-Objekte (Koordinaten, Gleichungen, Maße als LaTeX) im linken Panel. */
export default function GeoList({ history, setHistory, vals, scope, selected, setSelected }: Props) {
  const c: Construction = history.present;
  const rows = useMemo(() => c.objects.map((o) => ({ o, tex: describe(c, vals, o), defined: vals[o.id] !== null })), [c, vals]);
  // Umbenennen (Name = Name in Ausdrücken, z. B. d, m_1, P)
  const [editing, setEditing] = useState<{ id: string; text: string; error: string } | null>(null);
  const names = useMemo(() => Object.keys(geoValues(c, vals)), [c, vals]);
  // Felder an Ausdrücke binden (Slider/Konstanten): ⚙ öffnet die Eingabe unter der Zeile
  const [binding, setBindingState] = useState<{ id: string; fields: Partial<Record<BindField, string>>; error: string } | null>(null);
  const openBinding = (id: string): void => {
    const o = c.objects.find((x) => x.id === id);
    if (!o) return;
    const fields: Partial<Record<BindField, string>> = {};
    for (const f of bindableFields(o.def)) fields[f] = o.bind?.[f] ?? "";
    setBindingState((b) => (b && b.id === id ? null : { id, fields, error: "" }));
  };
  const applyBinding = (): void => {
    if (!binding) return;
    try {
      setHistory((h) => {
        let next = h.present;
        for (const [f, text] of Object.entries(binding.fields)) next = setBinding(next, binding.id, f as BindField, text ?? "");
        return commit(h, next);
      });
      setBindingState(null);
    } catch (e) {
      setBindingState({ ...binding, error: e instanceof Error ? e.message : "Ungültiger Ausdruck" });
    }
  };
  const cancelled = useRef<boolean>(false);
  const finishRename = (): void => {
    if (!editing) return;
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    try {
      setHistory((h) => commit(h, renameObject(h.present, editing.id, editing.text)));
      setEditing(null);
    } catch (e) {
      setEditing({ ...editing, error: e instanceof Error ? e.message : "Ungültiger Name" });
    }
  };

  return (
    <div className="geo-objects">
      <h1>Geometrie-Objekte</h1>
      {rows.length === 0 && (
        <div>
          <p className="note">Noch nichts konstruiert. Wähle im Graphen ein Geometrie-Werkzeug und klicke in die Zeichenfläche.</p>
          <button className="small-btn" onClick={() => setHistory((h) => commit(h, exampleConstruction()))}>Beispiel laden (Umkreis)</button>
        </div>
      )}
      <ul className="geo-list">
        {rows.map(({ o, tex, defined }) => (
          <li key={o.id} className={(selected.includes(o.id) ? "sel " : "") + (o.hidden ? "dim" : "")} onClick={() => setSelected([o.id])}>
            <span className="swatch" style={{ background: GEO_COLORS[kindOf(o.def)] }} />
            <div className="body">
              {editing && editing.id === o.id ? (
                <div onClick={(e: { stopPropagation: () => void }) => e.stopPropagation()}>
                  <input
                    className="renamefield"
                    value={editing.text}
                    autoFocus
                    maxLength={8}
                    onChange={(e: { target: { value: string } }) => setEditing({ ...editing, text: e.target.value, error: "" })}
                    onKeyDown={(e: { key: string }) => {
                      if (e.key === "Enter") finishRename();
                      else if (e.key === "Escape") {
                        cancelled.current = true;
                        setEditing(null);
                      }
                    }}
                    onBlur={finishRename}
                  />
                  {editing.error && <div className="error">{editing.error}</div>}
                </div>
              ) : !defined ? (
                <span className="note">{o.name}: nicht definiert</span>
              ) : tex ? (
                <Tex latex={tex} inline />
              ) : (
                <code>{o.name}</code>
              )}
            </div>
            {bindableFields(o.def).length > 0 && (
              <button
                className={`small-btn${o.bind ? " on" : ""}`}
                title="An Ausdruck binden (Slider, Konstanten) – z. B. x = a, y = 2a+1"
                onClick={(e: { stopPropagation: () => void }) => {
                  e.stopPropagation();
                  openBinding(o.id);
                }}
              >
                ƒ
              </button>
            )}
            <button
              className="small-btn"
              title="Umbenennen (der Name gilt auch in Ausdrücken)"
              onClick={(e: { stopPropagation: () => void }) => {
                e.stopPropagation();
                cancelled.current = false;
                setEditing({ id: o.id, text: o.name, error: "" });
              }}
            >
              ✎
            </button>
            <button
              className="small-btn"
              title={o.hidden ? "Einblenden" : "Ausblenden"}
              onClick={(e: { stopPropagation: () => void }) => {
                e.stopPropagation();
                setHistory((h) => commit(h, toggleHidden(h.present, o.id)));
              }}
            >
              {o.hidden ? "○" : "●"}
            </button>
            <button
              className="small-btn"
              title="Löschen (mit abhängigen Objekten)"
              onClick={(e: { stopPropagation: () => void }) => {
                e.stopPropagation();
                setHistory((h) => commit(h, removeObject(h.present, o.id)));
                setSelected((s) => s.filter((x) => x !== o.id));
              }}
            >
              ✕
            </button>
            {o.bind && (
              <div className="bindsum">
                {(Object.entries(o.bind) as [string, string][]).map(([f, t]) => (
                  <span key={f}>
                    <code>{f} ≔ {t}</code>
                  </span>
                ))}
              </div>
            )}
            {binding && binding.id === o.id && (
              <div className="bindedit" onClick={(e: { stopPropagation: () => void }) => e.stopPropagation()}>
                {(Object.keys(binding.fields) as BindField[]).map((f) => (
                  <label key={f}>
                    {f} ={" "}
                    <input
                      value={binding.fields[f] ?? ""}
                      placeholder="frei (z. B. a+1)"
                      spellCheck={false}
                      onChange={(e: { target: { value: string } }) => setBindingState({ ...binding, fields: { ...binding.fields, [f]: e.target.value }, error: "" })}
                      onKeyDown={(e: { key: string }) => {
                        if (e.key === "Enter") applyBinding();
                        else if (e.key === "Escape") setBindingState(null);
                      }}
                    />
                  </label>
                ))}
                <div className="bindbtns">
                  <button className="small-btn" onClick={applyBinding}>Übernehmen</button>
                  <button className="small-btn" onClick={() => setBindingState(null)}>Abbrechen</button>
                </div>
                {binding.error && <div className="error">{binding.error}</div>}
                <div className="note">
                  Verfügbar: {Object.keys(scope).length ? Object.keys(scope).map((n) => <code key={n}>{n} </code>) : "keine Slider oder Konstanten"}
                  – leer lassen = frei beweglich.
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {names.length > 0 && (
        <p className="note">
          In Ausdrücken verwendbar: {names.slice(0, 16).map((n) => <code key={n}>{n} </code>)}
          {names.length > 16 ? "…" : ""}. Winkel sind in Grad (im Bogenmaß: · π/180).
        </p>
      )}
    </div>
  );
}
