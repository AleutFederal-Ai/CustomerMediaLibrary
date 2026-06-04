import { headers } from "next/headers";
import { switchActiveTenant } from "@/lib/auth/session";
import { canAccessAdmin } from "@/lib/auth/admin";
import { getTenantById } from "@/lib/auth/tenant";
import { writeAuditLog } from "@/lib/audit/logger";
import { AuditAction } from "@/types";
import { logWarn, logError } from "@/lib/logging/structured";

/**
 * Ensure the current session's active tenant matches `targetTenantId`,
 * performing the switch in-place (server-side) when it doesn't.
 *
 * Why not just redirect to /api/sessions/current?
 *   A Server Component `redirect()` into a Route Handler breaks Next.js
 *   App Router *soft* navigations: the router issues an RSC fetch, follows
 *   the redirect into the API route, receives a non-RSC response, and can't
 *   render it — leaving the layout with empty children. That is exactly the
 *   "blank admin page on first login, fine after a refresh" symptom, because
 *   a hard refresh follows the redirect as a normal document request.
 *
 *   The session cookie only ever carries the session id — never the active
 *   tenant — so switching tenants is purely a Cosmos record update. We can do
 *   it here and keep rendering with the target tenant, no redirect required.
 *
 * Returns true when the session is (now) scoped to the target tenant.
 */
export async function ensureActiveTenantForPage(
  targetTenantId: string
): Promise<boolean> {
  const headerStore = await headers();
  const sessionId = headerStore.get("x-session-id") ?? "";
  const email = headerStore.get("x-session-email") ?? "";
  const activeTenantId = headerStore.get("x-active-tenant-id") ?? "";
  const tenantIds = (headerStore.get("x-tenant-ids") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  if (!sessionId || !targetTenantId) return false;

  // Already scoped to the right tenant — nothing to do.
  if (activeTenantId === targetTenantId) return true;

  // Resolve the set of tenants this session is allowed to operate in.
  let allowedTenantIds = tenantIds;
  if (!tenantIds.includes(targetTenantId)) {
    // Platform admins may scope into any tenant; everyone else is limited to
    // their existing memberships.
    const isPlatformAdmin = await canAccessAdmin(email);
    if (!isPlatformAdmin) {
      logWarn("page.tenant_switch.forbidden", {
        email,
        targetTenantId,
        reason: "not a member and not a platform admin",
      });
      return false;
    }
    const targetTenant = await getTenantById(targetTenantId);
    if (!targetTenant) {
      logWarn("page.tenant_switch.tenant_not_found", { email, targetTenantId });
      return false;
    }
    allowedTenantIds = [...new Set([...tenantIds, targetTenantId])];
  }

  const switched = await switchActiveTenant(
    sessionId,
    targetTenantId,
    allowedTenantIds
  );

  if (!switched) {
    logError("page.tenant_switch.failed", { email, targetTenantId });
    return false;
  }

  await writeAuditLog({
    userEmail: email,
    ipAddress: headerStore.get("x-client-ip") ?? "unknown",
    tenantId: targetTenantId,
    action: AuditAction.TENANT_SWITCHED,
    detail: { tenantId: targetTenantId, via: "page" },
  });

  return true;
}
