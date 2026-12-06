# Übergabedokument – Mathe-App (Desmos × GeoGebra als Windows-Desktop-App)

Stand: Ende der Entwicklungssitzung „Geometrie-Arbeitsbereich“ (davor: „Fehlersuche und Grenzen verbessern“). Dieses Dokument ersetzt das Gesprächsprotokoll.
Es beschreibt den **tatsächlichen** Zustand des Projekts (188 Tests grün, Typcheck sauber, `npm run build` läuft mit den echten `@types/react` durch). Wo etwas nicht verifiziert ist, steht es ausdrücklich dabei.

---

## 0. Kontext und Arbeitsweise (wichtig für die Fortsetzung)

- **Nutzer**: spricht Deutsch, erwartet deutsche Antworten, deutsche UI-Texte und deutsche Fehlermeldungen. Er will zügigen, selbstständigen Fortschritt („mach das“, „weiter“) und ehrliche Aussagen darüber, was geprüft ist und was nicht.
- **Kein Claude Code**: Der Nutzer hat nur den kostenlosen Account. Entwicklung läuft im Chat; Code wird als `mathe-app.zip` geliefert. Der Nutzer entpackt, committet/pusht mit **GitHub Desktop** in ein privates Repo (Branch `main`); **GitHub Actions** baut dort die Windows-`.exe`. Er meldet Build-Fehler zurück (rote Schritte kopieren).
- **Umgebung der KI (Chat-Container)**: Linux, Node 22, globales `tsc`. In früheren Sitzungen gab es **kein Netzwerk**; in der Sitzung 5i funktionierte `npm install` (npm-Registry erreichbar) und ein Headless-Chromium lag unter `/opt/pw-browsers` (Playwright, Python) – prüfen, ob das wieder so ist: dann `npm install && npm run build` und `npx vite preview` + Playwright-Skript nutzen. Weiterhin nicht möglich: `cargo`, Tauri-Build, Windows-Tests. Deshalb gilt: Die **React-/Tauri-Oberfläche wurde nie in einem echten Browser/WebView ausgeführt**, nur typgeprüft (mit Ersatz-Typdeklarationen, siehe 8.3) und mit einem Mock-Canvas getestet. Die gesamte Rechen- und Zeichenlogik (`src/engine`, `src/analysis`, `src/graph`) ist dagegen rein und wird mit `node` getestet.
- **Letzter bestätigter CI-Erfolg**: Der Nutzer bestätigte, dass der **erste Build (nur Gerüst: LaTeX-Eingabefeld + KaTeX)** durchlief und die App startete. Für alle späteren Versionen (Engine, Graph, Slider, Analyse) **meldete der Nutzer zu Beginn der Geometrie-Sitzung: „es funktioniert alles“** (Build grün, App läuft; Einzelheiten zu Leistung/Layout nannte er nicht). Der **Geometrie-Reiter wurde danach geschrieben und ist weder gebaut noch im echten Fenster gesehen** – er ist der neue Punkt, den der Nutzer prüfen muss (Abschnitt 9, Schritt 0).
- **Arbeitsstil, der sich bewährt hat**: erst Logik als reine Module + Tests, dann UI; jede Behauptung „exakt“ muss bewiesen sein; Zufallstests (Fuzzing) finden echte Fehler; nach jeder Änderung `npm test` + Typcheck; Ergebnis als Zip in `/mnt/user-data/outputs/mathe-app.zip` mit `present_files`; README aktuell halten.

---

## 1. Projektüberblick

**Ziel (Originalauftrag, gekürzt)**: Professionelle mathematische Desktop-App, die den **Desmos Graphing Calculator** und **GeoGebra** kombiniert (Schul- bis Uni-Mathematik), **Standard-LaTeX als universelles Ein- und Ausgabeformat**, LaTeX → **AST** → symbolische/numerische Berechnung, **vollständig offline**, **Windows-.exe** (Installer + portabel), Tauri 2 + React + TypeScript, KaTeX-Rendering, kein `eval` von Nutzereingaben, Mathematik-Korrektheit vor Funktionsumfang. Entwicklungsreihenfolge laut Auftrag: (1) Editor/Rendering, (2) Parser/AST, (3) Rechenengine, (4) Graph-Rendering, (5) Ausdruckspanel, (6) Slider, (7) Analyse, (8) Geometrie, (9) Zusatztools (komplexe Zahlen, Vektoren, Folgen, Matrizen), (10) Projekte/Export, (11) UI-Feinschliff, (12) Windows-Paketierung.

**Technologie**: Tauri 2 (Rust-Seite minimal: `src-tauri/src/lib.rs` startet nur das Fenster), React 18, TypeScript 5.5 (strict), Vite 5, KaTeX 0.16 (gebündelt), Canvas 2D. Tests mit `node:test` und `--experimental-strip-types` (kein Test-Framework installiert).

**Architektur (Schichten, Abhängigkeiten nur nach unten)**

```
UI (React)          App.tsx → GraphWorkspace.tsx → GraphView.tsx | CalcView.tsx | SliderRow.tsx | Tex.tsx
                      │ nutzt
Graph-Logik          src/graph/   (model, items, sampler, implicit, viewport, overlay, sliders, draw)
Analyse              src/analysis/ (function, format, sections)
Engine (rein)        src/engine/   (ast, lexer, parser, simplify, diff, eval, latex, poly, roots, integrate, solve, limits)
```

**Datenfluss**: Eingabetext (eine Zeile = ein Objekt, LaTeX) → `buildModel(src, sliderParams)` (parse, Definitionen, Parameter, Klassifikation) → `PlotModel{lines, items, params, missing}` → jedes `PlotItem.draw(view)` liefert `Shape[]` in Pixelkoordinaten → `drawItems` zeichnet. Analyse-Ergebnisse (`GraphWorkspace`) erzeugen zusätzliche Overlay-`PlotItem`s (Marker, Asymptoten, Flächen, Tangenten). Die Engine kennt weder React noch Canvas.

---

## 2. Dateistruktur (alle relevanten Dateien)

