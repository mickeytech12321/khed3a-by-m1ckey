// Unit tests for central-login + avatar resolution.
// No test framework in this repo: node:test + the TypeScript compiler
// (already a devDependency) transpiles the two lib modules to a temp dir.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";

const root = new URL("..", import.meta.url).pathname;
const outDir = mkdtempSync(join(tmpdir(), "khed3a-tests-"));

function transpile(rel, outName) {
  const source = readFileSync(join(root, rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const rewritten = outputText.replaceAll("@/lib/central-auth", "./central-auth.mjs");
  writeFileSync(join(outDir, outName), rewritten);
}

transpile("lib/central-auth.ts", "central-auth.mjs");
transpile("lib/avatars.ts", "avatars.mjs");

const central = await import(join(outDir, "central-auth.mjs"));
const avatars = await import(join(outDir, "avatars.mjs"));

const GAME = "https://khed3a-by-m1ckey.vercel.app";

describe("central accounts login", () => {
  it("builds a central-login URL returning to this game and room, with language", () => {
    const url = new URL(central.centralLoginUrl("ar", "/room/ABC234?join=ABC234", GAME));
    assert.equal(url.origin, "https://games-accounts-by-m1ckey.vercel.app");
    assert.equal(url.pathname, "/auth/handoff");
    assert.equal(url.searchParams.get("lang"), "ar");
    assert.equal(url.searchParams.get("return_to"), `${GAME}/room/ABC234?join=ABC234`);
  });

  it("never returns to an external or protocol-relative destination", () => {
    for (const bad of ["https://evil.example.com", "//evil.example.com", "\\\\evil", null, ""]) {
      const url = new URL(central.centralLoginUrl("en", bad, GAME));
      assert.equal(url.searchParams.get("return_to"), `${GAME}/online`);
    }
  });

  it("preview origins return to themselves; project host canonicalizes", () => {
    const preview = "https://khed3a-by-m1ckey-git-feat-x-mickeytech12321s-projects.vercel.app";
    const url = new URL(central.centralLoginUrl("en", "/online", preview));
    assert.equal(url.searchParams.get("return_to"), `${preview}/online`);
    assert.equal(
      central.canonicalGameOrigin("https://khed3a-by-m1ckey-mickeytech12321s-projects.vercel.app"),
      GAME
    );
    assert.equal(central.canonicalGameOrigin(preview), preview);
  });

  it("strips and ignores a legacy fragment session (never adopts it)", () => {
    let replaced = "";
    globalThis.window = {
      location: {
        origin: GAME,
        pathname: "/room/ABC234",
        search: "?join=ABC234",
        hash: "#sb_access_token=AAA&sb_refresh_token=BBB",
      },
      history: { replaceState: (_s, _t, url) => { replaced = url; } },
    };
    assert.equal(central.consumeFragmentSession(), null);
    assert.equal(replaced, "/room/ABC234?join=ABC234");
    delete globalThis.window;
  });

  it("consumes the token-hash handoff and strips it, preserving other params", () => {
    let replaced = "";
    globalThis.window = {
      location: {
        origin: GAME,
        pathname: "/room/ABC234",
        search: "?join=ABC234",
        hash: "#sb_token_hash=HASH123&sb_type=magiclink&sb_dest=https%3A%2F%2Fkhed3a-by-m1ckey.vercel.app&sb_exp=9999999999&sb_sig=SIG&keep=1",
      },
      history: { replaceState: (_s, _t, url) => { replaced = url; } },
    };
    assert.deepEqual(central.consumeFragmentSession(), {
      kind: "token_hash",
      token_hash: "HASH123",
      type: "magiclink",
      dest: GAME,
      exp: "9999999999",
      sig: "SIG",
    });
    assert.equal(replaced, "/room/ABC234?join=ABC234#keep=1");
    delete globalThis.window;
  });

  it("token hash wins over legacy tokens; wrong type is stripped and fails the claim", async () => {
    let replaced = "";
    globalThis.window = {
      location: {
        pathname: "/online",
        search: "",
        hash: "#sb_token_hash=H&sb_type=magiclink&sb_access_token=AAA&sb_refresh_token=BBB",
      },
      history: { replaceState: (_s, _t, url) => { replaced = url; } },
    };
    assert.equal(central.consumeFragmentSession()?.kind, "token_hash");
    assert.equal(replaced, "/online");
    globalThis.window.location.hash = "#sb_token_hash=H&sb_type=recovery";
    const wrongType = central.consumeFragmentSession();
    assert.equal(wrongType?.type, "recovery");
    assert.equal(replaced, "/online");
    let verifyOtpCalls = 0;
    const result = await central.redeemFragmentHandoff(
      wrongType,
      async () => { verifyOtpCalls++; return { error: null }; },
      { origin: GAME, publicKey: null }
    );
    assert.deepEqual(result, { ok: false, reason: "claim" });
    assert.equal(verifyOtpCalls, 0); // never redeemed
    delete globalThis.window;
  });

  it("claim params without a token hash are an invalid handoff, legacy alone is not", () => {
    globalThis.window = {
      location: { pathname: "/online", search: "", hash: "#sb_dest=x&sb_exp=1&sb_sig=y" },
      history: { replaceState: () => undefined },
    };
    assert.deepEqual(central.consumeFragmentSession(), { kind: "invalid" });
    delete globalThis.window;
  });

  it("stripFragmentSession re-strips a router-restored token hash", () => {
    let replaced = "";
    globalThis.window = {
      location: {
        pathname: "/online",
        search: "",
        hash: "#sb_token_hash=H&sb_type=magiclink",
      },
      history: { replaceState: (_s, _t, url) => { replaced = url; } },
    };
    central.stripFragmentSession();
    assert.equal(replaced, "/online");
    delete globalThis.window;
  });

  it("ignores landings without a handed-off session", () => {
    globalThis.window = {
      location: { pathname: "/", search: "", hash: "#unrelated=1" },
      history: { replaceState: () => undefined },
    };
    assert.equal(central.consumeFragmentSession(), null);
    delete globalThis.window;
  });
});

describe("signed handoff claim (local simulation, ephemeral Ed25519 key)", () => {
  const NOW = 1_800_000_000;
  let privateKey;
  let publicKeyB64;

  const b64url = (bytes) =>
    Buffer.from(bytes).toString("base64url");

  async function signedHandoff({ token = "HASH123", dest = GAME, exp = NOW + 300 } = {}) {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(token)
    );
    const hex = [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const payload = `v1\n${dest}\n${exp}\n${hex}`;
    const sig = await crypto.subtle.sign(
      { name: "Ed25519" },
      privateKey,
      new TextEncoder().encode(payload)
    );
    return {
      kind: "token_hash",
      token_hash: token,
      type: "magiclink",
      dest,
      exp: String(exp),
      sig: b64url(new Uint8Array(sig)),
    };
  }

  const opts = () => ({ origin: GAME, publicKey: publicKeyB64, nowSeconds: NOW });

  it("setup: generate ephemeral keypair", async () => {
    const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
      "sign",
      "verify",
    ]);
    privateKey = pair.privateKey;
    publicKeyB64 = b64url(
      new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))
    );
    assert.equal(publicKeyB64.length, 43); // 32 raw bytes, base64url
  });

  it("valid claim redeems via verifyOtp exactly once", async () => {
    const calls = [];
    const result = await central.redeemFragmentHandoff(
      await signedHandoff(),
      async (args) => { calls.push(args); return { error: null }; },
      opts()
    );
    assert.deepEqual(result, { ok: true });
    assert.deepEqual(calls, [{ token_hash: "HASH123", type: "magiclink" }]);
  });

  it("claim signed for the public origin verifies on the project host", async () => {
    const handoff = await signedHandoff();
    assert.equal(
      await central.verifyHandoffClaim(handoff, {
        ...opts(),
        origin: "https://khed3a-by-m1ckey-mickeytech12321s-projects.vercel.app",
      }),
      true
    );
  });

  it("wrong dest, expired, tampered token and missing key never call verifyOtp", async () => {
    const cases = [
      // Signed for another game: dest mismatch with own origin.
      [await signedHandoff({ dest: "https://elso7ab-party-by-m1ckey.vercel.app" }), opts()],
      // Expired claim.
      [await signedHandoff({ exp: NOW - 1 }), opts()],
      // Token swapped after signing.
      [{ ...(await signedHandoff()), token_hash: "OTHER_HASH" }, opts()],
      // No verify key configured.
      [await signedHandoff(), { ...opts(), publicKey: null }],
      // Claim fields missing entirely (pre-claim fragment).
      [{ kind: "token_hash", token_hash: "H", type: "magiclink", dest: null, exp: null, sig: null }, opts()],
    ];
    for (const [handoff, options] of cases) {
      let calls = 0;
      const result = await central.redeemFragmentHandoff(
        handoff,
        async () => { calls++; return { error: null }; },
        options
      );
      assert.deepEqual(result, { ok: false, reason: "claim" });
      assert.equal(calls, 0);
    }
  });

  it("verifyOtp error is surfaced as a handoff failure", async () => {
    const result = await central.redeemFragmentHandoff(
      await signedHandoff(),
      async () => ({ error: new Error("otp_expired") }),
      opts()
    );
    assert.deepEqual(result, { ok: false, reason: "verifyOtp" });
  });

  it("retry URL returns to the same room, fragment stripped", () => {
    const url = new URL(
      central.handoffRetryUrl(`${GAME}/room/ABC234?join=ABC234#sb_token_hash=H&sb_sig=S`)
    );
    assert.equal(url.origin, "https://games-accounts-by-m1ckey.vercel.app");
    assert.equal(url.pathname, "/auth/handoff");
    assert.equal(url.searchParams.get("return_to"), `${GAME}/room/ABC234?join=ABC234`);
  });
});

