'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  ClipboardClock,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type { AuthUserSession, ErpSnapshot } from '@/lib/types';
import { erpFetch, setErpBearerToken } from '@/lib/client-auth';
import { ErpWorkspace } from './ErpWorkspace';

interface BootstrapInfo {
  storageEngine: 'mariadb' | 'local-preview';
  hasAdminConfigured: boolean;
  envPasscodeActive: boolean;
  companyName: string;
  appName: string;
  appLogoUrl: string;
}

export function ErpAuthGate({
  initialBootstrap,
}: {
  initialBootstrap: BootstrapInfo;
}) {
  const [bootstrap, setBootstrap] = useState<BootstrapInfo>(initialBootstrap);
  const [session, setSession] = useState<AuthUserSession | null>(null);
  const [snapshot, setSnapshot] = useState<ErpSnapshot | null>(null);

  // Initial admin setup state
  const [setupForm, setSetupForm] = useState({
    username: 'admin',
    full_name: 'Administrador Principal',
    email: '',
    password: '',
    confirmPassword: '',
  });

  // Login form state
  const [loginForm, setLoginForm] = useState({
    username: '',
    password: '',
  });

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  async function loadSnapshotAfterAuth() {
    const res = await erpFetch('/api/erp/snapshot', { cache: 'no-store' });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'No se pudo cargar el ERP.');
    setSnapshot(json as ErpSnapshot);
  }

  async function handleSetupAdmin(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    if (setupForm.password !== setupForm.confirmPassword) {
      setErrorMsg('Las contraseñas no coinciden.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: setupForm.username,
          full_name: setupForm.full_name,
          email: setupForm.email,
          password: setupForm.password,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error en configuración inicial.');
      setErpBearerToken(json.token);
      setSession(json.session as AuthUserSession);
      setBootstrap((prev) => ({ ...prev, hasAdminConfigured: true }));
      await loadSnapshotAfterAuth();
    } catch (err) {
      setErpBearerToken(null);
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loginForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Credenciales incorrectas.');
      setErpBearerToken(json.token);
      setSession(json.session as AuthUserSession);
      await loadSnapshotAfterAuth();
    } catch (err) {
      setErpBearerToken(null);
      setErrorMsg(err instanceof Error ? err.message : 'Error al iniciar sesión');
    } finally {
      setSubmitting(false);
    }
  }

  function handleLogout() {
    setErpBearerToken(null);
    setSession(null);
    setSnapshot(null);
    setLoginForm({ username: '', password: '' });
    setErrorMsg('');
  }

  if (session && snapshot) {
    return (
      <ErpWorkspace
        initialSnapshot={snapshot}
        currentUser={session}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-900 flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-2">
          {bootstrap.appLogoUrl ? (
            <div className="flex justify-center">
              <img
                src={bootstrap.appLogoUrl}
                alt={bootstrap.companyName}
                referrerPolicy="no-referrer"
                className="max-h-14 max-w-[220px] object-contain"
              />
            </div>
          ) : (
            <div className="inline-flex items-center gap-2 text-amber-400 text-xs font-semibold uppercase tracking-wider">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Control de Acceso Corporativo</span>
            </div>
          )}
          <h1 className="font-display text-2xl font-bold text-white tracking-tight">
            {bootstrap.companyName}
          </h1>
          <p className="text-xs text-slate-400">
            {bootstrap.appName || 'CanteraGestión'} ERP
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-6 shadow-xl space-y-4">
          {!bootstrap.hasAdminConfigured ? (
            <>
              <div className="border-b border-slate-100 pb-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Configuración Inicial de Administrador
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Defina la cuenta principal de administrador para habilitar el acceso al ERP, parámetros y gestión de usuarios.
                </p>
              </div>

              {errorMsg && (
                <div className="p-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded">
                  {errorMsg}
                </div>
              )}

              <form onSubmit={handleSetupAdmin} className="space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Usuario Admin
                    </label>
                    <input
                      required
                      value={setupForm.username}
                      onChange={(e) =>
                        setSetupForm({ ...setupForm, username: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Nombre Completo
                    </label>
                    <input
                      required
                      value={setupForm.full_name}
                      onChange={(e) =>
                        setSetupForm({ ...setupForm, full_name: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Email (opcional)
                  </label>
                  <input
                    type="email"
                    value={setupForm.email}
                    onChange={(e) =>
                      setSetupForm({ ...setupForm, email: e.target.value })
                    }
                    placeholder="direccion@cantera.es"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Contraseña (mín. 6)
                    </label>
                    <input
                      required
                      type="password"
                      minLength={6}
                      value={setupForm.password}
                      onChange={(e) =>
                        setSetupForm({ ...setupForm, password: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Repetir Contraseña
                    </label>
                    <input
                      required
                      type="password"
                      minLength={6}
                      value={setupForm.confirmPassword}
                      onChange={(e) =>
                        setSetupForm({ ...setupForm, confirmPassword: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 transition-colors disabled:opacity-60"
                >
                  <UserCheck className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {submitting
                      ? 'Configurando...'
                      : 'Crear Administrador y Entrar al ERP'}
                  </span>
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="border-b border-slate-100 pb-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Iniciar Sesión en el ERP
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Acceso para Administradores, Encargados y Usuarios de Consulta
                </p>
              </div>

              {errorMsg && (
                <div className="p-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded">
                  {errorMsg}
                </div>
              )}

              <form onSubmit={handleLogin} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Usuario
                  </label>
                  <input
                    required
                    autoComplete="username"
                    value={loginForm.username}
                    onChange={(e) =>
                      setLoginForm({ ...loginForm, username: e.target.value })
                    }
                    placeholder="admin"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Contraseña
                  </label>
                  <input
                    required
                    type="password"
                    autoComplete="current-password"
                    value={loginForm.password}
                    onChange={(e) =>
                      setLoginForm({ ...loginForm, password: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors disabled:opacity-60"
                >
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  <span>{submitting ? 'Verificando...' : 'Acceder al ERP'}</span>
                </button>
              </form>
            </>
          )}
        </div>

        {/* Link to Separate Worker Unique Access Portal */}
        <div className="bg-slate-800/80 border border-slate-700 rounded-lg p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-white">
              ¿Eres trabajador de cantera?
            </div>
            <div className="text-[11px] text-slate-400">
              Acceso único personal para fichar jornadas, zonas y equipos
            </div>
          </div>
          <Link
            href="/fichaje"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-500 transition-colors whitespace-nowrap shrink-0"
          >
            <ClipboardClock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Acceso Trabajadores</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
