export function sanitizeText(value: unknown, maxLen = 255): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function sanitizePositiveNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.round(n * 1000) / 1000;
}

export function sanitizeInt(value: unknown, fallback = 0): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

export function sanitizeDateStr(value: unknown, fallback?: string): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  return fallback ?? new Date().toISOString().slice(0, 10);
}

export function sanitizeImageUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  // Allow local relative paths under /images/ or /assets/ (blocking traversal)
  if (
    (trimmed.startsWith('/images/') || trimmed.startsWith('/assets/')) &&
    !trimmed.includes('..') &&
    !trimmed.includes('\\')
  ) {
    return trimmed.slice(0, 300);
  }
  // Allow safe base64 image data URIs (jpg/png/webp only, max 1.5MB)
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed.slice(0, 1_500_000);
  }
  // Allow http/https URLs only (block javascript:, data:text/html, etc.)
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 600);
    }
  } catch {
    return '';
  }
  return '';
}

export function assertValidEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  return fallback;
}

export function sanitizeRoleCode(value: unknown, fallback = 'planta'): string {
  if (typeof value !== 'string') return fallback;
  const normalized = value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return normalized || fallback;
}

export function sanitizeTimeHHMM(value: unknown, fallback = '07:00'): string {
  if (typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim())) {
    return value.trim();
  }
  return fallback;
}

export function computeWorkedHours(
  clockIn: string,
  clockOut: string | null,
  breakMinutes: number,
  dailyContractHours: number,
): { workedHours: number; overtimeHours: number } {
  if (!clockOut) return { workedHours: 0, overtimeHours: 0 };
  const [inH, inM] = clockIn.split(':').map(Number);
  const [outH, outM] = clockOut.split(':').map(Number);
  if (
    !Number.isFinite(inH) ||
    !Number.isFinite(inM) ||
    !Number.isFinite(outH) ||
    !Number.isFinite(outM)
  ) {
    return { workedHours: 0, overtimeHours: 0 };
  }
  let totalMinutes = outH * 60 + outM - (inH * 60 + inM);
  if (totalMinutes < 0) totalMinutes += 24 * 60; // night shift wrap
  const netMinutes = Math.max(0, totalMinutes - Math.max(0, breakMinutes));
  const workedHours = Math.round((netMinutes / 60) * 100) / 100;
  const overtimeHours = Math.max(
    0,
    Math.round((workedHours - dailyContractHours) * 100) / 100,
  );
  return { workedHours, overtimeHours };
}

