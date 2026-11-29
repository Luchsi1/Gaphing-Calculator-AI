import test from "node:test";
import assert from "node:assert/strict";
import { type Construction, type Def, emptyConstruction, addObject, movePoint, find, removeObject } from "../src/geometry/model.ts";
import { evaluate, describe, type Values, type PointVal, type LineVal } from "../src/geometry/compute.ts";
import { fnEnvOf, type FnEnv } from "../src/geometry/functions.ts";
import { applyPick, type Target, type Tool } from "../src/geometry/tools.ts";
import { hitFunction } from "../src/geometry/fnhit.ts";
import { renderGeometry } from "../src/geometry/render.ts";
import { buildModel } from "../src/graph/model.ts";
import { defaultView, xToPx, yToPx } from "../src/graph/viewport.ts";

const envOf = (src: string, params: Record<string, number> = {}): FnEnv => fnEnvOf(buildModel(src, params).items);

class B {
  c: Construction = emptyConstruction();
  env: FnEnv;
  constructor(env: FnEnv) {
    this.env = env;
  }
  add(d: Def): string {
    const r = addObject(this.c, d);
    this.c = r.c;
    return r.id;
  }
  pt(x: number, y: number): string {
    return this.add({ k: "point", x, y });
  }
  get v(): Values {
    return evaluate(this.c, this.env);
  }
  tex(id: string): string | null {
    return describe(this.c, this.v, find(this.c, id)!);
  }
}
const P = (v: Values, id: string): PointVal => {
  const x = v[id];
  assert.ok(x && x.t === "point", `Punkt ${id} erwartet`);
  return x;
};
const L = (v: Values, id: string): LineVal => {
  const x = v[id];
  assert.ok(x && x.t === "line", `Gerade ${id} erwartet`);
  return x;
};
const near = (a: number, b: number, eps = 1e-9, msg = ""): void => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} != ${b}`);

const SRC = "f(x)=x^3-3x\ng(x)=x^2\ny=2x+1";

test("Funktionen: Umgebung enthält benannte und unbenannte explizite Funktionen", () => {
  const env = envOf(SRC);
  assert.deepEqual(Object.keys(env).sort(), ["f", "g", "line-2"]);
  assert.equal(env["f"].label, "f");
  assert.equal(env["line-2"].label, String.raw`\text{Zeile }3`);
  // Nicht-explizite Kurven (Kreis, Parametrik) tauchen nicht auf
  assert.deepEqual(Object.keys(envOf("x^2+y^2=4\n(t,t^2)")), []);
});

test("Funktionen: Punkt auf Funktion – exakter y-Wert, Beschriftung, Ziehen entlang der Kurve", () => {
  const b = new B(envOf(SRC));
  const p = b.add({ k: "onfn", fn: "f", x: 2 });
  assert.deepEqual([P(b.v, p).x, P(b.v, p).y], [2, 2]);
  assert.equal(b.tex(p), String.raw`A = \left(2,\, 2\right)\ \left(\text{auf }f\right)`);
  const q = b.add({ k: "onfn", fn: "f", x: 0.5 });
  assert.equal(b.tex(q), String.raw`B = \left(\frac{1}{2},\, -\frac{11}{8}\right)\ \left(\text{auf }f\right)`);
  // Ziehen: nur x zählt, y folgt der Funktion
  b.c = movePoint(b.c, p, 3, 999);
  assert.deepEqual([P(b.v, p).x, P(b.v, p).y], [3, 18]);
  // krummes x: nur numerisch
  b.c = movePoint(b.c, p, 1 / 3, 0);
  near(P(b.v, p).y, 1 / 27 - 1);
  assert.equal(P(b.v, p).ex, undefined);
  // unbenannte Funktion
  const u = b.add({ k: "onfn", fn: "line-2", x: 1 });
  assert.equal(P(b.v, u).y, 3);
});

test("Funktionen: Punkt folgt Änderungen am Funktionsterm, verschwindet bei undefinierter Stelle und erholt sich", () => {
  const b = new B(envOf("f(x)=x^2"));
  const p = b.add({ k: "onfn", fn: "f", x: 2 });
  const s = b.add({ k: "segment", a: b.pt(0, 0), b: p });
  assert.equal(P(b.v, p).y, 4);
  b.env = envOf("f(x)=x^2+1");
  assert.equal(P(b.v, p).y, 5);
  assert.ok(b.v[s]);
  b.env = envOf("g(x)=x");
  assert.equal(b.v[p], null);
  assert.equal(b.v[s], null);
  b.env = envOf("f(x)=x^2");
  assert.equal(P(b.v, p).y, 4);
  // Definitionslücke
  b.env = envOf("f(x)=\\frac{1}{x}");
  b.c = movePoint(b.c, p, 0, 0);
  assert.equal(b.v[p], null);
  b.c = movePoint(b.c, p, 0.5, 0);
  assert.equal(P(b.v, p).y, 2);
});

test("Funktionen: Slider-Parameter wirken auf Punkte auf Funktionen und sind nur numerisch", () => {
  const b = new B(envOf("f(x)=a x^2", { a: 2 }));
  const p = b.add({ k: "onfn", fn: "f", x: 3 });
  assert.equal(P(b.v, p).y, 18);
  b.env = envOf("f(x)=a x^2", { a: 0.5 });
  assert.equal(P(b.v, p).y, 4.5);
});

test("Funktionen: Schnittpunkte Funktion × Gerade – exakt, sortiert, folgen dem Ziehen", () => {
  const b = new B(envOf(SRC));
  const ln = b.add({ k: "line", a: b.pt(-2, 0), b: b.pt(2, 2) });
  const pts = [0, 1, 2].map((n) => b.add({ k: "fncurve", fn: "f", c: ln, n }));
  const v = b.v;
  const xs = pts.map((id) => P(v, id).x);
  assert.deepEqual(xs.map((x) => Math.round(x * 1e4) / 1e4), [-1.7071, -0.2929, 2]);
  assert.ok(xs[0] < xs[1] && xs[1] < xs[2]);
  assert.ok(b.tex(pts[0])!.includes(String.raw`\sqrt{2}`));
  assert.equal(b.tex(pts[2]), String.raw`F = \left(2,\, 2\right)`.replace("F", find(b.c, pts[2])!.name));
  for (const id of pts) {
    const p = P(v, id);
    near(p.y, p.x ** 3 - 3 * p.x, 1e-9, "liegt auf f");
    near(p.y, (p.x + 2) / 2, 1e-9, "liegt auf der Geraden");
  }
  // vierter Index existiert nicht
  const none = b.add({ k: "fncurve", fn: "f", c: ln, n: 3 });
  assert.equal(b.v[none], null);
  // Ziehen der Geraden verschiebt die Schnittpunkte
  const base = (find(b.c, ln)!.def as { k: "line"; a: string; b: string }).b;
  b.c = movePoint(b.c, base, 2, 4);
  const moved = P(b.v, pts[2]);
  near(moved.y, moved.x ** 3 - 3 * moved.x, 1e-9);
  near(moved.y, (moved.x + 2) * 1, 1e-9);
});

test("Funktionen: Schnittpunkte mit Strecke (nur im Bereich), Kreis und Bogen", () => {
  const b = new B(envOf(SRC));
  // f(x) = 1 hat drei Lösungen (≈ -1.532, -0.347, 1.879); die Strecke y=1 von x=-3 bis 0 enthält nur die ersten beiden
  const seg = b.add({ k: "segment", a: b.pt(-3, 1), b: b.pt(0, 1) });
  const s0 = b.add({ k: "fncurve", fn: "f", c: seg, n: 0 });
  const s1 = b.add({ k: "fncurve", fn: "f", c: seg, n: 1 });
  const s2 = b.add({ k: "fncurve", fn: "f", c: seg, n: 2 });
  let v = b.v;
  for (const id of [s0, s1]) {
    near(P(v, id).y, 1);
    near(P(v, id).x ** 3 - 3 * P(v, id).x, 1);
    assert.ok(P(v, id).x >= -3 && P(v, id).x <= 0);
  }
  assert.ok(P(v, s0).x < P(v, s1).x);
  assert.equal(v[s2], null, "dritte Lösung (x≈1.879) liegt außerhalb der Strecke");
  // Kreis um den Ursprung mit r=2 schneidet g(x)=x^2 bei y=1.56..: zwei Punkte, exakt?
  const m = b.pt(0, 0);
  const ci = b.add({ k: "circle", c: m, p: b.pt(2, 0) });
  const c0 = b.add({ k: "fncurve", fn: "g", c: ci, n: 0 });
  const c1 = b.add({ k: "fncurve", fn: "g", c: ci, n: 1 });
  v = b.v;
  for (const id of [c0, c1]) {
    const p = P(v, id);
    near(Math.hypot(p.x, p.y), 2, 1e-9);
    near(p.y, p.x * p.x, 1e-9);
  }
  assert.ok(P(v, c0).x < 0 && P(v, c1).x > 0);
  // Bogen von (2,0) gegen den Uhrzeigersinn bis (0,2): nur der Schnittpunkt mit x>0
  const arc = b.add({ k: "arc", c: m, s: b.pt(2, 0), e: b.pt(0, 2) });
  const a0 = b.add({ k: "fncurve", fn: "g", c: arc, n: 0 });
  v = b.v;
  assert.ok(P(v, a0).x > 0 && P(v, a0).y > 0);
  // Strahl, der nach links wegläuft, trifft x>0 nicht
  const ray = b.add({ k: "ray", a: b.pt(-1, 5), b: b.pt(-2, 5) });
  const r0 = b.add({ k: "fncurve", fn: "g", c: ray, n: 0 });
  const r1 = b.add({ k: "fncurve", fn: "g", c: ray, n: 1 });
  v = b.v;
  assert.ok(P(v, r0).x < -1);
  assert.equal(v[r1], null);
});

test("Funktionen: Schnittpunkte zweier Funktionen (exakt) und numerisch bei Transzendentem", () => {
  const b = new B(envOf(SRC));
  const ids = [0, 1, 2].map((n) => b.add({ k: "fnfn", f: "f", g: "g", n }));
  const v = b.v;
  assert.deepEqual(ids.map((id) => Math.round(P(v, id).x * 1e4) / 1e4), [-1.3028, 0, 2.3028]);
  assert.ok(b.tex(ids[0])!.includes(String.raw`\sqrt{13}`));
  const fourth = b.add({ k: "fnfn", f: "f", g: "g", n: 3 });
  const self = b.add({ k: "fnfn", f: "f", g: "f", n: 0 });
  const after = b.v;
  assert.equal(after[fourth], null);
  assert.equal(after[self], null, "eine Funktion schneidet sich nicht mit sich selbst");
  const t = new B(envOf("f(x)=\\sin(x)\ng(x)=x/3"));
  const pts = [0, 1, 2].map((n) => t.add({ k: "fnfn", f: "f", g: "g", n }));
  const tv = t.v;
  near(P(tv, pts[1]).x, 0, 1e-9);
  near(Math.sin(P(tv, pts[2]).x), P(tv, pts[2]).x / 3, 1e-9);
  assert.equal(P(tv, pts[2]).ex, undefined, "transzendent: nur numerisch");
  assert.ok(t.tex(pts[2])!.includes(String.raw`\approx`));
});

test("Funktionen: Tangente und Normale – exakte Gleichung, Spezialfälle, Verschieben", () => {
  const b = new B(envOf(SRC));
  const p = b.add({ k: "onfn", fn: "f", x: 2 });
  const t = b.add({ k: "tangent", p });
  const n = b.add({ k: "normal", p });
  const v = b.v;
  assert.equal(b.tex(t), `${find(b.c, t)!.name}:\\ 9x - y = 16`);
  const lt = L(v, t);
  const ln = L(v, n);
  near(lt.dy / lt.dx, 9);
  near(lt.dx * ln.dx + lt.dy * ln.dy, 0, 1e-12, "senkrecht");
  near(distTo(ln, 2, 2), 0);
  assert.equal(b.tex(n), `${find(b.c, n)!.name}:\\ x + 9y = 20`);
  // waagrechte Tangente im Minimum x=1
  b.c = movePoint(b.c, p, 1, 0);
  assert.equal(b.tex(t), `${find(b.c, t)!.name}:\\ y = -2`);
  assert.equal(b.tex(n), `${find(b.c, n)!.name}:\\ x = 1`);
  // Tangente bleibt Tangente beim Ziehen (numerischer Vergleich mit zentraler Differenz)
  for (const x of [-2.3, -0.7, 0.3, 1.9, 3.1]) {
    b.c = movePoint(b.c, p, x, 0);
    const l = L(b.v, t);
    const h = 1e-6;
    const f = (u: number): number => u ** 3 - 3 * u;
    near(l.dy / l.dx, (f(x + h) - f(x - h)) / (2 * h), 1e-5);
  }
  // senkrechte Tangente bei sqrt(x) in 0
  const s = new B(envOf("f(x)=\\sqrt{x}"));
  const q = s.add({ k: "onfn", fn: "f", x: 0 });
  const tt = s.add({ k: "tangent", p: q });
  const nn = s.add({ k: "normal", p: q });
  near(L(s.v, tt).dx, 0);
  near(L(s.v, nn).dy, 0);
  // nur Punkte auf Funktionen sind erlaubt
  assert.throws(() => b.add({ k: "tangent", p: b.pt(0, 0) }), /falsche Art/);
});
const distTo = (l: LineVal, x: number, y: number): number => Math.abs((x - l.px) * l.dy - (y - l.py) * l.dx);

test("Funktionen: Löschen der Konstruktion und Abhängigkeiten (Tangente hängt am Punkt)", () => {
  const b = new B(envOf(SRC));
  const p = b.add({ k: "onfn", fn: "f", x: 2 });
  const t = b.add({ k: "tangent", p });
  const ln = b.add({ k: "line", a: b.pt(0, 0), b: b.pt(1, 1) });
  const x = b.add({ k: "fncurve", fn: "f", c: ln, n: 0 });
  b.c = removeObject(b.c, p);
  assert.equal(find(b.c, t), undefined);
  assert.ok(find(b.c, x));
  b.c = removeObject(b.c, ln);
  assert.equal(find(b.c, x), undefined);
});

// ---------- Werkzeuge ----------
function run(tool: Tool, targets: Target[], c0: Construction, env: FnEnv) {
  let c = c0;
  let picks: string[] = [];
  const created: string[] = [];
  const messages: string[] = [];
  for (const t of targets) {
    const r = applyPick(c, tool, picks, t, { radius: 1, fns: env });
    c = r.c;
    picks = r.picks;
    created.push(...r.created);
    if (r.message) messages.push(r.message);
  }
  return { c, picks, created, messages };
}

test("Funktionen: Werkzeug Punkt auf Funktion, Tangente per Klick auf den Graphen, Normale an bestehendem Punkt", () => {
  const env = envOf(SRC);
  let r = run("pointonfn", [{ type: "fn", key: "f", x: 1.5 }], emptyConstruction(), env);
  assert.equal(r.c.objects[0].def.k, "onfn");
  assert.deepEqual(r.messages, []);
  // leere Fläche / unbekannte Funktion werden abgelehnt
  r = run("pointonfn", [{ type: "empty", x: 0, y: 0 }, { type: "fn", key: "zzz", x: 0 }], emptyConstruction(), env);
  assert.equal(r.c.objects.length, 0);
  assert.equal(r.messages.length, 2);
  // Tangente: ein Klick auf den Graphen legt Punkt und Tangente an
  r = run("tangent", [{ type: "fn", key: "g", x: 2 }], emptyConstruction(), env);
  assert.deepEqual(r.c.objects.map((o) => o.def.k), ["onfn", "tangent"]);
  assert.deepEqual(r.picks, []);
  // Normale an vorhandenem Punkt auf der Funktion
  const p = r.c.objects[0].id;
  const n = run("normal", [{ type: "object", id: p }], r.c, env);
  assert.equal(n.c.objects[n.c.objects.length - 1].def.k, "normal");
  // freier Punkt wird abgelehnt
  const free = addObject(r.c, { k: "point", x: 0, y: 0 });
  const bad = run("tangent", [{ type: "object", id: free.id }, { type: "empty", x: 1, y: 1 }], free.c, env);
  assert.equal(bad.c, free.c);
  assert.equal(bad.messages.length, 2);
});

test("Funktionen: Schnittpunkt-Werkzeug mit Funktionsgraphen – alle Schnittpunkte, Obergrenze, Fehlerfälle", () => {
  const env = envOf(SRC);
  const base = new B(env);
  const ln = base.add({ k: "line", a: base.pt(-2, 0), b: base.pt(2, 2) });
  // Funktion zuerst, dann Gerade
  let r = run("intersect", [{ type: "fn", key: "f", x: 0 }, { type: "object", id: ln }], base.c, env);
  assert.equal(r.created.length, 3);
  assert.ok(r.created.every((id) => find(r.c, id)!.def.k === "fncurve"));
  // Gerade zuerst, dann Funktion
  r = run("intersect", [{ type: "object", id: ln }, { type: "fn", key: "f", x: 0 }], base.c, env);
  assert.equal(r.created.length, 3);
  assert.ok(r.picks.length === 0);
  // Funktion × Funktion
  r = run("intersect", [{ type: "fn", key: "f", x: 0 }, { type: "fn", key: "g", x: 0 }], emptyConstruction(), env);
  assert.deepEqual(r.created.map((id) => find(r.c, id)!.def.k), ["fnfn", "fnfn", "fnfn"]);
  // dieselbe Funktion zweimal
  r = run("intersect", [{ type: "fn", key: "f", x: 0 }, { type: "fn", key: "f", x: 1 }], emptyConstruction(), env);
  assert.equal(r.c.objects.length, 0);
  assert.ok(r.messages[0].includes("verschiedene"));
  // keine Schnittpunkte
  const far = base.add({ k: "line", a: base.pt(-5, -50), b: base.pt(5, -50) });
  r = run("intersect", [{ type: "fn", key: "g", x: 0 }, { type: "object", id: far }], base.c, env);
  assert.equal(r.created.length, 0);
  assert.ok(r.messages.some((m) => m.includes("nicht")));
  // viele Schnittpunkte werden auf 12 begrenzt (sin × waagerechte Gerade)
  const sinEnv = envOf("f(x)=\\sin(x)");
  const many = new B(sinEnv);
  const h = many.add({ k: "line", a: many.pt(-50, 0), b: many.pt(50, 0) });
  r = run("intersect", [{ type: "fn", key: "f", x: 0 }, { type: "object", id: h }], many.c, sinEnv);
  assert.equal(r.created.length, 12);
  // veraltete Auswahl (Funktion wurde gelöscht) wird verworfen
  const stale = applyPick(base.c, "intersect", ["fn:gone"], { type: "object", id: ln }, { radius: 1, fns: env });
  assert.deepEqual(stale.picks, [ln]);
});

test("Funktionen: Funktionstreffer – auch bei steilen Kurven, mit x der Stelle", () => {
  const items = buildModel("f(x)=x^3-3x\ng(x)=100x").items;
  const v = { ...defaultView(800, 500), sx: 40, sy: 40 };
  const x0 = 1.5;
  const px = xToPx(v, x0);
  const py = yToPx(v, x0 ** 3 - 3 * x0);
  const hit = hitFunction(items, v, px + 2, py - 3);
  assert.equal(hit?.key, "f");
  near(hit!.x, x0, 0.2);
  assert.equal(hitFunction(items, v, px, py - 60), null);
  // sehr steile Gerade g(x)=100x: Klick neben der Kurve in x-Richtung
  const steepHit = hitFunction(items, v, xToPx(v, 0.02) + 4, yToPx(v, 2) );
  assert.equal(steepHit?.key, "g");
  // nicht-explizite Objekte werden ignoriert
  assert.equal(hitFunction(buildModel("x^2+y^2=4").items, v, xToPx(v, 2), yToPx(v, 0)), null);
});

// ---------- Darstellung, Fuzz, Geschwindigkeit ----------
test("Funktionen: Szene zeichnet Punkt auf Funktion, Tangente und Schnittpunkte ohne nicht endliche Werte", () => {
  const b = new B(envOf(SRC));
  const p = b.add({ k: "onfn", fn: "f", x: 2 });
  b.add({ k: "tangent", p });
  b.add({ k: "normal", p });
  const ln = b.add({ k: "line", a: b.pt(-2, 0), b: b.pt(2, 2) });
  [0, 1, 2].forEach((n) => b.add({ k: "fncurve", fn: "f", c: ln, n }));
  const scene = renderGeometry(b.c, b.v, defaultView(800, 500), new Set([p]));
  assert.ok(scene.labels.length >= 6);
  for (const it of scene.items)
    for (const s of it.shapes) {
      const nums = s.type === "lines" ? s.lines.flat() : s.type === "points" ? s.pts : [];
      assert.ok(nums.every(Number.isFinite));
    }
});

test("Funktionen: Zufallskonstruktionen mit Funktionen werden ohne Fehler und ohne NaN ausgewertet", () => {
  let seed = 12345;
  const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const env = envOf("f(x)=x^3-3x\ng(x)=\\sin(x)\nh(x)=\\frac{1}{x}\nk(x)=\\sqrt{x}\nm(x)=|x|");
  const keys = ["f", "g", "h", "k", "m", "nope"];
  for (let round = 0; round < 40; round++) {
    const b = new B(env);
    const pts: string[] = [b.pt(r() * 6 - 3, r() * 6 - 3), b.pt(r() * 6 - 3, r() * 6 - 3)];
    const onfn: string[] = [];
    const curves: string[] = [];
    for (let step = 0; step < 14; step++) {
      const pick = <T,>(xs: T[]): T => xs[Math.floor(r() * xs.length)];
      try {
        switch (Math.floor(r() * 8)) {
          case 0: onfn.push(b.add({ k: "onfn", fn: pick(keys), x: Math.round((r() * 8 - 4) * 100) / 100 })); break;
          case 1: if (onfn.length) b.add({ k: "tangent", p: pick(onfn) }); break;
          case 2: if (onfn.length) b.add({ k: "normal", p: pick(onfn) }); break;
          case 3: curves.push(b.add({ k: "line", a: pick(pts), b: pick(pts) })); break;
          case 4: curves.push(b.add({ k: "circle", c: pick(pts), p: pick(pts) })); break;
          case 5: if (curves.length) b.add({ k: "fncurve", fn: pick(keys), c: pick(curves), n: Math.floor(r() * 4) }); break;
          case 6: b.add({ k: "fnfn", f: pick(keys), g: pick(keys), n: Math.floor(r() * 3) }); break;
          default: pts.push(b.pt(r() * 6 - 3, r() * 6 - 3));
        }
      } catch {
        /* ungültige Zufallswahl */
      }
    }
    for (let pass = 0; pass < 2; pass++) {
      const vals = b.v;
      for (const o of b.c.objects) {
        const x = vals[o.id];
        if (!x) continue;
        const nums = x.t === "point" ? [x.x, x.y] : x.t === "line" ? [x.px, x.py, x.dx, x.dy] : x.t === "circle" ? [x.cx, x.cy, x.r] : [];
        assert.ok(nums.every(Number.isFinite), `${o.name} (${o.def.k})`);
        describe(b.c, vals, o);
      }
      renderGeometry(b.c, vals, defaultView(800, 500), new Set());
      for (const o of b.c.objects) if (o.def.k === "point" || o.def.k === "onfn") b.c = movePoint(b.c, o.id, r() * 6 - 3, r() * 6 - 3);
    }
  }
});

test("Funktionen: Auswertung ist schnell genug zum Ziehen (Zwischenspeicher, wenige Millisekunden je Bild)", () => {
  const env = envOf("f(x)=x^3-3x\ng(x)=\\sin(x)");
  const b = new B(env);
  const base = b.pt(-2, 0);
  const ln = b.add({ k: "line", a: base, b: b.pt(2, 2) });
  [0, 1, 2].forEach((n) => b.add({ k: "fncurve", fn: "f", c: ln, n }));
  [0, 1, 2, 3].forEach((n) => b.add({ k: "fncurve", fn: "g", c: ln, n }));
  b.add({ k: "fnfn", f: "f", g: "g", n: 0 });
  const p = b.add({ k: "onfn", fn: "f", x: 1 });
  b.add({ k: "tangent", p });
  b.v; // Aufwärmen
  const t0 = performance.now();
  const frames = 30;
  for (let i = 0; i < frames; i++) {
    b.c = movePoint(b.c, base, -2 + i * 0.013, 0.01 * i);
    b.v;
  }
  const perFrame = (performance.now() - t0) / frames;
  assert.ok(perFrame < 120, `${perFrame.toFixed(1)} ms je Bild`);
  // unverändert neu auswerten nutzt den Zwischenspeicher
  const t1 = performance.now();
  for (let i = 0; i < 30; i++) b.v;
  assert.ok((performance.now() - t1) / 30 < 40);
});
