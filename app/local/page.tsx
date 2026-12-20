import type { Metadata } from "next";
import { LocalGame } from "@/components/offline/LocalGame";
import { SiteHeader } from "@/components/ui/SiteHeader";

export const metadata: Metadata = {
  title: "العب على نفس الجهاز أوفلاين | خدعة Khed3a",
  description:
    "من 2 لـ6 لاعبين على موبايل واحد من غير إنترنت: كل واحد يجاوب في دوره على نفس السؤال.",
};

export default function LocalPage() {
  return (
    <>
      <SiteHeader />
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col">
        <LocalGame />
      </div>
    </>
  );
}
