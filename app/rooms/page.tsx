import HomeClient from '@/components/HomeClient';
import { loadLobbyProps } from '@/server/lobby-loader';

export const dynamic = 'force-dynamic';

export default async function RoomsLobbyPage() {
  const props = await loadLobbyProps();
  return <HomeClient {...props} />;
}
