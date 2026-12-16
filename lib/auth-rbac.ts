import type { NextRequest } from 'next/server';
import { getErpUserFromRequest } from './auth';
import { getErpSettings } from './db';
import { hasModulePermission } from './permissions';
import type {
  AppModuleId,
  AuthUserSession,
  ModulePermissionAction,
} from './types';

/**
 * Verifies the ERP user session token AND enforces the live per-role, per-module
 * permission matrix (read / create / modify) stored in ErpSettings.
 */
export async function authorizeErpModule(
  req: NextRequest,
  moduleId: AppModuleId,
  action: ModulePermissionAction,
): Promise<AuthUserSession | null> {
  const session = getErpUserFromRequest(req);
  if (!session) return null;

  const settings = await getErpSettings();
  const allowed = hasModulePermission(
    session.role,
    moduleId,
    action,
    settings.role_permissions,
    settings.user_permissions,
    session.userId,
  );
  return allowed ? session : null;
}

/**
 * Checks whether the session has permission on at least one of the requested module/action pairs.
 */
export async function authorizeAnyErpModule(
  req: NextRequest,
  checks: Array<{ moduleId: AppModuleId; action: ModulePermissionAction }>,
): Promise<AuthUserSession | null> {
  const session = getErpUserFromRequest(req);
  if (!session) return null;

  const settings = await getErpSettings();
  for (const check of checks) {
    if (
      hasModulePermission(
        session.role,
        check.moduleId,
        check.action,
        settings.role_permissions,
        settings.user_permissions,
        session.userId,
      )
    ) {
      return session;
    }
  }
  return null;
}
