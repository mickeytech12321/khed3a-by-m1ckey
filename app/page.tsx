import { HomeScreen } from "@/components/HomeScreen";

interface HomePageProps {
  searchParams: Promise<{ room?: string }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  return <HomeScreen initialRoomCode={params.room ?? ""} />;
}
