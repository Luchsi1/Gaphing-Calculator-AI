import { useEffect, useMemo, useRef, useState } from "react";
import GraphWorkspace from "./GraphWorkspace.tsx";
import CalcView from "./CalcView.tsx";
import SliderRow from "./SliderRow.tsx";
import ProjectBar, { type SaveState } from "./ProjectBar.tsx";
import ExprEditor from "./ExprEditor.tsx";
import { type RowsHistory, initRows, rowsFromText, sourceOf, makeRow, commitRows, setText } from "./editor/rows.ts";
import type { GraphExporter } from "./GraphView.tsx";
import { buildModel } from "./graph/model.ts";
import { type Slider, createSlider, stepSlider, sliderParams } from "./graph/sliders.ts";
import { type History, initHistory } from "./geometry/history.ts";
import { resolveWithGeometry } from "./geometry/bindings.ts";
import Tex from "./Tex.tsx";
import { describe } from "./geometry/compute.ts";
import {
  type Project, type ProjectData, type ViewState, newProject, newId, cleanName, uniqueName, dataKey, parseProject,
  serializeProject, latexDocument, isDefaultView, emptyData,
} from "./project/format.ts";
import { ProjectStore, MemoryKV, browserKV } from "./project/store.ts";
import { loadCalcText, saveCalcText } from "./editor/calc.ts";
import { downloadBlob, downloadText, copyText, copyImage, pickTextFile, safeFileName } from "./project/files.ts";

const START = [
  String.raw`f(x)=x^3-3x`,
  String.raw`g(x)=x`,
  String.raw`\frac{1}{x^2-1}`,
  String.raw`x^2+y^2=4`,
  String.raw`r=1+\cos(\theta)\left\{0\le\theta\le2\pi\right\}`,
  String.raw`y<\frac{x}{2}-3`,
].join("\n");

/** Zuletzt geöffnetes Projekt, sonst das zuletzt geänderte, sonst ein neues Beispielprojekt. */
function initialProject(store: ProjectStore): Project {
  const last = store.lastId();
  const p = last ? store.load(last) : null;
  if (p) return p;
  for (const m of store.list()) {
    const q = store.load(m.id);
    if (q) return q;
  }
  return newProject("Mein Projekt", { ...emptyData(), rows: rowsFromText(START) });
}

