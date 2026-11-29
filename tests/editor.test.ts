import test from "node:test";
import assert from "node:assert/strict";
import {
  type Row, PALETTE, makeRow, freeId, nextColor, rowsFromText, sourceOf, plainText, insertAfter, removeAt, duplicateAt, moveRow,
  setText, toggleHidden, setColor, setNote, sanitizeRows, initRows, commitRows, editRows, undoRows, redoRows, COALESCE_MS,
} from "../src/editor/rows.ts";
import { COMMANDS, completionsAt, applyCompletion, insertSnippet, SNIPPETS, templateFor } from "../src/editor/complete.ts";
import { buildModel } from "../src/graph/model.ts";
import { fnEnvOf } from "../src/geometry/functions.ts";
import { evaluate, describe } from "../src/geometry/compute.ts";
import { emptyConstruction, addObject, find, type Def } from "../src/geometry/model.ts";
import { parse } from "../src/engine/index.ts";
import { parseProject, serializeProject, newProject, emptyData, FORMAT_VERSION } from "../src/project/format.ts";
import { createSlider } from "../src/graph/sliders.ts";

const unique = (rows: Row[]): boolean => new Set(rows.map((r) => r.id)).size === rows.length;

// ---------- Zeilen ----------
test("Editor: neue Zeilen bekommen eindeutige Kennungen und freie Farben", () => {
  let rows: Row[] = [];
  for (let i = 0; i < 8; i++) rows = [...rows, makeRow(rows, `x^${i}`)];
  assert.ok(unique(rows));
  assert.deepEqual(rows.slice(0, 6).map((r) => r.color), PALETTE);
  assert.equal(rows[6].color, PALETTE[0], "danach reihum");
  assert.equal(freeId(rows), "r9");
  // gelöschte Kennungen werden nicht sofort wieder vergeben, solange eine höhere existiert
  const without = rows.filter((r) => r.id !== "r3");
  assert.equal(freeId(without), "r9");
  assert.equal(nextColor([{ id: "a", text: "", color: PALETTE[0].toUpperCase() }]), PALETTE[1]);
  // einzeilig
  assert.equal(makeRow([], "a\nb\r\nc").text, "a b c");
});

test("Editor: Text ↔ Zeilen, ausgeblendete Zeilen werden leer, Metadaten bleiben nach Position", () => {
  const rows0 = rowsFromText("f(x)=x^2\n\ny=2x");
  assert.equal(rows0.length, 3);
  assert.ok(unique(rows0));
  let rows = setColor(setNote(toggleHidden(rows0, rows0[2].id), rows0[2].id, "Notiz"), rows0[2].id, "#112233");
  assert.equal(sourceOf(rows), "f(x)=x^2\n\n");
  assert.equal(plainText(rows), "f(x)=x^2\n\ny=2x");
  // Quelltext bearbeiten: Kennung/Farbe/Notiz/Ausblenden der Zeile bleiben
  const edited = rowsFromText("f(x)=x^2\n\ny=3x\nneu", rows);
  assert.equal(edited.length, 4);
  assert.deepEqual({ ...edited[2], text: "" }, { ...rows[2], text: "" });
  assert.equal(edited[2].text, "y=3x");
  assert.ok(unique(edited));
  // Zeilen weglassen
  assert.equal(rowsFromText("a", rows).length, 1);
  // \r\n
  assert.equal(rowsFromText("a\r\nb\rc").length, 3);
  // Wiederholte Umschaltung entfernt das Kennzeichen
  assert.equal(toggleHidden(rows, rows[2].id)[2].hidden, undefined);
  // ungültige Farbe wird ignoriert
  assert.equal(setColor(rows, rows[0].id, "rot")[0].color, rows[0].color);
  assert.equal(setNote(rows, rows[2].id, "")[2].note, undefined);
});

