"use client";

import { useState } from "react";
import { MembershipRecord, MemberRole, UserAdminListItem } from "@/types";
import { apiFetch } from "@/lib/api-fetch";

interface Props {
  initialMembers: MembershipRecord[];
  tenantId: string;
  tenantName?: string;
  initialUsers?: UserAdminListItem[];
  /** Lowercased emails of all platform (super) admins. */
  platformAdminEmails?: string[];
  isPlatformAdmin?: boolean;
  impersonatedBy?: string;
}

const ROLE_LABELS: Record<MemberRole, string> = {
  admin: "Tenant Admin",
  contributor: "Media Contributor",
  viewer: "Viewer",
};

const ROLE_BADGE_CLASS: Record<MemberRole, string> = {
  admin: "ops-badge ops-badge-info",
  contributor: "ops-badge ops-badge-success",
  viewer: "ops-badge",
};

const ROLE_HELP: Record<MemberRole, string> = {
  admin: "Manage this tenant: members, albums, uploads, and deletions.",
  contributor: "Upload, edit, and delete media and albums in this tenant.",
  viewer: "Browse and download media in this tenant.",
};

function RoleBadge({ role }: { role: MemberRole }) {
  return (
    <span className={ROLE_BADGE_CLASS[role]} title={ROLE_HELP[role]}>
      {ROLE_LABELS[role]}
    </span>
  );
}

