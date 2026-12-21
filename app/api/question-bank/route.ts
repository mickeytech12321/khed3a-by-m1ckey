import { createHash } from "node:crypto";
import { CATEGORIES, RIDDLES } from "@/data/questions.generated";

/**
 * Internal question-bank feed for the Cloudflare room backend.
 *
 * Mickey edits data/questions.md -> commit -> Vercel redeploys -> this
 * route serves the new bank and the Durable Object picks it up at the next
 * game start (no Worker redeploy). The version is a content hash of the
 * generated bank, so any edit changes it automatically.
 *
 * Protected by the KHED3A_BANK_SECRET shared secret: only the Worker (which
 * holds the same secret) may read the bank, because it contains the correct
 * answers. Players never call this route.
 */
function bankVersion(): string {
  return createHash("sha256")
    .update(JSON.stringify({ categories: CATEGORIES, riddles: RIDDLES }))
    .digest("hex")
    .slice(0, 16);
}

export function GET(request: Request) {
  const secret = process.env.KHED3A_BANK_SECRET;
  const provided = request.headers.get("x-khed3a-bank-secret");
  if (!secret || !provided || provided !== secret) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  return Response.json(
    {
      version: bankVersion(),
      categories: CATEGORIES,
      riddles: RIDDLES,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