test("Editor: Einfügen, Löschen, Duplizieren, Verschieben – Kennungen bleiben eindeutig (Zufall)", () => {
  let seed = 5;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  let rows = rowsFromText("a\nb\nc");
  for (let i = 0; i < 400; i++) {
    const idx = Math.floor(rnd() * rows.length);
    const op = Math.floor(rnd() * 5);
    const before = rows.map((r) => r.id);
    if (op === 0) rows = insertAfter(rows, idx, `t${i}`).rows;
    else if (op === 1) rows = removeAt(rows, idx);
    else if (op === 2) rows = duplicateAt(rows, idx).rows;
    else if (op === 3) {
      const to = Math.floor(rnd() * rows.length);
      rows = moveRow(rows, idx, to);
      assert.deepEqual([...rows.map((r) => r.id)].sort(), [...before].sort(), "Umsortieren verliert nichts");
    } else rows = setText(rows, rows[idx].id, `x${i}`);
    assert.ok(rows.length >= 1 && rows.length < 600);
    assert.ok(unique(rows));
    if (rows.length > 40) rows = rows.slice(0, 5);
  }
  // Verschieben erhält die Reihenfolge der übrigen
  const r = rowsFromText("a\nb\nc\nd");
  assert.deepEqual(moveRow(r, 0, 2).map((x) => x.text), ["b", "c", "a", "d"]);
  assert.deepEqual(moveRow(r, 3, 0).map((x) => x.text), ["d", "a", "b", "c"]);
  assert.deepEqual(moveRow(r, 1, 99).map((x) => x.text), ["a", "c", "d", "b"]);
  assert.deepEqual(moveRow(r, 9, 0), r);
  // letzte Zeile löschen lässt eine leere Zeile
  const one = removeAt(rowsFromText("x"), 0);
  assert.equal(one.length, 1);
  assert.equal(one[0].text, "");
  // Duplikat erbt Text, Notiz und Ausblenden, aber nicht die Kennung
  const base = setNote(rowsFromText("a\nb"), "r1", "n");
  const d = duplicateAt(base, 0);
  assert.equal(d.rows[1].text, "a");
  assert.equal(d.rows[1].note, "n");
  assert.notEqual(d.rows[1].id, d.rows[0].id);
  assert.deepEqual(duplicateAt(base, 9), { rows: base, id: "" });
});

test("Editor: Verlauf – Tippen wird zusammengefasst, Rückgängig/Wiederholen, neue Aktion verwirft Wiederholen", () => {
  let h = initRows(rowsFromText("x"));
  const id = h.present[0].id;
  let t = 1000;
  for (const v of ["x^", "x^2", "x^23"]) {
    t += 200;
    h = editRows(h, setText(h.present, id, v), `t:${id}`, t);
  }
  assert.equal(h.past.length, 1, "schnelles Tippen ist ein Schritt");
  t += COALESCE_MS + 1;
  h = editRows(h, setText(h.present, id, "x^234"), `t:${id}`, t);
  assert.equal(h.past.length, 2, "nach einer Pause ein neuer Schritt");
  // andere Zeile → neuer Schritt
  h = commitRows(h, insertAfter(h.present, 0).rows);
  assert.equal(h.present.length, 2);
  h = undoRows(h);
  assert.equal(h.present.length, 1);
  assert.equal(h.present[0].text, "x^234");
  h = undoRows(h);
  assert.equal(h.present[0].text, "x^23");
  h = redoRows(h);
  assert.equal(h.present[0].text, "x^234");
  h = commitRows(h, setText(h.present, id, "neu"));
  assert.equal(h.future.length, 0);
  // Grenzen und Identität
  assert.equal(undoRows(initRows(rowsFromText("a"))).past.length, 0);
  const g = initRows(rowsFromText("a"));
  assert.equal(commitRows(g, g.present), g);
  assert.equal(editRows(g, g.present, "k", 1), g);
  assert.equal(initRows([]).present.length, 1);
});

