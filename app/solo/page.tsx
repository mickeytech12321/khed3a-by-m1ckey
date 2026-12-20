import type { Metadata } from "next";
import { CATEGORY_LIST, type RiddleCategory } from "@/data/riddles";
import type { CategoryFilter } from "@/lib/game";
import { SoloGame } from "@/components/offline/SoloGame";
import { SiteHeader } from "@/components/ui/SiteHeader";

export const metadata: Metadata = {
  title: "اللعب الفردي أوفلاين | خدعة Khed3a",
  description:
    "العب ألغاز خدعة لوحدك من غير إنترنت، اجمع نقاط على قد سرعتك وكسّر أحسن نتيجة ليك.",
};

interface SoloPageProps {
  searchParams: Promise<{ category?: string }>;
}

function parseCategory(value: string | undefined): CategoryFilter {
  if (value && CATEGORY_LIST.some((c) => c.id === value)) {
    return value as RiddleCategory;
  }
  return "all";
}

export default async function SoloPage({ searchParams }: SoloPageProps) {
  const params = await searchParams;
  return (
    <>
      <SiteHeader />
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col">
        <SoloGame initialCategory={parseCategory(params.category)} />
      </div>
    </>
  );
}
