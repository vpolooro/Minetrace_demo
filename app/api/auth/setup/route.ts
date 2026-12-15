import { NextRequest, NextResponse } from 'next/server';
import { signSessionToken } from '@/lib/auth';
import { setupInitialAdmin } from '@/lib/db';
import { sanitizeText } from '@/lib/validation';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const username = sanitizeText(body.username, 60).toLowerCase() || 'admin';
    const full_name = sanitizeText(body.full_name, 120) || 'Administrador Principal';
    const email = sanitizeText(body.email, 140);
    const password = typeof body.password === 'string' ? body.password.trim() : '';

    if (password.length < 6) {
      return NextResponse.json(
        { error: 'La contraseña de administrador debe tener al menos 6 caracteres.' },
        { status: 400 },
      );
    }

    const user = await setupInitialAdmin({
      username,
      full_name,
      email,
      password,
    });

    const session = {
      type: 'erp_user' as const,
      userId: user.id,
      username: user.username,
      fullName: user.full_name,
      role: user.role,
    };
    const token = signSessionToken(session);

    return NextResponse.json({ token, user, session }, { status: 201 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'No se pudo completar la configuración inicial.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
