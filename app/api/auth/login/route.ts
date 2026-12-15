import { NextRequest, NextResponse } from 'next/server';
import { signSessionToken } from '@/lib/auth';
import { authenticateErpUser } from '@/lib/db';
import { sanitizeText } from '@/lib/validation';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const username = sanitizeText(body.username, 60);
    const password = typeof body.password === 'string' ? body.password : '';

    if (!username || !password) {
      return NextResponse.json(
        { error: 'Usuario y contraseña obligatorios.' },
        { status: 400 },
      );
    }

    const user = await authenticateErpUser(username, password);
    if (!user) {
      return NextResponse.json(
        { error: 'Credenciales incorrectas o usuario dado de baja.' },
        { status: 401 },
      );
    }

    const session = {
      type: 'erp_user' as const,
      userId: user.id,
      username: user.username,
      fullName: user.full_name,
      role: user.role,
    };
    const token = signSessionToken(session);

    return NextResponse.json({ token, user, session });
  } catch (error) {
    console.error('Error authenticating ERP user:', error);
    return NextResponse.json(
      { error: 'Error al validar el acceso.' },
      { status: 500 },
    );
  }
}
