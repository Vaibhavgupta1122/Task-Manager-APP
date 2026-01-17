'use client';

import ProtectedRoute from '@/components/ProtectedRoute';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import AnimatedBackground from '@/components/ui/AnimatedBackground';
import { useState, useEffect } from 'react';
import { projectsAPI, Project } from '@/lib/api';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/lib/store';
import { useToast } from '@/components/ui/Toast';

// Force dynamic rendering for this page (client-side only)
export const dynamic = 'force-dynamic';

interface ProjectWithDetails extends Project {
  departmentName?: string;
}

interface TeamMemberRequest {
  id: string;
  projectId: string;
  projectName: string;
  projectDescription?: string;
  projectStatus: string;
  managerId: string;
  managerName: string;
  managerEmail: string;
  approvalStatus: string;
  createdAt: string;
}

export default function ProjectApprovalsPage() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const { success: showSuccessToast, error: showErrorToast } = useToast();
  const [projects, setProjects] = useState<ProjectWithDetails[]>([]);
  const [teamRequests, setTeamRequests] = useState<TeamMemberRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingTeamRequests, setLoadingTeamRequests] = useState(true);
  const [approving, setApproving] = useState<string | null>(null);
  const [approvingTeamRequest, setApprovingTeamRequest] = useState<string | null>(null);

  useEffect(() => {
    loadPendingApprovals();
    loadPendingTeamRequests();
  }, []);

  const loadPendingApprovals = async () => {
    try {
      setLoading(true);
      const res = await projectsAPI.getPendingApprovals();
      setProjects(res.projects);
    } catch (error) {
      console.error('Error loading pending approvals:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadPendingTeamRequests = async () => {
    try {
      setLoadingTeamRequests(true);
      const res = await projectsAPI.getPendingTeamRequests();
      setTeamRequests(res.requests || []);
    } catch (error) {
      console.error('Error loading pending team requests:', error);
    } finally {
      setLoadingTeamRequests(false);
    }
  };

  const handleApproval = async (projectId: string, approved: boolean, remarks?: string) => {
    try {
      setApproving(projectId);
      await projectsAPI.approve(projectId, approved, remarks);
      await loadPendingApprovals();
      // Trigger a custom event to refresh sidebar badge count
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('projectApprovalUpdated'));
      }
      showSuccessToast(`Project ${approved ? 'approved' : 'rejected'} successfully!`, 'Success');
    } catch (error: any) {
      const errorMessage = error.response?.data?.detail || error.message || 'Failed to process approval';
      console.error('Error processing approval:', error);
      showErrorToast(errorMessage, 'Error');
    } finally {
      setApproving(null);
    }
  };

  const handleTeamRequestApproval = async (projectId: string, userId: string, approved: boolean, remarks?: string) => {
    try {
      setApprovingTeamRequest(`${projectId}-${userId}`);
      await projectsAPI.approveTeamMember(projectId, userId, approved, remarks);
      await loadPendingTeamRequests();
      showSuccessToast(`Project join request ${approved ? 'approved' : 'rejected'} successfully!`, 'Success');
    } catch (error: any) {
      const errorMessage = error.response?.data?.detail || error.message || 'Failed to process approval';
      console.error('Error processing team request approval:', error);
      showErrorToast(errorMessage, 'Error');
    } finally {
      setApprovingTeamRequest(null);
    }
  };

  if (loading || loadingTeamRequests) {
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
                <div>
                  <h1 className="text-3xl font-bold">Project Approval Inbox</h1>
                  <p className="text-[var(--text-secondary)] mt-2">
                    Review and approve project assignments and team join requests
                  </p>
                </div>
                <div className="flex gap-3">
                  {teamRequests.length > 0 && (
                    <div className="px-4 py-2 bg-blue-500/20 text-blue-400 rounded-lg font-semibold">
                      {teamRequests.length} Team Request{teamRequests.length !== 1 ? 's' : ''}
                    </div>
                  )}
                  {projects.length > 0 && (
                    <div className="px-4 py-2 bg-yellow-500/20 text-yellow-400 rounded-lg font-semibold">
                      {projects.length} Project{projects.length !== 1 ? 's' : ''} Pending
                    </div>
                  )}
                </div>
              </div>

              {/* Team Member Join Requests Section */}
              {teamRequests.length > 0 && (
                <div className="mb-8">
                  <h2 className="text-2xl font-bold mb-4">Team Join Requests</h2>
                  <p className="text-[var(--text-secondary)] mb-4">
                    You have been requested to join the following projects. Please approve or reject each request.
                  </p>
                  <div className="grid gap-4">
                    {teamRequests.map((request) => (
                      <div
                        key={request.id}
                        className="border border-blue-500/30 rounded-lg p-6 bg-[var(--bg-card)] hover:shadow-lg transition-shadow"
                      >
                        <div className="flex justify-between items-start gap-4">
                          <div className="flex-1">
                            <div className="flex items-center gap-3 mb-3">
                              <h3 className="text-xl font-semibold">{request.projectName}</h3>
                              <span className="px-3 py-1 rounded-full text-sm font-medium bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400">
                                JOIN REQUEST
                              </span>
                            </div>
                            {request.projectDescription && (
                              <p className="text-[var(--text-secondary)] mb-4">{request.projectDescription}</p>
                            )}
                            <div className="flex flex-wrap gap-4 text-sm text-[var(--text-secondary)]">
                              <span>
                                <span className="font-medium">Requested by:</span> {request.managerName}
                              </span>
                              <span>
                                <span className="font-medium">Requested on:</span> {new Date(request.createdAt).toLocaleDateString()}
                              </span>
                              <span>
                                <span className="font-medium">Project Status:</span> {request.projectStatus}
                              </span>
                            </div>
                          </div>
                          <div className="flex gap-2 flex-shrink-0">
                            <button
                              onClick={() => handleTeamRequestApproval(request.projectId, user?.id || '', true)}
                              disabled={approvingTeamRequest === `${request.projectId}-${user?.id}`}
                              className="bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 disabled:opacity-50 transition-colors font-medium"
                            >
                              {approvingTeamRequest === `${request.projectId}-${user?.id}` ? 'Processing...' : 'Approve'}
                            </button>
                            <button
                              onClick={() => handleTeamRequestApproval(request.projectId, user?.id || '', false)}
                              disabled={approvingTeamRequest === `${request.projectId}-${user?.id}`}
                              className="bg-red-600 text-white px-4 py-2 rounded-lg hover:bg-red-700 disabled:opacity-50 transition-colors font-medium"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Manager Project Approval Section */}
              <div>
                <h2 className="text-2xl font-bold mb-4">Project Assignment Approvals</h2>
                <p className="text-[var(--text-secondary)] mb-4">
                  Review and approve project assignments as a manager
                </p>

              {projects.length === 0 && teamRequests.length === 0 ? (
                <div className="text-center py-16">
                  <div className="inline-block p-6 bg-[var(--bg-card)] rounded-2xl border border-white/10">
                    <p className="text-xl text-[var(--text-secondary)] mb-2">
                      No pending approvals
                    </p>
                    <p className="text-sm text-[var(--text-muted)]">
                      All project assignments and team join requests have been reviewed.
                    </p>
                  </div>
                </div>
              ) : projects.length > 0 ? (
                <div className="grid gap-4">
                  {projects.map((project) => (
                    <div
                      key={project.id}
                      className="border border-white/10 rounded-lg p-6 bg-[var(--bg-card)] hover:shadow-lg transition-shadow"
                    >
                      <div className="flex justify-between items-start gap-4">
                        <div className="flex-1">
                          <div className="flex items-center gap-3 mb-3">
                            <h3 className="text-xl font-semibold">{project.name}</h3>
                            <span className="px-3 py-1 rounded-full text-sm font-medium bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400">
                              PENDING APPROVAL
                            </span>
                          </div>
                          {project.description && (
                            <p className="text-[var(--text-secondary)] mb-4">{project.description}</p>
                          )}
                          <div className="flex flex-wrap gap-4 text-sm text-[var(--text-secondary)]">
                            <span>
                              <span className="font-medium">Department:</span> {project.departmentName || project.department?.name || 'N/A'}
                            </span>
                            <span>
                              <span className="font-medium">Created:</span> {new Date(project.createdAt).toLocaleDateString()}
                            </span>
                            {project.createdBy && (
                              <span>
                                <span className="font-medium">By:</span> {project.createdBy.firstName} {project.createdBy.lastName}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex gap-2 flex-shrink-0">
                          <button
                            onClick={() => handleApproval(project.id, true)}
                            disabled={approving === project.id}
                            className="bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 disabled:opacity-50 transition-colors font-medium"
                          >
                            {approving === project.id ? 'Processing...' : 'Approve'}
                          </button>
                          <button
                            onClick={() => handleApproval(project.id, false)}
                            disabled={approving === project.id}
                            className="bg-red-600 text-white px-4 py-2 rounded-lg hover:bg-red-700 disabled:opacity-50 transition-colors font-medium"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
              </div>
            </div>
          </main>
        </div>
      </div>
    </ProtectedRoute>
  );
}

