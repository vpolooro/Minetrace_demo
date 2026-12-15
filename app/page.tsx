import { getAuthBootstrapStatus } from '@/lib/db';
import { ErpAuthGate } from '@/components/ErpAuthGate';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const bootstrap = await getAuthBootstrapStatus();
  return <ErpAuthGate initialBootstrap={bootstrap} />;
}
