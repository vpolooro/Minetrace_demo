import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { AppUserRole, AuthUserSession, AuthWorkerSession } from './types';

declare global {
  var _erpSessionSecret: string | undefined;
}

function getSessionSecret(): string {
  if (process.env.APP_SESSION_SECRET && process.env.APP_SESSION_SECRET.length >= 16) {
    return process.env.APP_SESSION_SECRET;
  }
  if (!global._erpSessionSecret) {
    global._erpSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return global._erpSessionSecret;
}

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(secret: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(secret, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

interface TokenPayload {
  exp: number;
  session: AuthUserSession | AuthWorkerSession;
}

export function signSessionToken(
  session: AuthUserSession | AuthWorkerSession,
  ttlSeconds = 60 * 60 * 12,
): string {
  const payload: TokenPayload = {
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    session,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(
  token: string | null | undefined,
): AuthUserSession | AuthWorkerSession | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as TokenPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed.session;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: NextRequest): string | null {
  const authHeader = req.headers.get('authorization');
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function getErpUserFromRequest(
  req: NextRequest,
  allowedRoles?: AppUserRole[],
): AuthUserSession | null {
  const token = extractBearerToken(req);
  const session = verifySessionToken(token);
  if (!session || session.type !== 'erp_user') return null;
  if (allowedRoles && !allowedRoles.includes(session.role)) return null;
  return session;
}

export function getWorkerFromRequest(req: NextRequest): AuthWorkerSession | null {
  const token = extractBearerToken(req);
  const session = verifySessionToken(token);
  if (!session || session.type !== 'worker') return null;
  return session;
}
