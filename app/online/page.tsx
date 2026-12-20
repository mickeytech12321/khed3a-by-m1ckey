import type { Metadata } from "next";
import { HomeScreen } from "@/components/HomeScreen";
import { SiteHeader } from "@/components/ui/SiteHeader";

export const metadata: Metadata = {
  title: "العب أونلاين | خدعة Khed3a",
  description:
    "اعمل غرفة أونلاين وابعت الكود لأصحابك وتحداهم في ألغاز سريعة لحظة بلحظة.",
};

interface OnlinePageProps {
  searchParams: Promise<{ room?: string }>;
}

export default async function OnlinePage({ searchParams }: OnlinePageProps) {
  const params = await searchParams;
  return (
    <>
      <SiteHeader />
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col">
        <HomeScreen initialRoomCode={params.room ?? ""} />
      </div>
    </>
  );
}
