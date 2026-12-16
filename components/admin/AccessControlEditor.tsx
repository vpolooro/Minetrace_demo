'use client';

import { useState } from 'react';
import {
  CheckSquare,
  Eye,
  EyeOff,
  LayoutGrid,
  Lock,
  RefreshCw,
  Save,
  Shield,
  Sliders,
  Table2,
  UserCog,
  Users,
} from 'lucide-react';
import type {
  AppModuleId,
  AppUser,
  AppUserRole,
  ModulePermissionAction,
  ModulePermissionsMap,
  RolePermissionsMap,
  UserPermissionsOverridesMap,
} from '@/lib/types';
import {
  APP_MODULES,
  APP_USER_ROLES,
  buildDefaultSections,
  DEFAULT_ROLE_PERMISSIONS,
  getAppUserRoleMeta,
  sanitizeModulePermissionsMap,
  sanitizeRolePermissions,
  sanitizeUserPermissions,
} from '@/lib/permissions';
import { CollapsibleSection } from '@/components/CollapsibleSection';

interface AccessControlEditorProps {
  appUsers: AppUser[];
  rolePermissions?: RolePermissionsMap;
  userPermissions?: UserPermissionsOverridesMap;
  focusUserId: number | null;
  onClearFocusUser: () => void;
  onChange: (
    nextRolePermissions: RolePermissionsMap,
    nextUserPermissions: UserPermissionsOverridesMap,
  ) => void;
  onSave: (e: React.FormEvent) => void;
  saving: boolean;
}

function countVisibleModulesAndSections(map: ModulePermissionsMap) {
  let visibleModules = 0;
  let visibleSections = 0;
  let totalSections = 0;
  for (const mod of APP_MODULES) {
    const cell = map[mod.id];
    totalSections += mod.sections.length;
    if (cell?.read) {
      visibleModules++;
      for (const sec of mod.sections) {
        if (cell.sections?.[sec.id] !== false) visibleSections++;
      }
    }
  }
  return { visibleModules, totalModules: APP_MODULES.length, visibleSections, totalSections };
}