export default function MemberManager({
  initialMembers,
  tenantId,
  tenantName = "this tenant",
  initialUsers = [],
  platformAdminEmails = [],
  isPlatformAdmin = false,
  impersonatedBy,
}: Props) {
  const platformAdminSet = new Set(
    platformAdminEmails.map((email) => email.toLowerCase())
  );
  const [members, setMembers] = useState(initialMembers);
  const [users, setUsers] = useState(initialUsers);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<MemberRole>("viewer");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyUserEmail, setBusyUserEmail] = useState<string | null>(null);

  // Password set/reset state
  const [passwordTarget, setPasswordTarget] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setAdding(true);
    setError(null);

    try {
      const res = await apiFetch(`/api/admin/members?tenantId=${tenantId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userEmail: email, role }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to add member.");
        return;
      }

      const record: MembershipRecord = await res.json();
      setMembers((prev) => {
        const existing = prev.findIndex((m) => m.userEmail === record.userEmail);
        if (existing >= 0) {
          const updated = [...prev];
          updated[existing] = record;
          return updated;
        }
        return [record, ...prev];
      });
      setEmail("");
    } finally {
      setAdding(false);
    }
  }

  async function handleRemove(member: MembershipRecord) {
    if (!confirm(`Remove ${member.userEmail} from this tenant?`)) return;

    const res = await apiFetch(
      `/api/admin/members?tenantId=${tenantId}&email=${encodeURIComponent(
        member.userEmail
      )}`,
      { method: "DELETE" }
    );

    if (!res.ok) {
      alert("Failed to remove member.");
      return;
    }

    setMembers((prev) =>
      prev.map((m) => (m.id === member.id ? { ...m, isActive: false } : m))
    );
  }

  async function handleRoleChange(member: MembershipRecord, newRole: MemberRole) {
    if (newRole === member.role) return;

    setMembers((prev) =>
      prev.map((m) => (m.id === member.id ? { ...m, role: newRole } : m))
    );

    try {
      const res = await apiFetch(`/api/admin/members?tenantId=${tenantId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: member.userEmail, role: newRole }),
      });

      if (!res.ok) {
        setMembers((prev) =>
          prev.map((m) => (m.id === member.id ? { ...m, role: member.role } : m))
        );
        const data = await res.json().catch(() => ({}));
        alert(data.error ?? "Failed to change role.");
      }
    } catch {
      setMembers((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, role: member.role } : m))
      );
      alert("Network error.");
    }
  }

  async function handleBlockToggle(user: UserAdminListItem) {
    const action = user.isBlocked ? "unblock" : "block";
    if (!confirm(`${user.isBlocked ? "Unblock" : "Block"} ${user.email}?`)) return;

    setBusyUserEmail(user.email);
    try {
      const res = await apiFetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, action }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data.error ?? "Failed to update user.");
        return;
      }

      setUsers((prev) =>
        prev.map((u) => (u.id === user.id ? { ...u, isBlocked: !u.isBlocked } : u))
      );
    } finally {
      setBusyUserEmail(null);
    }
  }

  async function handlePromoteToggle(user: UserAdminListItem) {
    const promoting = !user.isPlatformAdmin;
    if (
      !confirm(
        promoting
          ? `Promote ${user.email} to platform admin?`
          : `Demote ${user.email} from platform admin?`
      )
    ) {
      return;
    }

    setBusyUserEmail(user.email);
    try {
      const res = await apiFetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, isPlatformAdmin: promoting }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data.error ?? "Failed to update user.");
        return;
      }

      setUsers((prev) =>
        prev.map((u) => (u.id === user.id ? { ...u, isPlatformAdmin: promoting } : u))
      );
    } finally {
      setBusyUserEmail(null);
    }
  }

  async function handleImpersonate(userEmail: string) {
    if (!confirm(`Impersonate ${userEmail} inside this tenant?`)) return;

    setBusyUserEmail(userEmail);
    try {
      const response = await apiFetch("/api/admin/users/impersonate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: userEmail, tenantId }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        alert(data.error ?? "Failed to start impersonation.");
        return;
      }

      window.location.reload();
    } finally {
      setBusyUserEmail(null);
    }
  }

  async function handleSetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordTarget) return;

    setPasswordSaving(true);
    setPasswordError(null);
    setPasswordSuccess(null);

    try {
      const res = await apiFetch("/api/admin/users/set-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: passwordTarget, password }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setPasswordError(data.error ?? "Failed to set password.");
        return;
      }

      setPasswordSuccess(`Password updated for ${passwordTarget}.`);
      setPassword("");
      setPasswordTarget(null);
    } catch {
      setPasswordError("Network error.");
    } finally {
      setPasswordSaving(false);
    }
  }

  async function handleStopImpersonation() {
    setBusyUserEmail("__stop__");
    try {
      const response = await apiFetch("/api/admin/users/impersonate", {
        method: "DELETE",
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        alert(data.error ?? "Failed to stop impersonation.");
        return;
      }

      window.location.reload();
    } finally {
      setBusyUserEmail(null);
    }
  }

  const activeMembers = members.filter((m) => m.isActive);

  return (
    <div className="space-y-8">
      {impersonatedBy ? (
        <div className="ops-warning-panel rounded-[1.1rem] px-4 py-4 text-sm">
          You are currently impersonating another account. Platform admin: {impersonatedBy}.
          <div className="mt-3">
            <button
              type="button"
              disabled={busyUserEmail === "__stop__"}
              onClick={handleStopImpersonation}
              className="ops-button-secondary"
            >
              {busyUserEmail === "__stop__" ? "Stopping..." : "Stop Impersonation"}
            </button>
          </div>
        </div>
      ) : null}

      <section className="space-y-6">
        <div className="surface-card-soft rounded-[1.25rem] p-5">
          <p className="hero-kicker">How access works</p>
          <h3 className="mt-1 text-lg font-semibold tracking-[-0.03em] text-white">
            Tenant role vs. platform admin
          </h3>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-sm font-medium text-white/86">
                Tenant role — access inside {tenantName}
              </p>
              <ul className="mt-2 space-y-1.5 text-sm text-[var(--text-muted)]">
                <li className="flex items-center gap-2">
                  <RoleBadge role="admin" /> {ROLE_HELP.admin}
                </li>
                <li className="flex items-center gap-2">
                  <RoleBadge role="contributor" /> {ROLE_HELP.contributor}
                </li>
                <li className="flex items-center gap-2">
                  <RoleBadge role="viewer" /> {ROLE_HELP.viewer}
                </li>
              </ul>
            </div>
            <div>
              <p className="text-sm font-medium text-white/86">
                Platform admin — global, every tenant
              </p>
              <p className="mt-2 flex items-start gap-2 text-sm text-[var(--text-muted)]">
                <span className="ops-badge ops-badge-warning shrink-0">Platform Admin</span>
                Super-admin across the whole platform. Implies admin rights in
                every tenant, regardless of the tenant role shown here. Granted
                separately, below.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleAdd} className="surface-card-soft rounded-[1.25rem] p-5">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_220px_auto]">
            <div>
              <label className="mb-2 block text-sm font-medium text-white/86">Email address</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="user@example.com"
                required
                className="ops-input"
              />
            </div>
            <div>
              <label className="mb-2 block text-sm font-medium text-white/86">Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as MemberRole)}
                className="ops-select"
              >
                <option value="viewer">Viewer</option>
                <option value="contributor">Media Contributor</option>
                <option value="admin">Tenant Admin</option>
              </select>
            </div>
            <div className="flex items-end">
              <button type="submit" disabled={adding} className="ops-button">
                {adding ? "Adding..." : "Add Member"}
              </button>
            </div>
          </div>

          {error ? <p className="mt-3 text-sm text-[#ffb7b7]">{error}</p> : null}
        </form>

        {passwordSuccess ? (
          <div className="rounded-[1.1rem] border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
            {passwordSuccess}
            <button
              type="button"
              onClick={() => setPasswordSuccess(null)}
              className="ml-3 underline opacity-70 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {passwordTarget ? (
          <form onSubmit={handleSetPassword} className="surface-card-soft rounded-[1.25rem] p-5">
            <p className="hero-kicker">Set Password</p>
            <h3 className="mt-1 text-lg font-semibold tracking-[-0.03em] text-white">
              {passwordTarget}
            </h3>
            <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto_auto]">
              <div>
                <label className="mb-2 block text-sm font-medium text-white/86">
                  New password (min 12 characters)
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter new password"
                  required
                  minLength={12}
                  className="ops-input"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={passwordSaving || password.length < 12}
                  className="ops-button"
                >
                  {passwordSaving ? "Saving..." : "Set Password"}
                </button>
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    setPasswordTarget(null);
                    setPassword("");
                    setPasswordError(null);
                  }}
                  className="ops-button-secondary"
                >
                  Cancel
                </button>
              </div>
            </div>
            {passwordError ? (
              <p className="mt-3 text-sm text-[#ffb7b7]">{passwordError}</p>
            ) : null}
          </form>
        ) : null}

        <div className="overflow-x-auto">
          <table className="ops-table text-sm">
            <thead>
              <tr>
                <th>Member</th>
                <th>Tenant Role</th>
                <th>Source</th>
                <th>Added</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {activeMembers.map((member) => (
                <tr key={member.id}>
                  <td className="text-white">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>{member.userEmail}</span>
                      {platformAdminSet.has(member.userEmail.toLowerCase()) ? (
                        <span
                          className="ops-badge ops-badge-warning"
                          title="Global super-admin across every tenant."
                        >
                          Platform Admin
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td>
                    <div className="flex flex-col gap-2">
                      <RoleBadge role={member.role} />
                      <select
                        value={member.role}
                        onChange={(e) => handleRoleChange(member, e.target.value as MemberRole)}
                        className="ops-select max-w-[190px]"
                        aria-label={`Change tenant role for ${member.userEmail}`}
                      >
                        <option value="viewer">Viewer</option>
                        <option value="contributor">Media Contributor</option>
                        <option value="admin">Tenant Admin</option>
                      </select>
                    </div>
                  </td>
                  <td className="ops-muted capitalize">{member.source}</td>
                  <td className="ops-muted">{new Date(member.addedAt).toLocaleDateString()}</td>
                  <td>
                    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                      <button
                        type="button"
                        onClick={() => handleRemove(member)}
                        className="ops-button-danger"
                      >
                        Remove
                      </button>
                      {isPlatformAdmin ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setPasswordTarget(member.userEmail);
                              setPassword("");
                              setPasswordError(null);
                              setPasswordSuccess(null);
                            }}
                            className="ops-button-secondary"
                          >
                            Set Password
                          </button>
                          <button
                            type="button"
                            onClick={() => handleImpersonate(member.userEmail)}
                            disabled={busyUserEmail === member.userEmail}
                            className="ops-button-secondary"
                          >
                            {busyUserEmail === member.userEmail ? "Starting..." : "Impersonate"}
                          </button>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
              {activeMembers.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <div className="ops-empty">No members yet. Add one above.</div>
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      {isPlatformAdmin ? (
        <section className="space-y-4">
          <div>
            <p className="hero-kicker">Platform Administrators</p>
            <h3 className="mt-1 text-lg font-semibold tracking-[-0.03em] text-white">
              Global access across every tenant
            </h3>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Promote or demote platform (super) admins, set passwords, and
              block accounts. These controls apply platform-wide, not just to
              {" "}{tenantName}.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="ops-table text-sm">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Last Login</th>
                  <th>Logins</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id} className={user.isBlocked ? "opacity-70" : ""}>
                    <td className="text-white">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{user.email}</span>
                        {user.isPlatformAdmin ? (
                          <span className="ops-badge ops-badge-warning">Platform Admin</span>
                        ) : null}
                      </div>
                    </td>
                    <td className="ops-muted">{new Date(user.lastLoginAt).toLocaleDateString()}</td>
                    <td className="ops-muted">{user.loginCount}</td>
                    <td>
                      <span
                        className={`ops-badge ${
                          user.isBlocked ? "ops-badge-danger" : "ops-badge-success"
                        }`}
                      >
                        {user.isBlocked ? "Blocked" : "Active"}
                      </span>
                    </td>
                    <td>
                      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                        <button
                          type="button"
                          onClick={() => handleBlockToggle(user)}
                          disabled={busyUserEmail === user.email}
                          className={user.isBlocked ? "ops-button" : "ops-button-danger"}
                        >
                          {user.isBlocked ? "Unblock" : "Block"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPasswordTarget(user.email);
                            setPassword("");
                            setPasswordError(null);
                            setPasswordSuccess(null);
                          }}
                          className="ops-button-secondary"
                        >
                          Set Password
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePromoteToggle(user)}
                          disabled={busyUserEmail === user.email}
                          className="ops-button-secondary"
                        >
                          {user.isPlatformAdmin ? "Demote" : "Promote"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