const timeNow = (): string => new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export default function App() {
  const store = useMemo(() => new ProjectStore(browserKV() ?? new MemoryKV()), []);
  const [initial] = useState<Project>(() => initialProject(store));
  const [meta, setMeta] = useState<{ id: string; name: string; created: string }>({ id: initial.id, name: initial.name, created: initial.created });
  const [saveState, setSaveState] = useState<SaveState>({ status: "saved" });
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [viewState, setViewState] = useState<ViewState | null>(initial.data.view);
  const [restoreId, setRestoreId] = useState<number>(1);
  const exporter = useRef<GraphExporter | null>(null);
  const [rowsHist, setRowsHist] = useState<RowsHistory>(() => initRows(initial.data.rows));
  const rows = rowsHist.present;
  // Quelltext für Auswertung und Rechner: ausgeblendete Zeilen sind leer, damit die Zeilennummern stimmen
  const src = useMemo(() => sourceOf(rows), [rows]);
  const [tab, setTab] = useState<"graph" | "calc">("graph");
  // Rechner: eigene LaTeX-Eingabe, unabhängig vom Ausdruckspanel des Graphen; bleibt über Reiterwechsel und Neustart erhalten
  const calcKV = useMemo(() => browserKV(), []);
  const [calcText, setCalcText] = useState<string>(() => loadCalcText(browserKV()));
  useEffect(() => saveCalcText(calcKV, calcText), [calcKV, calcText]);
  // Geometrie (im Graphen gezeichnet, Werkzeuge und Objektliste im Geometrie-Panel der rechten Seitenleiste): Konstruktion samt Verlauf und Auswahl liegen hier,
  // damit sie beim Reiterwechsel erhalten bleiben
  const [geo, setGeo] = useState<History>(() => initHistory(initial.data.geo));
  const [geoSel, setGeoSel] = useState<string[]>([]);
  const [sliders, setSliders] = useState<Slider[]>(initial.data.sliders);
  const params = useMemo(() => sliderParams(sliders), [sliders]);
  const rowIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const rowColors = useMemo(() => rows.map((r) => r.color), [rows]);
  // Modell ohne Geometriewerte (nur Slider/Konstanten); ändert sich nicht beim Ziehen von Geometrie
  const model0 = useMemo(() => buildModel(src, params, { ids: rowIds, colors: rowColors }), [src, params, rowIds, rowColors]);
  // Geometrie → Ausdrücke: Namen wie m_1, x_A, y_A, die weder Slider noch Konstanten sind, bekommen ihren Wert aus der Geometrie;
  // Funktionen aus den Ausdrücken, auf die sich Geometrie-Objekte beziehen, kommen aus dem fertigen Modell
  const resolved = useMemo(
    () => resolveWithGeometry(model0, (extra) => buildModel(src, { ...params, ...extra }, { ids: rowIds, colors: rowColors }), geo.present, model0.params),
    [model0, src, params, rowIds, rowColors, geo.present]
  );
  const model = resolved.model;
  const fnEnv = resolved.env;
  const geoVals = resolved.vals;
  const geoBinding = useMemo(
    () => ({ history: geo, setHistory: setGeo, vals: geoVals, fns: fnEnv, scope: model0.params, selected: geoSel, setSelected: setGeoSel }),
    [geo, geoVals, fnEnv, model0.params, geoSel]
  );

  /** Ergebnis als neue, frei editierbare Zeile übernehmen */
  // neue Zeile am Ende (eine leere letzte Zeile wird dafür verwendet)
  const addLine = (latex: string): void =>
    setRowsHist((h) => {
      const last = h.present[h.present.length - 1];
      return commitRows(h, last && last.text.trim() === "" ? setText(h.present, last.id, latex) : [...h.present, makeRow(h.present, latex)]);
    });

  const addSliders = (names: string[]): void =>
    setSliders((prev) => [...prev, ...names.filter((n) => !prev.some((s) => s.name === n)).map(createSlider)]);

  // Animation: alle laufenden Slider gleichzeitig
  const anyPlaying = sliders.some((s) => s.playing);
  useEffect(() => {
    if (!anyPlaying) return;
    let id = 0;
    let last = performance.now();
    const tick = (now: number): void => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setSliders((prev) => prev.map((s) => (s.playing ? stepSlider(s, dt) : s)));
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [anyPlaying]);

    // ---------- Speichern: Autosave, Projekte, Import/Export ----------
  const data = useMemo<ProjectData>(() => ({ rows, sliders, geo: geo.present, view: viewState }), [rows, sliders, geo.present, viewState]);
  const latest = useRef({ meta, data });
  latest.current = { meta, data };
  const savedKey = useRef<string>(`${dataKey(initial.data)}|${initial.name}`);
  const viewRef = useRef<ViewState | null>(initial.data.view);
  viewRef.current = viewState;

  const snapshot = (): Project => ({
    format: "mathe-app-project", version: 1, id: latest.current.meta.id, name: cleanName(latest.current.meta.name),
    created: latest.current.meta.created, modified: new Date().toISOString(), data: latest.current.data,
  });
  const keyOf = (): string => `${dataKey(latest.current.data)}|${cleanName(latest.current.meta.name)}`;

  /** Aktuellen Stand sofort schreiben, falls er sich geändert hat. */
  const flush = (): boolean => {
    if (keyOf() === savedKey.current) return true;
    const p = snapshot();
    const r = store.save(p);
    if (r.ok) {
      savedKey.current = keyOf();
      store.setLast(p.id);
      setSaveState({ status: "saved", time: timeNow() });
      return true;
    }
    setSaveState({ status: "error", error: r.error });
    return false;
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;

  useEffect(() => {
    if (`${dataKey(data)}|${cleanName(meta.name)}` === savedKey.current) return;
    setSaveState((s) => (s.status === "pending" ? s : { status: "pending", time: s.time }));
    const t = window.setTimeout(() => flushRef.current(), 700);
    return () => window.clearTimeout(t);
  }, [data, meta.name]);

  // das beim Start geöffnete Projekt (auch das Beispielprojekt) steht sofort in der Projektliste
  useEffect(() => {
    if (store.load(initial.id)) return;
    if (store.save(initial).ok) store.setLast(initial.id);
    else setSaveState({ status: "error", error: "Speichern nicht möglich." });
    // nur einmal beim Start
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const out = (): void => {
      flushRef.current();
    };
    const vis = (): void => {
      if (document.visibilityState === "hidden") out();
    };
    window.addEventListener("beforeunload", out);
    document.addEventListener("visibilitychange", vis);
    return () => {
      window.removeEventListener("beforeunload", out);
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);

  const noticeTimer = useRef<number | undefined>(undefined);
  const say = (text: string, error = false): void => {
    window.clearTimeout(noticeTimer.current);
    setNotice({ text, error });
    noticeTimer.current = window.setTimeout(() => setNotice(null), error ? 8000 : 3500);
  };

  /** Projekt in die Oberfläche übernehmen (ersetzt Ausdrücke, Slider, Geometrie und Ansicht). */
  const apply = (p: Project): void => {
    setMeta({ id: p.id, name: p.name, created: p.created });
    setRowsHist(initRows(p.data.rows));
    setSliders(p.data.sliders);
    setGeo(initHistory(p.data.geo));
    setGeoSel([]);
    setViewState(p.data.view);
    viewRef.current = p.data.view;
    setRestoreId((n) => n + 1);
    savedKey.current = `${dataKey(p.data)}|${p.name}`;
    store.setLast(p.id);
    setSaveState({ status: "saved", time: timeNow() });
  };
  const names = (): string[] => store.list().map((m) => m.name);
  const switchTo = (p: Project): void => {
    if (!flush()) {
      say("Das aktuelle Projekt konnte nicht gespeichert werden – Wechsel abgebrochen.", true);
      return;
    }
    apply(p);
  };
  const persistNew = (p: Project): boolean => {
    const r = store.save(p);
    if (!r.ok) say(r.error, true);
    return r.ok;
  };

  const actions = {
    rename: (name: string): void => setMeta((m) => ({ ...m, name })),
    open: (id: string): void => {
      const p = store.load(id);
      if (!p) return say("Das Projekt konnte nicht gelesen werden.", true);
      switchTo(p);
    },
    create: (): void => {
      const p = newProject(uniqueName("Neues Projekt", names()));
      if (persistNew(p)) switchTo(p);
    },
    duplicate: (): void => {
      if (!flush()) return say("Zuerst muss das aktuelle Projekt gespeichert werden.", true);
      const cur = snapshot();
      const copy: Project = { ...JSON.parse(serializeProject(cur)), id: newId(), name: uniqueName(`${cur.name} (Kopie)`, names()) };
      const t = new Date().toISOString();
      copy.created = t;
      copy.modified = t;
      if (persistNew(copy)) switchTo(copy);
    },
    remove: (id: string): void => {
      store.remove(id);
      if (id !== meta.id) return;
      const next = store.list().map((m) => store.load(m.id)).find((p): p is Project => p !== null);
      const p = next ?? newProject("Mein Projekt");
      if (!next) persistNew(p);
      apply(p);
    },
    exportJson: (): void => {
      downloadText(safeFileName(meta.name, "json"), serializeProject(snapshot()), "application/json");
      say("Projektdatei erzeugt – sie liegt im Download-Ordner.");
    },
    copyJson: (): void => {
      void copyText(serializeProject(snapshot())).then((ok) => say(ok ? "Projekt in die Zwischenablage kopiert." : "Kopieren nicht möglich.", !ok));
    },
    importFile: (): void => {
      void pickTextFile().then((f) => {
        if (f) importText(f.text, f.name.replace(/\.json$/i, ""));
      });
    },
    importPaste: (): void => {
      navigator.clipboard.readText().then(
        (t) => importText(t, "Eingefügt"),
        () => say("Die Zwischenablage ist nicht lesbar.", true)
      );
    },
    png: (): void => {
      const ex = exporter.current;
      if (!ex) return say("PNG gibt es nur im Reiter „Graph“.", true);
      void ex.png().then((b) => {
        if (!b) return say("PNG konnte nicht erzeugt werden.", true);
        downloadBlob(safeFileName(meta.name, "png"), b);
        say("PNG erzeugt – es liegt im Download-Ordner.");
      });
    },
    copyPng: (): void => {
      const ex = exporter.current;
      if (!ex) return say("PNG gibt es nur im Reiter „Graph“.", true);
      void ex.png().then(async (b) => {
        const ok = b ? await copyImage(b) : false;
        say(ok ? "PNG in die Zwischenablage kopiert." : "Das Bild konnte nicht kopiert werden.", !ok);
      });
    },
    svg: (): void => {
      const ex = exporter.current;
      if (!ex) return say("SVG gibt es nur im Reiter „Graph“.", true);
      downloadText(safeFileName(meta.name, "svg"), ex.svg(), "image/svg+xml");
      say("SVG erzeugt – es liegt im Download-Ordner.");
    },
    copySvg: (): void => {
      const ex = exporter.current;
      if (!ex) return say("SVG gibt es nur im Reiter „Graph“.", true);
      void copyText(ex.svg()).then((ok) => say(ok ? "SVG-Text kopiert." : "Kopieren nicht möglich.", !ok));
    },
    latex: (): void => {
      downloadText(safeFileName(meta.name, "tex"), latexDocument(meta.name, src, geoTex()), "application/x-tex");
      say("LaTeX-Datei erzeugt – sie liegt im Download-Ordner.");
    },
    copyLatex: (): void => {
      void copyText(latexDocument(meta.name, src, geoTex())).then((ok) => say(ok ? "LaTeX in die Zwischenablage kopiert." : "Kopieren nicht möglich.", !ok));
    },
  };

  function geoTex(): string[] {
    const out: string[] = [];
    for (const o of geo.present.objects) {
      const t = describe(geo.present, geoVals, o);
      if (t) out.push(t);
    }
    return out;
  }

  // Tastenkürzel: Strg+S speichert die Projektdatei, Strg+O öffnet eine
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const k = e.key.toLowerCase();
      if (k === "s") {
        e.preventDefault();
        actionsRef.current.exportJson();
      } else if (k === "o") {
        e.preventDefault();
        actionsRef.current.importFile();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function importText(text: string, fallbackName: string): void {
    const r = parseProject(text);
    if (!r.ok) return say(`Import fehlgeschlagen: ${r.error}`, true);
    // Importiertes wird immer ein neues Projekt (überschreibt nichts)
    const p: Project = { ...r.project, id: newId(), name: uniqueName(r.project.name === "Unbenannt" ? fallbackName : r.project.name, names()) };
    if (persistNew(p)) {
      switchTo(p);
      say(`„${p.name}“ importiert.`);
    }
  }

  const restore = useMemo(() => ({ id: restoreId, state: viewRef.current }), [restoreId, tab]);
  const onViewState = (s: ViewState): void =>
    setViewState((prev) => {
      if (prev === null) return isDefaultView(s) ? null : s;
      return JSON.stringify(prev) === JSON.stringify(s) ? prev : s;
    });

  const missingNew = model.missing.filter((n) => !sliders.some((s) => s.name === n));

  return (
    <div className="app">
      {tab === "graph" && (
      <aside className="panel">
        <ExprEditor hist={rowsHist} setHist={setRowsHist} lines={model.lines} onAddSliders={addSliders} />
        {(Object.keys(resolved.used).length > 0 || resolved.circular) && (
          <div className="geobind">
            {Object.keys(resolved.used).length > 0 && (
              <div>
                <b>Aus der Geometrie:</b>{" "}
                {Object.entries(resolved.used).map(([n, v]) => (
                  <span key={n} className="geobind-item">
                    <Tex latex={`${n.replace(/_(\w+)/, "_{$1}")} = ${Number(v.toPrecision(6))}`} inline />
                  </span>
                ))}
              </div>
            )}
            {resolved.circular && (
              <div className="error">Die Werte aus der Geometrie haben sich nach mehreren Durchgängen nicht eingependelt (sehr lange Abhängigkeitskette).</div>
            )}
          </div>
        )}
        <div className="sliders">
          {missingNew.length > 0 && (
            <button className="small-btn" onClick={() => addSliders(missingNew)}>
              Slider für {missingNew.join(", ")} anlegen
            </button>
          )}
          {sliders.map((s) => (
            <SliderRow
              key={s.name}
              slider={s}
              onChange={(n) => setSliders((prev) => prev.map((x) => (x.name === s.name ? n : x)))}
              onRemove={() => setSliders((prev) => prev.filter((x) => x.name !== s.name))}
            />
          ))}
        </div>
      </aside>
      )}
      <main className="main">
        <div className="tabs">
          <button className={tab === "graph" ? "on" : ""} onClick={() => setTab("graph")}>Graph</button>
          <button className={tab === "calc" ? "on" : ""} onClick={() => setTab("calc")}>Rechner</button>
          <ProjectBar
            name={meta.name}
            currentId={meta.id}
            list={() => store.list()}
            saveState={saveState}
            actions={actions}
            canExportGraph={tab === "graph"}
            notice={notice}
          />
        </div>
        {tab === "graph" ? (
          <GraphWorkspace items={model.items} lines={model.lines} onAddLine={addLine} geo={geoBinding} restore={restore} onViewState={onViewState} exporter={exporter} />
        ) : (
          <CalcView text={calcText} setText={setCalcText} graphSrc={src} />
        )}
      </main>
    </div>
  );
}
