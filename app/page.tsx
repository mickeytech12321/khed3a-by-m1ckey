import { LandingPage } from "@/components/landing/LandingPage";
import { SiteHeader } from "@/components/ui/SiteHeader";
import { ROOM_CODE_LENGTH, normalizeRoomCode } from "@/lib/game";

interface HomePageProps {
  searchParams: Promise<{ room?: string }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const roomCode = params.room ? normalizeRoomCode(params.room) : "";
  return (
    <>
      <SiteHeader />
      <LandingPage initialRoomCode={roomCode.length === ROOM_CODE_LENGTH ? roomCode : ""} />
    </>
  );
}
