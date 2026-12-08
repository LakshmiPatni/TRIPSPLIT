import Link from 'next/link';
import { ForbiddenError } from '@/src/index';
import TripWorkspaceClient from '@/components/TripWorkspaceClient';
import { getCurrentUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { buildTripWorkspaceDTO } from '@/server/trip-service';

export const dynamic = 'force-dynamic';

export default async function TripWorkspacePage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  const user = await getCurrentUser();

  if (!user) {
    return (
      <main className="container" style={{ maxWidth: 560, paddingTop: 48 }}>
        <div className="card stack">
          <h1 style={{ margin: 0, fontSize: '1.3rem' }}>Sign in to view this travel room</h1>
          <p className="muted" style={{ margin: 0 }}>
            Travel rooms are isolated and private to active members. Sign in on the Rooms Lobby
            or load the Rajasthan Demo Trip to explore immediately.
          </p>
          <div className="row">
            <Link href="/" className="btn btn-primary">
              Go to Rooms Lobby &amp; Sign In
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const db = await getDb();
  const bundle = await db.getTripBundle(tripId);
  let workspace = null;
  if (bundle) {
    try {
      const userRooms = await db.listActiveTripsForUser(user.id);
      workspace = buildTripWorkspaceDTO(bundle, user.id, userRooms);
    } catch (err) {
      if (!(err instanceof ForbiddenError)) {
        throw err;
      }
    }
  }

  if (!workspace) {
    return (
      <main className="container" style={{ maxWidth: 560, paddingTop: 48 }}>
        <div className="card stack">
          <h1 style={{ margin: 0, fontSize: '1.3rem' }}>Travel room not found or access denied</h1>
          <p className="muted" style={{ margin: 0 }}>
            You are signed in as <strong>{user.name}</strong> ({user.email}), which is not an
            active member of this room. Join via an invite link or return to the Rooms Lobby.
          </p>
          <div className="row">
            <Link href="/" className="btn btn-primary">
              Back to Rooms Lobby
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return <TripWorkspaceClient initialWorkspace={workspace} />;
}
