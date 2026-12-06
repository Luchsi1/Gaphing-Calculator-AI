import { test } from "node:test";
import assert from "node:assert/strict";
import { parseThemeMode, resolveDark, nextThemeMode } from "../src/theme.ts";

test("Darstellung: Einlesen, Auflösen, Umschalten", () => {
  for (const bad of [null, undefined, 3, "", "Dark", {}]) assert.equal(parseThemeMode(bad), "system");
  assert.equal(parseThemeMode("light"), "light");
  assert.equal(parseThemeMode("dark"), "dark");
  assert.equal(resolveDark("system", true), true);
  assert.equal(resolveDark("system", false), false);
  assert.equal(resolveDark("light", true), false);
  assert.equal(resolveDark("dark", false), true);
  assert.deepEqual(["system", "light", "dark"].map((m) => nextThemeMode(m as "system")), ["light", "dark", "system"]);
});