test("Editor: Zeilen aus Dateien werden geprüft", () => {
  assert.equal(sanitizeRows("nope"), null);
  assert.equal(sanitizeRows(null), null);
  const rows = sanitizeRows([
    { id: "a", text: "x^2", color: "#ABCDEF", hidden: true, note: "n" },
    { id: "a", text: "doppelte Kennung" },
    { text: "ohne Kennung\nzweite Zeile" },
    { id: "../hack", text: "böse Kennung" },
    { id: "c", text: 5 },
    { id: "d", text: "ok", color: "rot", hidden: "ja", note: "" },
    "kein Objekt",
  ]);
  assert.ok(rows);
  assert.equal(rows.length, 5);
  assert.ok(unique(rows));
  assert.deepEqual(rows[0], { id: "a", text: "x^2", hidden: true, color: "#abcdef", note: "n" });
  assert.equal(rows[2].text, "ohne Kennung zweite Zeile");
  assert.deepEqual(rows[4], { id: rows[4].id, text: "ok" });
  // leere Liste → eine leere Zeile
  assert.equal(sanitizeRows([])?.length, 1);
  assert.equal(sanitizeRows([{ id: "x", text: "a".repeat(30000) }])?.[0].text.length, 20000);
  assert.equal(sanitizeRows(new Array(5000).fill({ text: "a" }))?.length, 2000);
});

// ---------- Auswertung mit Zeilen ----------
test("Editor: Modell nutzt Farbe und Kennung der Zeile; ausgeblendete Zeilen werden nicht gezeichnet", () => {
  let rows = rowsFromText("f(x)=x^2\ny=2x+1\ng(x)=x");
  rows = setColor(rows, rows[1].id, "#123456");
  const hidden = toggleHidden(rows, rows[2].id);
  const model = buildModel(sourceOf(hidden), {}, { ids: hidden.map((r) => r.id), colors: hidden.map((r) => r.color) });
  assert.equal(model.lines.length, 3);
  assert.equal(model.lines[1].color, "#123456");
  assert.equal(model.lines[2].kind, "empty");
  assert.deepEqual(model.items.map((i) => i.color), [rows[0].color, "#123456"]);
  const env = fnEnvOf(model.items);
  assert.deepEqual(Object.keys(env).sort(), [`row:${rows[1].id}`, "f"].sort());
  assert.equal(env[`row:${rows[1].id}`].label, String.raw`\text{Zeile }2`);
  // ohne Optionen wie bisher
  const plain = buildModel("y=x");
  assert.deepEqual(plain.items.map((i) => i.key), ["line-0"]);
});

test("Editor: Geometrie bleibt an der Funktion, wenn die Zeile verschoben wird (stabile Kennung)", () => {
  let rows = rowsFromText("y=x^2\ny=2x");
  const key = (rs: Row[], id: string): string => `row:${id}`;
  const idA = rows[0].id;
  let c = emptyConstruction();
  const r = addObject(c, { k: "onfn", fn: key(rows, idA), x: 3 } as Def);
  c = r.c;
  const value = (rs: Row[]): number | null => {
    const m = buildModel(sourceOf(rs), {}, { ids: rs.map((x) => x.id), colors: rs.map((x) => x.color) });
    const v = evaluate(c, fnEnvOf(m.items))[r.id];
    return v && v.t === "point" ? v.y : null;
  };
  assert.equal(value(rows), 9);
  rows = moveRow(rows, 0, 1);
  assert.equal(rows[1].id, idA);
  assert.equal(value(rows), 9, "Zeile umsortiert – Punkt hängt weiter an y=x^2");
  // Text ändern: Punkt folgt
  rows = setText(rows, idA, "y=x^2+1");
  assert.equal(value(rows), 10);
  // Zeile ausblenden: Punkt nicht definiert; wieder einblenden: zurück
  rows = toggleHidden(rows, idA);
  assert.equal(value(rows), null);
  rows = toggleHidden(rows, idA);
  assert.equal(value(rows), 10);
  // Zeile gelöschen: nicht definiert
  assert.equal(value(removeAt(rows, rows.findIndex((x) => x.id === idA))), null);
  // Beschreibung nennt die aktuelle Zeilennummer
  const m = buildModel(sourceOf(rows), {}, { ids: rows.map((x) => x.id), colors: [] });
  const tex = describe(c, evaluate(c, fnEnvOf(m.items)), find(c, r.id)!);
  assert.ok(tex?.includes(String.raw`\text{auf }\text{Zeile }2`), tex ?? "");
});

