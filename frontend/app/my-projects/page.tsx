'use client';

import ProtectedRoute from '@/components/ProtectedRoute';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import AnimatedBackground from '@/components/ui/AnimatedBackground';
import { useState, useEffect } from 'react';
import { projectsAPI, Project } from '@/lib/api';
import { useRouter } from 'next/navigation';

// Force dynamic rendering for this page (client-side only)
export const dynamic = 'force-dynamic';

export default function MyProjectsPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadProjects();
  }, []);

  const loadProjects = async () => {
    try {
      setLoading(true);
      // Use the my-projects endpoint which filters based on role:
      // - Project Management: Projects they created
      // - Managers: Projects they manage (approved)
      // - Employees: Projects they're assigned to
      const res = await projectsAPI.getMyProjects();
      setProjects(res.projects);
    } catch (error) {
      console.error('Error loading projects:', error);
    } finally {
      setLoading(false);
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
              <h1 className="text-3xl font-bold mb-6">My Working Projects</h1>

              {projects.length === 0 ? (
                <div className="text-center py-12 text-[var(--text-secondary)]">
                  You are not assigned to any active projects yet.
                </div>
              ) : (
                <div className="grid gap-4">
                  {projects.map((project) => (
                    <div
                      key={project.id}
                      className="border border-white/10 rounded-lg p-6 bg-[var(--bg-card)] hover:shadow-lg transition-shadow cursor-pointer"
                      onClick={() => router.push(`/projects/${project.id}`)}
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
                            onClick={(e) => {
                              e.stopPropagation();
                              router.push(`/projects/${project.id}`);
                            }}
                            className="px-3 py-1 bg-primary-600 text-white rounded hover:bg-primary-700 transition-colors text-sm"
                          >
                            Open Project
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </main>
        </div>
      </div>
    </ProtectedRoute>
  );
}

