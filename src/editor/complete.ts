// Eingabehilfen für den Ausdruckseditor: Vervollständigung von LaTeX-Befehlen und Bausteine zum Einfügen. Reine Logik.

export interface Template {
  /** einzufügender Text (ohne führenden Backslash bei Befehlen) */
  tex: string;
  /** Cursorposition im eingefügten Text */
  caret: number;
}

const FUNCS = ["sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "ln", "log", "exp", "min", "max"];
const GREEK = [
  "alpha", "beta", "gamma", "delta", "epsilon", "varepsilon", "zeta", "eta", "theta", "vartheta", "iota", "kappa", "lambda", "mu", "nu", "xi",
  "pi", "rho", "sigma", "tau", "upsilon", "phi", "varphi", "chi", "psi", "omega", "Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Phi", "Psi", "Omega",
];
const OTHER = [
  "frac", "dfrac", "sqrt", "left", "right", "sum", "prod", "int", "lim", "to", "infty", "cdot", "times", "le", "leq", "ge", "geq", "ne", "neq",
  "lfloor", "rfloor", "lceil", "rceil", "operatorname", "mathrm", "begin", "end", "partial",
];

/** Alle bekannten Befehle ohne Backslash (nach dem Parser der App). */
export const COMMANDS: readonly string[] = [...new Set([...FUNCS, ...GREEK, ...OTHER])];

const TEMPLATES: Record<string, Template> = {
  frac: { tex: "\\frac{}{}", caret: 6 },
  dfrac: { tex: "\\dfrac{}{}", caret: 7 },
  sqrt: { tex: "\\sqrt{}", caret: 6 },
  left: { tex: "\\left(\\right)", caret: 6 },
  sum: { tex: "\\sum_{n=1}^{}", caret: 12 },
  prod: { tex: "\\prod_{n=1}^{}", caret: 13 },
  int: { tex: "\\int_{}^{}\\,dx", caret: 6 },
  lim: { tex: "\\lim_{x\\to }", caret: 11 },
  lfloor: { tex: "\\lfloor \\rfloor", caret: 8 },
  lceil: { tex: "\\lceil \\rceil", caret: 7 },
  operatorname: { tex: "\\operatorname{}", caret: 14 },
};
for (const f of FUNCS) TEMPLATES[f] = { tex: `\\${f}()`, caret: f.length + 2 };

export const templateFor = (name: string): Template => TEMPLATES[name] ?? { tex: `\\${name}`, caret: name.length + 1 };

/** Befehlsbeginn vor dem Cursor (`\si|`) samt passenden Vorschlägen; null, wenn keiner angefangen wurde. */
export function completionsAt(text: string, caret: number, limit = 8): { start: number; prefix: string; items: string[] } | null {
  let i = caret;
  while (i > 0 && /[A-Za-z]/.test(text[i - 1])) i--;
  if (i === 0 || text[i - 1] !== "\\" || i === caret) return null;
  const prefix = text.slice(i, caret);
  const items = COMMANDS.filter((c) => c.startsWith(prefix)).sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(0, limit);
  return items.length ? { start: i - 1, prefix, items } : null;
}

/** Ersetzt den angefangenen Befehl (ab `start` bis `caret`) durch den gewählten samt Vorlage. */
export function applyCompletion(text: string, caret: number, start: number, name: string): { text: string; caret: number } {
  const t = templateFor(name);
  return { text: text.slice(0, start) + t.tex + text.slice(caret), caret: start + t.caret };
}

/** Fügt einen Baustein an der Auswahl ein; eine markierte Auswahl wird – falls der Baustein `{}` enthält – in die erste Klammer gesetzt. */
export function insertSnippet(text: string, selStart: number, selEnd: number, snippet: Template): { text: string; caret: number } {
  const a = Math.min(selStart, selEnd);
  const b = Math.max(selStart, selEnd);
  const selected = text.slice(a, b);
  if (selected && snippet.tex.includes("{}")) {
    const k = snippet.tex.indexOf("{}") + 1;
    const tex = snippet.tex.slice(0, k) + selected + snippet.tex.slice(k);
    return { text: text.slice(0, a) + tex + text.slice(b), caret: a + k + selected.length + 1 };
  }
  return { text: text.slice(0, a) + snippet.tex + text.slice(b), caret: a + snippet.caret };
}

export interface Snippet extends Template {
  label: string;
  title: string;
}

/** Bausteinleiste über der Zeilenliste. */
export const SNIPPETS: Snippet[] = [
  { label: "a⁄b", title: "Bruch", tex: "\\frac{}{}", caret: 6 },
  { label: "√", title: "Wurzel", tex: "\\sqrt{}", caret: 6 },
  { label: "xⁿ", title: "Potenz", tex: "^{}", caret: 2 },
  { label: "xₙ", title: "Index", tex: "_{}", caret: 2 },
  { label: "( )", title: "Klammern", tex: "\\left(\\right)", caret: 6 },
  { label: "π", title: "Pi", tex: "\\pi", caret: 3 },
  { label: "θ", title: "Theta (Polarkurven)", tex: "\\theta", caret: 6 },
  { label: "∞", title: "Unendlich", tex: "\\infty", caret: 6 },
  { label: "sin", title: "Sinus", tex: "\\sin()", caret: 5 },
  { label: "cos", title: "Kosinus", tex: "\\cos()", caret: 5 },
  { label: "tan", title: "Tangens", tex: "\\tan()", caret: 5 },
  { label: "ln", title: "Natürlicher Logarithmus", tex: "\\ln()", caret: 4 },
  { label: "∫", title: "Integral", tex: "\\int_{}^{}\\,dx", caret: 6 },
  { label: "Σ", title: "Summe", tex: "\\sum_{n=1}^{}", caret: 12 },
  { label: "≤", title: "kleiner oder gleich", tex: "\\le ", caret: 4 },
  { label: "≥", title: "größer oder gleich", tex: "\\ge ", caret: 4 },
];
