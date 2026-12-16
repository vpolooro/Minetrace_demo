'use client';

import { useState } from 'react';
import Image from 'next/image';
import {
  AlertTriangle,
  Briefcase,
  CalendarRange,
  Car,
  CheckCircle2,
  Hammer,
  Truck,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { FleetCategory, FleetStatus, MaintenanceStatus } from '@/lib/types';
import { STATUS_LABELS } from '@/lib/format';

export function FleetStatusText({ status }: { status: FleetStatus }) {
  if (status === 'operativo') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{STATUS_LABELS[status]}</span>
      </span>
    );
  }
  if (status === 'mantenimiento') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
        <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{STATUS_LABELS[status]}</span>
      </span>
    );
  }
  if (status === 'averia') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{STATUS_LABELS[status]}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
      <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{STATUS_LABELS[status]}</span>
    </span>
  );
}

export function MaintenanceStatusText({ status }: { status: MaintenanceStatus }) {
  if (status === 'completado') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Completado</span>
      </span>
    );
  }
  if (status === 'en_curso') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
        <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>En curso</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Previsto</span>
    </span>
  );
}

export function VehiclePhoto({
  src,
  alt,
  category,
  code,
  className = 'h-40 w-full',
}: {
  src: string;
  alt: string;
  category: FleetCategory;
  code: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  const Icon =
    category === 'coche'
      ? Car
      : category === 'furgoneta'
        ? Wrench
        : category === 'camion'
          ? Truck
          : category === 'alquiler'
            ? CalendarRange
            : category === 'contrata'
              ? Briefcase
              : Hammer;

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-slate-800 to-slate-900 text-slate-200 ${className}`}
      >
        <Icon className="h-8 w-8 text-amber-400 mb-1.5" aria-hidden="true" />
        <span className="font-mono text-xs tracking-wide text-slate-300">{code}</span>
      </div>
    );
  }

  if (src.startsWith('/images/')) {
    return (
      <div className={`relative overflow-hidden bg-slate-100 ${className}`}>
        <Image
          src={src}
          alt={alt}
          fill
          sizes="(max-width: 768px) 100vw, 480px"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="object-cover"
        />
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover bg-slate-100 ${className}`}
    />
  );
}
