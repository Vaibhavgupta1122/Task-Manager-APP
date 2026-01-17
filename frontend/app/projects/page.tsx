'use client';

import { useState, useEffect } from 'react';
import { projectsAPI, departmentsAPI, usersAPI, Project, DepartmentEntity, User } from '@/lib/api';
import { useRouter } from 'next/navigation';
import ProtectedRoute from '@/components/ProtectedRoute';
import { formatISTDateOnly } from '@/lib/timezone';

// Force dynamic rendering for this page (client-side only)
export const dynamic = 'force-dynamic';

export default function ProjectsPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [departments, setDepartments] = useState<DepartmentEntity[]>([]);
  const [managers, setManagers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    departmentId: '',
    managerId: '',
  });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      const [projectsRes, departmentsRes] = await Promise.all([
        projectsAPI.getAll(),
        departmentsAPI.getAll(),
      ]);
      setProjects(projectsRes.projects);
      setDepartments(departmentsRes.departments);
    } catch (error) {
      console.error('Error loading data:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadManagers = async (departmentId: string) => {
    try {
      const usersRes = await usersAPI.getAll();
      // Filter users who are managers (have subordinates) in the selected department
      const allUsers = usersRes.users;
      // For now, we'll show all users in the department - backend will validate
      const deptUsers = allUsers.filter(
        (u: User) => u.departmentId === departmentId
      );
      setManagers(deptUsers);
    } catch (error) {
      console.error('Error loading managers:', error);
    }
  };

  const handleDepartmentChange = (departmentId: string) => {
    setFormData({ ...formData, departmentId, managerId: '' });
    if (departmentId) {
      loadManagers(departmentId);
    } else {
      setManagers([]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      await projectsAPI.create(formData);
      setShowCreateModal(false);
      setFormData({ name: '', description: '', departmentId: '', managerId: '' });
      await loadData();
    } catch (error: any) {
      alert(error.response?.data?.detail || 'Failed to create project');
    } finally {
      setSubmitting(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'ACTIVE':
        return 'bg-green-100 text-green-800';
      case 'PENDING_APPROVAL':
        return 'bg-yellow-100 text-yellow-800';
      case 'ARCHIVED':
        return 'bg-gray-100 text-gray-800';
      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  if (loading) {
    return (
      <ProtectedRoute>
        <div className="flex items-center justify-center min-h-screen">
          <div className="text-lg">Loading...</div>
        </div>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute>
      <div className="container mx-auto px-4 py-8">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-3xl font-bold">Project Management</h1>
        <button
          onClick={() => setShowCreateModal(true)}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"
        >
          Create Project
        </button>
      </div>

      <div className="grid gap-4">
        {projects.length === 0 ? (
          <div className="text-center py-12 text-gray-500">
            No projects found. Create your first project to get started.
          </div>
        ) : (
          projects.map((project) => (
            <div
              key={project.id}
              className="border rounded-lg p-6 hover:shadow-md transition-shadow cursor-pointer"
              onClick={() => router.push(`/projects/${project.id}`)}
            >
              <div className="flex justify-between items-start">
                <div className="flex-1">
                  <h3 className="text-xl font-semibold mb-2">{project.name}</h3>
                  {project.description && (
                    <p className="text-gray-600 mb-4">{project.description}</p>
                  )}
                  <div className="flex gap-4 text-sm text-gray-500">
                    <span>Department: {project.department?.name || 'N/A'}</span>
                    <span>
                      Created: {formatISTDateOnly(project.createdAt)}
                    </span>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-sm font-medium ${getStatusColor(
                    project.status
                  )}`}
                >
                  {project.status.replace('_', ' ')}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      {showCreateModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-md">
            <h2 className="text-2xl font-bold mb-4">Create New Project</h2>
            <form onSubmit={handleSubmit}>
              <div className="mb-4">
                <label className="block text-sm font-medium mb-2">
                  Project Name *
                </label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) =>
                    setFormData({ ...formData, name: e.target.value })
                  }
                  className="w-full border rounded px-3 py-2"
                />
              </div>
              <div className="mb-4">
                <label className="block text-sm font-medium mb-2">
                  Description
                </label>
                <textarea
                  value={formData.description}
                  onChange={(e) =>
                    setFormData({ ...formData, description: e.target.value })
                  }
                  className="w-full border rounded px-3 py-2"
                  rows={3}
                />
              </div>
              <div className="mb-4">
                <label className="block text-sm font-medium mb-2">
                  Department *
                </label>
                <select
                  required
                  value={formData.departmentId}
                  onChange={(e) => handleDepartmentChange(e.target.value)}
                  className="w-full border rounded px-3 py-2"
                >
                  <option value="">Select Department</option>
                  {[...departments].sort((a, b) => a.name.localeCompare(b.name)).map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mb-4">
                <label className="block text-sm font-medium mb-2">
                  Department Manager *
                </label>
                <select
                  required
                  value={formData.managerId}
                  onChange={(e) =>
                    setFormData({ ...formData, managerId: e.target.value })
                  }
                  className="w-full border rounded px-3 py-2"
                  disabled={!formData.departmentId}
                >
                  <option value="">
                    {formData.departmentId
                      ? 'Select Manager'
                      : 'Select Department First'}
                  </option>
                  {[...managers].sort((a, b) => {
                    const nameA = `${a.firstName} ${a.lastName}`.trim().toLowerCase();
                    const nameB = `${b.firstName} ${b.lastName}`.trim().toLowerCase();
                    return nameA.localeCompare(nameB);
                  }).map((manager) => (
                    <option key={manager.id} value={manager.id}>
                      {manager.firstName} {manager.lastName} ({manager.employeeId})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 border rounded hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50"
                >
                  {submitting ? 'Creating...' : 'Create Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </div>
    </ProtectedRoute>
  );
}

