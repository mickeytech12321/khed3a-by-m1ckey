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
