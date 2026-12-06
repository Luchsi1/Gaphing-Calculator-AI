import { type Tool, TOOLS } from "./geometry/tools.ts";
import { undo, redo } from "./geometry/history.ts";
import type { GeoBinding } from "./GraphView.tsx";
import type { GeoUi } from "./geoUi.ts";
import GeoList from "./GeoList.tsx";

const GROUPS: ("Zeichnen" | "Konstruieren" | "Messen")[] = ["Zeichnen", "Konstruieren", "Messen"];
const TOOL_IDS = Object.keys(TOOLS) as Tool[];

interface Props {
  geo: GeoBinding;
  ui: GeoUi;
}

/** Geometrie-Panel der Seitenleiste: Werkzeuge, Rückgängig/Wiederholen, Optionen und die Objektliste. */
export default function GeometryPanel({ geo, ui }: Props) {
  return (
    <div className="geo-panel">
      <div className="geo-actions">
        <button onClick={() => geo.setHistory(undo)} disabled={!geo.history.past.length} title="Rückgängig (Strg+Z)">Rückgängig</button>
        <button onClick={() => geo.setHistory(redo)} disabled={!geo.history.future.length} title="Wiederholen (Strg+Y)">Wiederholen</button>
        <label title="Punkte rasten nahe an Rasterlinien ein (Alt gedrückt halten: nie einrasten)">
          <input type="checkbox" checked={ui.snapOn} onChange={(e: { target: { checked: boolean } }) => ui.setSnapOn(e.target.checked)} /> Magnet
        </label>
        <label>
          <input type="checkbox" checked={ui.showLabels} onChange={(e: { target: { checked: boolean } }) => ui.setShowLabels(e.target.checked)} /> Beschriftung
        </label>
      </div>
      {!ui.available && <p className="note">Geometrie braucht lineare Achsen (x log / y log im Graphen ausschalten).</p>}
      {GROUPS.map((g) => (
        <div className="geo-toolgroup" key={g}>
          <h3>{g}</h3>
          <div className="geo-tools">
            {TOOL_IDS.filter((t) => TOOLS[t].group === g).map((t) => (
              <button key={t} className={ui.tool === t ? "tool-btn on" : "tool-btn"} onClick={() => ui.choose(t)} title={TOOLS[t].hint}>
                {TOOLS[t].label}
              </button>
            ))}
          </div>
        </div>
      ))}
      {ui.tool === "circler" && (
        <label className="geo-radius">
          Radius{" "}
          <input className="num wide" title="Zahl oder Ausdruck mit Slidern, z. B. a+1" value={ui.radiusText} onChange={(e: { target: { value: string } }) => ui.setRadiusText(e.target.value)} />
        </label>
      )}
      <p className="note geo-hint">{ui.tool === "move" ? TOOLS.move.hint : `${TOOLS[ui.tool].label}: ${TOOLS[ui.tool].hint} (Esc beendet das Werkzeug)`}</p>
      <GeoList history={geo.history} setHistory={geo.setHistory} vals={geo.vals} scope={geo.scope} selected={geo.selected} setSelected={geo.setSelected} />
    </div>
  );
}
