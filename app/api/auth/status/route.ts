import { NextResponse } from 'next/server';
import { getAuthBootstrapStatus } from '@/lib/db';

export async function GET() {
  try {
    const status = await getAuthBootstrapStatus();
    return NextResponse.json(status);
  } catch (error) {
    console.error('Error checking auth bootstrap status:', error);
    return NextResponse.json(
      { error: 'No se pudo comprobar el estado de acceso.' },
      { status: 500 },
    );
  }
}
