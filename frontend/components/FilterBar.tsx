'use client';

import { Dispatch, SetStateAction, useEffect, useState } from 'react';
import { useAuthStore } from '@/lib/store';
import { departmentsAPI, usersAPI } from '@/lib/api';
import { DEPARTMENTS } from '@/lib/departments';
import type { DepartmentEntity, User } from '@/lib/api';

interface FilterBarProps {
  filters: {
    severity?: string;
    search?: string;
    status?: string;
    ownerId?: string;
    departmentId?: string;
    assignedUserId?: string;
    [key: string]: any;
  };
  onFiltersChange: Dispatch<SetStateAction<{ severity?: string; search?: string; status?: string; ownerId?: string; departmentId?: string; assignedUserId?: string; [key: string]: any }>>;
}

export default function FilterBar({ filters, onFiltersChange }: FilterBarProps) {
  const user = useAuthStore((state) => state.user);
  const roleName = user?.role?.name || '';
  const isCEO = typeof roleName === 'string' && roleName.toLowerCase() === 'ceo';
  
  const [departmentsFromDB, setDepartmentsFromDB] = useState<DepartmentEntity[]>([]);
  const [members, setMembers] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isCEO) {
      loadCEOData();
    }
  }, [isCEO]);

  useEffect(() => {
    if (isCEO && filters.departmentId) {
      loadMembersForDepartment(filters.departmentId);
    } else if (isCEO && !filters.departmentId) {
      setMembers([]);
    }
  }, [isCEO, filters.departmentId]);

  const loadCEOData = async () => {
    try {
      setLoading(true);
      // Load departments from DB to get IDs for filtering
      const departmentsRes = await departmentsAPI.getAll().catch(() => ({ departments: [] }));
      // Safely extract departments array
      const departments = departmentsRes?.departments || departmentsRes || [];
      setDepartmentsFromDB(Array.isArray(departments) ? departments : []);
    } catch (error) {
      console.error('Failed to load CEO filter data:', error);
      // Set empty array on error to prevent undefined errors
      setDepartmentsFromDB([]);
    } finally {
      setLoading(false);
    }
  };

  // Helper to get department ID from code (matching standardized list)
  const getDepartmentIdByCode = (code: string): string => {
    const dept = departmentsFromDB.find(d => (d.code || '').toUpperCase() === (code || '').toUpperCase());
    return dept?.id || '';
  };

  const loadMembersForDepartment = async (departmentId: string) => {
    try {
      const { users } = await usersAPI.getAll();
      const filteredMembers = users.filter((u: User) => 
        u.departmentId === departmentId || u.department?.id === departmentId
      );
      setMembers(filteredMembers);
    } catch (error) {
      console.error('Failed to load members:', error);
      setMembers([]);
    }
  };

  const inputBase = 'w-full rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-primary-300 focus:outline-none';

  return (
    <div className="filter-bar px-4 pb-4 lg:px-8">
      <div className="flex flex-wrap items-center gap-4">
        {/* CEO-specific filters */}
        {isCEO && (
          <>
            <div className="flex-1 min-w-[200px]">
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)] block mb-2">
                Department
              </label>
              <select
                value={filters.departmentId || ''}
                onChange={(e) => {
                  const selectedId = e.target.value;
                  onFiltersChange((prev) => ({
                    ...prev,
                    departmentId: selectedId || undefined,
                    assignedUserId: undefined, // Clear member when department changes
                  }));
                }}
                className={inputBase}
                disabled={loading}
              >
                <option value="">All Departments</option>
                {DEPARTMENTS.map((dept) => {
                  // Find matching department from DB by code
                  const dbDept = departmentsFromDB.find(d => (d.code || '').toUpperCase() === (dept.code || '').toUpperCase());
                  // Show all departments from standardized list (same as account creation)
                  // Use DB ID if available, otherwise use empty string (will be ignored in filtering)
                  return (
                    <option 
                      key={dept.code} 
                      value={dbDept?.id || ''}
                    >
                      {dept.label}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="flex-1 min-w-[200px]">
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)] block mb-2">
                Member
              </label>
              <select
                value={filters.assignedUserId || ''}
                onChange={(e) => {
                  onFiltersChange((prev) => ({
                    ...prev,
                    assignedUserId: e.target.value || undefined,
                  }));
                }}
                className={inputBase}
                disabled={!filters.departmentId || loading}
              >
                <option value="">All Members</option>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.firstName} {member.lastName} {member.employeeId ? `(${member.employeeId})` : ''}
                  </option>
                ))}
              </select>
              {!filters.departmentId && (
                <p className="mt-1 text-xs text-[var(--text-muted)]">Select department first</p>
              )}
            </div>
          </>
        )}

        {/* Existing filters */}
        <div className="flex-1 min-w-[200px]">
          <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)] block mb-2">
            Severity
          </label>
          <select
            value={filters.severity || ''}
            onChange={(e) => {
              onFiltersChange((prev) => ({
                ...prev,
                severity: e.target.value || undefined,
              }));
            }}
            className={inputBase}
          >
            <option value="">All Severities</option>
            <option value="P1">P1 - Critical</option>
            <option value="P2">P2 - High</option>
            <option value="P3">P3 - Medium</option>
            <option value="P4">P4 - Low</option>
          </select>
        </div>

        <div className="flex-1 min-w-[200px]">
          <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)] block mb-2">
            Status
          </label>
          <select
            value={filters.status || ''}
            onChange={(e) => {
              onFiltersChange((prev) => ({
                ...prev,
                status: e.target.value || undefined,
              }));
            }}
            className={inputBase}
          >
            <option value="">All Statuses</option>
            <option value="OPEN">Open</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="IN_REVIEW">In Review</option>
            <option value="COMPLETED">Completed</option>
            <option value="REOPENED">Reopened</option>
          </select>
        </div>

        <div className="flex-1 min-w-[200px]">
          <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)] block mb-2">
            Search
          </label>
          <input
            type="text"
            value={filters.search || ''}
            onChange={(e) => {
              onFiltersChange((prev) => ({
                ...prev,
                search: e.target.value || undefined,
              }));
            }}
            placeholder="Search tickets..."
            className={inputBase}
          />
        </div>
      </div>
    </div>
  );
}

