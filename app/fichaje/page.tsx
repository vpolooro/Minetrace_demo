import type { Metadata, Viewport } from 'next';
import { getPublicWorkerDirectory } from '@/lib/db';
import { WorkerPortalClient } from '@/components/WorkerPortalClient';

export const dynamic = 'force-dynamic';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0f172a',
};

export const metadata: Metadata = {
  title: 'Fichaje Móvil Trabajadores | CanteraGestión',
  description:
    'Portal móvil de acceso único para que cada trabajador registre sus jornadas, zonas trabajadas y equipos utilizados y consulte su historial.',
};

export default async function FichajePage() {
  const directory = await getPublicWorkerDirectory();
  return <WorkerPortalClient initialDirectory={directory} />;
}
