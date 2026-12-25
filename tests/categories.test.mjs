// Unit tests for category toggles (multi-select question categories).
// Same approach as central-auth.test.mjs: node:test + the TypeScript
// compiler transpiles the lib modules to a temp dir.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";

const root = new URL("..", import.meta.url).pathname;
const outDir = mkdtempSync(join(tmpdir(), "khed3a-tests-"));

function transpile(rel, outName, rewrites = {}) {
  const source = readFileSync(join(root, rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  });
  let rewritten = outputText;
  for (const [from, to] of Object.entries(rewrites)) {
    rewritten = rewritten.replaceAll(from, to);
  }
  writeFileSync(join(outDir, outName), rewritten);
}

transpile("data/questions.generated.ts", "questions.generated.mjs");
transpile("data/riddles.ts", "riddles.mjs", {
  "./questions.generated": "./questions.generated.mjs",
});
transpile("lib/game.ts", "game.mjs", {
  "@/data/riddles": "./riddles.mjs",
});

const game = await import(join(outDir, "game.mjs"));
const ALL = game.ALL_CATEGORY_IDS;

describe("category toggles", () => {
  it("defaults to every category switched on", () => {
    assert.deepEqual(game.normalizeCategories(undefined), ALL);
    assert.deepEqual(game.normalizeCategories("all"), ALL);
    assert.equal(game.isAllCategories(ALL), true);
  });

  it("plays all except Patterns when Patterns is toggled off", () => {
    const selected = game.toggleCategory(ALL, "pattern");
    assert.deepEqual(
      selected,
      ALL.filter((id) => id !== "pattern")
    );
    const pool = game.getFilteredRiddles(selected);
    assert.ok(pool.length > 0);
    assert.ok(pool.every((r) => r.category !== "pattern"));
    // Toggling it back on restores the full pool.
    assert.deepEqual(game.toggleCategory(selected, "pattern"), ALL);
  });

  it("never switches off the last remaining category", () => {
    assert.deepEqual(game.toggleCategory(["logic"], "logic"), ["logic"]);
  });

  it("accepts a legacy single category and ignores junk", () => {
    assert.deepEqual(game.normalizeCategories("pattern"), ["pattern"]);
    assert.deepEqual(game.normalizeCategories(["emoji", "nope", "emoji"]), [
      "emoji",
    ]);
    assert.deepEqual(game.normalizeCategories([]), ALL);
    assert.deepEqual(game.normalizeCategories("nope"), ALL);
    const pool = game.getFilteredRiddles("pattern");
    assert.ok(pool.length > 0);
    assert.ok(pool.every((r) => r.category === "pattern"));
  });

  it("derives the legacy single value for older clients", () => {
    assert.equal(game.legacyCategoryFor(ALL), "all");
    assert.equal(game.legacyCategoryFor(["logic"]), "logic");
    assert.equal(
      game.legacyCategoryFor(ALL.filter((id) => id !== "pattern")),
      "all"
    );
  });
});

describe("room chat text", () => {
  it("trims, collapses whitespace and strips control characters", () => {
    assert.equal(game.normalizeChatText("  أهلاً   بالكل  "), "أهلاً بالكل");
    assert.equal(game.normalizeChatText("a\u0001b\nc"), "a b c");
    assert.equal(game.normalizeChatText("   "), "");
    assert.equal(game.normalizeChatText(null), "");
    assert.equal(game.normalizeChatText(42), "");
  });

  it("caps messages at the chat length limit", () => {
    const long = "x".repeat(game.CHAT_MAX_LENGTH + 50);
    assert.equal(
      game.normalizeChatText(long).length,
      game.CHAT_MAX_LENGTH
    );
  });
});


describe("session question draw (no repeats)", () => {
  const pool = Array.from({ length: 20 }, (_, i) => ({ id: `q-${i}` }));

  it("never repeats across play-again matches while fresh questions remain", () => {
    let played = [];
    let last = [];
    const seen = new Set();
    for (let match = 0; match < 4; match++) {
      const { drawn, playedIds } = game.drawSessionQuestions(pool, 5, played, last);
      assert.equal(drawn.length, 5);
      for (const q of drawn) {
        assert.equal(seen.has(q.id), false, `repeated ${q.id}`);
        seen.add(q.id);
      }
      played = playedIds;
      last = drawn.map((q) => q.id);
    }
    assert.equal(seen.size, 20);
  });

  it("after the pool is exhausted, avoids last match and reuses oldest first", () => {
    const played = pool.map((q) => q.id); // q-0 oldest ... q-19 newest
    const last = ["q-15", "q-16", "q-17", "q-18", "q-19"];
    const { drawn } = game.drawSessionQuestions(pool, 5, played, last);
    assert.deepEqual(
      new Set(drawn.map((q) => q.id)),
      new Set(["q-0", "q-1", "q-2", "q-3", "q-4"])
    );
  });

  it("fills from last match only when nothing else is left", () => {
    const small = pool.slice(0, 6);
    const played = small.map((q) => q.id);
    const last = ["q-1", "q-2", "q-3", "q-4", "q-5"];
    const { drawn } = game.drawSessionQuestions(small, 5, played, last);
    assert.equal(drawn.some((q) => q.id === "q-0"), true);
    assert.equal(drawn.length, 5);
  });
});
