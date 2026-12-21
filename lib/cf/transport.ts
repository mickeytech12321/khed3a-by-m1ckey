// Online transport selection. The Supabase khed3a_* path stays the default
// and the fallback; Cloudflare Durable Object rooms activate only when
// NEXT_PUBLIC_KHED3A_TRANSPORT=cloudflare is set for the deployment.

export type Khed3aTransport = "supabase" | "cloudflare";

export function getKhed3aTransport(): Khed3aTransport {
  return process.env.NEXT_PUBLIC_KHED3A_TRANSPORT?.trim().toLowerCase() ===
    "cloudflare"
    ? "cloudflare"
    : "supabase";
}

export function isCloudflareTransport(): boolean {
  return getKhed3aTransport() === "cloudflare";
}

export function getKhed3aWorkerUrl(): string {
  const raw = process.env.NEXT_PUBLIC_KHED3A_WORKER_URL?.trim();
  return (raw || "https://khed3a-rooms.by-m1ckey.workers.dev").replace(
    /\/$/,
    ""
  );
}

export function getKhed3aWorkerWsUrl(code: string): string {
  return `${getKhed3aWorkerUrl().replace(/^http/, "ws")}/rooms/${encodeURIComponent(code)}/ws`;
}
