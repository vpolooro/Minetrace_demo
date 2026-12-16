import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'MINETRACE · Gestión Integral de Canteras',
  description:
    'Sistema ERP integral para canteras con control de inventario y acopios, gestión de maquinaria y costes de producción, y control unificado de flota, mantenimiento, ITV y consumos.',
  icons: {
    icon: '/assets/aistudio/Logo_trace_mine_7c0bd84c.png',
    apple: '/assets/aistudio/Logo_trace_mine_7c0bd84c.png',
  },
  openGraph: {
    title: 'MINETRACE · Gestión Integral de Canteras',
    description:
      'ERP industrial para explotación de canteras, control de acopios, costes de trituración y gestión integral de flotas.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'MINETRACE · Gestión Integral de Canteras',
    description:
      'ERP industrial para explotación de canteras, control de acopios, costes de trituración y gestión integral de flotas.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body
        suppressHydrationWarning
        className="bg-slate-50 text-slate-900 font-sans antialiased selection:bg-amber-100 selection:text-slate-900"
      >
        {children}
      </body>
    </html>
  );
}
