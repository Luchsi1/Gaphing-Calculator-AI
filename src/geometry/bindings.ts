// Rückrichtung: Werte aus der Geometrie (Messungen, Punktkoordinaten) als Zahlen in Ausdrücken.
// Ein Name, der in den Ausdrücken vorkommt, aber weder ein Slider noch eine definierte Konstante ist, wird – falls es
// ihn in der Geometrie gibt – mit dem aktuellen Wert belegt. Hängt die Geometrie ihrerseits von diesen Ausdrücken ab
// (z. B. ein Punkt auf der Funktion), wird iteriert, bis sich die Werte einpendeln.
import type { PlotModel } from "../graph/model.ts";
import type { Construction } from "./model.ts";
import { type Values, evaluate } from "./compute.ts";
import type { Scope } from "./bound.ts";
import { type FnEnv, fnEnvOf } from "./functions.ts";

/**
 * Alle in Ausdrücken verwendbaren Geometriewerte: Messungen (Abstand, Winkel in Grad, Fläche, Umfang) unter ihrem Namen
 * (z. B. `m_1`), Punkte mit einbuchstabigem Namen als `x_A` und `y_A`. Nicht definierte Objekte fehlen.
 */
export function geoValues(c: Construction, vals: Values): Record<string, number> {
  const out: Record<string, number> = {};
  const put = (name: string, v: number): void => {
    if (Number.isFinite(v) && !Object.prototype.hasOwnProperty.call(out, name)) out[name] = v;
  };
  for (const o of c.objects) {
    const v = vals[o.id];
    if (!v) continue;
    if (v.t === "measure") put(o.name, v.value);
    else if (v.t === "point" && /^[A-Za-z]$/.test(o.name)) {
      put(`x_${o.name}`, v.x);
      put(`y_${o.name}`, v.y);
    }
  }
  return out;
}

export interface Resolution {
  model: PlotModel;
  env: FnEnv;
  vals: Values;
  /** aus der Geometrie in die Ausdrücke übernommene Werte */
  used: Record<string, number>;
  /** true, wenn sich die Werte trotz Iteration nicht eingependelt haben (Zirkelbezug) */
  circular: boolean;
}

const MAX_ROUNDS = 6;

const close = (a: Record<string, number>, b: Record<string, number>): boolean => {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && Math.abs(a[k] - b[k]) <= 1e-9 * Math.max(1, Math.abs(a[k]), Math.abs(b[k])));
};

/**
 * @param model0 Modell ohne Geometriewerte (nur Slider/Konstanten)
 * @param build  baut das Modell mit zusätzlichen Zahlenwerten (`extra`) neu auf
 * @param scope  Slider/Konstanten für gebundene Felder der Geometrie (ohne Geometriewerte, damit keine Kreise entstehen)
 */
export function resolveWithGeometry(model0: PlotModel, build: (extra: Record<string, number>) => PlotModel, c: Construction, scope?: Scope): Resolution {
  let model = model0;
  let env = fnEnvOf(model.items);
  let vals = evaluate(c, env, scope);
  let used: Record<string, number> = {};
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const gv = geoValues(c, vals);
    // Kandidaten: schon übernommene Namen, die es noch gibt, und fehlende Namen, für die es jetzt einen Wert gibt
    // (so lösen sich Ketten auf: Funktion → Punkt darauf → Wert → nächste Funktion …)
    const next: Record<string, number> = {};
    for (const n of Object.keys(used)) if (Object.prototype.hasOwnProperty.call(gv, n)) next[n] = gv[n];
    for (const n of model.missing) if (Object.prototype.hasOwnProperty.call(gv, n)) next[n] = gv[n];
    if (close(next, used)) return { model, env, vals, used, circular: false };
    used = next;
    model = build(used);
    env = fnEnvOf(model.items);
    vals = evaluate(c, env, scope);
  }
  return { model, env, vals, used, circular: true };
}