// ---------- Projektdatei: Format 2 und Übernahme von Format 1 ----------
test("Editor: Projektdatei Format 2 enthält Zeilen; Format 1 wird übernommen (Farben, Kennungen, Funktionsbezug der Geometrie)", () => {
  const p = newProject("X", { ...emptyData(), rows: setNote(rowsFromText("f(x)=x\ny=2x"), "r2", "Notiz"), sliders: [createSlider("a")] });
  const back = parseProject(serializeProject(p));
  assert.ok(back.ok);
  assert.deepEqual(back.project.data.rows, p.data.rows);
  assert.equal(FORMAT_VERSION, 2);

  // Format 1 mit Geometrie, die die unbenannte Funktion der Zeile 2 (Index 1) verwendet
  const v1 = {
    format: "mathe-app-project", version: 1, id: "p1", name: "Alt", created: "2025-01-01T00:00:00.000Z", modified: "2025-01-02T00:00:00.000Z",
    data: {
      src: "f(x)=x\ny=2x+1\n\nx^2+y^2=1",
      sliders: [],
      geo: { objects: [{ id: "o1", name: "A", def: { k: "onfn", fn: "line-1", x: 2 } }, { id: "o2", name: "B", def: { k: "onfn", fn: "f", x: 1 } }], nextId: 3 },
      view: null,
    },
  };
  const r = parseProject(JSON.stringify(v1));
  assert.ok(r.ok);
  const d = r.project.data;
  assert.equal(r.project.version, 2);
  assert.deepEqual(d.rows.map((x) => x.text), ["f(x)=x", "y=2x+1", "", "x^2+y^2=1"]);
  assert.deepEqual(d.rows.map((x) => x.id), ["r1", "r2", "r3", "r4"]);
  assert.deepEqual(d.rows.map((x) => x.color), PALETTE.slice(0, 4), "Farben wie bisher (nach Zeilennummer)");
  assert.deepEqual((d.geo.objects[0].def as { fn: string }).fn, "row:r2");
  assert.deepEqual((d.geo.objects[1].def as { fn: string }).fn, "f", "benannte Funktionen bleiben");
  // und die Geometrie wertet nach der Übernahme dasselbe wie vorher aus
  const m = buildModel(sourceOf(d.rows), {}, { ids: d.rows.map((x) => x.id), colors: d.rows.map((x) => x.color) });
  const vals = evaluate(d.geo, fnEnvOf(m.items));
  const a = vals["o1"];
  assert.ok(a && a.t === "point" && a.y === 5);
  // künftige Versionen werden abgelehnt
  const future = parseProject(JSON.stringify({ ...v1, version: 3 }));
  assert.ok(!future.ok && future.error.includes("neueren Version"));
  // Format 2 ohne Zeilen
  const bad = parseProject(JSON.stringify({ ...v1, version: 2 }));
  assert.ok(!bad.ok && bad.error.includes("Ausdruckszeilen"));
});

