import type { Metadata } from "next";
import {
  normalizeCategories,
  type CategorySelection,
} from "@/lib/game";
import { SoloGame } from "@/components/offline/SoloGame";
import { SiteHeader } from "@/components/ui/SiteHeader";

export const metadata: Metadata = {
  title: "اللعب الفردي أوفلاين | خدعة Khed3a",
  description:
    "العب ألغاز خدعة لوحدك من غير إنترنت، اجمع نقاط على قد سرعتك وكسّر أحسن نتيجة ليك.",
};

interface SoloPageProps {
  searchParams: Promise<{ category?: string; categories?: string }>;
}

function parseCategories(params: {
  category?: string;
  categories?: string;
}): CategorySelection {
  // ?categories=logic,emoji للاختيار المتعدد، و?category=pattern القديم شغال.
  if (params.categories) {
    return normalizeCategories(params.categories.split(","));
  }
  return normalizeCategories(params.category);
}

export default async function SoloPage({ searchParams }: SoloPageProps) {
  const params = await searchParams;
  return (
    <>
      <SiteHeader />
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col">
        <SoloGame initialCategories={parseCategories(params)} />
      </div>
    </>
  );
}
