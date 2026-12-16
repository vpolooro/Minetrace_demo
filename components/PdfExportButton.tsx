'use client';

import { useState } from 'react';
import { FileDown, Loader2 } from 'lucide-react';

interface PdfExportButtonProps {
  onExport: () => Promise<void>;
  label?: string;
  theme?: 'dark' | 'light';
  disabled?: boolean;
  className?: string;
}

export function PdfExportButton({
  onExport,
  label = 'Descargar PDF',
  theme = 'dark',
  disabled = false,
  className = '',
}: PdfExportButtonProps) {
  const [generating, setGenerating] = useState(false);

  async function handleClick() {
    if (generating || disabled) return;
    setGenerating(true);
    try {
      await onExport();
    } catch (err) {
      console.error('Error generating PDF report:', err);
    } finally {
      setGenerating(false);
    }
  }

  const baseStyle =
    theme === 'dark'
      ? 'bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700'
      : 'bg-slate-900 hover:bg-slate-800 text-white border border-slate-900';

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled || generating}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${baseStyle} ${className}`}
    >
      {generating ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      ) : (
        <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      <span>{generating ? 'Generando PDF...' : label}</span>
    </button>
  );
}
