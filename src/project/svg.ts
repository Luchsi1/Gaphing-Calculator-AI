// Aufzeichnender „Canvas-Kontext“, der Zeichenbefehle als SVG ausgibt. So wird die Zeichnung des Graphen
// (drawBackground, drawItems, Beschriftungen) unverändert für den SVG-Export wiederverwendet.

const num = (x: number): string => {
  if (!Number.isFinite(x)) return "0";
  const s = (Math.round(x * 100) / 100).toString();
  return s === "-0" ? "0" : s;
};

const esc = (t: string): string => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** #rrggbbaa -> rgba(...), damit auch ältere SVG-Betrachter die Farbe verstehen */
export function cssColor(c: string): string {
  const m = /^#([0-9a-fA-F]{8})$/.exec(c);
  if (!m) return c;
  const h = m[1];
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const a = Math.round((parseInt(h.slice(6, 8), 16) / 255) * 1000) / 1000;
  return `rgba(${r},${g},${b},${a})`;
}

interface Style {
  lineWidth: number;
  strokeStyle: string;
  fillStyle: string;
  font: string;
  textAlign: string;
  textBaseline: string;
  lineCap: string;
  lineJoin: string;
  globalAlpha: number;
  dash: number[];
}

const ANCHOR: Record<string, string> = { left: "start", start: "start", right: "end", end: "end", center: "middle" };
const BASELINE: Record<string, string> = { top: "text-before-edge", hanging: "hanging", middle: "central", bottom: "text-after-edge", ideographic: "ideographic" };

export class SvgContext {
  lineWidth = 1;
  strokeStyle = "#000000";
  fillStyle = "#000000";
  font = "10px sans-serif";
  textAlign = "start";
  textBaseline = "alphabetic";
  lineCap = "butt";
  lineJoin = "miter";
  globalAlpha = 1;

