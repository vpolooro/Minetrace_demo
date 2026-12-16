'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface MultiSelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface MultiSelectFilterProps {
  options: MultiSelectOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  allLabel: string;
  ariaLabel?: string;
  theme?: 'light' | 'dark';
  align?: 'left' | 'right';
  className?: string;
}

export function MultiSelectFilter({
  options,
  selected,
  onChange,
  allLabel,
  ariaLabel,
  theme = 'light',
  align = 'left',
  className = '',
}: MultiSelectFilterProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const validSelected = useMemo(() => {
    const validSet = new Set(options.map((o) => o.value));
    return selected.filter((v) => validSet.has(v));
  }, [options, selected]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel ? o.sublabel.toLowerCase().includes(q) : false),
    );
  }, [options, query]);

  const hasSelection = validSelected.length > 0 && validSelected.length < options.length;
  const allExplicitlySelected = options.length > 0 && validSelected.length === options.length;

  const displayText = useMemo(() => {
    if (validSelected.length === 0 || allExplicitlySelected) {
      return allLabel;
    }
    if (validSelected.length === 1) {
      const found = options.find((o) => o.value === validSelected[0]);
      return found?.label ?? allLabel;
    }
    const first = options.find((o) => o.value === validSelected[0])?.label ?? '';
    const shortFirst = first.length > 16 ? `${first.slice(0, 15)}…` : first;
    return `${shortFirst} (+${validSelected.length - 1})`;
  }, [validSelected, allExplicitlySelected, allLabel, options]);

  function toggleValue(val: string) {
    if (selected.includes(val)) {
      onChange(selected.filter((x) => x !== val));
    } else {
      onChange([...selected, val]);
    }
  }

  function handleSelectAll() {
    onChange([]);
  }

  function handleClear(e: React.MouseEvent) {
    e.stopPropagation();
    onChange([]);
  }

  const isDark = theme === 'dark';

  const triggerClasses = isDark
    ? hasSelection
      ? 'bg-amber-500/15 border-amber-400/70 text-amber-200 hover:bg-amber-500/20'
      : 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700/80'
    : hasSelection
      ? 'bg-amber-50/80 border-amber-400 text-slate-900 hover:bg-amber-50'
      : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={ariaLabel || allLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={`w-full inline-flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium border rounded-md transition-colors text-left ${triggerClasses}`}
      >
        <span className="truncate flex items-center gap-1.5 min-w-0">
          {hasSelection && (
            <span
              className={`inline-flex items-center justify-center px-1.5 py-0.5 text-[10px] font-mono font-bold rounded shrink-0 ${
                isDark
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-900 text-white'
              }`}
            >
              {validSelected.length}
            </span>
          )}
          <span className="truncate">{displayText}</span>
        </span>
        <span className="inline-flex items-center gap-1 shrink-0">
          {hasSelection && (
            <span
              role="button"
              tabIndex={-1}
              onClick={handleClear}
              title="Limpiar selección"
              className={`p-0.5 rounded transition-colors ${
                isDark
                  ? 'text-amber-300 hover:bg-slate-700 hover:text-white'
                  : 'text-slate-400 hover:bg-amber-100 hover:text-slate-700'
              }`}
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </span>
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''} ${
              isDark ? 'text-slate-400' : 'text-slate-400'
            }`}
            aria-hidden="true"
          />
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          className={`absolute z-40 mt-1.5 w-64 max-w-[85vw] bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden text-slate-900 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {/* Header controls */}
          <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-600 truncate">
              {validSelected.length === 0
                ? `${allLabel} (${options.length})`
                : `${validSelected.length} de ${options.length} seleccionados`}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {validSelected.length > 0 && (
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="text-[11px] font-semibold text-amber-700 hover:text-amber-800 whitespace-nowrap"
                >
                  Mostrar todos
                </button>
              )}
            </div>
          </div>

          {/* Search box if many options */}
          {options.length > 6 && (
            <div className="p-2 border-b border-slate-100">
              <div className="relative">
                <Search
                  className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar opción..."
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500"
                />
              </div>
            </div>
          )}

          {/* Options list */}
          <div className="max-h-60 overflow-y-auto py-1">
            <button
              type="button"
              onClick={handleSelectAll}
              className={`w-full px-3 py-1.5 text-left text-xs flex items-center gap-2.5 transition-colors ${
                validSelected.length === 0
                  ? 'bg-amber-50/70 text-slate-900 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span
                className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                  validSelected.length === 0
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'border-slate-300 bg-white'
                }`}
              >
                {validSelected.length === 0 && <Check className="h-3 w-3" aria-hidden="true" />}
              </span>
              <span className="truncate">{allLabel}</span>
            </button>

            <div className="my-1 border-t border-slate-100" />

            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-400">
                Sin coincidencias
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const isChecked = validSelected.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isChecked}
                    onClick={() => toggleValue(opt.value)}
                    className={`w-full px-3 py-1.5 text-left text-xs flex items-start gap-2.5 transition-colors ${
                      isChecked
                        ? 'bg-amber-50/60 text-slate-900 font-medium'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`mt-0.5 h-4 w-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                        isChecked
                          ? 'bg-amber-600 border-amber-600 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {isChecked && <Check className="h-3 w-3" aria-hidden="true" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{opt.label}</span>
                      {opt.sublabel && (
                        <span className="block text-[10px] text-slate-400 truncate">
                          {opt.sublabel}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