test("Editor: Parser versteht die Vorlagen der Bausteinleiste (nach dem Ausfüllen) und Vorlagen enthalten Cursor an sinnvoller Stelle", () => {
  const fill: Record<string, string> = {
    "a⁄b": "\\frac{1}{2}", "√": "\\sqrt{4}", "( )": "\\left(1+2\\right)", "π": "\\pi", "θ": "\\theta", "∞": "\\infty",
    sin: "\\sin(1)", cos: "\\cos(1)", tan: "\\tan(1)", ln: "\\ln(2)", "∫": "\\int_{0}^{1}x\\,dx", "Σ": "\\sum_{n=1}^{3}n",
  };
  for (const s of SNIPPETS) {
    assert.ok(s.caret >= 0 && s.caret <= s.tex.length, s.label);
    const f = fill[s.label];
    if (f) assert.doesNotThrow(() => parse(f), s.label);
    // Cursor liegt bei Klammer-Vorlagen innerhalb eines leeren Paares oder am Ende
    const before = s.tex[s.caret - 1];
    const after = s.tex[s.caret];
    if (s.tex.includes("{}") && s.label !== "∫" && s.label !== "Σ") assert.ok((before === "{" && after === "}") || s.caret === s.tex.length, `${s.label}: ${before}|${after}`);
  }
  for (const name of COMMANDS) {
    const t = templateFor(name);
    assert.ok(t.caret >= 1 && t.caret <= t.tex.length, name);
    assert.ok(t.tex.startsWith(`\\${name}`), name);
  }
  // Funktionen: Cursor zwischen den Klammern
  assert.equal(templateFor("sin").tex.slice(templateFor("sin").caret - 1, templateFor("sin").caret + 1), "()");
  const fr = templateFor("frac");
  assert.equal(fr.tex.slice(fr.caret - 1, fr.caret + 1), "{}");
});

// ---------- Eingabehilfen ----------
test("Editor: Vervollständigung erkennt angefangene Befehle und setzt Vorlagen ein", () => {
  assert.equal(completionsAt("x+y", 3), null);
  assert.equal(completionsAt("\\", 1), null, "nur Backslash");
  assert.equal(completionsAt("a\\sin", 0), null);
  assert.equal(completionsAt("2\\xyzq", 6), null, "kein Treffer");
  const c = completionsAt("2\\si", 4);
  assert.ok(c);
  assert.equal(c.start, 1);
  assert.equal(c.prefix, "si");
  assert.ok(c.items.includes("sin") && c.items.includes("sinh"));
  assert.ok(c.items.every((i) => i.startsWith("si")));
  assert.ok(c.items.indexOf("sin") < c.items.indexOf("sinh"), "kürzere zuerst");
  assert.ok(c.items.length <= 8);
  // Cursor mitten im Befehl: nur der Teil davor zählt
  assert.equal(completionsAt("\\sqrt", 3)?.prefix, "sq");
  // anwenden
  const r = applyCompletion("2\\si+x", 4, 1, "sin");
  assert.deepEqual(r, { text: "2\\sin()+x", caret: 6 });
  assert.deepEqual(applyCompletion("\\fr", 3, 0, "frac"), { text: "\\frac{}{}", caret: 6 });
  assert.deepEqual(applyCompletion("\\th", 3, 0, "theta"), { text: "\\theta", caret: 6 });
  // Alle Befehle sind eindeutig
  assert.equal(new Set(COMMANDS).size, COMMANDS.length);
});

test("Editor: Bausteine einfügen – an der Stelle, mit Auswahl in die erste Klammer", () => {
  const frac = SNIPPETS[0];
  assert.deepEqual(insertSnippet("1+", 2, 2, frac), { text: "1+\\frac{}{}", caret: 2 + 6 });
  // Auswahl wird zum Zähler
  const r = insertSnippet("a+b+c", 2, 3, frac);
  assert.equal(r.text, "a+\\frac{b}{}+c");
  assert.equal(r.text.slice(r.caret - 1, r.caret + 1), "}{", "Cursor steht hinter dem Zähler, vor dem Nenner");
  // Auswahl ohne Klammer-Vorlage wird ersetzt
  const pi = SNIPPETS.find((s) => s.label === "π")!;
  assert.deepEqual(insertSnippet("2x", 0, 1, pi), { text: "\\pix", caret: 3 });
  // umgekehrte Auswahl
  assert.equal(insertSnippet("abc", 3, 1, pi).text, "a\\pi");
  // Einfügen ergibt parsbare Ausdrücke für typische Eingaben
  const sq = insertSnippet("y=", 2, 2, SNIPPETS[1]);
  const filled = sq.text.slice(0, sq.caret) + "x+1" + sq.text.slice(sq.caret);
  assert.doesNotThrow(() => parse(filled.replace(/^y=/, "")));
});
