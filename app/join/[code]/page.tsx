import JoinClient from '@/components/JoinClient';
import { getCurrentUser, isGoogleOAuthConfigured, toPublicUser } from '@/server/auth';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export default async function JoinCodePage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ claim?: string }>;
}) {
  const user = await getCurrentUser();
  const [{ code }, query] = await Promise.all([params, searchParams]);
  const initialClaimCode = (query.claim || '').trim();
  const db = user ? await getDb() : null;
  const pendingClaims = user && db ? await db.listPendingClaimsForUser(user.email) : [];

  return (
    <JoinClient
      initialUser={user ? toPublicUser(user) : null}
      initialToken={decodeURIComponent(code).trim()}
      initialClaimCode={initialClaimCode}
      initialPendingClaims={pendingClaims}
      googleOAuthEnabled={isGoogleOAuthConfigured()}
    />
  );
}
