// Eingabehilfen und Speicher des Rechners (LaTeX-Rechenblatt) – reine Logik.
import type { Snippet } from "./complete.ts";
import type { KV } from "../project/store.ts";

export interface SnippetGroup {
  title: string;
  items: Snippet[];
}

const S = (label: string, title: string, tex: string, caret: number): Snippet => ({ label, title, tex, caret });

/** Bausteine über dem Rechner-Eingabefeld (`caret` = Cursorposition im eingefügten Text). */
export const CALC_GROUPS: SnippetGroup[] = [
  {
    title: "Grundlagen",
    items: [
      S("a⁄b", "Bruch", "\\frac{}{}", 6),
      S("√", "Wurzel", "\\sqrt{}", 6),
      S("ⁿ√", "n-te Wurzel", "\\sqrt[]{}", 7),
      S("xⁿ", "Potenz", "^{}", 2),
      S("xₙ", "Index", "_{}", 2),
      S("( )", "Klammern", "\\left(\\right)", 6),
      S("|x|", "Betrag", "\\left|\\right|", 7),
      S("π", "Pi", "\\pi", 3),
      S("∞", "Unendlich", "\\infty", 6),
    ],
  },
  {
    title: "Funktionen",
    items: [
      S("sin", "Sinus", "\\sin()", 5),
      S("cos", "Kosinus", "\\cos()", 5),
      S("tan", "Tangens", "\\tan()", 5),
      S("ln", "Natürlicher Logarithmus", "\\ln()", 4),
      S("log", "Logarithmus zur Basis 10", "\\log()", 5),
      S("eˣ", "Exponentialfunktion", "e^{}", 3),
    ],
  },
  {
    title: "Analysis",
    items: [
      S("∫", "Bestimmtes Integral", "\\int_{0}^{1} \\,dx", 9),
      S("Σ", "Summe", "\\sum_{n=1}^{}", 12),
      S("lim", "Grenzwert", "\\lim_{x\\to }", 11),
    ],
  },
  {
    title: "Gleichungen",
    items: [
      S("=", "Gleichung", " = ", 3),
      S("<", "kleiner", " < ", 3),
      S("≤", "kleiner oder gleich", " \\le ", 5),
      S(">", "größer", " > ", 3),
      S("≥", "größer oder gleich", " \\ge ", 5),
      S("≠", "ungleich", " \\ne ", 5),
      S(":=", "Definition (Konstante a:=5, Funktion f(x):=x^2)", " := ", 4),
    ],
  },
  {
    title: "Algebra",
    items: [
      S("2×2", "Matrix 2×2", "\\begin{pmatrix} & \\\\ & \\end{pmatrix}", 16),
      S("3×3", "Matrix 3×3", "\\begin{pmatrix} & & \\\\ & & \\\\ & & \\end{pmatrix}", 16),
      S("(,)", "Vektor", "(,)", 1),
      S("(,,)", "Vektor mit drei Komponenten", "(,,)", 1),
      S("·", "Skalarprodukt / Multiplikation", " \\cdot ", 7),
      S("×", "Kreuzprodukt", " \\times ", 8),
      S("i", "Imaginäre Einheit", "i", 1),
      S("A⁻¹", "Inverse", "^{-1}", 5),
      S("Aᵀ", "Transponierte", "^{T}", 4),
    ],
  },
];

export interface Example {
  label: string;
  title: string;
  /** mehrere Aufgaben durch Leerzeilen getrennt */
  text: string;
}

export const EXAMPLES: Example[] = [
  { label: "Gleichung", title: "quadratische Gleichung (exakt)", text: "x^2-5x+6=0" },
  { label: "Gleichung (numerisch)", title: "keine Formel – numerische Suche über den Suchbereich", text: "\\ln(x)=x-5" },
  { label: "Ungleichung", title: "Lösung in Intervallschreibweise", text: "\\frac{x-1}{x+2}\\ge 0" },
  { label: "Gleichungssystem", title: "mehrere Gleichungen in einem Block", text: "x+y=3\n2x-y=0" },
  { label: "Funktion", title: "definieren, auswerten und lösen", text: "f(x)=x^2-3x\nf(2)\nf(x)=0" },
  { label: "Integral", title: "bestimmtes Integral", text: "\\int_0^{\\pi}\\sin(x)\\,dx" },
  { label: "Komplexe Zahlen", title: "Normalform, Betrag, Argument, Polarform", text: "z=3+4i\nz^2\n\n\\operatorname{roots}(8,3)" },
  { label: "Matrix", title: "Eigenwerte und -vektoren, Inverse", text: "A=\\begin{pmatrix}2&1\\\\1&2\\end{pmatrix}\n\\operatorname{eigvec}(A)\n\nA^{-1}" },
  { label: "Vektoren", title: "Kreuzprodukt und Winkel", text: "u=(1,2,3)\nv=(4,5,6)\nu\\times v\n\\operatorname{angle}(u,v)" },
  { label: "Folge", title: "rekursive Folge mit Grenzwert", text: "a_{n+1}=\\frac{1}{2}a_n+3\na_1=0" },
];

/** Hängt einen Block (durch Leerzeile getrennt) an den Text an. */
export function appendBlock(text: string, block: string): string {
  const t = text.replace(/\s+$/, "");
  const b = block.replace(/^\s+|\s+$/g, "");
  if (!b) return text;
  return t ? `${t}\n\n${b}` : b;
}

const KEY = "mathe-app:calc";
/** Der Rechner startet leer; Beispiele gibt es über die Beispielknöpfe. */
export const CALC_START = "";

export function loadCalcText(kv: KV | null): string {
  try {
    const v = kv?.getItem(KEY);
    return typeof v === "string" ? v : CALC_START;
  } catch {
    return CALC_START;
  }
}
export function saveCalcText(kv: KV | null, text: string): void {
  try {
    kv?.setItem(KEY, text);
  } catch {
    /* Speicher voll oder gesperrt: der Rechner funktioniert trotzdem */
  }
}
