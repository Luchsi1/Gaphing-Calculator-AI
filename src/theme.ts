import { useSyncExternalStore } from "react";

/** Darstellung: dem System folgen oder fest hell/dunkel. */
export type ThemeMode = "system" | "light" | "dark";
export const THEME_MODES: ThemeMode[] = ["system", "light", "dark"];
export const THEME_KEY = "mathe-app:theme";

export function parseThemeMode(raw: unknown): ThemeMode {
  return raw === "light" || raw === "dark" ? raw : "system";
}

export const resolveDark = (mode: ThemeMode, systemDark: boolean): boolean => (mode === "system" ? systemDark : mode === "dark");

/** Reihum: System → Hell → Dunkel → System. */
export const nextThemeMode = (m: ThemeMode): ThemeMode => THEME_MODES[(THEME_MODES.indexOf(m) + 1) % THEME_MODES.length];

// ---- kleiner Speicher außerhalb von React, damit Kopfleiste und Graph denselben Stand sehen ----
let mode: ThemeMode = "system";
const listeners = new Set<() => void>();

function systemDark(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function apply(): void {
  const el = document.documentElement;
  if (mode === "system") el.removeAttribute("data-theme");
  else el.setAttribute("data-theme", mode);
}

/** Beim Start aufrufen: gespeicherte Darstellung laden und anwenden. */
export function initTheme(): void {
  try {
    mode = parseThemeMode(window.localStorage.getItem(THEME_KEY));
  } catch {
    mode = "system";
  }
  apply();
  if (typeof window.matchMedia === "function") {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => listeners.forEach((l) => l()));
  }
}

export function setThemeMode(m: ThemeMode): void {
  mode = m;
  try {
    window.localStorage.setItem(THEME_KEY, m);
  } catch {
    /* nur eine Annehmlichkeit */
  }
  apply();
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useThemeMode = (): ThemeMode => useSyncExternalStore(subscribe, () => mode);
/** true, wenn gerade dunkel gezeichnet werden soll (für Zeichenflächen) */
export const useDark = (): boolean => {
  const m = useThemeMode();
  const sys = useSyncExternalStore(subscribe, systemDark);
  return resolveDark(m, sys);
};
