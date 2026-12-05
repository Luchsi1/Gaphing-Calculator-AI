import { test } from "node:test";
import assert from "node:assert/strict";
import { CALC_GROUPS, EXAMPLES, appendBlock, loadCalcText, saveCalcText, CALC_START } from "../src/editor/calc.ts";
import { insertSnippet } from "../src/editor/complete.ts";
import { computeWorksheet } from "../src/analysis/worksheet.ts";
import { MemoryKV } from "../src/project/store.ts";

test("Bausteine: Cursor liegt im eingefügten Text", () => {
  for (const g of CALC_GROUPS)
    for (const s of g.items) {
      assert.ok(s.caret >= 0 && s.caret <= s.tex.length, `${s.label}: caret ${s.caret} in „${s.tex}“`);
      const r = insertSnippet("ab", 1, 1, s);
      assert.equal(r.text, "a" + s.tex + "b");
      assert.equal(r.caret, 1 + s.caret);
    }
});

test("Bausteine: Markierung wandert in die erste Klammer", () => {
  const frac = CALC_GROUPS[0].items.find((s) => s.title === "Bruch")!;
  assert.equal(insertSnippet("x+1", 0, 3, frac).text, "\\frac{x+1}{}");
});

test("Beispiele: jedes läuft ohne Fehler und liefert Ergebnisse", () => {
  for (const ex of EXAMPLES) {
    const blocks = computeWorksheet(ex.text);
    assert.ok(blocks.length >= 1, ex.label);
    for (const b of blocks) {
      assert.deepEqual(b.errors, [], `${ex.label}: Parse-Fehler`);
      assert.ok(b.sections.length >= 1, `${ex.label}: kein Ergebnis`);
      for (const s of b.sections) assert.equal(s.error, undefined, `${ex.label}: ${s.error}`);
    }
  }
});

test("Beispiele: alle zusammen als ein Rechenblatt", () => {
  const all = EXAMPLES.reduce((t, e) => appendBlock(t, e.text), "");
  const blocks = computeWorksheet(all);
  assert.ok(blocks.length >= EXAMPLES.length);
  assert.ok(blocks.every((b) => b.errors.length === 0));
});

test("appendBlock trennt mit Leerzeile", () => {
  assert.equal(appendBlock("", "a"), "a");
  assert.equal(appendBlock("a\n", "b\nc"), "a\n\nb\nc");
  assert.equal(appendBlock("a", "  "), "a");
});

test("Rechner-Text wird gespeichert und wiederhergestellt", () => {
  const kv = new MemoryKV();
  assert.equal(loadCalcText(kv), CALC_START);
  saveCalcText(kv, "x^2=4");
  assert.equal(loadCalcText(kv), "x^2=4");
  saveCalcText(kv, "");
  assert.equal(loadCalcText(kv), "");
  assert.equal(loadCalcText(null), CALC_START);
  kv.failAfter = 0;
  assert.doesNotThrow(() => saveCalcText(kv, "z"));
});

test("Start-Rechenblatt ist fehlerfrei", () => {
  for (const b of computeWorksheet(CALC_START)) assert.deepEqual(b.errors, []);
});
