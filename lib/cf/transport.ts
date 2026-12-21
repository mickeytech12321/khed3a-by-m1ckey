// Online transport: Cloudflare Durable Object rooms (server-authoritative).
// The legacy Supabase khed3a_* room path was removed in the 2026-12-21
// cleanup after production verification of the Cloudflare transport.

export type Khed3aTransport = "cloudflare";

export function getKhed3aTransport(): Khed3aTransport {
  return "cloudflare";
}

export function isCloudflareTransport(): boolean {
  return true;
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
