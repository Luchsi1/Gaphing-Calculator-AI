import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type DockLayout, MIN_WIDTH, MAX_WIDTH, DEFAULT_WIDTH, clampWidth, defaultLayout, sanitizeLayout, sameLayout,
  assignTile, addTile, closeTile, reveal, isShown,
} from "../src/dock/layout.ts";

const IDS = ["analysis", "geometry", "extra"];

test("Standardanordnung und Bereinigung gespeicherter Daten", () => {
  assert.deepEqual(defaultLayout(IDS, "analysis"), { open: true, width: DEFAULT_WIDTH, tiles: ["analysis"] });
  assert.deepEqual(defaultLayout(IDS, "gibt-es-nicht").tiles, ["analysis"]);
  assert.deepEqual(defaultLayout([]).tiles, []);
  // Müll, falsche Typen, unbekannte und doppelte Panels
  for (const bad of [null, undefined, 5, "x", [], { tiles: 3 }, { tiles: [] }, { tiles: ["nix"] }]) {
    assert.deepEqual(sanitizeLayout(bad, IDS, "analysis").tiles, ["analysis"]);
  }
  const l = sanitizeLayout({ open: false, width: 99999, tiles: ["geometry", "nix", "geometry", "analysis", 7] }, IDS, "analysis");
  assert.deepEqual(l, { open: false, width: MAX_WIDTH, tiles: ["geometry", "analysis"] });
  assert.equal(sanitizeLayout({ width: NaN }, IDS).width, DEFAULT_WIDTH);
  assert.equal(clampWidth(10), MIN_WIDTH);
  assert.equal(clampWidth(Infinity), DEFAULT_WIDTH);
  // ein Panel, das es nicht mehr gibt, verschwindet aus der Anordnung
  assert.deepEqual(sanitizeLayout({ open: true, width: 400, tiles: ["analysis", "geometry"] }, ["analysis"]).tiles, ["analysis"]);
});

test("Panel einer Kachel wählen, tauschen, Kachel hinzufügen und schließen", () => {
  let l: DockLayout = defaultLayout(IDS, "analysis");
  l = assignTile(l, 0, "geometry", IDS);
  assert.deepEqual(l.tiles, ["geometry"]);
  assert.equal(assignTile(l, 0, "geometry", IDS), l, "gleiches Panel: unverändert");
  assert.equal(assignTile(l, 3, "analysis", IDS), l, "falsche Kachel: unverändert");
  assert.equal(assignTile(l, 0, "nix", IDS), l, "unbekanntes Panel: unverändert");
  l = addTile(l, IDS);
  assert.deepEqual(l.tiles, ["geometry", "analysis"]);
  // Auswahl eines schon sichtbaren Panels tauscht die Plätze
  l = assignTile(l, 0, "analysis", IDS);
  assert.deepEqual(l.tiles, ["analysis", "geometry"]);
  l = addTile(l, IDS);
  assert.deepEqual(l.tiles, ["analysis", "geometry", "extra"]);
  assert.equal(addTile(l, IDS), l, "alle Panels sichtbar: nichts mehr hinzuzufügen");
  l = closeTile(l, 1);
  assert.deepEqual(l.tiles, ["analysis", "extra"]);
  l = closeTile(closeTile(l, 0), 0);
  assert.equal(l.open, false, "die letzte Kachel schließen klappt die Seitenleiste ein");
  assert.deepEqual(l.tiles, ["extra"], "… und merkt sich die Kachel");
});

test("Panel gezielt öffnen", () => {
  const closed: DockLayout = { open: false, width: 400, tiles: ["analysis"] };
  assert.deepEqual(reveal(closed, "analysis", IDS), { ...closed, open: true });
  assert.deepEqual(reveal(closed, "geometry", IDS).tiles, ["geometry"]);
  const two: DockLayout = { open: true, width: 400, tiles: ["analysis", "geometry"] };
  assert.equal(reveal(two, "geometry", IDS), two);
  assert.deepEqual(reveal(two, "extra", IDS).tiles, ["analysis", "extra"], "ersetzt die unterste Kachel");
  assert.equal(reveal(two, "nix", IDS), two);
  assert.equal(isShown(closed, "analysis"), false);
  assert.equal(isShown(two, "geometry"), true);
  assert.equal(isShown(two, "extra"), false);
});

test("Zufällige Bedienung hält die Anordnung gültig", () => {
  let seed = 12345;
  const rnd = (n: number): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  const ids = ["a", "b", "c", "d"];
  let l = defaultLayout(ids);
  for (let step = 0; step < 5000; step++) {
    const before = l;
    switch (rnd(5)) {
      case 0: l = assignTile(l, rnd(6) - 1, ids[rnd(5)] ?? "zz", ids); break;
      case 1: l = addTile(l, ids); break;
      case 2: l = closeTile(l, rnd(6) - 1); break;
      case 3: l = reveal(l, ids[rnd(5)] ?? "zz", ids); break;
      default: l = { ...l, width: clampWidth(rnd(2000) - 500) };
    }
    assert.ok(l.tiles.length >= 1 && l.tiles.length <= ids.length);
    assert.equal(new Set(l.tiles).size, l.tiles.length, "keine Panels doppelt");
    assert.ok(l.tiles.every((t) => ids.includes(t)));
    assert.ok(l.width >= MIN_WIDTH && l.width <= MAX_WIDTH);
    // gespeichert und wieder geladen ergibt dasselbe
    assert.ok(sameLayout(sanitizeLayout(JSON.parse(JSON.stringify(l)), ids), l));
    assert.ok(before !== undefined);
  }
});
