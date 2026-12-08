import DemoSandboxClient from '@/components/DemoSandboxClient';
import { getCurrentUser, isDemoLoginEnabled, toPublicUser } from '@/server/auth';

export const dynamic = 'force-dynamic';

export default async function DemoSandboxPage() {
  const user = await getCurrentUser();
  return (
    <DemoSandboxClient
      allowDemoLogin={isDemoLoginEnabled()}
      currentUser={user ? toPublicUser(user) : null}
    />
  );
}
