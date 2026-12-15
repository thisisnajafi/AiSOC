/**
 * Console permission helpers.
 *
 * The stored session user carries a role name, not the full RBAC catalog.
 * Platform ``admin`` is granted ``settings:write`` (including AI Estate),
 * which matches how Sidebar and other admin-only surfaces gate themselves.
 */

import { authApi } from '@/lib/api';

/** True when the signed-in user can edit AI Estate / settings. */
export function canWriteSettings(): boolean {
  const role = authApi.currentUser()?.role;
  return role === 'admin';
}
