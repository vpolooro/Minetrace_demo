'use client';

import { DEFAULT_APP_LOGO_URL, DEFAULT_APP_NAME } from '@/lib/brand';

interface BrandWordmarkProps {
  name?: string | null;
  theme?: 'dark' | 'light';
  className?: string;
}

/**
 * Renders the MINETRACE wordmark with a two-tone split matching the logo palette:
 * - "MINE" in the left-side mountain/circuit cobalt blue (#28A3E8 on dark, #0077C8 on light)
 * - "TRACE" in the right-side mountain golden amber/ochre (#F2A632 on dark, #D97706 on light)
 * Falls back gracefully if a custom non-MINETRACE name is configured.
 */
export function BrandWordmark({
  name,
  theme = 'dark',
  className = '',
}: BrandWordmarkProps) {
  const raw = (name ?? '').trim() || DEFAULT_APP_NAME;
  const match = raw.match(/^(mine)(trace)(.*)$/i);

  const mineColor = theme === 'dark' ? 'text-[#28A3E8]' : 'text-[#0077C8]';
  const traceColor = theme === 'dark' ? 'text-[#F2A632]' : 'text-[#D97706]';
  const suffixColor = theme === 'dark' ? 'text-slate-300' : 'text-slate-600';

  if (match) {
    const [, minePart, tracePart, rest] = match;
    return (
      <span className={`font-display font-extrabold tracking-tight ${className}`}>
        <span className={mineColor}>{minePart.toUpperCase()}</span>
        <span className={traceColor}>{tracePart.toUpperCase()}</span>
        {rest ? <span className={suffixColor}>{rest}</span> : null}
      </span>
    );
  }

  return (
    <span
      className={`font-display font-bold tracking-tight ${
        theme === 'dark' ? 'text-white' : 'text-slate-900'
      } ${className}`}
    >
      {raw}
    </span>
  );
}

interface BrandLogoProps {
  src?: string | null;
  alt?: string;
  className?: string;
}

export function BrandLogo({
  src,
  alt = DEFAULT_APP_NAME,
  className = 'h-9 w-auto object-contain shrink-0',
}: BrandLogoProps) {
  const resolvedSrc = (src ?? '').trim() || DEFAULT_APP_LOGO_URL;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      className={className}
    />
  );
}
