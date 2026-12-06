import { type ReactNode, useRef, useState } from "react";
import type { DockApi } from "./useDockLayout.ts";

/** Ein Panel der Seitenleiste. Neue Inhalte: einfach einen weiteren Eintrag in die Panel-Liste der Oberfläche setzen. */
export interface DockPanel {
  id: string;
  title: string;
  /** Inhalt; wird nur aufgerufen, solange das Panel in einer Kachel sichtbar ist */
  render: () => ReactNode;
}

interface Props {
  api: DockApi;
  panels: DockPanel[];
}

/**
 * Seitenleiste rechts aus Kacheln. Jede Kachel hat oben eine Titelzeile; ein Klick auf den Titel öffnet das Popup,
 * in dem das Panel der Kachel gewählt wird. Eingeklappt bleibt eine schmale Leiste mit einem Knopf je Panel.
 */
export default function Dock({ api, panels }: Props) {
  const { layout } = api;
  const [menu, setMenu] = useState<number | null>(null);
  const drag = useRef<{ x: number; w: number } | null>(null);
  const byId = (id: string): DockPanel | undefined => panels.find((p) => p.id === id);

  if (!layout.open) {
    return (
      <div className="dock-rail" role="toolbar" aria-label="Seitenleiste">
        {panels.map((p) => (
          <button key={p.id} title={`${p.title} öffnen`} onClick={() => api.show(p.id)}>
            <span>◂ {p.title}</span>
          </button>
        ))}
      </div>
    );
  }

  const tiles = layout.tiles.filter((id) => byId(id));
  const canAdd = panels.some((p) => !layout.tiles.includes(p.id));
  const maxW = Math.max(260, Math.floor(window.innerWidth * 0.6));

  return (
    <aside className="dock" style={{ width: Math.min(layout.width, maxW) }}>
      <div
        className="dock-resize"
        title="Breite ändern"
        onPointerDown={(e: { clientX: number; pointerId: number; currentTarget: { setPointerCapture: (id: number) => void } }) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, w: Math.min(layout.width, maxW) };
        }}
        onPointerMove={(e: { clientX: number }) => {
          if (drag.current) api.setWidth(drag.current.w + (drag.current.x - e.clientX));
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      />
      {tiles.map((id, i) => {
        const p = byId(id) as DockPanel;
        return (
          <section className="dock-tile" key={id}>
            <header className="dock-head">
              <button className="dock-title" aria-haspopup="menu" aria-expanded={menu === i} onClick={() => setMenu(menu === i ? null : i)} title="Panel für diese Kachel wählen">
                {p.title} <span aria-hidden="true">▾</span>
              </button>
              <span className="dock-spacer" />
              {canAdd && i === tiles.length - 1 && (
                <button className="dock-icon" title="Weitere Kachel darunter hinzufügen" onClick={() => api.add()}>＋</button>
              )}
              <button className="dock-icon" title={tiles.length > 1 ? "Kachel schließen" : "Seitenleiste einklappen"} onClick={() => { setMenu(null); api.close(i); }}>
                {tiles.length > 1 ? "✕" : "▸"}
              </button>
              {menu === i && (
                <>
                  <div className="menu-backdrop" onClick={() => setMenu(null)} />
                  <ul className="dock-menu" role="menu">
                    {panels.map((q) => {
                      const at = layout.tiles.indexOf(q.id);
                      return (
                        <li key={q.id} role="none">
                          <button
                            role="menuitemradio"
                            aria-checked={q.id === id}
                            className={q.id === id ? "on" : ""}
                            onClick={() => {
                              api.assign(i, q.id);
                              setMenu(null);
                            }}
                          >
                            <span className="dock-check">{q.id === id ? "✓" : ""}</span>
                            {q.title}
                            {at >= 0 && q.id !== id && <span className="dock-where">tauscht mit Kachel {at + 1}</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </header>
            <div className="dock-body">{p.render()}</div>
          </section>
        );
      })}
    </aside>
  );
}
