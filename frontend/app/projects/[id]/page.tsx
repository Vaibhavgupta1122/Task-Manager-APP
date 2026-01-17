'use client';

import ProtectedRoute from '@/components/ProtectedRoute';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import AnimatedBackground from '@/components/ui/AnimatedBackground';
import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { projectsAPI, User, ProjectTeamMember, Project } from '@/lib/api';
import { formatISTDateOnly } from '@/lib/timezone';
import { useAuthStore } from '@/lib/store';

// Force dynamic rendering for this page (client-side only)
export const dynamic = 'force-dynamic';

export default function ProjectDetailPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = params.id as string;
  const { user } = useAuthStore();
  
  const [project, setProject] = useState<Project | null>(null);
  const [team, setTeam] = useState<ProjectTeamMember[]>([]);
  const [subordinates, setSubordinates] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddMember, setShowAddMember] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [isAddingMember, setIsAddingMember] = useState(false);

  useEffect(() => {
    if (projectId) {
      loadProjectData();
    }
  }, [projectId]);

  const loadProjectData = async () => {
    try {
      setLoading(true);
      const [projectRes, teamRes, subordinatesRes] = await Promise.all([
        projectsAPI.getById(projectId).catch(() => null),
        projectsAPI.getTeam(projectId),
        projectsAPI.getSubordinates(projectId).catch(() => ({ subordinates: [] })),
      ]);
      if (projectRes) setProject(projectRes.project);
      setTeam(teamRes.team);
      setSubordinates(subordinatesRes.subordinates || []);
    } catch (error) {
      console.error('Error loading project data:', error);
    } finally {
      setLoading(false);
    }
  };
  
  const handleAddMember = async () => {
    if (!selectedUserId || isAddingMember) return;
    
    setIsAddingMember(true);
    
    try {
      const response = await projectsAPI.addTeamMember(projectId, selectedUserId);
      setShowAddMember(false);
      setSelectedUserId('');
      
      // Reload project data to reflect changes
      await loadProjectData();
      
      // Show success message only if it's a new addition (not already exists)
      if (response && !response.already_exists) {
        // Optionally show success message (commented out to avoid popup spam)
        // alert('Team member added successfully!');
      }
    } catch (error: any) {
      console.error('Error adding team member:', error);
      
      // Always reload data first to check if member was actually added
      await loadProjectData();
      
      // Check if the error is a real error (not 2xx status)
      const status = error.response?.status;
      const isRealError = status && status >= 400 && status < 500;
      
      // Only show error alert if it's a genuine client error (400-499)
      // Server errors (500+) or network errors might indicate success with a failed response
      if (isRealError && status !== 409) { // 409 is conflict, which we handle gracefully
        const errorMessage = error.response?.data?.detail || error.message || 'Failed to add team member';
        // Don't show error if member was already added (handled by backend)
        if (!errorMessage.includes('already') && !errorMessage.includes('duplicate')) {
          // ENTERPRISE RULE: Show clear error message for approval-related errors
          if (errorMessage.includes('cannot create a team until') || errorMessage.includes('must be ACTIVE')) {
            alert(`⚠️ ${errorMessage}\n\nPlease approve the project assignment first from the Project Approval Inbox.`);
          } else {
            alert(errorMessage);
          }
        }
      }
    } finally {
      setIsAddingMember(false);
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (!confirm('Remove this team member?')) return;
    try {
      await projectsAPI.removeTeamMember(projectId, userId);
      await loadProjectData();
    } catch (error: any) {
      alert(error.response?.data?.detail || 'Failed to remove team member');
    }
  };

  // Check if user has permission to view the board
  const canViewBoard = () => {
    if (!user || !project) return false;
    
    // Check if user has CEO or Project Management role
    const userRole = String(user.role?.name || '').toUpperCase();
    if (userRole === 'CEO' || userRole === 'PROJECT MANAGEMENT' || userRole === 'HEAD OF OPERATIONS') {
      return true;
    }
    
    // Check if user is a manager of this project
    const isManager = project.managers?.some(
      (manager: any) => manager.managerId === user.id && manager.approvalStatus === 'APPROVED'
    );
    
    return isManager;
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
              {project && (
                <div className="mb-6 p-6 bg-[var(--bg-card)] border border-white/10 rounded-lg">
                  <h1 className="text-3xl font-bold mb-2">{project.name}</h1>
                  {project.description && (
                    <p className="text-[var(--text-secondary)] mb-4">{project.description}</p>
                  )}
                  <div className="flex gap-4 text-sm text-[var(--text-secondary)]">
                    <span>Department: {project.department?.name || 'N/A'}</span>
                    <span>
                      Created: {formatISTDateOnly(project.createdAt)}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex justify-between items-center mb-6">
                <h2 className="text-2xl font-bold">Project Team</h2>
                <div className="flex gap-2">
                  {/* ENTERPRISE RULE: Only show View Board button to Project Management role or project managers */}
                  {canViewBoard() && (
                    <button
                      onClick={() => router.push(`/projects/${projectId}/board`)}
                      className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition-colors"
                    >
                      View Board
                    </button>
                  )}
                  {/* ENTERPRISE RULE: Only show Add Team Member if project is ACTIVE and manager is APPROVED */}
                  {project?.status === 'ACTIVE' && 
                   project?.managers?.some((m: any) => m.approvalStatus === 'APPROVED') &&
                   subordinates.length > 0 && (
                    <button
                      onClick={() => setShowAddMember(true)}
                      className="bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 transition-colors"
                    >
                      Add Team Member
                    </button>
                  )}
                </div>
              </div>

              {/* ENTERPRISE RULE: Show warning if project is not approved or not active */}
              {project && (project.status !== 'ACTIVE' || !project.managers?.some((m: any) => m.approvalStatus === 'APPROVED')) && (
                <div className="mb-6 p-4 bg-yellow-500/20 border border-yellow-500/50 rounded-lg">
                  <p className="text-yellow-400 font-semibold mb-2">
                    ⚠️ Project Not Ready for Team Creation
                  </p>
                  <p className="text-sm text-yellow-300/80">
                    {project.status !== 'ACTIVE' 
                      ? `Project status is ${project.status}. Project must be ACTIVE to create teams.`
                      : 'Manager approval is pending. You cannot create a team until the project assignment is approved.'}
                  </p>
                  {project.status === 'PENDING_APPROVAL' && (
                    <p className="text-sm text-yellow-300/80 mt-2">
                      Please approve the project assignment first from the{' '}
                      <a href="/project-approvals" className="underline">Project Approval Inbox</a>.
                    </p>
                  )}
                </div>
              )}

              {team.length === 0 ? (
                <div className="text-center py-8 text-[var(--text-secondary)] bg-[var(--bg-card)] border border-white/10 rounded-lg">
                  {subordinates.length === 0 ? (
                    <>
                      <p className="mb-2">No team members in this project yet.</p>
                      <p className="text-sm">You don't have any subordinates to add to this project.</p>
                      <p className="text-sm mt-2">Only users reporting to you can be added to project teams.</p>
                    </>
                  ) : (
                    <>
                      <p className="mb-4">No team members yet. Create a team by adding your subordinates.</p>
                      <button
                        onClick={() => setShowAddMember(true)}
                        className="bg-primary-600 text-white px-4 py-2 rounded-lg hover:bg-primary-700 transition-colors"
                      >
                        Add Your First Team Member
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div className="grid gap-4">
                  {team.map((member) => {
                    const isPending = (member as any).approvalStatus === 'PENDING';
                    return (
                      <div
                        key={member.id}
                        className={`border rounded-lg p-4 bg-[var(--bg-card)] flex justify-between items-center hover:shadow-lg transition-shadow ${
                          isPending 
                            ? 'border-yellow-500/50 bg-yellow-500/10' 
                            : 'border-white/10'
                        }`}
                      >
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <h3 className="font-semibold text-lg">
                              {member.firstName} {member.lastName}
                            </h3>
                            {isPending && (
                              <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-yellow-500/20 text-yellow-400 border border-yellow-500/30">
                                PENDING APPROVAL
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-[var(--text-secondary)]">
                            {member.email} • {member.employeeId}
                          </p>
                          {member.departmentId && (
                            <p className="text-xs text-[var(--text-muted)] mt-1">
                              Department ID: {member.departmentId}
                            </p>
                          )}
                          {isPending && (
                            <p className="text-xs text-yellow-400 mt-2">
                              ⏳ Waiting for team member to approve the join request
                            </p>
                          )}
                        </div>
                        {!isPending && subordinates.length > 0 && (
                          <button
                            onClick={() => handleRemoveMember(member.userId)}
                            className="px-3 py-1 bg-red-600 text-white rounded hover:bg-red-700 transition-colors text-sm"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {showAddMember && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
                  <div className="bg-[var(--bg-card)] rounded-lg p-6 w-full max-w-md border border-white/10">
                    <h2 className="text-2xl font-bold mb-4">Add Team Member</h2>
                    <p className="text-sm text-[var(--text-secondary)] mb-4">
                      Select a subordinate to add to this project team
                    </p>
                    <div className="mb-4">
                      <label className="block text-sm font-medium mb-2">
                        Select Subordinate
                      </label>
                      <select
                        value={selectedUserId}
                        onChange={(e) => setSelectedUserId(e.target.value)}
                        className="w-full border border-white/10 rounded px-3 py-2 bg-[var(--bg-base)] text-[var(--text-primary)]"
                      >
                        <option value="">Select a subordinate</option>
                        {subordinates
                          .filter((s) => !team.some((t) => t.userId === s.id))
                          .map((sub) => (
                            <option key={sub.id} value={sub.id}>
                              {sub.firstName} {sub.lastName} ({sub.employeeId})
                            </option>
                          ))}
                      </select>
                    </div>
                    <div className="flex gap-2 justify-end">
                      <button
                        onClick={() => {
                          setShowAddMember(false);
                          setSelectedUserId('');
                        }}
                        className="px-4 py-2 border border-white/10 rounded hover:bg-[var(--bg-base)] transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleAddMember}
                        disabled={!selectedUserId || isAddingMember}
                        className="px-4 py-2 bg-green-600 text-white rounded hover:bg-green-700 disabled:opacity-50 transition-colors"
                      >
                        {isAddingMember ? 'Adding...' : 'Add Member'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </main>
        </div>
      </div>
    </ProtectedRoute>
  );
}