export function AccessControlEditor({
  appUsers,
  rolePermissions,
  userPermissions,
  focusUserId,
  onClearFocusUser,
  onChange,
  onSave,
  saving,
}: AccessControlEditorProps) {
  const [scope, setScope] = useState<'role' | 'user'>('role');
  const [roleViewMode, setRoleViewMode] = useState<'sections' | 'matrix'>('sections');
  const [selectedRole, setSelectedRole] = useState<AppUserRole>('encargado');
  const [selectedUserIdState, setSelectedUserIdState] = useState<number | null>(
    appUsers[0]?.id ?? null,
  );
  const [manualOpen, setManualOpen] = useState(false);
  const isSectionOpen = focusUserId !== null ? true : manualOpen;

  // If the admin clicked "Permisos" on a specific user row above, switch immediately to user scope
  const effectiveScope: 'role' | 'user' = focusUserId !== null ? 'user' : scope;
  const effectiveUserId: number | null =
    focusUserId !== null
      ? focusUserId
      : selectedUserIdState !== null && appUsers.some((u) => u.id === selectedUserIdState)
        ? selectedUserIdState
        : appUsers[0]?.id ?? null;

  const cleanRoleMatrix = sanitizeRolePermissions(rolePermissions);
  const cleanUserOverrides = sanitizeUserPermissions(userPermissions, cleanRoleMatrix);

  const selectedUser = appUsers.find((u) => u.id === effectiveUserId) ?? null;
  const selectedUserKey = selectedUser ? String(selectedUser.id) : '';
  const hasUserOverride = Boolean(selectedUserKey && cleanUserOverrides[selectedUserKey]);

  const customUsersCount = Object.keys(cleanUserOverrides).filter((k) =>
    appUsers.some((u) => String(u.id) === k),
  ).length;

  // The active ModulePermissionsMap currently being viewed/edited
  const activeRoleCode: AppUserRole =
    effectiveScope === 'user' && selectedUser ? selectedUser.role : selectedRole;

  const activePermissionsMap: ModulePermissionsMap =
    effectiveScope === 'user' && selectedUser
      ? hasUserOverride
        ? sanitizeModulePermissionsMap(
            cleanUserOverrides[selectedUserKey],
            cleanRoleMatrix[selectedUser.role],
          )
        : cleanRoleMatrix[selectedUser.role]
      : cleanRoleMatrix[selectedRole];

  const isTargetAdmin =
    effectiveScope === 'role'
      ? selectedRole === 'administrador'
      : selectedUser?.role === 'administrador';

  const isUserEditingLockedToRole =
    effectiveScope === 'user' && selectedUser !== null && !hasUserOverride;

  function applyNextMap(nextMap: ModulePermissionsMap) {
    if (effectiveScope === 'role') {
      const nextRoles = sanitizeRolePermissions({
        ...cleanRoleMatrix,
        [selectedRole]: nextMap,
      });
      onChange(nextRoles, cleanUserOverrides);
    } else if (selectedUser) {
      const key = String(selectedUser.id);
      const nextOverrides = sanitizeUserPermissions(
        {
          ...cleanUserOverrides,
          [key]: nextMap,
        },
        cleanRoleMatrix,
      );
      onChange(cleanRoleMatrix, nextOverrides);
    }
  }

  function enableUserCustomOverride(user: AppUser) {
    const key = String(user.id);
    const clonedFromRole = sanitizeModulePermissionsMap(
      cleanRoleMatrix[user.role],
      cleanRoleMatrix[user.role],
    );
    const nextOverrides = sanitizeUserPermissions(
      {
        ...cleanUserOverrides,
        [key]: clonedFromRole,
      },
      cleanRoleMatrix,
    );
    onChange(cleanRoleMatrix, nextOverrides);
  }

  function disableUserCustomOverride(user: AppUser) {
    const key = String(user.id);
    const nextOverrides = { ...cleanUserOverrides };
    delete nextOverrides[key];
    onChange(cleanRoleMatrix, sanitizeUserPermissions(nextOverrides, cleanRoleMatrix));
  }

  function handleToggleAction(
    targetRole: AppUserRole,
    moduleId: AppModuleId,
    action: ModulePermissionAction,
    isUserMode: boolean,
  ) {
    if (targetRole === 'administrador' && moduleId === 'administracion') return;

    const baseMap = isUserMode ? activePermissionsMap : cleanRoleMatrix[targetRole];
    const currentCell = baseMap[moduleId];
    const nextVal = !currentCell[action];
    let nextCell = {
      ...currentCell,
      [action]: nextVal,
      sections: { ...(currentCell.sections ?? buildDefaultSections(moduleId, currentCell.read)) },
    };

    if (action === 'read' && !nextVal) {
      nextCell = {
        read: false,
        create: false,
        modify: false,
        sections: buildDefaultSections(moduleId, false),
      };
    } else if (action === 'read' && nextVal) {
      // When turning module read back ON, turn all sections ON if none were active
      const anySectionOn = Object.values(nextCell.sections).some(Boolean);
      if (!anySectionOn) {
        nextCell.sections = buildDefaultSections(moduleId, true);
      }
    } else if ((action === 'create' || action === 'modify') && nextVal) {
      nextCell.read = true;
      const anySectionOn = Object.values(nextCell.sections).some(Boolean);
      if (!anySectionOn) {
        nextCell.sections = buildDefaultSections(moduleId, true);
      }
    }

    const updatedMap: ModulePermissionsMap = {
      ...baseMap,
      [moduleId]: nextCell,
    };

    if (isUserMode) {
      applyNextMap(updatedMap);
    } else {
      const nextRoles = sanitizeRolePermissions({
        ...cleanRoleMatrix,
        [targetRole]: updatedMap,
      });
      onChange(nextRoles, cleanUserOverrides);
    }
  }

  function handleToggleSection(moduleId: AppModuleId, sectionId: string) {
    if (isUserEditingLockedToRole) return;
    if (isTargetAdmin && moduleId === 'administracion' && sectionId === 'usuarios') return;

    const currentCell = activePermissionsMap[moduleId];
    const currentSections = {
      ...buildDefaultSections(moduleId, currentCell.read),
      ...(currentCell.sections ?? {}),
    };
    const nextVal = !currentSections[sectionId];
    currentSections[sectionId] = nextVal;

    const nextCell = {
      ...currentCell,
      read: nextVal ? true : currentCell.read,
      sections: currentSections,
    };

    applyNextMap({
      ...activePermissionsMap,
      [moduleId]: nextCell,
    });
  }

  function handleSetAllSectionsInModule(moduleId: AppModuleId, value: boolean) {
    if (isUserEditingLockedToRole) return;
    const currentCell = activePermissionsMap[moduleId];
    const nextSections = buildDefaultSections(moduleId, value);
    if (isTargetAdmin && moduleId === 'administracion') {
      nextSections.usuarios = true;
    }

    const nextCell = {
      ...currentCell,
      read: value ? true : currentCell.read,
      sections: nextSections,
    };

    applyNextMap({
      ...activePermissionsMap,
      [moduleId]: nextCell,
    });
  }

  const activeStats = countVisibleModulesAndSections(activePermissionsMap);

  return (
    <form id="admin-access-control-editor" onSubmit={onSave}>
      <CollapsibleSection
        title="Control de Apartados y Secciones Visibles (Por Rol y Por Usuario)"
        subtitle="Active o desactive cada apartado del menú lateral y cada sección interna que los usuarios pueden ver, además de sus permisos de creación y edición"
        icon={<Shield className="h-5 w-5 text-amber-400" aria-hidden="true" />}
        open={isSectionOpen}
        onOpenChange={(next) => {
          if (!next && focusUserId !== null) {
            onClearFocusUser();
          }
          setManualOpen(next);
        }}
        headerActions={
          <>
            <button
              type="button"
              onClick={() =>
                onChange(sanitizeRolePermissions(DEFAULT_ROLE_PERMISSIONS), {})
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-md transition-colors whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Restaurar Defecto</span>
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-md transition-colors whitespace-nowrap disabled:opacity-60 shadow-xs"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{saving ? 'Guardando...' : 'Guardar Visibilidad y Permisos'}</span>
            </button>
          </>
        }
      >

      {/* Scope Bar: By Role vs By Specific User */}
      <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-md self-start">
          <button
            type="button"
            onClick={() => {
              onClearFocusUser();
              setScope('role');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors ${
              effectiveScope === 'role'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Configurar por Rol ({APP_USER_ROLES.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setScope('user')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors ${
              effectiveScope === 'user'
                ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <UserCog className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Personalizar por Usuario</span>
            {customUsersCount > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded font-mono text-[10px] ${
                  effectiveScope === 'user'
                    ? 'bg-slate-950/15 text-slate-950'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {customUsersCount}
              </span>
            )}
          </button>
        </div>

        {effectiveScope === 'role' && (
          <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-md self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setRoleViewMode('sections')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors ${
                roleViewMode === 'sections'
                  ? 'bg-amber-400 text-slate-950 font-bold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Apartados y Secciones</span>
            </button>
            <button
              type="button"
              onClick={() => setRoleViewMode('matrix')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors ${
                roleViewMode === 'matrix'
                  ? 'bg-amber-400 text-slate-950 font-bold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Matriz Global de Roles</span>
            </button>
          </div>
        )}
      </div>

      {/* VIEW A: Global Role Matrix (Quick Overview Table) */}
      {effectiveScope === 'role' && roleViewMode === 'matrix' ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-3 px-4 min-w-[210px]">Rol de Usuario</th>
                {APP_MODULES.map((mod) => (
                  <th key={mod.id} className="py-3 px-3 text-center min-w-[146px]">
                    <div className="text-slate-900 font-semibold">{mod.shortLabel}</div>
                    <div className="text-[10px] font-normal text-slate-500 mt-0.5">
                      Ver · Crear · Modif.
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {APP_USER_ROLES.map((roleMeta) => {
                const roleMatrix = cleanRoleMatrix[roleMeta.code];
                return (
                  <tr
                    key={roleMeta.code}
                    className="odd:bg-white even:bg-slate-50/70 hover:bg-amber-50/30 transition-colors"
                  >
                    <td className="py-3 px-4 align-top">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${roleMeta.badgeClass}`}
                        >
                          {roleMeta.label}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                        {roleMeta.description}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRole(roleMeta.code);
                          setRoleViewMode('sections');
                        }}
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 hover:text-amber-900"
                      >
                        <Sliders className="h-3 w-3" aria-hidden="true" />
                        <span>Editar secciones internas</span>
                      </button>
                    </td>
                    {APP_MODULES.map((mod) => {
                      const cell = roleMatrix[mod.id];
                      const locked =
                        roleMeta.code === 'administrador' && mod.id === 'administracion';
                      const visibleSecCount = cell.read
                        ? mod.sections.filter((s) => cell.sections?.[s.id] !== false).length
                        : 0;
                      return (
                        <td
                          key={mod.id}
                          className="py-2.5 px-2.5 text-center align-middle border-l border-slate-100"
                        >
                          <div className="flex flex-col items-start gap-1.5 w-fit mx-auto">
                            <label
                              className={`inline-flex items-center gap-1.5 text-[11px] ${
                                locked
                                  ? 'opacity-65 cursor-not-allowed'
                                  : 'cursor-pointer text-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={cell.read}
                                disabled={locked}
                                onChange={() =>
                                  handleToggleAction(roleMeta.code, mod.id, 'read', false)
                                }
                                className="h-3.5 w-3.5 accent-sky-600 rounded"
                              />
                              <span>Leer</span>
                            </label>
                            <label
                              className={`inline-flex items-center gap-1.5 text-[11px] ${
                                locked
                                  ? 'opacity-65 cursor-not-allowed'
                                  : 'cursor-pointer text-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={cell.create}
                                disabled={locked}
                                onChange={() =>
                                  handleToggleAction(roleMeta.code, mod.id, 'create', false)
                                }
                                className="h-3.5 w-3.5 accent-emerald-600 rounded"
                              />
                              <span>Crear</span>
                            </label>
                            <label
                              className={`inline-flex items-center gap-1.5 text-[11px] ${
                                locked
                                  ? 'opacity-65 cursor-not-allowed'
                                  : 'cursor-pointer text-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={cell.modify}
                                disabled={locked}
                                onChange={() =>
                                  handleToggleAction(roleMeta.code, mod.id, 'modify', false)
                                }
                                className="h-3.5 w-3.5 accent-amber-600 rounded"
                              />
                              <span>Modificar</span>
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedRole(roleMeta.code);
                                setRoleViewMode('sections');
                              }}
                              className="mt-0.5 text-[10px] font-mono text-slate-500 hover:text-amber-700 underline decoration-dotted"
                            >
                              {visibleSecCount}/{mod.sections.length} secciones
                            </button>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        /* VIEW B: Detailed Apartados + Sections Editor (for selected Role OR selected User) */
        <div className="p-5 space-y-5">
          {/* Selector Strip */}
          {effectiveScope === 'role' ? (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">
                Seleccione el rol a configurar:
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2">
                {APP_USER_ROLES.map((roleMeta) => {
                  const stats = countVisibleModulesAndSections(cleanRoleMatrix[roleMeta.code]);
                  const isActive = selectedRole === roleMeta.code;
                  return (
                    <button
                      key={roleMeta.code}
                      type="button"
                      onClick={() => setSelectedRole(roleMeta.code)}
                      className={`text-left p-2.5 rounded-md border transition-all ${
                        isActive
                          ? 'bg-slate-900 border-slate-900 text-white shadow-sm ring-2 ring-amber-400/70'
                          : 'bg-white border-slate-200 text-slate-800 hover:border-amber-400 hover:bg-amber-50/30'
                      }`}
                    >
                      <div className="text-xs font-bold truncate">{roleMeta.shortLabel}</div>
                      <div
                        className={`text-[10px] font-mono mt-1 ${
                          isActive ? 'text-amber-300' : 'text-slate-500'
                        }`}
                      >
                        {stats.visibleModules}/{stats.totalModules} apart. · {stats.visibleSections}/{stats.totalSections} sec.
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {appUsers.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-md">
                  No hay usuarios ERP registrados todavía. Cree un usuario arriba para personalizar su visibilidad.
                </div>
              ) : (
                <>
                  <div className="text-xs font-semibold text-slate-700">
                    Seleccione un usuario concreto para revisar o personalizar sus apartados y secciones:
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                    {appUsers.map((u) => {
                      const uKey = String(u.id);
                      const isCustom = Boolean(cleanUserOverrides[uKey]);
                      const isActive = selectedUser?.id === u.id;
                      const roleMeta = getAppUserRoleMeta(u.role);
                      const effMap = isCustom
                        ? sanitizeModulePermissionsMap(
                            cleanUserOverrides[uKey],
                            cleanRoleMatrix[u.role],
                          )
                        : cleanRoleMatrix[u.role];
                      const stats = countVisibleModulesAndSections(effMap);
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            onClearFocusUser();
                            setSelectedUserIdState(u.id);
                          }}
                          className={`text-left p-3 rounded-md border transition-all ${
                            isActive
                              ? 'bg-slate-900 border-slate-900 text-white shadow-sm ring-2 ring-amber-400/70'
                              : 'bg-white border-slate-200 text-slate-800 hover:border-amber-400 hover:bg-amber-50/30'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold truncate">{u.full_name}</span>
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                                isCustom
                                  ? 'bg-amber-400 text-slate-950'
                                  : isActive
                                    ? 'bg-slate-700 text-slate-200'
                                    : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {isCustom ? 'Personalizado' : 'Según rol'}
                            </span>
                          </div>
                          <div
                            className={`text-[11px] font-mono mt-0.5 truncate ${
                              isActive ? 'text-slate-300' : 'text-slate-500'
                            }`}
                          >
                            @{u.username} · {roleMeta.shortLabel}
                          </div>
                          <div
                            className={`text-[10px] font-mono mt-1 ${
                              isActive ? 'text-amber-300' : 'text-slate-500'
                            }`}
                          >
                            {stats.visibleModules}/{stats.totalModules} apartados ·{' '}
                            {stats.visibleSections}/{stats.totalSections} secciones
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Active Target Summary + Override Toggle (when in User Mode) */}
          {effectiveScope === 'role' ? (
            <div className="px-4 py-3 bg-slate-50 border border-slate-200 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded border text-xs font-semibold ${
                      getAppUserRoleMeta(selectedRole).badgeClass
                    }`}
                  >
                    {getAppUserRoleMeta(selectedRole).label}
                  </span>
                  <span className="text-xs font-mono text-slate-600">
                    {activeStats.visibleModules}/{activeStats.totalModules} apartados ·{' '}
                    {activeStats.visibleSections}/{activeStats.totalSections} secciones visibles
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  {getAppUserRoleMeta(selectedRole).description}
                </p>
              </div>
            </div>
          ) : selectedUser ? (
            <div
              className={`px-4 py-3 rounded-md border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                hasUserOverride
                  ? 'bg-amber-50 border-amber-300'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">
                    {selectedUser.full_name}
                  </span>
                  <span className="font-mono text-xs text-slate-600">
                    @{selectedUser.username}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                      getAppUserRoleMeta(selectedUser.role).badgeClass
                    }`}
                  >
                    Rol: {getAppUserRoleMeta(selectedUser.role).label}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  {hasUserOverride
                    ? 'Este usuario tiene reglas propias de apartados y secciones (independientes de su rol). Recuerde pulsar «Guardar Visibilidad y Permisos» al terminar.'
                    : `Actualmente hereda la configuración del rol ${getAppUserRoleMeta(selectedUser.role).label}. Active la personalización para elegir exactamente qué apartados y secciones puede ver este usuario.`}
                </p>
              </div>
              <div className="shrink-0">
                {hasUserOverride ? (
                  <button
                    type="button"
                    onClick={() => disableUserCustomOverride(selectedUser)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-md whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Volver a heredar del rol</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => enableUserCustomOverride(selectedUser)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-md shadow-xs whitespace-nowrap"
                  >
                    <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Personalizar este usuario</span>
                  </button>
                )}
              </div>
            </div>
          ) : null}

          {/* 6 Apartados Grid with Nested Sections Checklists */}
          {(effectiveScope === 'role' || selectedUser) && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {APP_MODULES.map((mod) => {
                const cell = activePermissionsMap[mod.id];
                const moduleLocked = isTargetAdmin && mod.id === 'administracion';
                const disabledAll = isUserEditingLockedToRole;
                const visibleSecCount = cell.read
                  ? mod.sections.filter((s) => cell.sections?.[s.id] !== false).length
                  : 0;

                return (
                  <div
                    key={mod.id}
                    className={`rounded-lg border overflow-hidden flex flex-col transition-colors ${
                      cell.read
                        ? 'bg-white border-slate-200'
                        : 'bg-slate-50/80 border-slate-200/80'
                    }`}
                  >
                    {/* Module Header */}
                    <div
                      className={`px-4 py-3 border-b space-y-2.5 ${
                        cell.read
                          ? 'bg-slate-900 text-white border-slate-800'
                          : 'bg-slate-200/70 text-slate-700 border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <label
                          className={`flex items-start gap-2.5 min-w-0 ${
                            moduleLocked || disabledAll
                              ? 'cursor-not-allowed'
                              : 'cursor-pointer'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={cell.read}
                            disabled={moduleLocked || disabledAll}
                            onChange={() =>
                              handleToggleAction(
                                activeRoleCode,
                                mod.id,
                                'read',
                                effectiveScope === 'user',
                              )
                            }
                            className="mt-0.5 h-4 w-4 accent-amber-400 rounded shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-bold flex items-center gap-1.5">
                              <span className="truncate">{mod.label}</span>
                              {moduleLocked && (
                                <Lock
                                  className="h-3 w-3 text-amber-400 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                            </div>
                            <div
                              className={`text-[11px] font-mono mt-0.5 ${
                                cell.read ? 'text-amber-300' : 'text-slate-500'
                              }`}
                            >
                              {cell.read
                                ? `${visibleSecCount} de ${mod.sections.length} secciones visibles`
                                : 'Apartado oculto en menú'}
                            </div>
                          </div>
                        </label>
                        <span
                          className={`shrink-0 p-1 rounded ${
                            cell.read ? 'text-emerald-400' : 'text-slate-400'
                          }`}
                          title={cell.read ? 'Apartado visible' : 'Apartado oculto'}
                        >
                          {cell.read ? (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          )}
                        </span>
                      </div>

                      {/* Create / Modify + Select All Sections */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-[11px]">
                        <div className="flex items-center gap-3">
                          <label
                            className={`inline-flex items-center gap-1.5 ${
                              moduleLocked || disabledAll
                                ? 'opacity-60 cursor-not-allowed'
                                : 'cursor-pointer'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={cell.create}
                              disabled={moduleLocked || disabledAll}
                              onChange={() =>
                                handleToggleAction(
                                  activeRoleCode,
                                  mod.id,
                                  'create',
                                  effectiveScope === 'user',
                                )
                              }
                              className="h-3.5 w-3.5 accent-emerald-500 rounded"
                            />
                            <span>Crear</span>
                          </label>
                          <label
                            className={`inline-flex items-center gap-1.5 ${
                              moduleLocked || disabledAll
                                ? 'opacity-60 cursor-not-allowed'
                                : 'cursor-pointer'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={cell.modify}
                              disabled={moduleLocked || disabledAll}
                              onChange={() =>
                                handleToggleAction(
                                  activeRoleCode,
                                  mod.id,
                                  'modify',
                                  effectiveScope === 'user',
                                )
                              }
                              className="h-3.5 w-3.5 accent-amber-400 rounded"
                            />
                            <span>Modificar</span>
                          </label>
                        </div>

                        {cell.read && !disabledAll && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleSetAllSectionsInModule(mod.id, true)}
                              className="text-[10px] font-semibold text-amber-300 hover:text-amber-200 underline decoration-dotted"
                            >
                              Todas
                            </button>
                            <span className="text-slate-600" aria-hidden="true">
                              ·
                            </span>
                            <button
                              type="button"
                              onClick={() => handleSetAllSectionsInModule(mod.id, false)}
                              className="text-[10px] font-semibold text-slate-300 hover:text-white underline decoration-dotted"
                            >
                              Ninguna
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Sections List inside this Apartado */}
                    <div className="p-3 space-y-1.5 flex-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1.5 pb-0.5 flex items-center gap-1">
                        <CheckSquare className="h-3 w-3" aria-hidden="true" />
                        <span>Secciones dentro de {mod.shortLabel}</span>
                      </div>
                      {mod.sections.map((sec) => {
                        const isSecVisible = cell.read && cell.sections?.[sec.id] !== false;
                        const isSecLocked =
                          isTargetAdmin &&
                          mod.id === 'administracion' &&
                          sec.id === 'usuarios';
                        const isSecDisabled = !cell.read || disabledAll || isSecLocked;

                        return (
                          <label
                            key={sec.id}
                            className={`flex items-start gap-2.5 p-2 rounded-md border transition-colors ${
                              isSecVisible
                                ? 'bg-slate-50/70 border-slate-200/90 hover:border-amber-300'
                                : 'bg-white border-slate-100 opacity-65'
                            } ${isSecDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                          >
                            <input
                              type="checkbox"
                              checked={isSecVisible}
                              disabled={isSecDisabled}
                              onChange={() => handleToggleSection(mod.id, sec.id)}
                              className="mt-0.5 h-3.5 w-3.5 accent-sky-600 rounded shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-slate-800 flex items-center justify-between gap-1.5">
                                <span className="truncate">{sec.label}</span>
                                {isSecLocked && (
                                  <span className="text-[10px] font-mono text-amber-700 shrink-0">
                                    Protegida
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
                                {sec.description}
                              </p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Footer Note */}
      <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2 rounded-b-lg">
        <span>
          Nota: Desmarcar un apartado lo oculta del menú lateral y bloquea su acceso. Desmarcar una sección la oculta dentro de ese apartado para los usuarios afectados. El perfil <strong>Administrador</strong> mantiene siempre acceso protegido a Administración y Usuarios.
        </span>
      </div>
      </CollapsibleSection>
    </form>
  );
}
