import type { Metadata } from "next";
import { OfflineContent } from "@/components/offline/OfflineContent";

export const metadata: Metadata = {
  title: "أنت أوفلاين | خدعة Khed3a",
};

export default function OfflinePage() {
  return <OfflineContent />;
}