describe("QR / invite deep link", () => {
  it("encodes the room deep link with ?join=CODE", () => {
    assert.equal(
      central.inviteUrlFor("ABC234", GAME),
      `${GAME}/room/ABC234?join=ABC234`
    );
    assert.equal(central.isValidRoomCode("ABC234"), true);
    assert.equal(central.isValidRoomCode("ABC01I"), false); // 0/1/I not in alphabet
    assert.equal(central.isValidRoomCode("ABCO23"), false); // O not in alphabet
    assert.equal(central.isValidRoomCode("ABC23"), false);
    assert.equal(central.isValidRoomCode("nope!"), false);
  });

  it("carries the signed guest invite in QR and copy-link alike", () => {
    // Same inviteUrlFor output feeds both the QR and the copy-link button.
    assert.equal(
      central.inviteUrlFor("ABC234", GAME, "tok.en-123_abc"),
      `${GAME}/room/ABC234?join=ABC234&invite=tok.en-123_abc`
    );
    assert.equal(
      central.inviteUrlFor("ABC234", GAME, null),
      `${GAME}/room/ABC234?join=ABC234`
    );
  });

  it("pending join + loop guard survive storage and clear cleanly", () => {
    const local = new Map();
    const session = new Map();
    const storage = (m) => ({
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => m.set(k, v),
      removeItem: (k) => m.delete(k),
    });
    globalThis.localStorage = storage(local);
    globalThis.sessionStorage = storage(session);
    central.savePendingJoin(" abc-234 ");
    assert.equal(central.readPendingJoin(), "ABC234");
    central.savePendingJoin("nope!");
    assert.equal(central.readPendingJoin(), "ABC234");
    central.clearPendingJoin();
    assert.equal(central.readPendingJoin(), null);
    assert.equal(central.wasCentralRedirected("ABC234"), false);
    central.markCentralRedirect("ABC234");
    assert.equal(central.wasCentralRedirected("ABC234"), true);
    assert.equal(central.wasCentralRedirected("XYZ789"), false);
    central.clearCentralRedirect();
    assert.equal(central.wasCentralRedirected("ABC234"), false);
    delete globalThis.localStorage;
    delete globalThis.sessionStorage;
  });
});

describe("profile pictures", () => {
  it("portrait seeds resolve to the accounts domain", () => {
    assert.equal(
      avatars.profilePortraitUrl("portrait-3"),
      "https://games-accounts-by-m1ckey.vercel.app/avatars/cartoon/portrait-3.webp"
    );
    assert.equal(avatars.isPortraitSeed("portrait-6"), true);
    assert.equal(avatars.isPortraitSeed("portrait-7"), false);
  });

  it("legacy badge seeds and unknown seeds fall back to a badge", () => {
    assert.equal(avatars.profilePortraitUrl("cobalt"), null);
    assert.equal(avatars.profilePortraitUrl(null), null);
    assert.equal(avatars.avatarBadgeClass("amber"), "bg-amber-600");
    assert.equal(avatars.avatarBadgeClass("whatever"), "bg-violet-600");
    assert.equal(avatars.avatarInitial("  sara"), "S");
    assert.equal(avatars.avatarInitial(""), "?");
  });
});
