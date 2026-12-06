import { useCallback, useMemo, useState } from "react";
import type { Tool } from "./geometry/tools.ts";

/**
 * Bedienzustand der Geometrie (Werkzeug, Auswahl beim Konstruieren, Optionen).
 * Er liegt außerhalb des Graphen, weil die Werkzeuge im Geometrie-Panel der Seitenleiste stehen,
 * der Graph sie aber beim Klicken braucht.
 */
export interface GeoUi {
  tool: Tool;
  picks: string[];
  snapOn: boolean;
  showLabels: boolean;
  /** Radius des Werkzeugs „Kreis (Radius)“: Zahl oder Ausdruck */
  radiusText: string;
  /** Fehler oder Hinweis des letzten Klicks */
  message: string;
  /** false bei logarithmischen Achsen (meldet der Graph) */
  available: boolean;
  setPicks: (p: string[]) => void;
  setSnapOn: (b: boolean) => void;
  setShowLabels: (b: boolean) => void;
  setRadiusText: (s: string) => void;
  setMessage: (s: string) => void;
  setAvailable: (b: boolean) => void;
  /** Werkzeug wählen (löscht Auswahl und Hinweis) */
  choose: (t: Tool) => void;
  /** zurück zu „Bewegen“ ohne Auswahl */
  reset: () => void;
}

export function useGeoUi(): GeoUi {
  const [tool, setTool] = useState<Tool>("move");
  const [picks, setPicks] = useState<string[]>([]);
  const [snapOn, setSnapOn] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [radiusText, setRadiusText] = useState<string>("2");
  const [message, setMessage] = useState<string>("");
  const [available, setAvailable] = useState<boolean>(true);
  const choose = useCallback((t: Tool) => {
    setTool(t);
    setPicks([]);
    setMessage("");
  }, []);
  const reset = useCallback(() => {
    setTool("move");
    setPicks([]);
    setMessage("");
  }, []);
  return useMemo(
    () => ({ tool, picks, snapOn, showLabels, radiusText, message, available, setPicks, setSnapOn, setShowLabels, setRadiusText, setMessage, setAvailable, choose, reset }),
    [tool, picks, snapOn, showLabels, radiusText, message, available, choose, reset]
  );
}