  private dash: number[] = [];
  private out: string[] = [];
  private path: string[] = [];
  private hasPoint = false;
  private clipId = 0;
  private stack: { style: Style; groups: number }[] = [];
  private groups = 0;
  private readonly width: number;
  private readonly height: number;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }

  // ----- Zustand -----
  save(): void {
    this.stack.push({ style: this.snapshot(), groups: this.groups });
    this.groups = 0;
  }
  restore(): void {
    while (this.groups > 0) {
      this.out.push("</g>");
      this.groups--;
    }
    const top = this.stack.pop();
    if (!top) return;
    Object.assign(this, { ...top.style, dash: top.style.dash });
    this.groups = top.groups;
  }
  private snapshot(): Style {
    return {
      lineWidth: this.lineWidth, strokeStyle: this.strokeStyle, fillStyle: this.fillStyle, font: this.font,
      textAlign: this.textAlign, textBaseline: this.textBaseline, lineCap: this.lineCap, lineJoin: this.lineJoin,
      globalAlpha: this.globalAlpha, dash: [...this.dash],
    };
  }
  setLineDash(d: number[]): void {
    this.dash = d.filter((x) => Number.isFinite(x) && x >= 0);
  }
  setTransform(): void {
    /* Pixelverhältnis der Bildschirmdarstellung ist für SVG ohne Bedeutung */
  }

  // ----- Pfade -----
  beginPath(): void {
    this.path = [];
    this.hasPoint = false;
  }
  moveTo(x: number, y: number): void {
    this.path.push(`M${num(x)} ${num(y)}`);
    this.hasPoint = true;
  }
  lineTo(x: number, y: number): void {
    this.path.push(`${this.hasPoint ? "L" : "M"}${num(x)} ${num(y)}`);
    this.hasPoint = true;
  }
  closePath(): void {
    if (this.hasPoint) this.path.push("Z");
  }
  rect(x: number, y: number, w: number, h: number): void {
    this.path.push(`M${num(x)} ${num(y)}h${num(w)}v${num(h)}h${num(-w)}Z`);
    this.hasPoint = true;
  }
  arc(x: number, y: number, r: number, a0: number, a1: number, ccw = false): void {
    if (!(r >= 0) || !Number.isFinite(x + y + r + a0 + a1)) return;
    const pt = (a: number): string => `${num(x + r * Math.cos(a))} ${num(y + r * Math.sin(a))}`;
    const full = Math.abs(a1 - a0) >= Math.PI * 2 - 1e-9;
    this.path.push(`${this.hasPoint ? "L" : "M"}${pt(a0)}`);
    if (full) {
      const mid = a0 + (ccw ? -Math.PI : Math.PI);
      this.path.push(`A${num(r)} ${num(r)} 0 1 ${ccw ? 0 : 1} ${pt(mid)}`, `A${num(r)} ${num(r)} 0 1 ${ccw ? 0 : 1} ${pt(a0)}`);
    } else {
      let delta = a1 - a0;
      delta = ccw ? -(((-delta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) : ((delta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      this.path.push(`A${num(r)} ${num(r)} 0 ${Math.abs(delta) > Math.PI ? 1 : 0} ${ccw ? 0 : 1} ${pt(a0 + delta)}`);
    }
    this.hasPoint = true;
  }
  clip(): void {
    if (!this.path.length) return;
    const id = `c${++this.clipId}`;
    this.out.push(`<clipPath id="${id}"><path d="${this.path.join("")}"/></clipPath>`, `<g clip-path="url(#${id})">`);
    this.groups++;
  }

  // ----- Zeichnen -----
  private strokeAttrs(): string {
    const dash = this.dash.length ? ` stroke-dasharray="${this.dash.map(num).join(" ")}"` : "";
    const cap = this.lineCap !== "butt" ? ` stroke-linecap="${esc(this.lineCap)}"` : "";
    const join = this.lineJoin !== "miter" ? ` stroke-linejoin="${esc(this.lineJoin)}"` : "";
    const op = this.globalAlpha !== 1 ? ` opacity="${Math.round(this.globalAlpha * 1000) / 1000}"` : "";
    return ` stroke="${esc(cssColor(this.strokeStyle))}" stroke-width="${num(this.lineWidth)}"${dash}${cap}${join}${op}`;
  }
  stroke(): void {
    if (this.path.length) this.out.push(`<path d="${this.path.join("")}" fill="none"${this.strokeAttrs()}/>`);
  }
  fill(): void {
    if (!this.path.length) return;
    const op = this.globalAlpha !== 1 ? ` fill-opacity="${Math.round(this.globalAlpha * 1000) / 1000}"` : "";
    this.out.push(`<path d="${this.path.join("")}" fill="${esc(cssColor(this.fillStyle))}"${op}/>`);
  }
  fillRect(x: number, y: number, w: number, h: number): void {
    const op = this.globalAlpha !== 1 ? ` fill-opacity="${Math.round(this.globalAlpha * 1000) / 1000}"` : "";
    this.out.push(`<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" fill="${esc(cssColor(this.fillStyle))}"${op}/>`);
  }
  private text(t: string, x: number, y: number, stroke: boolean): void {
    if (!t) return;
    const anchor = ANCHOR[this.textAlign] ?? "start";
    const base = BASELINE[this.textBaseline];
    const common = `x="${num(x)}" y="${num(y)}" style="font:${esc(this.font)}"${anchor !== "start" ? ` text-anchor="${anchor}"` : ""}${base ? ` dominant-baseline="${base}"` : ""}`;
    if (stroke) this.out.push(`<text ${common} fill="none"${this.strokeAttrs()} stroke-linejoin="round">${esc(t)}</text>`);
    else this.out.push(`<text ${common} fill="${esc(cssColor(this.fillStyle))}">${esc(t)}</text>`);
  }
  fillText(t: string, x: number, y: number): void {
    this.text(t, x, y, false);
  }
  strokeText(t: string, x: number, y: number): void {
    this.text(t, x, y, true);
  }

  /** Fertiges SVG-Dokument (offene Gruppen werden geschlossen). */
  toString(): string {
    const tail: string[] = [];
    for (let i = 0; i < this.groups; i++) tail.push("</g>");
    for (const s of this.stack) for (let i = 0; i < s.groups; i++) tail.push("</g>");
    const w = num(this.width);
    const h = num(this.height);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n${this.out.join("\n")}${tail.length ? "\n" + tail.join("\n") : ""}\n</svg>\n`;
  }
}
