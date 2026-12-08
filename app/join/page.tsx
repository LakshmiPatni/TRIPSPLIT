import JoinClient from '@/components/JoinClient';
import { getCurrentUser, isGoogleOAuthConfigured, toPublicUser } from '@/server/auth';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export default async function JoinPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; code?: string; claim?: string }>;
}) {
  const user = await getCurrentUser();
  const params = await searchParams;
  const initialToken = (params.token || params.code || '').trim();
  const initialClaimCode = (params.claim || '').trim();
  const db = user ? await getDb() : null;
  const pendingClaims = user && db ? await db.listPendingClaimsForUser(user.email) : [];

  return (
    <JoinClient
      initialUser={user ? toPublicUser(user) : null}
      initialToken={initialToken}
      initialClaimCode={initialClaimCode}
      initialPendingClaims={pendingClaims}
      googleOAuthEnabled={isGoogleOAuthConfigured()}
    />
  );
}
