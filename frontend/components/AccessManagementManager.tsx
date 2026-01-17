'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, UserPlus, ToggleLeft, ToggleRight, Loader2, AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import { accessManagementAPI } from '@/lib/api';
import api from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import Card3D from './ui/Card3D';
import GlassPanel from './ui/GlassPanel';
import Button3D from './ui/Button3D';
import { useToast } from './ui/Toast';

interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  employeeId: string;
  site: string;
  canCreateAccounts: boolean;
  role?: {
    id: string;
    name: string;
  };
  department?: {
    id: string;
    name: string;
    code: string;
  };
  manager?: {
    id: string;
    firstName: string;
    lastName: string;
    employeeId: string;
  };
}

interface Role {
  id: string;
  name: string;
}

interface Department {
  id: string;
  name: string;
  code: string;
}

interface Team {
  id: string;
  name: string;
  departmentId: string;
}

export default function AccessManagementManager() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const [users, setUsers] = useState<User[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const { success: showSuccessToast, error: showErrorToast } = useToast();
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [form, setForm] = useState({
    email: '',
    password: '',
    firstName: '',
    lastName: '',
    employeeId: '',
    site: 'Head Office',
    roleId: '',
    managerId: '',
    departmentId: '',
    teamId: '',
  });

  // Check if user is CEO
  const isCEO = user?.role?.name === 'ceo';

  useEffect(() => {
    if (!isCEO) {
      router.push('/home');
      return;
    }
    loadData();
  }, [isCEO, router]);

  const loadData = async () => {
    try {
      setLoading(true);
      const [usersData, rolesData, departmentsData, teamsData] = await Promise.all([
        accessManagementAPI.getUsers(),
        api.get('/roles').then(r => r.data).catch(() => ({ roles: [] })),
        api.get('/departments').then(r => r.data).catch(() => ({ departments: [] })),
        api.get('/teams').then(r => r.data).catch(() => ({ teams: [] })),
      ]);
      setUsers(usersData.users);
      if (rolesData.roles) setRoles(rolesData.roles);
      if (departmentsData.departments) setDepartments(departmentsData.departments);
      if (teamsData.teams) setTeams(teamsData.teams);
    } catch (err: any) {
      showErrorToast(err.response?.data?.error || 'Failed to load data', 'Error');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);

    try {
      await accessManagementAPI.createUser(form as any);
      showSuccessToast('User created successfully', 'Success');
      setForm({
        email: '',
        password: '',
        firstName: '',
        lastName: '',
        employeeId: '',
        site: 'Head Office',
        roleId: '',
        managerId: '',
        departmentId: '',
        teamId: '',
      });
      setShowCreateForm(false);
      await loadData();
    } catch (err: any) {
      showErrorToast(err.response?.data?.error || 'Failed to create user', 'Error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAccountCreation = async (userId: string) => {
    try {
      const result = await accessManagementAPI.toggleAccountCreation(userId);
      showSuccessToast(result.message, 'Success');
      await loadData();
    } catch (err: any) {
      showErrorToast(err.response?.data?.error || 'Failed to update access', 'Error');
    }
  };

  if (!isCEO) {
    return null; // Will redirect in useEffect
  }

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary-500" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <Card3D className="p-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text-primary)] flex items-center gap-3">
              <ShieldCheck className="h-8 w-8 text-primary-500" />
              Access Management
            </h1>
            <p className="text-sm text-[var(--text-muted)] mt-2">
              Manage user accounts and permissions. Only CEO has access to this page.
            </p>
          </div>
          <div className="flex gap-3">
            <Button3D onClick={loadData} className="flex items-center gap-2">
              <RefreshCw className="h-4 w-4" />
              Refresh
            </Button3D>
            <Button3D onClick={() => {
              if (!showCreateForm) {
                // Reset form to empty state when opening
                setForm({
                  email: '',
                  password: '',
                  firstName: '',
                  lastName: '',
                  employeeId: '',
                  site: 'Head Office',
                  roleId: '',
                  managerId: '',
                  departmentId: '',
                  teamId: '',
                });
              }
              setShowCreateForm(!showCreateForm);
            }} className="flex items-center gap-2">
              <UserPlus className="h-4 w-4" />
              {showCreateForm ? 'Cancel' : 'Create User'}
            </Button3D>
          </div>
        </div>
      </Card3D>


      {/* Create User Form */}
      {showCreateForm && (
        <Card3D className="p-6">
          <h2 className="text-xl font-semibold text-[var(--text-primary)] mb-4">Create New User</h2>
          <form onSubmit={handleCreateUser} className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Email *
              </label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="mt-2 w-full rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-3 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none"
                autoComplete="new-password"
              />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Password *
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="mt-2 w-full rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-3 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                First Name *
              </label>
              <input
                type="text"
                required
                value={form.firstName}
                onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                className="mt-2 w-full rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-3 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Last Name *
              </label>
              <input
                type="text"
                required
                value={form.lastName}
                onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                className="mt-2 w-full rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-3 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Employee ID *
              </label>
              <input
                type="text"
                required
                value={form.employeeId}
                onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
                className="mt-2 w-full rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-3 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Site *
              </label>
              <input
                type="text"
                required
                value={form.site}
                onChange={(e) => setForm({ ...form, site: e.target.value })}
                className="mt-2 w-full rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-3 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Role *
              </label>
              <select
                required
                value={form.roleId}
                onChange={(e) => setForm({ ...form, roleId: e.target.value })}
                className="mt-2 w-full rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-3 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none"
              >
                <option value="">Select Role</option>
                {[...roles].sort((a, b) => a.name.localeCompare(b.name)).map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Manager
              </label>
              <select
                value={form.managerId}
                onChange={(e) => setForm({ ...form, managerId: e.target.value })}
                className="mt-2 w-full rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-3 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none"
              >
                <option value="">Select Manager</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.firstName} {u.lastName} ({u.employeeId})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Department
              </label>
              <select
                value={form.departmentId}
                onChange={(e) => setForm({ ...form, departmentId: e.target.value, teamId: '' })}
                className="mt-2 w-full rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-3 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none"
              >
                <option value="">Select Department</option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Team
              </label>
              <select
                value={form.teamId}
                onChange={(e) => setForm({ ...form, teamId: e.target.value })}
                disabled={!form.departmentId}
                className="mt-2 w-full rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-3 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none disabled:opacity-50"
              >
                <option value="">Select Team</option>
                {teams
                  .filter((team) => team.departmentId === form.departmentId)
                  .map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <Button3D type="submit" disabled={saving} className="w-full">
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Creating...
                  </>
                ) : (
                  <>
                    <UserPlus className="h-4 w-4" />
                    Create User
                  </>
                )}
              </Button3D>
            </div>
          </form>
        </Card3D>
      )}

      {/* Users List */}
      <Card3D className="p-6">
        <h2 className="text-xl font-semibold text-[var(--text-primary)] mb-4">All Users</h2>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-[var(--border-soft)]">
                <th className="text-left py-3 px-4 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                  Name
                </th>
                <th className="text-left py-3 px-4 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                  Email
                </th>
                <th className="text-left py-3 px-4 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                  Role
                </th>
                <th className="text-left py-3 px-4 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                  Department
                </th>
                <th className="text-left py-3 px-4 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                  Account Creation
                </th>
                <th className="text-left py-3 px-4 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-[var(--border-soft)] hover:bg-[var(--bg-card)]/50">
                  <td className="py-3 px-4">
                    <div>
                      <div className="font-medium text-[var(--text-primary)]">
                        {u.firstName} {u.lastName}
                      </div>
                      <div className="text-xs text-[var(--text-muted)]">{u.employeeId}</div>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-sm text-[var(--text-primary)]">{u.email}</td>
                  <td className="py-3 px-4">
                    <span className="px-2 py-1 rounded-lg bg-primary-500/20 text-primary-500 text-xs font-semibold">
                      {u.role?.name || 'N/A'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-sm text-[var(--text-primary)]">
                    {u.department?.name || 'N/A'}
                  </td>
                  <td className="py-3 px-4">
                    {u.canCreateAccounts ? (
                      <span className="flex items-center gap-2 text-green-500">
                        <CheckCircle2 className="h-4 w-4" />
                        Enabled
                      </span>
                    ) : (
                      <span className="flex items-center gap-2 text-[var(--text-muted)]">
                        <AlertCircle className="h-4 w-4" />
                        Disabled
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <button
                      onClick={() => handleToggleAccountCreation(u.id)}
                      className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-primary-500/20 text-primary-500 hover:bg-primary-500/30 transition text-sm font-semibold"
                    >
                      {u.canCreateAccounts ? (
                        <>
                          <ToggleRight className="h-4 w-4" />
                          Revoke
                        </>
                      ) : (
                        <>
                          <ToggleLeft className="h-4 w-4" />
                          Grant
                        </>
                      )}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card3D>
    </div>
  );
}