### Wurzel / Konfiguration
| Datei | Zweck |
|---|---|
| `package.json` | Skripte `dev`, `build` (`tsc && vite build`), `tauri`, `test` (`node --experimental-strip-types --test "tests/*.test.ts"`). Abhängigkeiten: react, react-dom, katex, @tauri-apps/api; dev: @tauri-apps/cli, vite, @vitejs/plugin-react, typescript, @types/*. **Kein `package-lock.json`** (CI nutzt `npm install`). |
| `tsconfig.json` | strict, ES2020, `jsx: react-jsx`, `allowImportingTsExtensions` (Importe enden auf `.ts`/`.tsx`), `include: ["src"]` – **Tests liegen außerhalb** und werden nicht von `tsc` geprüft. |
| `vite.config.ts`, `index.html` | Vite, Port 1420 strikt; `lang="de"`. |
| `app-icon.png` | 1024×1024-Quelle; CI erzeugt daraus `src-tauri/icons/*` (`npm run tauri icon app-icon.png`). |
| `.github/workflows/build-windows.yml` | `windows-latest`, Node 22, Rust stable, `npm install` → **`npm test`** → Icons → `npm run tauri build` → Artefakte `installer-nsis`, `installer-msi`, `portable-exe` (= `src-tauri/target/release/mathe-app.exe`). Trigger: Push auf `main` + manuell. |
| `src-tauri/tauri.conf.json` | Produktname „Mathe App“, Identifier `de.example.matheapp`, Fenster 1280×800, Ziel `nsis` (MSI auf Wunsch des Nutzers entfernt; Artefakte: `installer-nsis`, `portable-exe`), `webviewInstallMode: offlineInstaller` (offline-tauglich), `csp: null`. |
| `src-tauri/Cargo.toml`, `build.rs`, `src/main.rs`, `src/lib.rs`, `capabilities/default.json` | Minimales Tauri-2-Gerüst (Lib `mathe_app_lib` nur als `rlib`, Binary `mathe-app`, Release-Profil seit 5l ohne LTO; `Cargo.lock` im Repository). **Keine eigenen Rust-Befehle.** |
| `README.md` | Nutzeranleitung (GitHub-Weg, Eingabekonventionen, Graph, Analyse); am Ende der Sitzung aktualisiert |
| `HANDOVER.md` | dieses Dokument |

### `src/engine/` (rein, ~3.800 Zeilen)
| Datei | Zweck |
|---|---|
| `ast.ts` | `Expr`-Union, `EngineError`, `UndefinedSymbolError`, Konstruktoren (`num`, `sym`, `add`, `mul`, `pow`, `fn`), `key`, `mapChildren`, `subst`, `freeSymbols`, `inlineDefs`, `numFromString`, `CONSTANTS`, `GREEK` |
| `lexer.ts` | `tokenize`, `ParseError{pos,end,incomplete}` |
| `parser.ts` | rekursiver Abstiegsparser `parse(src, {functions})` |
| `simplify.ts` | `simplify`, `expand(e, intoFunctions)`, `sAdd`, `sMul`, `sPow`, `sFn`, `neg`; ruft `derivative`, `integralNode`, `exactLimit` auf |
| `diff.ts` | `derivative(e, v, order)` |
| `eval.ts` | `compile`, `compileRelation`, `evalNumber`, `integrate` (Gauß–Kronrod), `limitNumeric`, `realPow`, `factorial`, `Context` |
| `latex.ts` | `toLatex`, `numberToLatex`, `nameLatex` |
| `poly.ts` | exakte Polynome über ℚ (`Rat`), `toPolynomial`, `rationalForm`, `rationalRoots`, `solvePolynomial`, `realRootsNumeric`, `polyDivMod`, `solveLinearRat`, `sqrtRat` |
| `roots.ts` | numerisch: `scanRoots`, `scanExtrema`, `findPoles`, `endBehavior`, `recognize` |
| `integrate.ts` | `antiderivative`, `definiteIntegral`, `integralNode` |
| `solve.ts` | `solveEquation`, `solveSystem` (inkl. `eliminate`), `bindParams`, `rationalOf`, `exactRoot` |
| `limits.ts` | `exactLimit` (nur über `simplify` genutzt, **nicht in `index.ts` exportiert**) |
| `index.ts` | Sammel-Export (ast, parse, simplify, derivative, compile…, toLatex, poly-/integrate-/solve-/roots-APIs) |

### `src/analysis/`
| Datei | Zweck |
|---|---|
| `function.ts` | `analyzeFunction`, `intersections` (explizit×explizit), `intersectCurves` (F(x,y)=0 beliebig), `tangentNormal`, `integralOf`, `areaBetween`; Typ `Pt` |
| `format.ts` | LaTeX-Aufbereitung: `entriesOf(FunctionAnalysis) → Entry[]`, `pointLatex`, `pointLine` (wieder einlesbar!), `plainPoint` |
| `sections.ts` | Rechner-Reiter ohne UI: `computeSections(src, range)` (Gleichung, System, Stammfunktion) |

### `src/graph/`
| Datei | Zweck |
|---|---|
| `viewport.ts` | `View`, Welt↔Pixel, `zoomAt`, `pan`, `setScale` (linear/log), `linearTicks`, `logTicks`, `formatTick`, `formatCoord` |
| `sampler.ts` | `samplePolylines` (adaptiv, explizite Funktionen), `sampleParametric` (parametrisch/polar) |
| `implicit.ts` | Marching Squares: `sampleGrid`, `contourLines` (verkettet, Polstellenfilter), `fillRects` |
| `items.ts` | `PlotItem`, `Shape`-Typen, Fabriken `explicitItem`, `parametricItem`, `polarItem`, `implicitItem`, `inequalityItem`, `inequalityExplicitItem`, `pointItem` |
| `overlay.ts` | `lineItem`, `markersItem`, `guidesItem`, `areaItem`, `relationItem` (Analyse-Zusatzobjekte) |
| `model.ts` | `buildModel`, `LineInfo`, `PlotModel`, `extractRange`, `PALETTE`; Klassifikation jeder Zeile |
| `sliders.ts` | `Slider`, `createSlider`, `stepSlider`, `setSliderValue`, `configureSlider`, `sliderParams` |
| `draw.ts` | Canvas-Zeichnung: `drawBackground` (Raster/Achsen/Beschriftung), `drawItems` (`DrawnItem.width` optional), `drawMarker`, Themes `LIGHT`/`DARK` |

### `src/editor/` (rein, mit Tests)
| Datei | Aufgabe |
|---|---|
| `rows.ts` | `Row {id, text, hidden?, color?, note?}`; Kennungen `r<Zahl>` (nie wiederverwendet, solange höhere existieren), automatische freie Palettenfarbe; `rowsFromText` (Metadaten bleiben nach Position), `sourceOf` (ausgeblendete Zeilen werden leer → Zeilennummern bleiben), `insertAfter/removeAt/duplicateAt/moveRow/setText/toggleHidden/setColor/setNote`, `sanitizeRows` (Laden), `RowsHistory` (`commitRows`, `editRows` fasst Tippen in derselben Zeile innerhalb 1,2 s zu einem Schritt zusammen, `undoRows/redoRows`) |
| `complete.ts` | `COMMANDS` (nach dem Parser), `completionsAt`/`applyCompletion` (`\si` → `\sin()` mit Cursor in der Klammer, `\fr` → `\frac{}{}`), `insertSnippet` (Auswahl wandert in die erste Klammer), `SNIPPETS` (Bausteinleiste) |

### `src/project/` (rein, mit Tests; außer `files.ts`)
| Datei | Aufgabe |
|---|---|
| `format.ts` | Projektformat `{format:"mathe-app-project", version:2, id, name, created, modified, data:{rows, sliders, geo, view}}` (Version 1 mit `src` wird beim Laden übernommen: Zeilen `r1…rn` mit den bisherigen Farben, Geometrie-Bezüge `line-<i>` → `row:r<i+1>`), `parseProject` (streng, nie Ausnahmen; neuere Version → Fehlermeldung), `sanitizeSliders` (Animation startet nicht automatisch), `sanitizeView`, `latexDocument`, `uniqueName`, `isDefaultView`, `dataKey` (Autosave-Vergleich) |
| `store.ts` | `ProjectStore` (Liste/Laden/Speichern/Löschen/zuletzt geöffnet) auf `KV` (`browserKV()` = localStorage, `MemoryKV` für Tests mit simuliertem „Speicher voll“); beschädigte Einträge werden übersprungen, die Kennung kommt aus dem Schlüssel |
| `svg.ts` | `SvgContext`: aufzeichnender Canvas-Kontext → SVG. Die vorhandene Zeichnung (`drawBackground`, `drawItems`, Beschriftungen) wird unverändert für den SVG-Export wiederverwendet |
| `files.ts` | Browser-Funktionen: `downloadText/Blob`, `copyText/Image`, `pickTextFile`, `safeFileName` (nicht in Node getestet) |

### `src/geometry/` (rein, mit Tests)
| Datei | Aufgabe |
|---|---|
| `model.ts` | `Def` (19 Objektarten), `Construction` (Objekte in Erstellungsreihenfolge = topologische Ordnung), `addObject` (validiert Verweise/Arten, vergibt Namen A, B, … / a, b, … / m_1, …), `removeObject` (löscht Abhängige mit), `movePoint`, `toggleHidden`, `dependents`, `kindOf`, `refs` |
| `compute.ts` | `evaluate(c, env?)` (Werte je Objekt; `env` = Funktionen), `null` = nicht definiert, Folgeobjekte ebenfalls), `rawIntersections` (Gerade/Strecke/Strahl × Gerade/Kreis/Bogen; feste Indexordnung), exakte Koordinaten als `Expr` (nur Punkte mit ≤ 6 Nachkommastellen, Mittelpunkte, Geradenschnitte, Lote/Parallelen), Messungen mit LaTeX (`distance`, `angle`, `area`, `perimeter`), `describe` (Koordinaten, Geradengleichung, Kreisgleichung …) |
| `render.ts` | `renderGeometry` (Werte → `Shape`s, Beschriftungen, Auswahlringe), `clipLineToView` (Liang–Barsky), `hitTest` (Punkte vor Linien) |
| `tools.ts` | `TOOLS` (23 Werkzeuge in 3 Gruppen, darunter Punkt auf Funktion, Tangente, Normale; Schnittpunkt nimmt auch Funktionsgraphen), `applyPick` – Zustandsmaschine „Klick → Auswahl → Objekt“ (Klick auf leere Fläche legt Punkte an; Senkrechte/Parallele in beliebiger Reihenfolge; Schnittpunkt legt alle vorhandenen Schnittpunkte an; Polygon schließt per Klick auf die erste Ecke) |
| `history.ts` | `History` (Rückgängig/Wiederholen, `checkpoint`/`replace` für Ziehbewegungen), `exampleConstruction` (Dreieck mit Umkreis) |
| `exact.ts` | Hilfen für exakte Rechnung (`plus`, `sub`, `times`, `div`, `sqrtE`, `neg`), `exactOf` (Dezimalzahl ≤ 6 Nachkommastellen → exakter Bruch) |
| `functions.ts` | **Anbindung an Funktionsgraphen**: `FnEnv`/`fnEnvOf(items)` (explizite Funktionen aus dem Graph-Modell, Schlüssel = Funktionsname oder `line-<Zeile>`), `exactValueAt`, `fnCurveIntersections` (Funktion × Gerade/Strecke/Strahl/Kreis/Bogen), `fnFnIntersections`, `fnTangent` (Tangente/Normale); nutzt `intersectCurves`/`tangentNormal` aus `analysis/function.ts`; Zwischenspeicher je Funktion (Identität von `F`) |
| `bound.ts` | **Ausdruck → Geometrie**: `parseBound` (einfacher Rechenausdruck, zwischengespeichert), `evalBound(text, scope)` (Wert und – bei glatten Dezimalwerten aller Namen – exakter Wert), `Scope` = Slider + Konstanten (`model0.params`) |
| `bindings.ts` | **Geometrie → Ausdrücke**: `geoValues` (Messungen unter ihrem Namen, Punkte mit einbuchstabigem Namen als `x_A`/`y_A`; Winkel in Grad), `resolveWithGeometry(model0, build, c)` (belegt fehlende Namen aus der Geometrie, iteriert höchstens 6 Durchgänge, damit sich Ketten Funktion → Punkt → Wert → Funktion auflösen; `circular` = nicht eingependelt) |
| `fnhit.ts` | `hitFunction`: Funktionsgraph unter dem Zeiger (auch steile Kurven), liefert Schlüssel und x |

### `src/` (React-UI, ungeprüft im echten Browser)
| Datei | Zweck |
|---|---|
| `main.tsx` | Einstieg, importiert KaTeX-CSS und `styles.css` |
| `App.tsx` | Zustand `rowsHist` (Ausdruckszeilen mit Verlauf; `src` = `sourceOf(rows)` ist abgeleitet), `tab` (graph/calc), `sliders`, `geo` (Geometrie-Verlauf), `geoSel` (Auswahl), `geoVals` (Auswertung) – als `GeoBinding` an `GraphWorkspace` → `GraphView` gereicht; **Persistenz**: `meta` (Kennung/Name), `viewState`, `restoreId`, Autosave (700 ms nach der letzten Änderung, zusätzlich beim Schließen/Verstecken des Fensters und vor jedem Projektwechsel), `exporter`-Ref für PNG/SVG; `GeoList` steht im linken Panel; Slider-Animation; |
| `GraphWorkspace.tsx` | Graph + klappbares Analysepanel; Auswahl Funktion/zweite Kurve; Overlay-Items; Hover-Marker; Tangente, Schnittpunkte, Integral/Fläche |
| `GraphView.tsx` | Canvas, Ansicht (`View`) als State, native Pointer-/Wheel-/Tastatur-Listener, `ResizeObserver`, DPR, Werkzeugleiste (Bereich, log, Raster, 1:1), Statuszeile, Klick-Auswahl |
| `ExprEditor.tsx` | Ausdruckseditor im linken Panel: Zeilenliste (Griff, Farbwahl, Eingabefeld mit Vorschau/Fehlertext/„Slider anlegen“, Knöpfe Ausblenden/Notiz/Duplizieren/Löschen), Kopfleiste (+ Zeile, ↶ ↷, „Quelltext“ = alle Zeilen als Textfeld), Bausteinleiste, Vervollständigungsliste. Tasten: Enter = neue Zeile, Rückschritt in leerer Zeile = löschen, ↑/↓ = Zeile wechseln, Alt+↑/↓ = verschieben, Tab/Enter = Vorschlag übernehmen, Strg+Z/Y = Rückgängig/Wiederholen; mehrzeiliges Einfügen erzeugt mehrere Zeilen. Umsortieren per **Zeiger-Ereignissen** (nicht HTML5-Ziehen und Ablegen, das unter Tauri/Windows blockiert sein kann) |
| `ProjectBar.tsx` | Leiste neben den Reitern: Projektname (umbenennen), Speicherstatus, Menü „Projekte“ (Neu, Duplizieren, Importieren, Einfügen, Liste mit Öffnen/Löschen – Löschen verlangt zweiten Klick), Menü „Export“ (JSON, PNG, SVG, LaTeX; je Datei oder Zwischenablage) |
| `GeoList.tsx` | Liste der Geometrie-Objekte (LaTeX-Koordinaten/-Gleichungen/-Maße, Auswahl, Ein-/Ausblenden, Löschen, „Beispiel laden“); steht seit 5i im Geometrie-Panel der rechten Seitenleiste |
| `GeometryPanel.tsx` | **(5i)** Geometrie-Panel: Werkzeuge nach Gruppen, Rückgängig/Wiederholen, Magnet, Beschriftung, Radius, Hinweis zum Werkzeug, darunter `GeoList` |
| `geoUi.ts` | **(5i)** `useGeoUi()`: Werkzeug, Auswahl beim Konstruieren, Magnet, Beschriftung, Radius, Hinweistext, `available` (false bei log-Achsen). Liegt in `GraphWorkspace`, damit Panel und `GraphView` denselben Zustand sehen |
| `dock/layout.ts` | **(5i)** reine Logik der Seitenleiste (`DockLayout{open,width,tiles}`, `sanitizeLayout`, `assignTile` (tauscht bei Doppelbelegung), `addTile`, `closeTile`, `reveal`, `isShown`), getestet in `tests/dock.test.ts` |
| `dock/useDockLayout.ts` | **(5i)** Hook: Anordnung + Speicherung in `localStorage` (Schlüssel `mathe-app:dock:graph`, gehört zur App, nicht zum Projekt) |
| `dock/Dock.tsx` | **(5i)** Seitenleiste: Kacheln mit Titelzeile und Popup zur Panel-Wahl, ＋/✕/▸, Breite per Ziehen, eingeklappt eine Leiste mit Knopf je Panel. `DockPanel{id,title,render}` |
| (Geometrie in `GraphView.tsx`) | Die Geometrie wird **im Graphen** gezeichnet und bedient (gleiche `View`, gleiche Achsen): Werkzeugleisten (Zeichnen/Konstruieren/Messen, Rückgängig/Wiederholen, Magnet, Beschriftung, Radius), Pointer-Logik (Bewegen: freien Punkt ziehen, sonst Ansicht verschieben; andere Werkzeuge: Klick = `applyPick`; ein laufender Analyse-Pick hat nur im Werkzeug „Bewegen“ Vorrang), Geometrie wird nach den Funktionsgraphen gezeichnet; bei logarithmischen Achsen ist sie aus (Hinweis in der Werkzeugleiste). Tastatur zusätzlich: Strg+Z/Y, Entf, Esc. Doppelklick setzt die Ansicht nur im Werkzeug „Bewegen“ zurück |
| `CalcView.tsx` | Rechner-Reiter: exakt vereinfacht, Näherung, Ableitung, + `SolveSections`; Suchbereich einstellbar |
| `SolveSections.tsx` | Darstellung von `computeSections` |
| `SliderRow.tsx` | ein Slider (Bereich, Schritt, Modus, Geschwindigkeit, ▶/⏸) |
| `Tex.tsx` | KaTeX-Wrapper (`inline` oder Block) |
| `styles.css` | Hell/Dunkel: Systemeinstellung oder fest über `data-theme` am `<html>` (siehe `theme.ts`) |
| `theme.ts` | **(5j)** Darstellung System/Hell/Dunkel (`localStorage` `mathe-app:theme`), kleiner Speicher + `useThemeMode`/`useDark` (Graph zeichnet danach) |

### `src/algebra/` (Zusatztools, siehe 5g)
`types.ts`, `cx.ts`, `complex.ts`, `polyroots.ts`, `solutions.ts`, `matrix.ts`, `vector.ts`, `eigen.ts`, `linear.ts`, `sequence.ts`, `extras.ts`, `miniplot.ts`; dazu `src/MiniPlot.tsx`.

### `tests/` (172 Tests, alle grün)
`engine.test.ts` (14: Parser, Präzedenz, exakte Arithmetik, Ableitung, Integrale, Definitionsbereich …), `graph.test.ts` (11: Viewport, Raster, Sampler, Zeichnen mit Mock-Kontext, Leistung), `curves.test.ts` (11: Modell-Klassifikation, implizit, Ungleichungen, parametrisch, polar, Slider), `analysis.test.ts` (13: Polynome, Suche, Analyse, Schnittpunkte, Systeme, Integration, Tangente, Fläche, Rechner-Abschnitte, Overlays), `improve.test.ts` (9: Grenzwerte, kubische Wurzeln, Systeme per Elimination, Ableitungsstriche, Druck-Regression, seeded Zufallstest, Rechnerbereich), `geometry.test.ts` (26: Modell/Validierung, Löschen mit Abhängigen, Verschieben, Invarianten per Zufall – Mittelsenkrechte, Lot, Parallele, Winkelhalbierende, Winkelsumme im Dreieck –, Schnittpunkte aller Kombinationen inkl. Tangente/Bereich/Index, exakte Messungen, Werkzeuge, Zeichnen/Treffer, riesige Kreise, Zufallskonstruktionen mit Verschieben und Löschen), `geometry-history.test.ts` (2: Verlauf, Umkreis-Invariante beim Ziehen), `geometry-functions.test.ts` (15: Umgebung aus dem Graph-Modell, Punkt auf Funktion exakt/numerisch/Ziehen/Funktionswechsel/Slider, Schnittpunkte mit Gerade/Strecke/Kreis/Bogen/Strahl, Funktion × Funktion, Tangente/Normale inkl. senkrecht/waagerecht, Werkzeuge, Funktionstreffer, Szene, Zufallskonstruktionen, Geschwindigkeit), `editor.test.ts` (11: Zeilen einfügen/löschen/duplizieren/verschieben per Zufall, Verlauf mit Zusammenfassen von Tipp-Änderungen, Prüfen geladener Zeilen, Farbe/Kennung im Modell, Geometrie bleibt beim Umsortieren an der Funktion, Projektformat 2 und Übernahme von Format 1, Vervollständigung, Bausteine), `geometry-snap.test.ts` (2: sanfter Magnet, freie Bewegung feiner als ein Pixel, Koordinaten bleiben exakt dezimal).

---

## 3. Implementierungsdetails

### 3.1 AST (`ast.ts`)
`Expr` = `num{n,d: bigint}` (**exakte rationale Zahlen**, immer gekürzt, `d>0`) | `sym{name}` | `add{args}` | `mul{args}` | `pow{base,exp}` | `fn{name,args}` | `sum|prod{v,from,to,body}` | `int{v,from|null,to|null,body}` | `diff{v,order,body}` | `lim{v,to,dir:""|"+"|"-",body}` | `rel{ops[],args[]}` (Ops: `=`,`<`,`>`,`<=`,`>=`,`!=`; Ketten wie `0<y<x`) | `cases{rows[{value,cond|null}]}` | `matrix{rows,delim}` | `tuple{items}` | `def{name,params,body}` | `restrict{body,cond}` (Definitionsbereich).

Kanonische Formen: Negation `mul(-1,x)`, Differenz = Summe, Division `pow(x,-1)`, Wurzel `pow(x,1/n)`, `\exp(x)=pow(e,x)`, `\sec=pow(cos,-1)`, `\csc=pow(sin,-1)`, `\log_b x = ln x · ln(b)^-1` (**`\log` = Basis 10**). Funktionsnamen: `sin cos tan cot arcsin arccos arctan sinh cosh tanh ln abs floor ceil round sign fact min max` + benutzerdefinierte (Ableitungen heißen `f'`, `f''`). Konstanten (`CONSTANTS`): `pi e tau infty`. Indizierte Symbole sind Strings (`a_1`); `subst` ersetzt in `a_k` den Index, wenn `k` durch eine ganze Zahl ersetzt wird. `key(e)` = JSON-Schlüssel für Gleichheit/Sortierung.

### 3.2 Parser (`lexer.ts`, `parser.ts`)
- Einzelne Buchstaben sind eigene Token (`xy` = x·y, wie in LaTeX); `\operatorname{…}`/`\mathrm{…}`/`\begin{…}` liefern ein `name`-Token. Spacing-Befehle (`\,`, `\;`, `\quad` …) werden verworfen.
- Grammatik: `parseStatement` (Definitionserkennung `f(x)=…`, danach Relation, danach `withRestriction` für `\left\{ … \right\}`) → `parseRelation` → `parseExpr` (±) → `parseTerm` (explizite `\cdot`, `\times`, `\div`, `/`; **implizite Multiplikation** via `startsFactor`) → `parseUnary` (Minus vor Zahl wird eingefaltet) → `parsePower` (`^` mit `parseArg`) → `parsePostfix` (`!`) → `parsePrimary`.
- LaTeX-Regeln: `x^23` = x²·3 (nur erste Ziffer gehört zum Exponenten), Vorzeichen im Exponenten nur in `{}` (`^{-1}`), `\frac12` erlaubt. `\sin 2x` = sin(2x), `\sin x\cos x` = sin x·cos x (Argument ohne Klammern bricht vor der nächsten Funktion ab), `\sin^{-1}` = arcsin, `\sin^2 x`.
- `\int … dx`: `intDepth` und `startsFactor` beenden den Integranden vor `d`+Variable. `\sum_{k=1}^{n}`, `\prod`, `\lim_{x\to a^+}` (Richtung per Teilparser), `\frac{d}{dx}` / `\frac{d^2}{dx^2}` / `\partial` (`tryDiffOperator`, bezieht sich auf den folgenden Term), Umgebungen `pmatrix bmatrix vmatrix matrix cases`, Beträge `|…|` (`absDepth`; in `\left|…\right|` verschachtelbar), `\lfloor \rfloor \lceil \rceil`.
- `parse(src, {functions: names})`: `f(3)` ist nur dann ein Aufruf, wenn `f` bekannt ist; `f'(x)` (Ableitungsstriche) nur bei bekannten Funktionen → `fn("f'", …)`.
- Fehler: `ParseError(message, pos, end, incomplete)`; `incomplete` bei Eingabeende. **Nicht unterstützt**: `\vec`, `\overline`, komplexes `i`, `\mathrm{d}` als Differential, Funktionen mit Mehrbuchstabennamen ohne `\operatorname`, Listen, 3D-Tupel (werden geparst, aber nicht gezeichnet).

### 3.3 Vereinfachen (`simplify.ts`)
- `sAdd`: flacht ab, fasst gleiche Terme (Schlüssel ohne Zahlenfaktor) zusammen, **verteilt `Zahl·(Summe)` innerhalb von Summen** (sonst heben sich `x-(x+1)` nicht auf), sortiert nach Grad absteigend (`degreeOf`), dann nach Term ohne Koeffizient, **Konstanten zuletzt**.
- `sMul`: Zahlenfaktor vorn, gleiche Basen werden durch Exponentensumme zusammengefasst; Reihenfolge `rankMul`: Konstanten (`π`, `e`) → Variablen alphabetisch → `e^{…}` und Funktionen → Summen → Rest. Ein einzelnes `-(a+b)` bleibt faktorisiert (nur in Summen wird verteilt).
- `sPow`: `x^0`, `x^1`, exakte Zahlenpotenzen (`exactPow`: ganzzahlig, perfekte n-te Wurzeln, `√8 = 2√2` für Quadratwurzeln ganzer Zahlen ≤ 10⁹), `(b^a)^n → b^{an}` für ganzzahliges n, `(Produkt)^n` verteilt, `e^{ln u} = u`.
- `sFn`: exakte Sonderwerte (abs, sign, floor, ceil, round, Fakultät ≤ 400, `ln 1`, `ln e`, `sin/cos/tan` bei Vielfachen von π/12 über eine Tabelle k∈{0,2,3,4,6}, einfache Umkehrfunktionswerte, `abs(e)=e`).
- `simplify`: Summen/Produkte mit festen Grenzen werden ausgeschrieben (≤ 100 000 Glieder); `diff` → `derivative`; `lim` → `exactLimit` (sonst Knoten bleibt); `int` → `integralNode` (sonst Knoten bleibt).
- **Bereichserweiterung** (bewusst, wie übliche CAS): `(√x)²→x`, `x^{1/2}·x^{1/2}→x`. Deshalb nutzt die Analyse für numerische Suche den **ungekürzten** Ausdruck (`bound.expr`).
- `expand(e, intoFunctions=true)`: multipliziert aus, entwickelt ganzzahlige Potenzen von Summen (≤ 50, ≤ 20 000 Terme) **Term für Term** (nicht über `sMul`, sonst Rekursion). Mit `false` bleiben Funktionsargumente unberührt (genutzt für Stammfunktionen).

### 3.4 Ableitung, Auswertung, Ausgabe
- `diff.ts`: Summen-, Produkt-, Potenzregel (3 Fälle), Kettenregel-Tabelle (sin … tanh, ln, abs→sign, floor/ceil/round/sign→0), Summe mit festen Grenzen, Hauptsatz (Integral mit Parametergrenzen), `cases`, `restrict`, `tuple`. Unbekannte Funktion → `EngineError "Keine Ableitungsregel"`.
- `eval.ts`: `compile(e, vars, {params, defs})` baut einen **Closure-Baum** (kein `eval`/`new Function`). Unbekannte Symbole werfen beim Kompilieren `UndefinedSymbolError(symbol)` (Grundlage für „Slider anlegen“). Benutzerfunktionen werden über `defs` aufgerufen (Rekursion → `EngineError "Rekursive Definition"`). `realPow`: negative Basis mit rationalem Exponenten und ungeradem Nenner liefert die reelle Wurzel (`(-8)^{1/3}=-2`). `integrate`: adaptives G7K15, ±∞ über Substitution, Budget 400 000 Auswertungen. `limitNumeric`: zweiseitig gemittelt, einseitig Richardson, **Divergenzerkennung** (±∞), bei ±∞ Vergleich f(10⁶)/f(10⁸) inkl. „langsam gegen 0“.
- `latex.ts`: Drucker mit Präzedenz `prec`; Brüche (negative Exponenten → Nenner), Wurzeln, `\sin^{2}\left(x\right)`-Stil, Trig-Potenzen, `\left|…\right|`, Relationen, `cases`, Matrizen, `restrict`, Funktionsnamen mit Strichen (`f'`). **Kritisch**: Der Drucker muss mit **nicht vereinfachten** Parser-ASTs korrekt arbeiten (`termSign`, `flipNeg`, `flattenMul`, `isSumLike` – Gesamtvorzeichen über alle Zahlenfaktoren, Klammern beim Subtrahieren von Summen). **Invariante**: Jede `toLatex`-Ausgabe muss wieder einlesbar sein und denselben Wert ergeben („→ Zeile“ hängt davon ab; getestet).

### 3.5 Polynome, Nullstellen, Integration, Löser, Grenzwerte
- `poly.ts`: `toPolynomial(e,v)` (nach `expand`; andere Symbole → `null`), `rationalForm(e,v,simplifyFirst=true)` (P/Q; mit `false` bleiben Nenner wie `x²/x` erhalten), `rationalRoots` (Satz über rationale Nullstellen, Teiler nur bis 10¹²), `solvePolynomial`: rational → quadratisch (Wurzelausdruck) → **kubisch** (Cardano bei einer reellen Wurzel, trigonometrische Form `cos(arccos(…)/3 − 2πk/3)` bei dreien) → **`x^n=c`** → **Polynome in x²** (Substitution) → sonst numerisch (`realRootsNumeric`, Isolierung über Ableitungswurzeln).
- `roots.ts`: `scanRoots` (4000 Stützstellen, Bisektion; verwirft Pole/Sprünge über |f(r)|-Test; berührende Nullstellen über Goldenen Schnitt auf |f|), `scanExtrema` (Goldener Schnitt, Nachschärfen über Ableitung, verwirft Polartefakte), `findPoles` (Vorzeichenwechsel, Definitionsränder, |f|-Maxima; `isPole` verlangt wachsendes |f| bei 10⁻³,10⁻⁵,10⁻⁷), `endBehavior` (waagerecht/schräg, Extrapolation gegen 1/x-Reste), `recognize` (π-Vielfache zuerst, dann Brüche – **nur Vermutung**).
- `integrate.ts` (`integ` mit Tiefe ≤ 8): Konstanten herausziehen, Summen, Potenzregel (lineare Basis), Exponentialfunktionen, Tabelle für Funktionen mit linearem Argument, **Reduktionsformeln** `sin^n`, `cos^n`, `tan^n`, `sec^n`, `csc^n`, `ln^n`, **`sin^m·cos^n`** (Substitution bei ungerader Potenz, Doppelwinkel bei beiden geraden), `e^{ax}·sin/cos`, **partielle Integration** (Polynom × exp/trig/ln/arctan), **Partialbrüche** (rationale Nullstellen + ein irreduzibler/irrationaler quadratischer Faktor; arctan- bzw. ln-Formeln), **Wurzel aus Quadratischem** (`√(Av²+Bv+C)` und Kehrwert: arcsin/ln-Formeln), **u-Substitution** (Kandidaten: Funktionsknoten und -argumente, Potenzbasen/-exponenten; Tiefe ≤ 2). **Verifikation**: `antiderivative` gibt nur zurück, was nach Ableiten an ≥ 3 Stichproben (Parameter 1.37+0.73·i) mit dem Integranden übereinstimmt; sonst `null`. `definiteIntegral`: exakt nur, wenn F(b)−F(a) zur numerischen Kontrolle passt **und keine Polstelle im Intervall liegt** (`findPoles`) – uneigentliche Integrale bekommen nie einen Exaktwert (Hinweistext).
- `solve.ts`: `solveEquation(lhs, rhs, v, ctx, range)`: Parameter werden als Brüche eingesetzt (`bindParams`, dann „Näherung“-Hinweis), **rohe** Rationalform (Nullstellen des Nenners gehören nicht zur Lösung), exakt über `solvePolynomial`; sonst numerisch (`scanRoots` im Bereich) – numerisch gefundene Lösungen werden durch `exactRoot` (vermuteter Ausdruck exakt einsetzen, muss sich zu 0 vereinfachen) ggf. **bewiesen exakt**. `solveSystem(eqs, vars, ctx, range|ranges[])`: linear exakt (`solveLinearRat`), 2×2 nichtlinear per **`eliminate`** (eine Gleichung oder Summe/Differenz beider ist linear in einer Variablen → einsetzen → `solveEquation`; erkennt Widersprüche), sonst **Newton** aus Startgitter (n≤3, Bereich je Variable). Ergebnisarten `unique|solved|numeric|none|infinite|unsupported`.
- `limits.ts` (`exactLimit(body,v,to,dir)`): Reihenfolge: Einsetzen (Prüfung am **rohen** Ausdruck, weil `simplify` `0·(1/0)` zu 0 kürzt) → rationale Funktion bei ±∞ (Grade) → Quotient (0/0, ∞/∞ per **L'Hôpital**, Tiefe ≤ 6; Zähler endlich/Nenner ∞ → 0; Pole mit Vorzeichen) → 0·∞ (beide Umformungen) → `a^b = e^{b ln a}`. **Jedes Ergebnis wird mit `limitNumeric` verglichen** (Toleranz 1e-3, bei ∞ exakt gleich); sonst `null` (Knoten bleibt, numerisch auswertbar). Nicht existierende Grenzwerte bleiben NaN.

### 3.6 Analyse (`analysis/function.ts`)
- `analyzeFunction(expr, v, params, range)`: Parameter werden eingesetzt (`bindParams`; dann alle Ergebnisse `exact=false` + Hinweis). Numerische Suche am **ungekürzten** Ausdruck. **Pfad „rational“** (wenn `rationalForm(raw) ?? rationalForm(simplified)`): exakte Nullstellen (Nenner-Nullstellen ausgeschlossen), senkrechte Asymptoten und **Definitionslücken** (Vielfachheitsvergleich Zähler/Nenner; Lückenwert numerisch + exakt bei rationaler Stelle), Extrema über N₁ = P'Q−PQ' (Vorzeichenwechsel bei ungerader Vielfachheit; Typ aus Vorzeichen links/rechts), Wendepunkte über N₂ = N₁'Q−2N₁Q', Asymptoten aus Graden (**Polynome haben keine**), y-Achsenabschnitt, exakte Funktionswerte (`exactAt` mit Nennerrationalisierung für `a+b√d`). **Pfad „numerisch“**: `scanRoots/scanExtrema/findPoles/endBehavior`; Stellen werden über `exactRoot` (Nullstelle von f bzw. f' bzw. f'') zu exakten Ausdrücken, wenn beweisbar (z. B. `(π/2, 1)`, `(−1, −1/e)`), sonst `xGuess` (Vermutung, nur Anzeige).
- `Pt{x,y,xExpr,yExpr,xGuess,exact}`; Kennzeichnung „exakt“ vs. „Näherung“ im UI durchgängig.
- `tangentNormal` (exakt bei exakter Stelle; senkrechte Tangente erkannt), `integralOf`, `areaBetween` (Schnittstellen via `solveEquation`, Betragsflächen pro Teilintervall; exakt nur wenn alle Schnittstellen exakt), `intersections` (explizit), `intersectCurves` (über `solveSystem`).
- `format.ts: entriesOf` erzeugt Einträge mit `latex`, `exact`, `line` (Text für neue Zeile: Punkt als Tupel, Asymptote `x=…`/`y=…`).

### 3.7 Graph
- `viewport.ts`: `View{cx,cy,sx,sy,width,height,xScale,yScale}` im **Achsenraum** (bei log-Achsen log10); `zoomAt` hält den Weltpunkt unter dem Cursor fest; Zoom-Grenzen linear 1e-9…1e9, log 2…20000 px/Dekade. `linearTicks` (1-2-5-Schritte, Nebenlinien ab 8 px), `logTicks` (Dekaden, Nebenlinien 2…9 ab 120 px/Dekade), `formatTick`.
- `sampler.ts` (`samplePolylines`): Pixelraum; Startschritt 2 px, rekursive Halbierung bis Tiefe 10, Abweichung von der Sehne > 0,25 px verfeinert, Sprungschwelle 4 px am Maximaltiefen-Blatt trennt Linien, Definitionsränder per Bisektion, Budget `min(30000, max(2000, 30·Breite))`; einzelne Punkte werden verworfen; Werte auf ±10⁶ geklemmt. `sampleParametric`: gleiche Idee mit Abstand zur Sehne, Start 300 Intervalle, Tiefe 12, Budget 60 000.
- `implicit.ts`: Raster 4 px, Marching Squares inkl. Sattelauflösung; **Polstellenfilter**: Kante nur gültig, wenn F an 3 Zwischenpunkten (¼,½,¾) annähernd monoton ist; Segmente werden über Kantenschlüssel zu Polylinien verkettet (für gestrichelte Ränder). `fillRects`: Zellen mit ≥ 2 wahren Ecken gefüllt (Zeilenläufe).
- `items.ts`: `PlotItem{id,line,color,kind,probe?,analysis?,curve?,draw(view)}`; `Shape` ∈ `lines{dashed}`, `fillPoly`, `fillRects`, `points{glyph}`. `analysis` (Ausdruck, Variable, Parameter) nur bei expliziten Funktionen; `curve{F,params}` (F(x,y)=0) bei expliziten und impliziten.
- `model.ts` (`buildModel`): Pass 1 sammelt Namen von `f(x)=…`; Pass 2 parst mit Funktionsnamen; **Ableitungsdefinitionen** `f'`, `f''` werden aus den Definitionen erzeugt (Schleife, bis nichts Neues); Parameterzeilen `a=2` in Textreihenfolge (Zeilen überschreiben Slider); Klassifikation je Zeile: `def` mit 1 Parameter → explizit; `y=…`/Ausdruck in x → explizit; `r=…` (nur θ) → polar (Standard θ∈[0,12π]); Tupel mit t → parametrisch (Standard t∈[−10,10]), konstantes Tupel → Punkt; `=` sonst → implizit (`reduceEven` ersetzt `u^(2k)` durch `u`, damit `(x−y)²=0` sichtbar wird); `<,>,≤,≥` (auch Ketten) → Ungleichung (`y<g(x)` über exakte Fläche, sonst Raster); `\left\{…\right\}` → Bedingung/Bereich (`extractRange`); fehlende Parameter → Zeile `pending` mit `missing[]`. Farben `PALETTE[zeilenindex % 6]`.
- `sliders.ts`: `stepSlider(s, dt)`: Rate = (max−min)/4 · speed pro Sekunde; Modi `forward` (Umlauf), `backward`, `pingpong`.
- `draw.ts`: Raster (Haupt/Neben), Achsen (Beschriftung bleibt am Rand, wenn die Achse außerhalb liegt), Füllungen zuerst (Alpha 0,22), dann Linien (gestrichelt `[8,6]`), dann Punkte (Glyphen circle/ring/up/down/diamond/square).

### 3.8 UI-Verhalten (ungeprüft im echten Fenster)
- `GraphView`: Ziehen verschiebt, Mausrad zoomt am Cursor (Shift: nur x, Alt: nur y), Doppelklick = Reset, Tasten (Graph fokussiert) `+ − ←↑↓→ 0 1`; Klick ohne Ziehen (< 4 px) ruft `onPick`; meldet verzögert (150 ms) den sichtbaren Bereich (`onRange`); Hover zeigt `f(x)` und rastet an Kurven (< 14 px) und Markern (< 12 px) ein.
- `GraphWorkspace`: Analyse für die gewählte explizite Funktion; zweite Kurve (explizit oder implizit) für Schnittpunkte; Fläche/Integral nur mit expliziten Funktionen; jedes Ergebnis hat „→ Zeile“.
- `CalcView`/`SolveSections`: mehrere Gleichungszeilen = System; eine Gleichung mit genau einer Unbekannten = Lösen; Ausdruck mit einer Variablen = Stammfunktion.

---

## 4. Aktueller Stand gegenüber dem Auftrag

| Auftragspunkt | Stand |
|---|---|
| 2 LaTeX-Parser/AST, KaTeX überall, Fehlermeldungen | ✅ Parser/AST/Drucker fertig. ⚠️ Eingabe: eigener zeilenweiser **Quelltext-Editor** mit KaTeX-Vorschau, Fehlertext, `\`-Vervollständigung und Bausteinleiste (siehe 5d). **Kein WYSIWYG-Mathe-Editor und keine Syntaxfärbung** – dafür wäre eine Bibliothek (z. B. MathLive) nötig; Entscheidung steht aus |
| 3 Graphen (explizit, implizit, parametrisch, polar, stückweise, Ungleichungen, mehrere) | ✅ |
| 4 interaktiver Graph (Zoom am Cursor, log-Achsen, Raster, Hover, Unstetigkeiten, adaptives Abtasten) | ✅ (UI ungeprüft im Fenster) |
| 5 Analyse (Nullstellen, Schnittpunkte, Extrema, Wendepunkte, Asymptoten, Ableitung, Integral, Stammfunktion, Tangente/Normale, Fläche, Gleichungen/Systeme) | ✅ mit Grenzen (Abschnitt 6); exakt und numerisch klar gekennzeichnet |
| 6 Slider/Parameter | ✅ automatisches Erkennen, Bereich/Schritt, Animation (mehrere gleichzeitig) |
| 7 Geometrie-Arbeitsbereich | ✅ Logik (Konstruktions-DAG, 24 Objektarten inkl. Anbindung an Funktionen, exakte Messungen, Undo/Redo) mit 45 Tests; ⚠️ **Oberfläche ungeprüft im echten Fenster**. Fehlt: Punkt auf Geraden/Kreis, Transformationen (Spiegeln/Drehen/Verschieben/Strecken), Tangenten an Kreise, Ortslinien, Texte, Zahlenobjekte (benannte Zahlen in der Geometrie), Bindung weiterer Felder an Ausdrücke (Winkel, Koordinaten von Vektoren …) |
| 8 Komplexe Zahlen, Vektoren, Folgen, Matrizen | ❌ nicht begonnen (Matrizen werden nur geparst/gedruckt; `i` unbekannt) |
| 9 Ausdruckspanel (Ordner, Umordnen, Ausblenden, Farben wählen, Notizen, Duplizieren, Referenzen, Umschalten gerendert/Quelltext) | ✅ Zeilen als Objekte mit stabiler Kennung: Hinzufügen, Löschen, Duplizieren, Umsortieren (Ziehen am Griff, Alt+↑/↓), Ausblenden, Farbwahl, Notiz, Rückgängig/Wiederholen, Quelltext-Ansicht aller Zeilen, Referenzen über `f(x)=…`/`a=2`. **Fehlt**: Ordner, Parse-Cache, Zeilenverweise per Namen außer Funktionen; ⚠️ Oberfläche ungeprüft im echten Fenster |
| 10 Speichern/Export (Projekte, Autosave, JSON, PNG/SVG, LaTeX, Drucken) | ✅ Logik mit 13 Tests (Format, Prüfung, Speicher, SVG, LaTeX); ⚠️ **Oberfläche und Dateiausgabe im Tauri-Fenster ungeprüft**. Autosave und Projektliste über `localStorage`; JSON-Import/Export, PNG, SVG, LaTeX als Datei **oder** in die Zwischenablage. **Fehlt**: Drucken, native Dateidialoge (Tauri-Plugins), Speichern der Rückgängig-Schritte, Ordner/Tags für Projekte |
| 11 Design (Hell/Dunkel, Undo/Redo, Kontextmenüs, anpassbares Layout) | ✅ Hell/Dunkel-Umschalter (5j), anpassbare Seitenleiste (5i); ⚠️ keine Kontextmenüs |
| 12/13 Windows-Paket | ✅ per GitHub Actions (NSIS, MSI, portable `.exe`, WebView2 offline). ⚠️ nur für das erste Gerüst bestätigt (Abschnitt 0) |
| Dokumente: README, Tastenkürzel-Dokumentation, Build-Anleitung | ✅ README, `SHORTCUTS.md`, Build-Anleitung |

---

## 5. Änderungen der letzten Sitzungen

### 5l. Sitzung „Schnellerer GitHub-Build“ (neu, **nicht gemessen**)
- **Befund**: Die Rust-Seite ist der Zeitfresser (die App hat keinen eigenen Rust-Code, aber Tauri/wry/WebView2-Abhängigkeiten sind groß): `lto = true` + `codegen-units = 1` linkte alle Abhängigkeiten bei jedem Lauf voll durch, die Bibliothek wurde zusätzlich als `staticlib` und `cdylib` gebaut (zwei weitere LTO-Links; beides nur für Android/iOS nötig), und es gab **keine `Cargo.lock`**, sodass jeder Lauf neue Abhängigkeitsversionen auflösen konnte und der `rust-cache` oft ins Leere lief.
- **Geändert**: (1) `src-tauri/Cargo.lock` neu (mit `cargo generate-lockfile` erzeugt, 406 Pakete; **muss mit ins Repository**). (2) `Cargo.toml`: `crate-type = ["rlib"]`; Release-Profil `lto = false`, `codegen-units = 16`, `panic = "abort"`, `opt-level = "s"` und `strip` bleiben (altes Profil steht als Kommentar). Die `.exe` wird dadurch etwas größer, die Laufzeit ändert sich praktisch nicht, da die Oberfläche in der WebView läuft. (3) Workflow: Tests und `tsc` laufen als eigener Job auf `ubuntu-latest` **parallel** zum Windows-Build (früher davor, auf Windows); `concurrency` bricht überholte Läufe ab; `CARGO_INCREMENTAL=0`; `rust-cache` mit `cache-on-failure`; Artefakt-Upload mit `compression-level: 0`; `timeout-minutes`.
- **Nicht gemessen und nicht geprüft**: Die KI-Umgebung kann keinen Windows-Build laufen lassen; Zeiten sind Erwartung, keine Messung. Der **erste** Lauf nach der Änderung baut ohne Cache und dauert so lange wie bisher oder länger; schneller sollte ab dem **zweiten** Lauf werden. Die Lockfile entstand mit Cargo 1.75 (Ubuntu), das neue Manifeste (`edition2024`) nicht lesen kann – `cargo metadata` lief lokal deshalb nicht durch; das aktuelle `stable` auf dem Runner kann das. Sollte der Build wegen der Lockfile scheitern, `Cargo.lock` löschen und neu erzeugen lassen (der Build legt sie dann selbst an; danach aus dem Lauf übernehmen).
- **Offen / möglich**: Der Installer bettet das WebView2-Offline-Paket ein (`offlineInstaller`, ~170 MB): Herunterladen und Packen kosten pro Lauf Zeit und werden nicht gecacht. Wer WebView2-Offline-Installation nicht braucht (Windows 10/11 bringen WebView2 meist mit), kann in `tauri.conf.json` auf `downloadBootstrapper` oder `embedBootstrapper` wechseln – das ändert das Produkt (Spezifikation: „vollständig offline“), deshalb nicht ohne Rückfrage geändert. Außerdem: `npm ci` + npm-Cache gingen erst mit einer `package-lock.json` (bewusst nicht angelegt, da hier auf Linux erzeugt und nicht unter Windows getestet; Gewinn gering).

### 5k. Sitzung „Leerer Start, Vektoren und komplexe Zahlen im Hauptgraphen“ (neu)
- **Leerer Start**: Ein neues Projekt beginnt mit einer leeren Zeile (die sechs Beispielzeilen `START` in `App.tsx` sind weg); der Rechner startet leer (`CALC_START = ""`, Beispiele weiter über die Beispielknöpfe). **Achtung**: Wer schon ein Projekt im `localStorage` hat, sieht beim Start weiter dieses Projekt – die alten Zeilen verschwinden nur durch Löschen des Projekts (Projekte ▾) oder ein neues Projekt.
- **Vektoren im Graphen** (`graph/vecplot.ts`, eingehängt in `buildModel` vor der normalen Zeilenlogik, nur ohne Definitionsbereich): `\vec{v}=(2,3)` (auch `\mathbf{v}`, `\overrightarrow{v}`) zeichnet einen Pfeil vom Ursprung, beschriftet mit dem Namen. Die Namen gelten für die folgenden Zeilen: `\vec{u}+\vec{v}`, `2\vec{u}`, `\vec{w}=\vec{u}-\vec{v}`, `\operatorname{proj}(u,v)` usw. laufen über `evalLinear`; ein freier Vektorausdruck wird mit „(x, y)“ beschriftet. Slider/Parameter in den Komponenten funktionieren (`\vec{v}=(a,2)`), fehlende Parameter melden „Parameter fehlen“. 3D-Vektoren und Skalare (z. B. `dot`) werden gespeichert und in der Zeile gemeldet, nicht gezeichnet. **Ohne `\vec` bleibt `v=(2,3)` wie bisher unausgewertet** (nur das nackte Tupel `(2,3)` ist ein Punkt).
- **Komplexe Zahlen im Graphen**: Jede Zeile mit `i` (oder einem zuvor definierten komplexen Namen) wird über `evalComplex` ausgewertet und als Punkt in der Zahlenebene gezeichnet (x = Realteil, y = Imaginärteil): `z=3+4i`, `w=z^2`, `\overline{z}`, `|z|` (Punkt auf der reellen Achse), `1+i`. Beschriftung: Name oder Wert („1+i“). Zeilen mit `x`, `y`, `r`, `θ` oder `t` gelten nicht als komplexe Zahl.
- **Zeichnen**: neue Formen `arrow` und `label` in `graph/items.ts` (`vectorItem`, `complexItem`, Item-Arten `vector`/`complex`), in `drawItems` gezeichnet (Pfeilkopf als Dreieck, Beschriftung kursiv mit Rand in Hintergrundfarbe; `drawItems` bekommt dafür das Theme). Der SVG-/PNG-Export nutzt dieselbe Zeichenroutine.
- **Tests**: 179 → 188 (`tests/vecplot.test.ts`: Pfeil/Spitze/Beschriftung, Summe/Vielfaches/Differenz, Slider und fehlende Parameter, 3D/Skalar/Fehler, `z`, `z^2`, Konjugierte, Betrag, Bestehendes unverändert, Beschriftungsformat; Fuzz-Test: 1500 zufällige Vierzeiler mit Vektor-/Komplex-Tokens werfen in `buildModel` und beim Zeichnen nie). Im Headless-Chromium mit der gebauten App geprüft: Pfeile und Punkte stehen an den richtigen Stellen, keine Konsolenfehler.
- **Grenzen**: Vektoren starten immer im Ursprung (kein Anlegen an einen Punkt/„Spitze an Fuß“ für Summen); keine Vektoren zwischen zwei Punkten (`\vec{AB}`); Pfeile/Punkte lassen sich nicht ziehen und haben keinen Hover-Wert; komplexe Zahlen erscheinen nur als Punkte (kein Pfeil, keine Polar-/Betragskreise, keine komplexen Funktionen `f(z)`/Ortskurven); Auswahl/Analyse-Panel kennt diese Objekte nicht; Folgenglieder noch nicht im Hauptgraphen; Zeilen im Editor zeigen `\overline{z}` als „conj(z)“.

### 5j. Sitzung „UI-Feinschliff und Fuzz-Tests“ (neu)
- **Hell/Dunkel-Umschalter** (`theme.ts`, Knopf in `ProjectBar`): System → Hell → Dunkel, gespeichert; CSS über `data-theme` am `<html>`; `GraphView` zeichnet über `useDark()` passend (die alte eigene `matchMedia`-Abfrage ist weg; `GeometryView.tsx` ist ein ungenutzter Rest und wurde nicht angefasst).
- **Strg+S** speichert die Projektdatei, **Strg+O** öffnet den Import (in `App.tsx`, `preventDefault`). Neue Datei `SHORTCUTS.md`.
- **Fuzz-Tests im Repo** (`tests/fuzz.test.ts`, fest gesät): Der Parser warf bei 4000 Zufallsstrings nie etwas anderes als `ParseError`; bei 600 Zufallsausdrücken erhalten `simplify` und der LaTeX-Rundlauf (`parse(toLatex(simplify(e)))`) den Wert, und `derivative` stimmt mit dem Differenzenquotienten überein – **keine neuen Fehler gefunden**. `tests/theme.test.ts` für die reine Theme-Logik. Tests: 176 → 179.
- **Geprüft im Headless-Chromium** (gebaute App): Umschalten schaltet Seite **und** Graph-Canvas (Pixel `24,24,27`), die Wahl bleibt nach Neuladen, Strg+S löst den Download „Mein Projekt.json“ aus, Strg+O öffnet den Dateidialog, keine Konsolenfehler. **Nicht geprüft**: Verhalten im Tauri-Fenster (WebView2 könnte Strg+S/O selbst abfangen), Systemwechsel hell↔dunkel im Modus „System“ zur Laufzeit.

### 5i. Sitzung „Layout des Graph-Reiters: Seitenleiste mit Kacheln“ (neu)
- **Wunsch des Nutzers**: alles zur Geometrie in einen ausklappbaren Tab rechts wie die Analyse, per Popup zwischen den Inhalten wählbar, kachelbar, damit später mehr hineinkommt.
- **Umgesetzt**: Die Geometrie-Werkzeugleisten über dem Graphen und die Objektliste im linken Panel sind weg; beides steht im Panel **Geometrie** (`GeometryPanel.tsx`). Die Analyse ist unverändert, nur als Panel **Analyse** in derselben Seitenleiste (`Dock.tsx`). Panels werden in `GraphWorkspace.tsx` in der Liste `panels` eingetragen (`id`, `title`, `render`); neue Inhalte brauchen sonst nichts. Standard: eine Kachel mit „Analyse“, ausgeklappt.
- **Zustand**: Werkzeug/Auswahl/Optionen der Geometrie wurden aus `GraphView` nach `geoUi.ts` (Hook in `GraphWorkspace`) verlegt; `GraphView` bekommt sie als Prop `geoUi` und meldet `available` (lineare Achsen). **Regel**: Ist das Geometrie-Panel nicht sichtbar (andere Kachel/eingeklappt), wird das Werkzeug auf „Bewegen“ zurückgesetzt – sonst würden Klicks im Graphen unbemerkt Objekte anlegen, und der Analyse-Pick („im Graph wählen“) hat nur im Werkzeug „Bewegen“ Vorrang.
- **Tests**: von 172 auf 176 (`tests/dock.test.ts`: Bereinigung gespeicherter Daten, Wählen/Tauschen/Hinzufügen/Schließen, Öffnen, Zufallsbedienung mit Invarianten).
- **Geprüft** (die KI-Umgebung erlaubt diesmal `npm install` und hat Chromium): `npm run build` (echte `@types/react`) fehlerfrei; die gebaute App in Headless-Chromium: Panel-Popup, Geometrie wählen, Punkte per Werkzeug setzen (Objektliste füllt sich), zweite Kachel, Schließen/Einklappen, Leiste mit Knopf je Panel, Werkzeug-Reset beim Einklappen, keine Konsolenfehler. **Nicht geprüft**: Ziehen der Breite, Verhalten im Tauri-Fenster (WebView2), sehr schmale Fenster, Anordnung nach Neustart der `.exe`.
- **Grenzen**: Kacheln liegen nur untereinander (keine Nebeneinander-Anordnung), gleich hoch (Höhe nicht ziehbar); es gibt nur die Anordnung für den Graph-Reiter (der Rechner-Reiter hat keine Seitenleiste).

### 5a. Sitzung „Geometrie-Arbeitsbereich“
- **Neu**: `src/geometry/` (siehe Abschnitt 2), `GeoList.tsx`, geometrische Ebene und Werkzeugleisten in `GraphView.tsx` (zunächst als eigener Reiter, auf Wunsch des Nutzers danach in den Graphen integriert – es gibt **keinen** Geometrie-Reiter mehr), Styles am Ende von `styles.css`; `DrawnItem.width` in `draw.ts` (Auswahl-Halo).
- **Mathematische Festlegungen**: Objekte referenzieren nur frühere Objekte (DAG per Reihenfolge). Schnittpunkt-Index: Gerade×Kreis nach wachsendem Parameter entlang der Geraden; Kreis×Kreis: Index 0 liegt links der Richtung Mittelpunkt₁→Mittelpunkt₂. Gibt es den Platz nicht (Tangente → nur Index 0; außerhalb von Strecke/Strahl/Bogen), ist der Punkt „nicht definiert“ und erholt sich, sobald er wieder existiert. Winkel = ungerichteter Winkel 0°…180° zwischen den Schenkeln; die Markierung nimmt den kleineren Drehsinn. Polygonfläche = |Schnürsenkelformel|/2 (bei selbstüberschneidenden Polygonen ist das die vorzeichenbehaftete Summe, kein „Flächeninhalt der Vereinigung“). Kreisfläche/-umfang exakt als `π·r²`/`2π·r`.
- **Exaktheit** wird nur behauptet, wenn jede Eingabe exakt ist: freie Punkte mit höchstens 6 Nachkommastellen (Raster-Fang erzeugt solche), Mittelpunkte, Schnitte von Geraden/Strecken/Strahlen, Lote, Parallelen, Mittelsenkrechten. Schnittpunkte mit Kreisen/Bögen und Winkelhalbierende sind **nur numerisch** (Folgemessungen dann `≈`). Winkel exakt als Gradzahl nur für 0/30/45/60/90/120/135/150/180°, sonst `arccos(…)` mit Näherung.
- **Punkte setzen/ziehen**: `geometry/snap.ts`. Erste Version rastete hart auf 0,5 ein (vom Nutzer als „zu snappy“ gemeldet). Jetzt: **sanfter Magnet** – jede Achse rastet nur ein, wenn der Zeiger höchstens 6 px von einer Rasterlinie entfernt ist (Rasterweite `niceStep(40/Maßstab)`, also 1 bei 40–50 px/Einheit); sonst frei, aber auf ein Zehntel Pixel als Zehnerpotenz gerundet (z. B. 0,001), damit freie Punkte **immer exakte Dezimalkoordinaten** behalten. Alt gedrückt halten schaltet den Magnet ab; Haken „Magnet“ in der Werkzeugleiste. Die Geometrie nutzt die Achsenskalen des Graphen (Shift/Alt-Zoom kann Kreise zu Ellipsen verzerren; Taste 1 = gleicher Maßstab).
- **Funktionsanbindung** (auf Wunsch des Nutzers vor „Speichern und Projekte“ gebaut): neue Objektarten `onfn` (Punkt (x, f(x)); `x` ist der Ziehparameter, y folgt der Kurve), `fncurve` (n-ter Schnittpunkt Funktion × Gerade/Strecke/Strahl/Kreis/Bogen), `fnfn` (Funktion × Funktion), `tangent`/`normal` (nur an Punkten mit Def `onfn`). Funktionen werden über `PlotItem.key` angesprochen (neu in `graph/items.ts`/`model.ts`): benannte `f(x)=…` unter ihrem Namen (stabil), alle anderen expliziten Kurven (`y=…`, `x^2`) unter `line-<Zeile>` (**verschiebt sich, wenn oberhalb Zeilen eingefügt/gelöscht werden**). Die Geometrie bekommt die Funktionen als `FnEnv` in `evaluate`; ändert sich ein Funktionsterm oder ein Slider, folgen Punkte und Schnittpunkte. Verschwindet die Funktion, sind die Objekte „nicht definiert“ und erholen sich beim Zurückkehren.
- **Schnittpunkte mit Funktionen**: Index = Reihenfolge nach x (Gerade/Kreis: nach x sortiert, nicht entlang der Geraden). Suchbereich ±100 für Geraden/Strahlen/Funktion×Funktion, bei Strecken/Kreisen/Bögen deren Umgebung; Werkzeug legt höchstens 12 Punkte an. Exakt (mit Wurzeln) nur, wenn Gerade/Kreis exakt sind **und** `intersectCurves` exakt löst (Polynome/rationale Funktionen), sonst numerisch mit ≈. Transzendente Funktionen (sin, e^x) laufen numerisch über die Bereichssuche und können Lösungen außerhalb oder eng beieinander liegende übersehen. Tangente/Normale exakt bei exaktem Punkt und exakter Ableitung; senkrechte und waagerechte Fälle sind abgedeckt.
- **Werkzeuge**: Klick auf Funktionsgraph (nur bei Punkt auf Funktion, Schnittpunkt, Tangente, Normale; Geometrieobjekte haben Vorrang) → `applyPick` mit Ziel `{type:"fn"}`; ein Klick mit Tangente/Normale legt Punkt und Linie in einem Schritt an. Auswahlen von Funktionen stehen als `fn:<Schlüssel>` in der Auswahlliste.
- **Tests**: von 58 auf 116; Invarianten per festem Zufall (`rng`), nicht gesäte Fuzz-Läufe sind nicht nötig, weil die Zufallskonstruktion deterministisch ist.
- **Geprüft in der KI-Umgebung**: Tests, Logik-Typcheck (strict), React-Typcheck mit Ersatz-Typen (strict, auch `--noUnusedLocals` für die neuen Dateien). **Nicht geprüft**: echtes Rendering, Pointer-Verhalten, Fang, Leistung beim Ziehen, `vite build` mit echten `@types/react`.

### 5f. Sitzung „Ausdruck → Geometrie“ (neu)
- **Neu**: `geometry/bound.ts`; `GObject.bind {x?, y?, r?}` (Texte, nicht Teil der `Def`) mit `bindableFields`, `setBinding`, `isDraggable` (berücksichtigt Bindungen) in `geometry/model.ts`; `evaluate(c, env?, scope?)` wertet gebundene Felder aus; `loadConstruction` übernimmt/prüft `bind` (nur zulässige Felder, nichtleere Texte ≤ 200 Zeichen); `GeoList.tsx` bekam den Knopf **ƒ** (Eingabefelder unter der Zeile, Übernehmen/Enter, Fehlertext, Liste verfügbarer Namen); `ToolOptions.radiusExpr/scope` und `GeoBinding.scope`.
- **Was sich binden lässt**: `x` und `y` eines freien Punkts, `x` eines Punkts auf einer Funktion, `r` eines Kreises mit Radius. Das Radius-Feld der Werkzeugleiste nimmt jetzt Zahl **oder Ausdruck** (`a+1`): dann wird der Kreis gleich gebunden. Leeres Feld = frei beweglich; vollständig gebundene Punkte lassen sich nicht ziehen, teilweise gebundene nur in der freien Richtung.
- **Verfügbare Namen**: Slider und Konstanten der Ausdrücke (`model0.params`), **nicht** Geometriewerte wie `d`/`x_A` – absichtlich, damit zwischen Geometrie → Ausdrücke (5e) und Ausdruck → Geometrie kein Kreis entsteht. Ein Feld mit unbekanntem Namen macht das Objekt „nicht definiert“ (Folgeobjekte ebenso); es erholt sich, sobald der Name da ist (z. B. nach „Slider anlegen“ in den Ausdrücken).
- **Exaktheit**: Sind alle verwendeten Slider-Werte glatte Dezimalzahlen (≤ 6 Nachkommastellen), bleibt der Wert exakt (`a+1` mit a = 2,5 → 7/2; `9π` bei Radius `a+1`, a = 2); sonst numerisch. Gebundener Punkt auf einer Funktion: exaktes y nur bei exaktem x.
- **Tests**: von 134 auf 143 (`geometry-expr.test.ts`: Auswertung/Prüfung der Ausdrücke, Punkt/Funktionspunkt/Kreis mit Bindung, Slider-Wechsel über die ganze Auflösung, Teilbindung und Ziehbarkeit, Fehlerfälle, Laden/Speichern und Bereinigung, Werkzeug mit Radius-Ausdruck, Geschwindigkeit).
- **Nicht geprüft** (KI-Umgebung ohne Fenster): Bedienung von ƒ (Eingabe, Enter/Escape, Layout der aufgeklappten Zeile), Radius-Feld mit Ausdruck im echten Fenster, Animation mit vielen gebundenen Objekten, `vite build` mit echten `@types/react`.

### 5e. Sitzung „Geometrie → Ausdrücke“
- **Neu**: `geometry/bindings.ts`, `renameObject`/`validObjectName` in `geometry/model.ts`; `App.tsx` baut zuerst `model0` (nur Slider/Konstanten, ändert sich beim Ziehen von Geometrie nicht) und löst dann per `resolveWithGeometry` auf; `GeoList.tsx` bekam ✎ (Umbenennen) und einen Hinweis „In Ausdrücken verwendbar: …“; unter dem Editor steht „Aus der Geometrie: m_1 = 2.83 …“.
- **Regel**: Ein Name, der in den Ausdrücken vorkommt, aber **weder Slider noch definierte Konstante (`a=2`) noch Funktion** ist, wird – wenn es ihn in der Geometrie gibt und er einen Wert hat – mit diesem Wert belegt. **Slider und Konstanten haben Vorrang.** Verwendbar: jede Messung (Abstand, Winkel **in Grad**, Fläche, Umfang) unter ihrem Objektnamen (`m_1`, oder frei vergeben über ✎, z. B. `d`) und jeder Punkt mit einbuchstabigem Namen als `x_A`, `y_A`. Objektnamen sind jetzt auf „ein Buchstabe, optional Index“ beschränkt (`validObjectName`), weil nur solche Namen in Ausdrücken ein einzelnes Symbol ergeben; `x, y, t, r, e` sind gesperrt.
- **Werte sind Zahlen** (wie Slider): Funktionen, die Geometriewerte benutzen, haben keine exakte Analyse (Nullstellen/Extrema numerisch), und Geometrie, die an solchen Funktionen hängt (Punkt auf Funktion), rechnet mit der Näherung.
- **Abhängigkeiten in beide Richtungen**: Reihenfolge der Auflösung ist Ausdrücke ohne Geometriebezug → Geometrie → Ausdrücke mit Bezug → Geometrie auf diesen Funktionen … (bis 6 Durchgänge). Ein **echter Kreis** (Funktion benutzt `y_P`, P liegt auf genau dieser Funktion) kommt nie in Gang: es fehlt der Startwert, `y_P` bleibt „Parameter fehlen“ (und es wird ein Slider vorgeschlagen). Sehr lange Ketten (> 6 Stufen) werden mit einer Warnung unter dem Editor markiert.
- **Tests**: von 127 auf 134 (`geometry-bindings.test.ts`: Namen/Werte, Umbenennen, Auflösen mit Ziehen, Vorrang von Slider/Konstanten, Ketten, Kreis, Geschwindigkeit).
- **Nicht geprüft** (KI-Umgebung ohne Fenster): Bedienung von ✎ (Eingabefeld, Enter/Escape/Verlassen), Darstellung der Anzeige unter dem Editor, Leistung beim Ziehen mit vielen abhängigen Ausdrücken, `vite build` mit echten `@types/react`.

### 5d. Sitzung „Ausdruckseditor“
- **Neu**: `src/editor/*`, `ExprEditor.tsx`; `App.tsx` hält `rowsHist` statt `src`; `buildModel(src, params, {ids, colors})` (neue optionale Parameter); `PlotItem.key` für Zeilen mit Kennung = `row:<Kennung>`; Projektformat **Version 2**; `mapFnKeys` in `geometry/model.ts`.
- **Wichtigste Wirkung**: Unbenannte Funktionen (`y=2x+1`) werden von der Geometrie jetzt über die **stabile Zeilenkennung** angesprochen. Umsortieren, Einfügen oder Löschen anderer Zeilen verschiebt den Bezug nicht mehr (Problem aus 5a erledigt). Ohne `ids` (Tests, Rechner) bleibt `line-<Index>`.
- **Verhalten**: Ausgeblendete Zeilen werden dem Modell als leere Zeilen übergeben (Zeilennummern bleiben gleich; Geometrie an einer ausgeblendeten Funktion ist „nicht definiert“ und erholt sich beim Einblenden). Farben werden beim Anlegen der Zeile fest vergeben (erste freie Palettenfarbe) und ändern sich beim Umsortieren nicht mehr. Die Quelltext-Ansicht weist Zeilen nach Position zu: wer dort Zeilen ausschneidet/einfügt, verschiebt deren Farbe/Notiz/Ausblenden mit.
- **Tests**: von 116 auf 127.
- **Nicht geprüft** (KI-Umgebung ohne Fenster): Aussehen und Bedienung des Editors (Fokus nach Enter/Löschen, Cursor nach Einfügen, Vervollständigungsliste, Griff-Ziehen, Farbwähler in WebView2, Tab-Taste), Leistung bei vielen Zeilen, `vite build` mit echten `@types/react`.

### 5c. Sitzung „Speichern und Projekte“
- **Neu**: `src/project/*`, `ProjectBar.tsx`; `GraphView` bekam `restore`/`onViewState`/`exporter` (Props, über `GraphWorkspace` durchgereicht) und eine gemeinsame Zeichenfunktion `paintBase` für Bildschirm, PNG und SVG; `loadConstruction`/`parseDef` in `geometry/model.ts`; `PlotItem`-Ansicht wird beim Reiterwechsel nicht mehr zurückgesetzt (die zuletzt gemeldete Ansicht wird wiederhergestellt).
- **Ablauf**: Beim Start wird das zuletzt geöffnete Projekt geladen (sonst das zuletzt geänderte, sonst ein neues „Mein Projekt“ mit den Startausdrücken, das sofort in der Liste steht). Änderungen an Ausdrücken, Slidern (ohne Animationszustand), Geometrie (nur der aktuelle Stand), Ansicht und Name lösen nach 700 ms ein Speichern aus, wenn sich der Inhalt wirklich geändert hat (`dataKey`); Öffnen eines Projekts ändert dessen „geändert am“ nicht. Die Standardansicht wird nicht als Änderung gespeichert.
- **Tests**: von 103 auf 116 (`project.test.ts`: Geometrie-Rundreise samt Funktionsobjekten, 17 Arten beschädigter Geometrie, Datei-Rundreise, 600 zufällig beschädigte Dateien ohne Ausnahme, Slider-/Ansichtsbereinigung, LaTeX, Speicher inkl. „voll“ und beschädigter Einträge, SVG-Aufzeichnung und kompletter Graph als SVG).
- **Nicht geprüft** (KI-Umgebung ohne Fenster): Aussehen der Leiste/Menüs, ob `<a download>` in der gepackten `.exe` einen Dialog zeigt, Zwischenablage-Rechte (`clipboard.readText`, Bilder), `localStorage`-Verhalten nach Neustart der `.exe`, `vite build` mit echten `@types/react`.

### 5b. Sitzung „Fehler beheben, Grenzen verbessern“

**Fehler (per Zufallstests gefunden und behoben)**
1. Drucker (`latex.ts`): falsche Vorzeichen/fehlende Klammern bei nicht vereinfachten ASTs (`x-(y+z)`, `x-(-x)`, `-(a+b)`) → `termSign`, `flipNeg`, `flattenMul`, `isSumLike`, `paren` bei negativen Einzelsummen.
2. `simplify.ts`: `sAdd` verteilt `Zahl·(Summe)` innerhalb von Summen (`x-(x+1)=-1`); Sortierung bei gleichem Grad nach Term ohne Koeffizient; `e^{…}`-Faktoren hinter die Variablen (`x·e^x`).
3. Grenzwert-Einsetzung: Prüfung am rohen Ausdruck (0·∞ wurde zu 0 gekürzt).
4. Analyse/Löser: Nenner bleiben erhalten (`x²/x=0` hat keine Lösung, `x²/x` hat eine Lücke bei 0); Analyse sucht numerisch am **ungekürzten** Ausdruck.
5. Uneigentliche Integrale (`∫₋₁¹ 1/x`) wurden als exakt ausgegeben → Polstellenprüfung in `definiteIntegral`.
6. Polynome haben keine „Asymptoten“ mehr; Definitionen, die andere Definitionen aufrufen (`g(x)=f(x)+1`), wurden vorher ohne Funktionsnamen geparst.

**Neue/verbesserte Fähigkeiten**: Integration (siehe 3.5), exakte Wurzeln für Kubiken/`x^n=c`/Polynome in x², exakte 2×2-Systeme per Elimination und Widerspruchserkennung, Newton mit Bereich je Variable, `intersectCurves` + Auswahl impliziter Kurven im Panel (`PlotItem.curve`), Ableitungsstriche `f'(x)`, `f''(x)`, **exakte Grenzwerte** (`limits.ts`) und bessere numerische Divergenzerkennung, `reduceEven` für implizite Kurven, einstellbarer Suchbereich im Rechner (`computeSections(src, range)`), `expand(e, intoFunctions)`.

**Tests**: von 36 auf 58; Zufallstest (fest gesät) in `improve.test.ts`. Die ungesäten Fuzz-Skripte (Parser mit 30 000 Zufallsstrings, Zeichnen von ~350 Zufallskurven, Ausdrucksgenerator mit Ableitungsvergleich) lagen nur in `/tmp` und sind **nicht im Repo** (siehe Schritt 6).

**Frühere Sitzungen (Kurzfassung)**: Gerüst (Tauri+React+KaTeX, Actions-Workflow) → Engine (Parser, AST, Vereinfachen, Ableiten, Auswerten, Drucker) → Graph (Viewport, adaptives Abtasten, Raster, log-Achsen, Hover) → Slider und Kurventypen (implizit, parametrisch, polar, Ungleichungen, Definitionsbereiche) → Analyse (Panel, Integration, Löser, Tangente, Fläche).

---

### 5g. Zusatztools: komplexe Zahlen, Vektoren, Matrizen, Folgen (neu, UI ungeprüft)

Alles liegt in `src/algebra/` (reine Logik, kein React) und erscheint als Abschnitte im **Rechner-Reiter**; getestet in `tests/algebra.test.ts` (11 Tests). Die Anzeige (`SolveSections`, `MiniPlot`) wurde nur per Typcheck geprüft, nicht im Fenster gesehen.

- `cx.ts` / `complex.ts`: komplexe Zahlen als Paar exakter Ausdrücke (Real-/Imaginärteil). `i` ist die imaginäre Einheit (freies Symbol `i`, Summationsindizes bleiben unberührt). Betrag, Argument (Vielfache von π/12 werden nachgerechnet erkannt, sonst `arctan`), Polarform, Konjugierte, Potenzen, exp/ln/sin/cos/tan/sinh/cosh/tanh, Hauptwert-Wurzeln (`\sqrt{3+4i}` = `2+i`), `\operatorname{roots}(w, n)`. Funktionen `Re`, `Im`, `arg`, `conj`, `\overline{z}`.
- `polyroots.ts`: alle komplexen Nullstellen rationaler Polynome (rationale Wurzeln, quadratische Reste exakt, Rest numerisch per Durand–Kerner). Genutzt in `solutions.ts`: die Gleichungslösung im Rechner ergänzt bei nicht-reellen Lösungen den Abschnitt „Komplexe Lösungen“ (`x^2+1=0`).
- `matrix.ts` (exakt über ℚ: det, Inverse, Rang, rref, Kern, Potenz, charakteristisches Polynom), `vector.ts` (Skalar-/Kreuzprodukt, Länge, Einheitsvektor, Projektion, Winkel mit exakter Erkennung), `eigen.ts` (Eigenwerte exakt, soweit `complexRoots` es kann; Eigenvektoren exakt für rationale Eigenwerte und alle 2×2, sonst numerisch), `linear.ts` (Auswerter für Ausdrücke: `(1,2,3)`, `\begin{pmatrix}`, `+`, Skalar-/Matrixprodukt, `a\times b`, `A^{-1}`, `A^T`, `A^n`, `|v|`, `\begin{vmatrix}`, `\operatorname{det|inv|tr|rank|rref|transpose|id|dot|cross|norm|unit|proj|angle|eig|eigvec|solve|independent}`). Variablen aus Definitionszeilen (`A=…`, `u=(1,2,3)`, `z=3+4i`) gelten für die folgenden Zeilen.
- `sequence.ts`: Folgen `a_n=…` und `a_{n+1}=…` mit Anfangswerten (Ordnung ≤ 4): exakte Glieder, geschlossene Form für lineare Rekursionen 1. Ordnung und 2. Ordnung mit rationalen Wurzeln (an den ersten Gliedern nachgerechnet), Typ, Grenzwert (exakt, wo herleitbar; sonst numerisch und als Näherung gekennzeichnet), Monotonie (nur Beobachtung), Summe/Reihe.
- `extras.ts`: Erkennung und Verteilung. Greift nur, wenn eine Zeile eine Matrix, ein Zahlen-Tupel, eine Vektorfunktion, `i` oder eine Folgenzeile enthält; sonst gilt die bisherige Rechnerlogik (`computeExtras` liefert `null`). Der Parser hat dafür `\vec`/`\mathbf` (transparent), `\overline`/`\bar` (= `conj`) und die Option `vectorOps` (`\times` = `cross`).
- `miniplot.ts` + `MiniPlot.tsx`: kleine SVG-Zeichnungen (Zahlenebene, Pfeile, Folgenglieder mit Grenzwertlinie) **im Rechner**, nicht im Hauptgraphen.

Grenzen: Matrizen mit Variablen nur für Determinante (bis 4×4) und elementweise Rechnung; Eigen-/Inverse-/Rangberechnung nur für Zahlenmatrizen. Keine komplexen Vektoren/Matrizen. Vektorpfeile und komplexe Zahlen sind seit 5k im Hauptgraphen, Folgen noch nicht. `x^4+1` u. ä.: komplexe Nullstellen nur numerisch.

### 5h. Rechner überarbeitet: Suchbereich, Rechenblatt, Oberfläche (neu, UI ungeprüft)

**Suchbereich (`engine/roots.ts`, `engine/solve.ts`)** – Ursache des Fehlers „bei größerem Bereich keine Lösung“: `scanRoots` tastete nur ein gleichmäßiges Raster (4000 Punkte) ab, so fielen bei großem Bereich dicht beieinander liegende Lösungen heraus (`ln x = x−5`, `x² = ln x + 3`), und ±∞ am Überlauf (`eˣ = 10⁶` bei ±10⁷) galt nicht als Vorzeichenwechsel. Jetzt: `scanGrid` = gleichmäßig **plus** logarithmisch gestaffelt (48 Punkte je Zehnerpotenz ab 1e-6), ±∞ behält sein Vorzeichen, Rauschen unter 1e-6 erzeugt keine Scheinlösungen (`tan x = x` → genau 5 Lösungen in ±10). Ohne Treffer wird der Bereich automatisch je ×10 erweitert (bis ×10⁵, mit Hinweis). Mehr als 40 Lösungen: die 40 nächsten an 0 plus Hinweis; `sin x = 0,5` wird als 2π-periodisch erkannt (`periodOf`). Der Systemlöser bekommt zusätzlich Startwerte ±10^k. Regressionstests in `tests/worksheet.test.ts`.

**Rechenblatt (`analysis/worksheet.ts`)** – der Rechner-Reiter hat jetzt eine **eigene** LaTeX-Eingabe (nicht mehr die Zeilen des Graphen; der Text bleibt per `localStorage` erhalten, steckt aber nicht in der Projektdatei):
- **Blöcke** durch Leerzeilen; jeder Block bekommt eine Ergebniskarte. Mehrere Gleichungen in einem Block = Gleichungssystem.
- **Definitionen**: `f(x)=…` (beim ersten Mal) oder `f(x):=…` definiert eine Funktion, `a:=\sqrt{2}` eine exakte Konstante; gelten in allen folgenden Zeilen und Blöcken. Ist `f` schon definiert, ist `f(x)=0` eine **Gleichung** (neu definieren nur mit `:=`).
- **Ungleichungen** (`<`, `≤`, `>`, `≥`, `≠`, Ketten `1<x<5`) in Intervallschreibweise; exakt für rationale Funktionen, sonst numerisch im Suchbereich (inkl. Definitionsränder), als Näherung gekennzeichnet.
- Ausdrücke: Vereinfachung, Dezimalwert, Ableitung, Stammfunktion. Zusatztools (5g) laufen weiter, Namen aus früheren Blöcken gelten (`computeExtras(src, prelude)`); eine Konstante allein löst sie nicht aus.
- Parse-Fehler pro Zeile mit Position (`LineError`), andere Blöcke rechnen weiter. Folgenzeilen (`a_{n+1}=…`) werden nicht vom normalen Parser gelesen.
- `computeSections` (alt) bleibt für die Tests bestehen; die Oberfläche nutzt `computeWorksheet`.

**Oberfläche** – `CalcView.tsx` (zwei Spalten: Eingabe | Ergebnisse, live mit 250 ms Verzögerung), `CalcInput.tsx` (Bausteinleiste nach Gruppen, `\`-Befehlsvervollständigung mit Tab, Beispiele, „Zeilen aus dem Graphen übernehmen“), `SolveSections.tsx` (Kopierknopf pro Ergebnis, Quellzeile), Hilfen und Beispiele in `editor/calc.ts` (jedes Beispiel ist getestet). Im Rechner-Reiter ist das linke Ausdruckspanel ausgeblendet. Nur per Typcheck geprüft, nicht im Fenster gesehen.

## 6. Bekannte Probleme und Grenzen

1. **Oberfläche ungeprüft**: React-Komponenten wurden nur mit Ersatz-Typen geprüft. Mit den echten `@types/react` können Typfehler auftreten (Handler sind bewusst mit strukturellen Typen wie `(e: { target: { value: string } })` geschrieben, um das zu vermeiden). Laufzeitverhalten von Pointer-/Wheel-Events, `ResizeObserver`, DPR-Skalierung, Panel-Layout und Slider-Animation ist nie gesehen worden.
2. **Leistung der Slider-Animation**: Jeder Frame ruft `buildModel` (parst alle Zeilen neu) und zeichnet neu; die Analyse läuft bei jedem Parameterwert erneut (numerisch ~4000 Auswertungen je Suche). Bei vielen Zeilen/impliziten Kurven vermutlich zu langsam → Parse-Cache und Throttling einplanen.
3. **Integration**: keine Stammfunktion für z. B. `e^{x²}`, `sin(x)/x`, `√(sin x)`, `1/ln x`, `sin(x)·cos(2x)` (verschiedene Argumente), `sinh^n/cosh^n`, `x^n·arcsin x`, Partialbrüche mit mehrfachen irreduziblen Faktoren, Trigonometrische Substitution für allgemeine Wurzeln.
4. **Nullstellen**: ab Grad 5 (und Quartiken ohne x²-Struktur) nur numerisch; numerische Suche nutzt 4000 Stützstellen im **sichtbaren Bereich** (schmale Nullstellenpaare/Pole können übersehen werden); `recognize` ist nur eine Vermutung und wird nur bei exaktem Beweis als „exakt“ gezeigt.
5. **Grenzwerte**: exakt nur für die Muster aus 3.5; einseitige Grenzwerte mit Betrag/Vorzeichen (`|x|/x`) bleiben numerisch; `sin x` bei ∞ existiert nicht (bleibt NaN). Grenzwert-Knoten werden im Graphen nicht gezeichnet (nur Rechner/numerisch).
6. **Systeme**: Newton aus Gitter kann Lösungen verfehlen; nichtlinear nur n Gleichungen für n≤3 Unbekannte; exakt nur 2×2 mit Eliminierbarkeit (z. B. nicht Kreis ∩ Hyperbel).
7. **Implizit**: Raster 4 px (dünne Strukturen/Singularitäten können fehlen), isolierte Punkte (`x²+y²=0`) und Doppelwurzeln in Differenzen (`(x−y)²−0.0=0` wird gelöst, aber `(x²+y²)²=0` nicht) fehlen; Ränder von Ungleichungsketten werden nicht gezeichnet; Hover-Einrasten nur bei expliziten Kurven.
8. **Analyse nur für explizite Funktionen** `y=f(x)`; parametrische/polare/implizite Kurven werden nicht analysiert (nur Schnittpunkte implizit/explizit). Fläche/Integral nur explizit.
9. ~~README veraltet~~ – am Ende der Sitzung korrigiert (Engine-Tabelle vollständig, Abschnitt „Noch nicht enthalten“ aktuell).
10. **Domänenerweiterung** durch `simplify` (siehe 3.3) kann bei Rechner-Ausgaben Definitionsbereiche erweitern (`(√x)²→x`).
11. **Parser-Lücken**: siehe 3.2 (`\vec`, komplexes `i`, Listen, `\mathrm{d}`); Vektoren/Matrizen/Tupel höherer Dimension werden nicht berechnet bzw. gezeichnet; Matrizen nur geparst und gesetzt.
12. **Editor-Grenzen**: Undo/Redo gilt nur für Ausdrücke und – getrennt – für die Geometrie (zwei Verläufe, kein gemeinsamer); kein WYSIWYG (Abschnitt 4). Persistenz siehe 5c und Punkt 16, Editor siehe 5d und Punkt 17.
13. **Tauri-Seite leer**: keine Rust-Befehle, keine Tauri-Plugins (Dateien laufen über Browser-Funktionen); `csp: null`; Bundle-Kennung `de.example.matheapp` ist ein Platzhalter. Nicht signierte `.exe` löst SmartScreen aus.
14. Ausgaben sind **deutsch hartkodiert** (kein i18n).
15. **Geometrie – Grenzen**: Oberfläche ungeprüft (siehe 5a). Kein „Punkt auf Objekt“ (jeder freie Punkt liegt frei in der Ebene; ein Punkt auf einer Geraden/einem Kreis lässt sich nur als Schnittpunkt konstruieren), keine Transformationen, Tangenten, Ortslinien, Texte, Winkel zwischen zwei Geraden, regelmäßigen Polygone. Schnittpunkte mit Kreisen sind numerisch; beim Ziehen durch eine Tangente (Doppelpunkt) verschwindet Index 1 und erscheint danach wieder – bei gleichzeitigem Wechsel der Reihenfolge entlang der Geraden können Index 0/1 vertauscht erscheinen. Objektliste rendert pro Bewegung alle LaTeX-Zeilen neu (bei sehr vielen Objekten Leistung prüfen). Die Geometrie teilt die Ansicht mit dem Graphen und kennt explizite Funktionen (Punkt auf Funktion, Schnittpunkte, Tangente/Normale); **nicht** angebunden: implizite/parametrische/Polar-Kurven als Partner und Slider als Zahlenobjekte (Richtung Ausdruck → Geometrie); die Rückrichtung Geometrie → Ausdrücke gibt es (5e, Punkt 18). Während Slider animiert werden, wird die Auswertung der Funktions-Schnittpunkte pro Bild neu gerechnet (Zwischenspeicher greift nur bei unverändertem Funktionsterm); keine Persistenz (Schritt 2). Sehr große Kreise werden nur im sichtbaren Winkelbereich abgetastet (Heuristik bei stark verzerrter Ansicht – dort ist die Ansicht aber ohnehin 1:1 voreingestellt, Zoom bleibt gleichmäßig).
16. **Speichern – Grenzen**: Die Projekte liegen im `localStorage` der Webansicht (WebView2-Datenordner unter `%LOCALAPPDATA%\<Bundle-Kennung>`). **Ändert sich die Kennung `de.example.matheapp` in `tauri.conf.json`, sind die gespeicherten Projekte für die neue App unsichtbar** – vorher exportieren! Portable `.exe` und Installer teilen sich dieselben Daten (gleiche Kennung). Speicher ist auf etwa 5 MB begrenzt (Fehlermeldung „Der Browser-Speicher ist voll“, vorhandene Daten bleiben). Dateiausgabe nutzt `<a download>` (Blob) und die Zwischenablage; ob die gepackte `.exe` dabei einen Speichern-Dialog zeigt oder still in den Download-Ordner schreibt, ist **ungeprüft** – deshalb gibt es überall auch „Kopieren“, und Import geht per Dateiwähler **oder** Einfügen aus der Zwischenablage. Der Graph-Export (PNG/SVG) ist immer im hellen Design und ohne Auswahlmarkierungen; Drucken fehlt bewusst (Canvas bliebe im dunklen Design). Die Ansicht (Mitte, Maßstab, Log-Achsen, Raster) wird gespeichert, die Rückgängig-Schritte, geöffnete Analysepanels, Werkzeugwahl und Auswahl nicht. Geladene Dateien werden streng geprüft (`parseProject`, `loadConstruction`), beschädigte Teile führen zu einer Fehlermeldung statt zu Ausnahmen; beim Import wird immer ein **neues** Projekt angelegt.
17. **Editor – Grenzen**: Eingabe bleibt LaTeX-Quelltext (mit Vorschau darunter), **kein** WYSIWYG-Formelfeld, keine Syntaxfärbung, keine Klammer-Paarung/-Hervorhebung. Vervollständigung kennt nur die vom Parser unterstützten Befehle. Keine Ordner/Gruppen, kein Verknüpfen von Zeilen per Name über Funktionen/Parameter hinaus, kein Parse-Cache (jede Änderung wertet alle Zeilen neu aus). Die Bausteinleiste fügt in die zuletzt bearbeitete Zeile ein. Zeilen sind einzeilig (Einfügen mehrzeiligen Textes erzeugt mehrere Zeilen).
18. **Geometrie → Ausdrücke – Grenzen**: Winkel stehen in Grad (Bogenmaß: `m_1\cdot\pi/180`; `^\circ` kennt der Parser nicht). Punktkoordinaten nur für Punkte mit **einbuchstabigem** Namen (`x_A`; bei `A_1` gibt es keine). Nur Messungen und Punkte werden bereitgestellt (kein Kreisradius/Streckenlänge ohne Messung, keine Geradensteigung); wer mehr braucht, legt eine Messung an. Der **Rechner-Reiter** kennt die Geometriewerte nicht. Umbenennen ändert nur die Objektliste: Ausdrücke mit dem alten Namen verlieren ihren Wert („Parameter fehlen“). Beim Laden alter Projekte mit Namen, die nicht dem neuen Namensschema entsprechen, bleiben diese erhalten, sind aber nicht in Ausdrücken verwendbar.
19. **Ausdruck → Geometrie – Grenzen**: Nur `x`/`y` (freier Punkt), `x` (Punkt auf Funktion) und `r` (Kreis mit Radius) sind bindbar – nicht Winkel, Bogenenden, Vektoren oder Messungen; Kreise durch zwei Punkte lassen sich über gebundene Punkte steuern. Gebundene Ausdrücke sehen nur Slider und Konstanten (keine Funktionen wie `f(2)`, keine Geometrienamen). Ein Punkt, dessen Bindung nicht auswertbar ist, wird nicht angezeigt (keine Warnung außer „nicht definiert“ in der Liste). Die Bindung hängt am Objekt, nicht an der Konstruktion: Duplizieren gibt es für Geometrieobjekte nicht. Die Slider-Animation rechnet pro Bild alle gebundenen Felder und Funktions-Schnittpunkte neu.

---

## 7. Designentscheidungen und Begründungen

| Entscheidung | Begründung |
|---|---|
| **Exakte rationale Zahlen (BigInt)** statt Floats im AST | Exakte Ergebnisse (`0.1+0.2=3/10`), klare Trennung exakt/Näherung; Floats entstehen nur in `compile`. |
| **Kein `eval`**, Closure-Baum | Vorgabe des Auftrags; schnell genug für den Graphen. |
| Engine **rein und UI-frei** | Vollständig mit `node` testbar, obwohl in der KI-Umgebung weder Browser noch Netz verfügbar sind. |
| **Jede „exakt“-Aussage wird bewiesen oder gegengeprüft**: Stammfunktion durch Ableiten, Nullstelle durch exaktes Einsetzen (`exactRoot`), Grenzwert gegen numerische Näherung, Integral gegen Numerik + Polstellenprüfung | Auftrag: Korrektheit vor Funktionsumfang; lieber „Näherung“ als falsches Exakt. |
| Analyse sucht am **ungekürzten** Ausdruck | `simplify` erweitert Definitionsbereiche. |
| Nenner bleiben in `rationalForm(…, false)` erhalten | `x²/x` ist bei 0 nicht definiert. |
| **Eine Zeile = ein Objekt**, Typ wird aus der Form erkannt (Desmos-Prinzip) | Einfaches Modell; `f(x)=…`, `a=2`, `y<…`, `r=…`, `(x(t),y(t))`. |
| Parameter über **`a=2`-Zeilen und Slider** (Zeilen gewinnen) | Beides wie in Desmos; Slider werden aus `UndefinedSymbolError`/`missing` angeboten. |
| Definitionsbereich als **`\left\{ … \right\}`** am Zeilenende | Desmos-Syntax; gleichzeitig Bereich für t/θ. |
| Polar-Standard 0…12π, parametrisch −10…10 | Sichtbare Standardkurven (Spirale, Parabeln); per Bereichsangabe überschreibbar. |
| **`\log` = Basis 10** | wie Desmos/Taschenrechner; `\ln` natürlich. |
| LaTeX-Treue (`x^23` = x²·3) | „Standard-LaTeX“ laut Auftrag; Fehlermeldung bei `^-1`. |
| Zeichnen in **Pixelkoordinaten** über `PlotItem.draw(view)` | Zoom/Pan ohne Zustand im Objekt; log-Achsen einheitlich. |
| Analyse-Ergebnisse als **bearbeitbare Zeilen** („→ Zeile“) | Auftrag: Analyseergebnisse als eigenständig editierbare Ausdrücke; deshalb muss `toLatex` wieder einlesbar sein. |
| Tests **vor** dem Build im Workflow | Fehlerhafte Mathematik erzeugt keine `.exe`. |
| Node 22 + `--experimental-strip-types` | Keine Test-/Transpiler-Abhängigkeit installierbar (kein Netz). **Folge**: nur „löschbare“ TypeScript-Syntax in `src/engine|analysis|graph` – **keine `enum`, `namespace`, Konstruktor-Parameter-Properties**; Importe mit Endung `.ts`; Typen mit `import type`. |
| GitHub Actions statt lokalem Build | Kein Windows/Netz in der KI-Umgebung, Nutzer ohne Claude Code. |
| ~~Hell/Dunkel nur per System~~ | erledigt in 5j (Umschalter in der Kopfleiste). |

---

## 8. Entwicklungsanleitung

### 8.1 Lokal (nur wenn Node 22, Rust, VS-Build-Tools installiert)
```
npm install
npm run tauri icon app-icon.png     # einmalig, erzeugt src-tauri/icons
npm test                            # 188 Tests (Node >= 22.6)
npm run tauri dev                   # Entwicklung
npm run tauri build                 # Installer + exe in src-tauri/target/release
```

### 8.2 Windows-.exe ohne lokale Umgebung (der Weg des Nutzers)
Dateien entpacken → GitHub Desktop (Add local repository, Commit, Push, Branch `main`) → GitHub → Reiter **Actions** → Lauf „Windows-Build“ → unten **Artifacts**. Bei rotem Lauf den fehlgeschlagenen Schritt kopieren und der KI geben. Der Workflow führt `npm test` vor dem Build aus.

### 8.3 In der KI-Umgebung (ohne Netz) prüfen
```
# Tests (alle oder eine Datei)
node --experimental-strip-types --test "tests/*.test.ts"
node --experimental-strip-types --test tests/improve.test.ts

# Typcheck Engine/Analyse/Graph ohne React:
tsc --ignoreConfig --noEmit --strict --target ES2020 --lib ES2020,DOM --module esnext \
    --moduleResolution bundler --allowImportingTsExtensions src/engine/*.ts src/analysis/*.ts src/graph/*.ts src/geometry/*.ts

# Typcheck inkl. React-Komponenten mit Ersatz-Typen (Datei /tmp/stubs.d.ts anlegen):
tsc --ignoreConfig --noEmit --strict --jsx react-jsx --target ES2020 --lib ES2020,DOM,DOM.Iterable \
    --module esnext --moduleResolution bundler --allowImportingTsExtensions --skipLibCheck --isolatedModules \
    /tmp/stubs.d.ts src/*.tsx src/engine/*.ts src/graph/*.ts src/analysis/*.ts src/geometry/*.ts
```
Inhalt von `/tmp/stubs.d.ts` (muss bei neuen Hooks erweitert werden):
```ts
declare module "react" {
  export function useMemo<T>(f: () => T, d: unknown[]): T;
  export function useState<T>(i: T | (() => T)): [T, (v: T | ((p: T) => T)) => void];
  export function useRef<T>(i: T): { current: T };
  export function useEffect(f: () => void | (() => void), d?: unknown[]): void;
  const React: any; export default React;
}
declare module "react/jsx-runtime" { export const jsx: any; export const jsxs: any; export const Fragment: any; }
declare module "react-dom/client" { const x: any; export default x; }
declare module "katex" { const k: { renderToString(s: string, o?: object): string }; export default k; }
declare namespace JSX { interface IntrinsicElements { [k: string]: any } interface IntrinsicAttributes { key?: any } }
declare module "*.css";
```
Hinweise: `tsc` meldet „tsconfig.json is present …“, wenn Dateien übergeben werden → `--ignoreConfig` verwenden. Auslieferung: `cd /home/claude && python3 -c "import shutil; shutil.make_archive('/mnt/user-data/outputs/mathe-app','zip','/home/claude','mathe-app')"` und `present_files`. Python-Skripte zum Patchen: Backslashes in Testdateien nur mit **Raw-Strings** (`r'''…'''`) schreiben, sonst werden sie verdoppelt.

### 8.4 Konventionen
Neue Logik zuerst als reines Modul + Test; „exakt“ nur mit Beweis; UI-Texte Deutsch; keine `enum`/Parameter-Properties in Engine-Code; `toLatex`-Ausgaben müssen parsebar bleiben; nach jeder Änderung Tests + Typcheck; README und diese Datei aktuell halten.

---

## 9. Nächste Schritte (Priorität)

0. **Geometrie im echten Fenster prüfen lassen**: Der Build bis einschließlich Analyse lief laut Nutzer („es funktioniert alles“). Die Geometrie im Graphen (Werkzeugleisten über dem Graphen, Objektliste links unten) muss der Nutzer erst pushen und prüfen; er bestätigte zuvor die erste Geometrie-Fassung (eigener Reiter) als funktionierend: Punkte setzen/ziehen, „Beispiel laden“ und die Eckpunkte ziehen (Umkreis muss folgen), Fang, Auswahl/Löschen, Rückgängig. Bei roten Actions-Schritten Text kopieren lassen und sofort beheben (Erwartbar: Typfehler gegen echte `@types/react` in `GeometryView.tsx`).
1. ~~Geometrie-Arbeitsbereich~~ – **Kern erledigt** (siehe 5a); die Rückrichtung Geometrie → Ausdrücke ist **erledigt** (5e) und die Richtung Ausdruck → Geometrie ist **erledigt** (5f). Offene Erweiterungen, je nach Wunsch des Nutzers: **Punkt auf Gerade/Kreis** (Parameter, ziehbar; Muster: `onfn`), **Transformationen** (Spiegelung an Gerade/Punkt, Drehung, Verschiebung um Vektor, Streckung), **Tangenten an Kreise**, **Ortslinien**, Textobjekte, Winkel zwischen Geraden, regelmäßige Polygone, Eingabe von Koordinaten/Radius per Tastatur, **weitere Felder an Ausdrücke binden** (Bogenwinkel, Vektoren, Streckungsfaktoren künftiger Transformationen) und **Zahlenobjekte** (benannte Zahlen in der Geometrie wie bei GeoGebra), Flächen unter Funktionen zwischen Punkten (`integralOf`/`areaBetween` aus `analysis/function.ts`), Funktionen anderer Art (implizit/parametrisch) als Schnittpartner.
2. ~~Persistenz und Projekte~~ – **erledigt** (siehe 5c, Punkt 16). Offen: native Dateidialoge/Dateisystem über Tauri-Plugins (`tauri-plugin-dialog`, `-fs`: Cargo-Abhängigkeiten, `capabilities/default.json`, npm-Pakete; erst nach Rückmeldung zum Download-Verhalten der `.exe` sinnvoll), Drucken, Projektordner/Tags, Autosave-Verlauf (Versionen), Export des Graphen mit wählbarer Größe/Design. (Strg+S/Strg+O erledigt in 5j.)
3. ~~Ausdruckspanel und Editor~~ – **Kern erledigt** (siehe 5d, Punkt 17). Offen: **WYSIWYG-Mathe-Editor** (Entscheidung: offline bündelbare Bibliothek wie MathLive – größere Abhängigkeit, muss in CI gebaut werden – gegen Ausbau des eigenen Editors mit Klammer-Paarung/Syntaxfärbung auf Basis der `ParseError`-Positionen), **Ordner/Gruppen**, **Parse-Cache** (löst zugleich Problem 2), Zeilenverweise, Tastenkürzel für den gesamten Editor.
4. ~~Zusatztools~~ – **Logik erledigt und getestet** (siehe 5g), Anzeige im Rechner **ungeprüft**: komplexe Zahlen, Vektoren, Matrizen (inkl. Eigenwerte), Folgen. Hauptgraph: Vektorpfeile und Zahlenebene **erledigt in 5k**; offen: Folgenglieder als Punkte, Pfeile ziehbar/zwischen zwei Punkten/Spitze an Fuß, komplexe Ortskurven und Polarform-Darstellung, komplexe Vektoren/Matrizen, komplexe Gleichungen mit `i` in den Koeffizienten, exakte komplexe Nullstellen für Grad ≥ 3/4, Binet-Formel mit irrationalen Wurzeln, Komplexe Funktionen (`\arcsin` usw.), komplexe Transformationen als Geometrie.
5. **UI-Feinschliff**: ~~Hell/Dunkel-Umschalter, Tastenkürzel Strg+S/O, `SHORTCUTS.md`, anpassbare Seitenleiste~~ – erledigt (5i, 5j). Offen: Kontextmenüs, Kacheln nebeneinander/Höhe ziehbar, Seitenleiste auch im Rechner-Reiter.
6. **Qualitätssicherung**: ~~Fuzz-Tests ins Repo~~ – erledigt in 5j (`tests/fuzz.test.ts`: Parser mit 4000 Zufallsstrings, 600 Zufallsausdrücke mit Vereinfachungs-, LaTeX-Rundlauf- und Ableitungsvergleich, fest gesät). Offen: Zufallskurven zeichnen (braucht Canvas/Browser), größere Läufe ungesät in `/tmp`; README bei jedem Schritt pflegen; Bundle-Identifier und Fenstertitel festlegen; ggf. Code-Signierung.
7. **Mathematische Lücken** (je nach Bedarf, siehe Abschnitt 6): Analyse für parametrische/polare/implizite Kurven; Stammfunktionen für Produkte verschiedener Winkel und hyperbolische Potenzen; Quartiken durch Faktorisierung über ℚ in Quadratiken; exakte Schnittpunkte für weitere Systeme (Resultanten); isolierte Punkte bei impliziten Kurven; Grenzwerte als Graph-Objekte.

**Erste Handlung in der neuen Konversation**: Projektdateien einlesen, `npm test` (172 grün) und beide Typchecks ausführen, dann die Rückmeldung des Nutzers zu den zuletzt gelieferten, noch ungeprüften Teilen einholen bzw. einarbeiten: Funktionsanbindung der Geometrie (Abschnitt 5a), Ausdruckseditor (5d), Projektleiste/Autosave/Export (5c; besonders: erscheint beim Export ein Speichern-Dialog oder landet die Datei im Download-Ordner, funktioniert Kopieren/Einfügen, bleiben Projekte nach Neustart der `.exe` erhalten?). Außerdem die Rückrichtung Geometrie → Ausdrücke (5e): Werte erscheinen unter dem Editor („Aus der Geometrie“), Umbenennen über ✎ in der Objektliste. Neu und noch nicht im Fenster gesehen: die Zusatztools im Rechner-Reiter (5g) – Beispiele zum Ausprobieren: `z=3+4i` + `z^2`, `\\operatorname{roots}(8,3)`, `A=\\begin{pmatrix}2&1\\\\1&2\\end{pmatrix}` + `\\operatorname{eigvec}(A)`, `a_{n+1}=2a_n+1` + `a_1=3`, `x^2+1=0`. Wenn nichts Rotes gemeldet ist, je nach Wunsch des Nutzers fortfahren (Slider als Geometrie-Eingaben, Parse-Cache/Ordner, WYSIWYG-Entscheidung).
