import { useEffect, useRef, useState } from "react";
import type { ProjectMeta } from "./project/store.ts";
import { type ThemeMode, nextThemeMode, setThemeMode, useThemeMode } from "./theme.ts";

const THEME_LABEL: Record<ThemeMode, string> = { system: "◐ System", light: "☀ Hell", dark: "☾ Dunkel" };

export interface SaveState {
  status: "saved" | "pending" | "error";
  /** Uhrzeit des letzten Speicherns (Anzeige) */
  time?: string;
  error?: string;
}

export interface ProjectActions {
  rename: (name: string) => void;
  open: (id: string) => void;
  create: () => void;
  duplicate: () => void;
  remove: (id: string) => void;
  exportJson: () => void;
  copyJson: () => void;
  importFile: () => void;
  importPaste: () => void;
  png: () => void;
  copyPng: () => void;
  svg: () => void;
  copySvg: () => void;
  latex: () => void;
  copyLatex: () => void;
}

interface Props {
  name: string;
  currentId: string;
  list: () => ProjectMeta[];
  saveState: SaveState;
  actions: ProjectActions;
  /** PNG/SVG gibt es nur, solange der Graph angezeigt wird */
  canExportGraph: boolean;
  notice: { text: string; error: boolean } | null;
}

const fmtDate = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });
};

export default function ProjectBar({ name, currentId, list, saveState, actions, canExportGraph, notice }: Props) {
  const [menu, setMenu] = useState<"projects" | "export" | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const askDelete = (id: string): void => {
    if (confirmId === id) {
      window.clearTimeout(timer.current);
      setConfirmId(null);
      actions.remove(id);
      return;
    }
    setConfirmId(id);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setConfirmId(null), 3000);
  };
  const run = (f: () => void, close = true): void => {
    f();
    if (close) setMenu(null);
  };

  const status =
    saveState.status === "error" ? (
      <span className="error" title={saveState.error}>Nicht gespeichert: {saveState.error}</span>
    ) : saveState.status === "pending" ? (
      <span className="hint">Speichert …</span>
    ) : (
      <span className="hint">{saveState.time ? `Gespeichert ${saveState.time}` : "Gespeichert"}</span>
    );

  const theme = useThemeMode();
  return (
    <div className="projectbar">
      <input
        className="projname"
        value={name}
        maxLength={80}
        aria-label="Projektname"
        onChange={(e: { target: { value: string } }) => actions.rename(e.target.value)}
      />
      {status}
      <button className={menu === "projects" ? "on" : ""} onClick={() => setMenu(menu === "projects" ? null : "projects")}>Projekte ▾</button>
      <button className={menu === "export" ? "on" : ""} onClick={() => setMenu(menu === "export" ? null : "export")}>Export ▾</button>
      <button className="theme-btn" title="Darstellung wechseln: System, Hell, Dunkel" onClick={() => setThemeMode(nextThemeMode(theme))}>{THEME_LABEL[theme]}</button>
      {notice && <span className={notice.error ? "error" : "hint"}>{notice.text}</span>}
      {menu && <div className="menu-backdrop" onClick={() => setMenu(null)} />}
      {menu === "projects" && (
        <div className="menu">
          <div className="menu-row">
            <button onClick={() => run(actions.create)}>Neues Projekt</button>
            <button onClick={() => run(actions.duplicate)}>Duplizieren</button>
            <button onClick={() => run(actions.importFile)}>Importieren …</button>
            <button onClick={() => run(actions.importPaste)} title="Projekt-JSON aus der Zwischenablage einfügen">Einfügen</button>
          </div>
          <ul className="menu-list">
            {list().map((m) => (
              <li key={m.id} className={m.id === currentId ? "cur" : ""}>
                <button className="menu-open" onClick={() => run(() => actions.open(m.id))} disabled={m.id === currentId}>
                  <b>{m.name}</b>
                  <span className="hint">{fmtDate(m.modified)}</span>
                </button>
                <button className="small-btn" onClick={() => askDelete(m.id)} title="Projekt löschen">
                  {confirmId === m.id ? "Sicher?" : "Löschen"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {menu === "export" && (
        <div className="menu">
          <div className="menu-group">
            <b>Projekt (JSON)</b>
            <div className="menu-row">
              <button onClick={() => run(actions.exportJson)}>Als Datei speichern</button>
              <button onClick={() => run(actions.copyJson)}>Kopieren</button>
            </div>
          </div>
          <div className="menu-group">
            <b>Graph als Bild</b>
            <div className="menu-row">
              <button disabled={!canExportGraph} onClick={() => run(actions.png)}>PNG speichern</button>
              <button disabled={!canExportGraph} onClick={() => run(actions.copyPng)}>PNG kopieren</button>
              <button disabled={!canExportGraph} onClick={() => run(actions.svg)}>SVG speichern</button>
              <button disabled={!canExportGraph} onClick={() => run(actions.copySvg)}>SVG kopieren</button>
            </div>
            {!canExportGraph && <span className="note">Wechsle zum Reiter „Graph“.</span>}
          </div>
          <div className="menu-group">
            <b>LaTeX (Ausdrücke und Geometrie)</b>
            <div className="menu-row">
              <button onClick={() => run(actions.latex)}>.tex speichern</button>
              <button onClick={() => run(actions.copyLatex)}>Kopieren</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
