'use client';

import ProtectedRoute from '@/components/ProtectedRoute';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import AnimatedBackground from '@/components/ui/AnimatedBackground';
import { useState, useEffect } from 'react';
import { projectsAPI, departmentsAPI, usersAPI, Project, DepartmentEntity, User } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { useRouter } from 'next/navigation';
import { isProjectManagement } from '@/lib/role-utils';

// Force dynamic rendering for this page (client-side only)
export const dynamic = 'force-dynamic';

export default function ProjectManagementPage() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const [projects, setProjects] = useState<Project[]>([]);
  const [departments, setDepartments] = useState<DepartmentEntity[]>([]);
  const [managers, setManagers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    departmentId: '',
    managerId: '',
  });
  const [editFormData, setEditFormData] = useState({
    name: '',
    description: '',
    status: 'ACTIVE' as 'ACTIVE' | 'ARCHIVED' | 'PENDING_APPROVAL',
  });
  const [submitting, setSubmitting] = useState(false);

  // Track if we've already checked access to prevent infinite loops
  const [accessChecked, setAccessChecked] = useState(false);
  
  useEffect(() => {
    // Only check access once on mount, not every time user changes
    if (accessChecked) return;
    
    const checkAccess = async () => {
      if (!user) {
        // Wait a bit for user to load
        setTimeout(() => {
          if (!user) {
            setAccessChecked(true);
          }
        }, 1000);
        return;
      }
      
      // Check if user has Project Management role (use cached data first)
      if (!isProjectManagement(user)) {
        // Only fetch fresh data if cached check fails
        try {
          const { authAPI } = await import('@/lib/api');
          const freshUser = await authAPI.getMe(true);
          const freshUserData = freshUser.user || freshUser;
          
          if (freshUserData) {
            const { useAuthStore } = await import('@/lib/store');
            useAuthStore.getState().setAuth(freshUserData, localStorage.getItem('access_token') || '');
            
            // Check again with fresh data
            if (!isProjectManagement(freshUserData)) {
              router.push('/my-projects');
              setAccessChecked(true);
              return;
            }
          }
        } catch (err) {
          console.error('Failed to fetch fresh user data:', err);
        }
        
        // Still no access, redirect
        router.push('/my-projects');
        setAccessChecked(true);
        return;
      }
      
      // User has access, load data
      setAccessChecked(true);
      loadData();
    };
    
    checkAccess();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Only run once on mount

  const loadData = async () => {
    try {
      setLoading(true);
      const [projectsRes, departmentsRes] = await Promise.all([
        projectsAPI.getAll(),
        departmentsAPI.getAll(),
      ]);
      setProjects(projectsRes.projects);
      
      // ENTERPRISE RULE: Filter out HR, Sales, Digital Marketing & Admin departments - they cannot have projects
      // HR_DEPARTMENT (code: HR), TECHBERRY_SALES (code: TS), TIRONATION_SALES (code: TN), DIGITAL_MARKETING (code: DM), ADMIN (code: AD)
      const DEPARTMENTS_WITHOUT_PROJECTS = ['HR', 'TS', 'TN', 'DM', 'AD'];
      const filteredDepartments = departmentsRes.departments.filter(
        (dept: DepartmentEntity) => !DEPARTMENTS_WITHOUT_PROJECTS.includes(dept.code?.toUpperCase() || '')
      );
      setDepartments(filteredDepartments);
    } catch (error) {
      console.error('Error loading data:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadManagers = async (departmentId: string) => {
    try {
      // Get managers who have subordinates in this department
      const managersRes = await projectsAPI.getManagersByDepartment(departmentId);
      setManagers(managersRes.managers || []);
    } catch (error) {
      console.error('Error loading managers:', error);
      setManagers([]);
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
      const response = await projectsAPI.create(formData);
      setShowCreateModal(false);
      setFormData({ name: '', description: '', departmentId: '', managerId: '' });
      setManagers([]);
      await loadData();
      // Show success message
      alert('Project created successfully! The manager has been notified.');
    } catch (error: any) {
      const errorMessage = error.response?.data?.detail || error.message || 'Failed to create project';
      console.error('Error creating project:', error);
      alert(`Error: ${errorMessage}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = async (project: Project) => {
    setSelectedProject(project);
    setEditFormData({
      name: project.name,
      description: project.description || '',
      status: project.status as 'ACTIVE' | 'ARCHIVED' | 'PENDING_APPROVAL',
    });
    if (project.departmentId) {
      await loadManagers(project.departmentId);
    }
    setShowEditModal(true);
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;
    try {
      setSubmitting(true);
      await projectsAPI.update(selectedProject.id, editFormData);
      setShowEditModal(false);
      setSelectedProject(null);
      await loadData();
      alert('Project updated successfully!');
    } catch (error: any) {
      const errorMessage = error.response?.data?.detail || error.message || 'Failed to update project';
      console.error('Error updating project:', error);
      alert(`Error: ${errorMessage}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignManager = async (projectId: string, managerId: string) => {
    try {
      await projectsAPI.assignManager(projectId, managerId);
      await loadData();
      alert('Manager assigned successfully! The manager has been notified.');
    } catch (error: any) {
      const errorMessage = error.response?.data?.detail || error.message || 'Failed to assign manager';
      console.error('Error assigning manager:', error);
      alert(`Error: ${errorMessage}`);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'ACTIVE':
        return 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400';
      case 'PENDING_APPROVAL':
        return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400';
      case 'ARCHIVED':
        return 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-400';
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-400';
    }
  };

  if (loading) {
    return (
      <ProtectedRoute>
        <div className="flex min-h-screen w-full bg-[var(--bg-base)] text-[var(--text-primary)] transition-colors">
          <AnimatedBackground />
          <Sidebar />
          <div className="relative z-10 flex flex-1 flex-col">
            <Navbar searchTerm="" onSearchChange={() => {}} />
            <main className="relative flex-1 overflow-y-auto px-4 py-6 lg:px-8 flex items-center justify-center">
              <div className="text-lg">Loading...</div>
            </main>
          </div>
        </div>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute>
      <div className="flex min-h-screen w-full bg-[var(--bg-base)] text-[var(--text-primary)] transition-colors">
        <AnimatedBackground />
        <Sidebar />
        <div className="relative z-10 flex flex-1 flex-col">
          <Navbar searchTerm="" onSearchChange={() => {}} />
          <main className="relative flex-1 overflow-y-auto px-4 py-6 lg:px-8">
            <div className="container mx-auto">
              <div className="flex justify-between items-center mb-6">
                <h1 className="text-3xl font-bold">Project Management</h1>
                <button
                  onClick={() => setShowCreateModal(true)}
                  className="bg-primary-600 text-white px-4 py-2 rounded-lg hover:bg-primary-700 transition-colors shadow-lg"
                >
                  Create Project
                </button>
              </div>

              <div className="grid gap-4">
                {projects.length === 0 ? (
                  <div className="text-center py-12 text-[var(--text-secondary)]">
                    No projects found. Create your first project to get started.
                  </div>
                ) : (
                  projects.map((project) => (
                    <div
                      key={project.id}
                      className="border border-white/10 rounded-lg p-6 bg-[var(--bg-card)] hover:shadow-lg transition-shadow"
                    >
                      <div className="flex justify-between items-start">
                        <div className="flex-1">
                          <h3 className="text-xl font-semibold mb-2">{project.name}</h3>
                          {project.description && (
                            <p className="text-[var(--text-secondary)] mb-4">{project.description}</p>
                          )}
                          <div className="flex gap-4 text-sm text-[var(--text-secondary)]">
                            <span>Department: {project.department?.name || 'N/A'}</span>
                            <span>
                              Created: {new Date(project.createdAt).toLocaleDateString()}
                            </span>
                            {project.managers && project.managers.length > 0 && (
                              <span>
                                Managers: {project.managers.map(m => `${m.firstName} ${m.lastName}`).join(', ')}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-3 py-1 rounded-full text-sm font-medium ${getStatusColor(
                              project.status
                            )}`}
                          >
                            {project.status.replace('_', ' ')}
                          </span>
                          <button
                            onClick={() => handleEdit(project)}
                            className="px-3 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors text-sm"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => router.push(`/projects/${project.id}`)}
                            className="px-3 py-1 bg-green-600 text-white rounded hover:bg-green-700 transition-colors text-sm"
                          >
                            View Details
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Create Modal */}
            {showCreateModal && (
              <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
                <div className="bg-[var(--bg-card)] rounded-lg p-6 w-full max-w-md border border-white/10">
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
                        className="w-full border border-white/10 rounded px-3 py-2 bg-[var(--bg-base)] text-[var(--text-primary)]"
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
                        className="w-full border border-white/10 rounded px-3 py-2 bg-[var(--bg-base)] text-[var(--text-primary)]"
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
                        className="w-full border border-white/10 rounded px-3 py-2 bg-[var(--bg-base)] text-[var(--text-primary)]"
                      >
                        <option value="">Select Department</option>
                        {departments.map((dept) => (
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
                        className="w-full border border-white/10 rounded px-3 py-2 bg-[var(--bg-base)] text-[var(--text-primary)]"
                        disabled={!formData.departmentId}
                      >
                        <option value="">
                          {formData.departmentId
                            ? 'Select Manager'
                            : 'Select Department First'}
                        </option>
                        {managers.map((manager) => (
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
                        className="px-4 py-2 border border-white/10 rounded hover:bg-[var(--bg-base)] transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="px-4 py-2 bg-primary-600 text-white rounded hover:bg-primary-700 disabled:opacity-50 transition-colors"
                      >
                        {submitting ? 'Creating...' : 'Create Project'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* Edit Modal */}
            {showEditModal && selectedProject && (
              <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
                <div className="bg-[var(--bg-card)] rounded-lg p-6 w-full max-w-md border border-white/10">
                  <h2 className="text-2xl font-bold mb-4">Edit Project</h2>
                  <form onSubmit={handleUpdate}>
                    <div className="mb-4">
                      <label className="block text-sm font-medium mb-2">
                        Project Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={editFormData.name}
                        onChange={(e) =>
                          setEditFormData({ ...editFormData, name: e.target.value })
                        }
                        className="w-full border border-white/10 rounded px-3 py-2 bg-[var(--bg-base)] text-[var(--text-primary)]"
                      />
                    </div>
                    <div className="mb-4">
                      <label className="block text-sm font-medium mb-2">
                        Description
                      </label>
                      <textarea
                        value={editFormData.description}
                        onChange={(e) =>
                          setEditFormData({ ...editFormData, description: e.target.value })
                        }
                        className="w-full border border-white/10 rounded px-3 py-2 bg-[var(--bg-base)] text-[var(--text-primary)]"
                        rows={3}
                      />
                    </div>
                    <div className="mb-4">
                      <label className="block text-sm font-medium mb-2">
                        Status *
                      </label>
                      <select
                        required
                        value={editFormData.status}
                        onChange={(e) =>
                          setEditFormData({ ...editFormData, status: e.target.value as any })
                        }
                        className="w-full border border-white/10 rounded px-3 py-2 bg-[var(--bg-base)] text-[var(--text-primary)]"
                      >
                        <option value="ACTIVE">Active</option>
                        <option value="ARCHIVED">Archived</option>
                        <option value="PENDING_APPROVAL">Pending Approval</option>
                      </select>
                    </div>
                    <div className="mb-4">
                      <label className="block text-sm font-medium mb-2">
                        Assign Manager
                      </label>
                      <select
                        onChange={async (e) => {
                          if (e.target.value && selectedProject.departmentId) {
                            await loadManagers(selectedProject.departmentId);
                            if (e.target.value) {
                              handleAssignManager(selectedProject.id, e.target.value);
                              e.target.value = '';
                            }
                          }
                        }}
                        className="w-full border border-white/10 rounded px-3 py-2 bg-[var(--bg-base)] text-[var(--text-primary)]"
                        disabled={!selectedProject.departmentId}
                      >
                        <option value="">Select Manager to Assign</option>
                        {managers.map((manager) => (
                          <option key={manager.id} value={manager.id}>
                            {manager.firstName} {manager.lastName} ({manager.employeeId})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex gap-2 justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setShowEditModal(false);
                          setSelectedProject(null);
                        }}
                        className="px-4 py-2 border border-white/10 rounded hover:bg-[var(--bg-base)] transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="px-4 py-2 bg-primary-600 text-white rounded hover:bg-primary-700 disabled:opacity-50 transition-colors"
                      >
                        {submitting ? 'Updating...' : 'Update Project'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>
    </ProtectedRoute>
  );
}

