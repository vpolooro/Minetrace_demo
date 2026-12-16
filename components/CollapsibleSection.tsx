'use client';

import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

export interface CollapsibleSectionProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  badge?: ReactNode;
  headerActions?: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  borderAccentClass?: string;
  cardBorderClass?: string;
  className?: string;
  contentClassName?: string;
  children: ReactNode;
}

export function CollapsibleSection({
  title,
  subtitle,
  icon,
  badge,
  headerActions,
  defaultOpen = false,
  open,
  onOpenChange,
  borderAccentClass = 'border-amber-500',
  cardBorderClass = 'border-slate-200',
  className = '',
  contentClassName = '',
  children,
}: CollapsibleSectionProps) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isControlled = open !== undefined;
  const isOpen = isControlled ? open : internalOpen;

  const toggle = () => {
    const next = !isOpen;
    if (!isControlled) {
      setInternalOpen(next);
    }
    onOpenChange?.(next);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggle();
    }
  };

  return (
    <section
      className={`bg-white border ${cardBorderClass} rounded-lg shadow-xs ${className}`}
    >
      <div
        role="button"
        tabIndex={0}
        aria-expanded={isOpen}
        onClick={toggle}
        onKeyDown={handleKeyDown}
        className={`bg-slate-900 hover:bg-slate-800/95 border-l-4 ${borderAccentClass} ${
          isOpen ? 'border-b border-slate-800 rounded-t-lg' : 'rounded-lg'
        } px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-white cursor-pointer select-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-400`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            {icon && <span className="shrink-0 flex items-center">{icon}</span>}
            <h2 className="text-base font-bold text-white truncate">{title}</h2>
          </div>
          {subtitle && (
            <p className="text-xs text-slate-300 mt-0.5 line-clamp-2">{subtitle}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto shrink-0">
          {badge && (
            <div className="text-xs font-mono text-slate-300 whitespace-nowrap">
              {badge}
            </div>
          )}

          {headerActions && (
            <div
              className="flex flex-wrap items-center gap-2"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
            >
              {headerActions}
            </div>
          )}

          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-300 pl-2 border-l border-slate-700 whitespace-nowrap">
            <span className="hidden md:inline">
              {isOpen ? 'Minimizar' : 'Desplegar'}
            </span>
            {isOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
          </span>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            key="section-body"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="rounded-b-lg"
          >
            <div className={contentClassName}>{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
