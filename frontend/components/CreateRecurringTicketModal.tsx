'use client';

import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { X, Repeat, Calendar, Clock } from 'lucide-react';
import { ticketsAPI, usersAPI, projectsAPI, departmentsAPI, teamsAPI } from '@/lib/api';
import { User, Project } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { DEPARTMENTS, departmentRequiresTeams } from '@/lib/departments';
import Modal3D from './ui/Modal3D';
import Button3D from './ui/Button3D';

interface CreateRecurringTicketModalProps {
  isOpen?: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  projectId?: string;
  projectName?: string; // Optional project name passed from parent
}

const inputBase =
  'w-full rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-primary-300 focus:outline-none';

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

export default function CreateRecurringTicketModal({ isOpen = true, onClose, onSuccess, projectId, projectName: propProjectName }: CreateRecurringTicketModalProps) {
  const user = useAuthStore((state) => state.user);
  const [departmentsFromDB, setDepartmentsFromDB] = useState<Department[]>([]);
  const [allTeams, setAllTeams] = useState<Team[]>([]);
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [projectTeamMembers, setProjectTeamMembers] = useState<User[]>([]);
  const [projectTeamLoadFailed, setProjectTeamLoadFailed] = useState(false);
  // Initialize projectName from localStorage if available (for immediate display)
  const [projectName, setProjectName] = useState<string>(() => {
    if (projectId && projectId !== '') {
      return localStorage.getItem('board_selected_project_name') || '';
    }
    return '';
  });
  const [projects, setProjects] = useState<Project[]>([]);
  
  const [formData, setFormData] = useState({
    // Ticket template data
    title: '',
    description: '',
    employeeId: user?.employeeId || '',
    employeeName: `${user?.firstName || ''} ${user?.lastName || ''}`.trim(),
    site: user?.site || '',
    impact: 'INFORMATIONAL' as const,  // NEW: Impact instead of severity
    urgency: 'NORMAL' as const,        // NEW: Urgency instead of severity
    assignedUserId: '',
    assignedTeamId: '',
    departmentId: '',
    departmentCode: '',
    createdOnBehalfOfId: '',
    projectId: projectId !== undefined ? (projectId || '') : '',
    
    // Recurrence configuration
    recurrenceType: 'DAILY' as 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'CUSTOM',
    intervalValue: 1,
    startDate: new Date().toISOString().split('T')[0],
    startTime: '09:00',
    endDate: '',
    endCondition: 'never' as 'never' | 'after' | 'on',
    maxOccurrences: 10,
    endDateValue: '',
    customDaysOfWeek: [] as number[],
    customDayOfMonth: 1,
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  
  const roleName = user?.role?.name || '';
  const isManager = typeof roleName === 'string' && roleName.toLowerCase() === 'manager';
  const isCEO = typeof roleName === 'string' && roleName.toLowerCase() === 'ceo';

  const getDepartmentIdByCode = (code: string): string => {
    const dept = departmentsFromDB.find(d => d.code === code);
    return dept?.id || '';
  };

  // Get project name for creating virtual project teams
  // Priority: propProjectName > state projectName > localStorage > projects list > empty
  const selectedProject = projects.find(p => p.id === projectId);
  // Read from localStorage synchronously (works even if API fails)
  const savedProjectName = projectId && projectId !== '' ? localStorage.getItem('board_selected_project_name') : null;
  const currentProjectName = propProjectName || projectName || savedProjectName || selectedProject?.name || '';
  
  // Debug: Log project name resolution (remove in production)
  if (projectId && projectId !== '' && !currentProjectName) {
    console.warn('Project name not found:', { projectId, propProjectName, projectName, savedProjectName, selectedProject: selectedProject?.name });
  }

  // Filtered teams based on project team members (if project selected from board) or department
  // For AI Department ONLY: show virtual project teams (all AI projects when no project selected, or specific project when selected)
  // For DBA Department: show regular department teams (not virtual project teams)
  // For other departments: don't show teams at all
  const isAIDepartment = formData.departmentCode === 'AI' || formData.departmentCode === 'AI_DEPARTMENT';
  const isDBADepartment = formData.departmentCode === 'DB' || formData.departmentCode === 'DATABASE_ADMINISTRATOR';
  
  const filteredTeams = departmentRequiresTeams(undefined, formData.departmentCode)
    ? (isAIDepartment
      ? // AI Department: Show virtual project teams
        (projectId && projectId !== ''
          ? // When specific project is selected from board, show that project team + "All teams"
            (() => {
              // Read project name directly from all possible sources
              const teamProjectName = propProjectName || projectName || localStorage.getItem('board_selected_project_name') || selectedProject?.name || '';
              const teamName = teamProjectName ? `${teamProjectName} Team` : `Project Team`;
              
              // Return virtual project team + "All teams" option
              const virtualTeam = {
                id: `project-${projectId}`,
                name: teamName,
                departmentId: formData.departmentId || ''
              };
              
              const allTeamsOption = {
                id: 'all-teams',
                name: 'All teams',
                departmentId: formData.departmentId || ''
              };
              
              return [virtualTeam, allTeamsOption];
            })()
          : // When no project selected, show ALL AI Department projects as virtual teams
            (() => {
              // Get all AI Department projects
              const aiProjects = projects.filter(p => {
                // Match by department ID if available
                if (formData.departmentId && p.departmentId === formData.departmentId) {
                  return true;
                }
                // Match by department code
                if (formData.departmentCode === 'AI' && p.department?.code === 'AI') {
                  return true;
                }
                // Fallback: check if project department matches
                const projectDept = departmentsFromDB.find(d => d.id === p.departmentId);
                return projectDept?.code === 'AI';
              });
              
              // Create virtual teams for each AI project
              const virtualProjectTeams = aiProjects.map(project => ({
                id: `project-${project.id}`,
                name: `${project.name} Team`,
                departmentId: formData.departmentId || project.departmentId || ''
              }));
              
              // Add "All teams" option
              const allTeamsOption = {
                id: 'all-teams',
                name: 'All teams',
                departmentId: formData.departmentId || ''
              };
              
              return [allTeamsOption, ...virtualProjectTeams];
            })())
      : // DBA Department: Show regular department teams (not virtual project teams)
        (formData.departmentId || formData.departmentCode
        ? allTeams.filter(team => {
            // Match by department ID if available
            if (formData.departmentId && team.departmentId === formData.departmentId) {
              return true;
            }
            // If we have department code, try to match by finding department in DB
            if (formData.departmentCode) {
              const dept = departmentsFromDB.find(d => d.code === formData.departmentCode);
              return dept && team.departmentId === dept.id;
            }
            return false;
          })
        : []))
    : []; // For non-AI/DBA departments, return empty array (teams won't be shown)

  useEffect(() => {
    const loadProjectTeamMembers = async () => {
      // Determine which project to load team members for
      let targetProjectId = projectId;
      
      // If a virtual project team is selected (and no project from board), extract project ID from team ID
      if (!targetProjectId && formData.assignedTeamId?.startsWith('project-')) {
        targetProjectId = formData.assignedTeamId.replace('project-', '');
      }
      
      if (targetProjectId && targetProjectId !== '') {
        try {
          const { team } = await projectsAPI.getTeam(targetProjectId);
          const approvedMembers = team
            .filter((member: any) => member.approvalStatus === 'APPROVED')
            .map((member: any) => ({
              id: member.userId,
              firstName: member.firstName,
              lastName: member.lastName,
              email: member.email,
              employeeId: member.employeeId,
              site: member.site || '',
              departmentId: member.departmentId,
              teamId: member.teamId,
            }));
          setProjectTeamMembers(approvedMembers);
          setProjectTeamLoadFailed(false); // Reset failure flag on success
        } catch (error: any) {
          console.error('Failed to load project team members:', error);
          // If user doesn't have project access (403), gracefully fall back to department-based selection
          if (error?.response?.status === 403) {
            setProjectTeamLoadFailed(true);
            console.log('User does not have project access, falling back to department-based selection');
          } else {
            setProjectTeamLoadFailed(false);
          }
          setProjectTeamMembers([]);
        }
      } else {
        setProjectTeamMembers([]);
        setProjectTeamLoadFailed(false);
      }
    };
    
    if (isOpen && (projectId || formData.assignedTeamId?.startsWith('project-'))) {
      loadProjectTeamMembers();
    }
  }, [projectId, isOpen, formData.assignedTeamId]);

  // Helper function to filter users by department
  const filterUsersByDepartment = (users: User[]) => {
    if (!formData.departmentId && !formData.departmentCode) {
      return users;
    }
    
    return users.filter(u => {
      const userDeptId = u.department?.id || u.departmentId;
      const userDeptCode = (u.department?.code || '').toUpperCase();
      const selectedDeptCode = (formData.departmentCode || '').toUpperCase();
      
      if (formData.departmentId && userDeptId === formData.departmentId) {
        return true;
      }
      if (formData.departmentCode && userDeptCode === selectedDeptCode) {
        return true;
      }
      return false;
    });
  };

  // Filtered users based on project team (if project selected AND department requires teams) or team/department
  // When project is selected: show project team members (filtered by selected team if team is selected)
  // When no project: show department users (filtered by team if team is selected)
  const filteredUsers = projectId && projectId !== '' && departmentRequiresTeams(undefined, formData.departmentCode)
    ? // For AI/DBA departments with project selected: show project team members from the selected team
      (formData.assignedTeamId
        ? // Team selected: check which team is selected
          formData.assignedTeamId === `project-${projectId}`
            ? // Virtual project team selected: show project team members if loaded, otherwise fall back to department users
              projectTeamMembers.length > 0
              ? projectTeamMembers.filter(member => {
                  // For project team members, don't filter by department - show all team members
                  return true;
                })
              : // If project team members failed to load (403), show all department users
                filterUsersByDepartment(allUsers)
            : formData.assignedTeamId === 'all-teams'
            ? // "All teams" selected: show all users from the selected department
              filterUsersByDepartment(allUsers)
            : // Other team selected: show project team members if loaded, otherwise department users
              projectTeamMembers.length > 0
              ? projectTeamMembers.filter(member => {
                  // For project team members, don't filter by department - show all team members
                  return true;
                })
              : filterUsersByDepartment(allUsers)
        : // No team selected: show project team members if loaded, otherwise department users
          projectTeamMembers.length > 0
          ? projectTeamMembers.filter(member => {
              // For project team members, don't filter by department - show all team members
              return true;
            })
          : filterUsersByDepartment(allUsers))
    : projectId && projectId !== '' && !departmentRequiresTeams(undefined, formData.departmentCode)
    ? // For non-AI/DBA departments with project selected: show all department users (not just project team members)
      filterUsersByDepartment(allUsers)
    : formData.assignedTeamId
    ? // No project or project without team requirement: filter by team from all users
      allUsers.filter(u => {
        // Check both nested team object and direct teamId
        const userTeamId = u.team?.id || u.teamId;
        return userTeamId === formData.assignedTeamId;
      })
    : formData.departmentId || formData.departmentCode
    ? // Filter by department
      filterUsersByDepartment(allUsers)
    : allUsers;

  useEffect(() => {
    const loadData = async () => {
      try {
        const [
          usersResponse,
          departmentsRes,
          teamsRes,
          projectsResponse
        ] = await Promise.all([
          usersAPI.getAll().catch(() => ({ users: [] })),
          departmentsAPI.getAll().catch(() => ({ departments: [] })),
          teamsAPI.getAll().catch(() => ({ teams: [] })),
          projectsAPI.getMyProjects().catch(() => ({ projects: [] })),
        ]);
        
        const fetchedUsers = usersResponse?.users || usersResponse || [];
        setAllUsers(Array.isArray(fetchedUsers) ? fetchedUsers : []);
        
        const departments = departmentsRes?.departments || [];
        setDepartmentsFromDB(Array.isArray(departments) ? departments : []);
        
        const teams = teamsRes?.teams || [];
        setAllTeams(Array.isArray(teams) ? teams : []);
        
        // Extract projects safely - needed for AI Department virtual teams
        const fetchedProjects = projectsResponse?.projects || [];
        setProjects(Array.isArray(fetchedProjects) ? fetchedProjects : []);
      } catch (error) {
        console.error('Failed to load data:', error);
        setAllUsers([]);
        setDepartmentsFromDB([]);
        setAllTeams([]);
        setProjects([]);
      }
    };
    loadData();
  }, []);

  useEffect(() => {
    const loadProjectName = async () => {
      if (isOpen && projectId && projectId !== '') {
        try {
          // If project name is already provided via props, use it and skip API call
          if (propProjectName) {
            setProjectName(propProjectName);
            // Also save to localStorage for future use
            localStorage.setItem('board_selected_project_name', propProjectName);
            return;
          }
          
          // Check localStorage first (fastest, works even without API access)
          const savedProjectName = localStorage.getItem('board_selected_project_name');
          if (savedProjectName) {
            // If we have a saved name, use it immediately and verify/update in background
            setProjectName(savedProjectName);
            
            // Try to verify/update via API in background (don't block)
            projectsAPI.getById(projectId).then(({ project }) => {
              if (project?.name && project.name !== savedProjectName) {
                setProjectName(project.name);
                localStorage.setItem('board_selected_project_name', project.name);
                setProjects(prev => {
                  const exists = prev.find(p => p.id === projectId);
                  if (!exists) {
                    return [...prev, project as Project];
                  }
                  return prev;
                });
              }
            }).catch(() => {
              // If fetch fails (403), keep using saved name
            });
            return; // Exit early - we have a name from localStorage
          }
          
          // If no saved name, try to fetch it
          // First try to get project by ID (more reliable)
          try {
            const { project } = await projectsAPI.getById(projectId);
            if (project?.name) {
              setProjectName(project.name);
              // Save to localStorage for future use
              localStorage.setItem('board_selected_project_name', project.name);
              // Also add to projects list for consistency
              setProjects(prev => {
                const exists = prev.find(p => p.id === projectId);
                if (!exists) {
                  return [...prev, project as Project];
                }
                return prev;
              });
              return;
            }
          } catch (getByIdError: any) {
            // If getById fails (403), try getMyProjects as fallback
            console.log('Failed to get project by ID, trying getMyProjects:', getByIdError?.response?.status);
          }
          
          // Fallback: try getMyProjects
          try {
            const { projects: fetchedProjects } = await projectsAPI.getMyProjects();
            setProjects(fetchedProjects || []);
            const foundProject = fetchedProjects?.find(p => p.id === projectId);
            if (foundProject?.name) {
              setProjectName(foundProject.name);
              localStorage.setItem('board_selected_project_name', foundProject.name);
            } else {
              // Final fallback: Try to get project name from tickets
              // This works even if user doesn't have direct project access
              try {
                const { tickets: allTickets } = await ticketsAPI.getAll({ projectId });
                const ticketWithProject = allTickets?.find((t: any) => 
                  t.project?.id === projectId && t.project?.name
                );
                if (ticketWithProject?.project?.name) {
                  console.log('✅ Found project name from ticket:', ticketWithProject.project.name);
                  setProjectName(ticketWithProject.project.name);
                  localStorage.setItem('board_selected_project_name', ticketWithProject.project.name);
                }
              } catch (ticketError) {
                // If tickets API also fails, we'll use empty string (shows "Project Team")
                console.log('Could not fetch project name from tickets either');
              }
            }
          } catch (error) {
            // If both API calls fail, try tickets as final fallback
            try {
              const { tickets: allTickets } = await ticketsAPI.getAll({ projectId });
              const ticketWithProject = allTickets?.find((t: any) => 
                t.project?.id === projectId && t.project?.name
              );
              if (ticketWithProject?.project?.name) {
                console.log('✅ Found project name from ticket (fallback):', ticketWithProject.project.name);
                setProjectName(ticketWithProject.project.name);
                localStorage.setItem('board_selected_project_name', ticketWithProject.project.name);
              }
            } catch (ticketError) {
              console.log('Could not fetch project name from any source');
            }
          }
        } catch (error) {
          console.error('Failed to load projects:', error);
          setProjects([]);
          // Don't clear projectName - keep it if we had it from localStorage or before
        }
      } else {
        // Reset project name when no project selected
        setProjectName('');
        localStorage.removeItem('board_selected_project_name');
      }
    };
    
    if (isOpen && projectId && projectId !== '') {
      loadProjectName();
    } else {
      setProjectName('');
    }
  }, [projectId, isOpen, propProjectName]);

  const handleDayToggle = (day: number) => {
    setFormData(prev => {
      const days = prev.customDaysOfWeek || [];
      if (days.includes(day)) {
        return { ...prev, customDaysOfWeek: days.filter(d => d !== day) };
      } else {
        return { ...prev, customDaysOfWeek: [...days, day] };
      }
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      // Validate required fields
      if (!formData.title.trim()) {
        throw new Error('Title is required');
      }
      if (!formData.assignedUserId) {
        throw new Error('Assignee is required');
      }
      if (!formData.startDate) {
        throw new Error('Start date is required');
      }

      // Build start datetime
      const startDateTime = `${formData.startDate}T${formData.startTime}:00`;
      
      // Build end date if specified
      let endDateValue: string | undefined = undefined;
      if (formData.endCondition === 'on' && formData.endDateValue) {
        endDateValue = `${formData.endDateValue}T23:59:59`;
      } else if (formData.endCondition === 'after') {
        // Calculate end date based on max occurrences
        // This is approximate - actual end will be based on occurrences
        const start = new Date(startDateTime);
        const daysToAdd = formData.maxOccurrences * formData.intervalValue * (formData.recurrenceType === 'DAILY' ? 1 : formData.recurrenceType === 'WEEKLY' ? 7 : 30);
        const end = new Date(start);
        end.setDate(end.getDate() + daysToAdd);
        endDateValue = end.toISOString();
      }

      // CRITICAL FIX: Remove virtual team IDs before sending to backend
      let teamId: string | undefined = formData.assignedTeamId;
      if (teamId && (teamId.startsWith('project-') || teamId === 'all-teams')) {
        teamId = undefined; // Virtual team IDs don't exist in database
      }

      const recurringTicketData: any = {
        title: formData.title,
        description: formData.description,
        employeeId: formData.employeeId,
        employeeName: formData.employeeName,
        site: formData.site,
        impact: formData.impact || 'INFORMATIONAL',  // NEW: Use impact instead of severity
        urgency: formData.urgency || 'NORMAL',       // NEW: Use urgency instead of severity
        assignedUserId: formData.assignedUserId,
        assignedTeamId: teamId,
        departmentId: formData.departmentId || undefined,
        createdOnBehalfOfId: formData.createdOnBehalfOfId || undefined,
        projectId: projectId && projectId !== '' ? projectId : undefined,
        recurrenceType: formData.recurrenceType,
        intervalValue: formData.intervalValue,
        startDate: startDateTime,
        endDate: endDateValue,
        maxOccurrences: formData.endCondition === 'after' ? formData.maxOccurrences : undefined,
        timeOfDay: formData.startTime,
        customDaysOfWeek: formData.recurrenceType === 'WEEKLY' && formData.customDaysOfWeek.length > 0 ? formData.customDaysOfWeek : undefined,
        customDayOfMonth: formData.recurrenceType === 'MONTHLY' ? formData.customDayOfMonth : undefined,
      };

      await ticketsAPI.createRecurring(recurringTicketData);
      
      if (onSuccess) {
        onSuccess();
      }
      onClose();
    } catch (err: any) {
      setError(err.response?.data?.error || err.response?.data?.detail || err.message || 'Failed to create recurring ticket');
    } finally {
      setLoading(false);
    }
  };

  const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  return (
    <Modal3D
      isOpen={isOpen}
      onClose={onClose}
      title="Create Recurring Ticket"
      subtitle="Automated ticket generation"
      size="lg"
    >
      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto">
        {error && (
          <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50/60 px-4 py-3 text-sm text-rose-600 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
            {error}
          </div>
        )}

        <div className="grid gap-6 md:grid-cols-2">
          {/* Ticket Template Fields */}
          <div className="md:col-span-2">
            <h3 className="text-sm font-semibold uppercase tracking-[0.2em] text-[var(--text-primary)] mb-4 flex items-center gap-2">
              <Repeat className="w-4 h-4 text-primary-500" />
              Ticket Template
            </h3>
          </div>

          <div className="md:col-span-2">
            <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Title *
            </label>
            <input
              type="text"
              required
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              className={`${inputBase} mt-2`}
              placeholder="Task title (will be used for all generated tickets)"
            />
          </div>

          <div className="md:col-span-2">
            <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Description
            </label>
            <textarea
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              rows={3}
              className={`${inputBase} mt-2 min-h-[120px]`}
              placeholder="Task description"
            />
          </div>

          <div>
            <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Employee ID *
            </label>
            <input
              type="text"
              required
              value={formData.employeeId}
              onChange={(e) => setFormData({ ...formData, employeeId: e.target.value })}
              className={`${inputBase} mt-2`}
            />
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Employee Name *
            </label>
            <input
              type="text"
              required
              value={formData.employeeName}
              onChange={(e) => setFormData({ ...formData, employeeName: e.target.value })}
              className={`${inputBase} mt-2`}
            />
          </div>

          <div>
            <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Site *
            </label>
            <input
              type="text"
              required
              value={formData.site}
              onChange={(e) => setFormData({ ...formData, site: e.target.value })}
              className={`${inputBase} mt-2`}
            />
          </div>

          <div>
            <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Impact *
            </label>
            <select
              required
              value={formData.impact}
              onChange={(e) => setFormData({ ...formData, impact: e.target.value as any })}
              className={`${inputBase} mt-2`}
            >
              <option value="SERVICE_DOWN">Service Down - Critical service unavailable</option>
              <option value="MULTIPLE_USERS">Multiple Users - Affecting multiple people</option>
              <option value="SINGLE_USER">Single User - One person affected</option>
              <option value="INFORMATIONAL">Informational - Enhancement or question</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Urgency *
            </label>
            <select
              required
              value={formData.urgency}
              onChange={(e) => setFormData({ ...formData, urgency: e.target.value as any })}
              className={`${inputBase} mt-2`}
            >
              <option value="IMMEDIATE">Immediate - Needs attention right now</option>
              <option value="HIGH">High - Needs attention today</option>
              <option value="NORMAL">Normal - Can wait a few days</option>
              <option value="LOW">Low - Can wait indefinitely</option>
            </select>
          </div>

          {/* Assignment Hierarchy */}
          <div className="md:col-span-2">
            <div className="rounded-2xl border-2 border-primary-200/50 bg-primary-50/30 p-4 dark:border-primary-500/30 dark:bg-primary-500/10">
              <h3 className="mb-4 text-sm font-semibold uppercase tracking-[0.2em] text-[var(--text-primary)]">
                Assignment Hierarchy
              </h3>
              
               <div className={`grid gap-4 ${departmentRequiresTeams(undefined, formData.departmentCode) ? 'grid-cols-3' : 'grid-cols-2'}`}>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                    1. Department *
                  </label>
                  <select
                    required
                    value={formData.departmentCode}
                    onChange={(e) => {
                      const code = e.target.value;
                      const deptId = getDepartmentIdByCode(code);
                      // If project is selected and department requires teams, auto-select the virtual project team
                      const shouldAutoSelectProjectTeam = projectId && projectId !== '' && departmentRequiresTeams(undefined, code);
                      setFormData({ 
                        ...formData, 
                        departmentCode: code,
                        departmentId: deptId,
                        assignedTeamId: shouldAutoSelectProjectTeam ? `project-${projectId}` : '', // Auto-select project team if applicable
                        assignedUserId: ''
                      });
                    }}
                    className={`${inputBase} mt-2`}
                  >
                    <option value="">Select department...</option>
                    {DEPARTMENTS.map((dept) => (
                      <option key={dept.code} value={dept.code}>
                        {dept.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Only show Team dropdown for AI Department or Database Administrator */}
                {departmentRequiresTeams(undefined, formData.departmentCode) && (
                  <div>
                    <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                      2. Team
                    </label>
                    <select
                      value={formData.assignedTeamId || (projectId && projectId !== '' && filteredTeams.length > 0 ? filteredTeams[0].id : '')}
                      onChange={(e) => setFormData({ 
                        ...formData, 
                        assignedTeamId: e.target.value,
                        assignedUserId: ''
                      })}
                      disabled={
                        // Disable only if no department is selected
                        // When project access fails, we still allow selection from department teams
                        !formData.departmentId && !formData.departmentCode
                      }
                      className={`${inputBase} mt-2 disabled:opacity-50`}
                    >
                      {filteredTeams.length > 0 ? (
                        // Show all teams including "All teams" option, sorted alphabetically (All teams first)
                        [...filteredTeams].sort((a, b) => {
                          // "All teams" should always be first
                          if (a.name === 'All teams') return -1;
                          if (b.name === 'All teams') return 1;
                          // Sort other teams alphabetically
                          return a.name.localeCompare(b.name);
                        }).map((team) => (
                          <option key={team.id} value={team.id}>
                            {team.name}
                          </option>
                        ))
                      ) : (
                        // Fallback: show "All teams" option if no teams found
                        <option value="">All teams</option>
                      )}
                    </select>
                  </div>
                )}

                <div>
                  <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                    {departmentRequiresTeams(undefined, formData.departmentCode) ? '3. Assignee *' : '2. Assignee *'}
                  </label>
                  <select
                    required
                    value={formData.assignedUserId}
                    onChange={(e) => setFormData({ ...formData, assignedUserId: e.target.value })}
                    disabled={!formData.departmentId && !formData.departmentCode}
                    className={`${inputBase} mt-2 disabled:opacity-50`}
                  >
                    <option value="">Select user...</option>
                    {[...filteredUsers].sort((a, b) => {
                      const nameA = `${a.firstName} ${a.lastName}`.trim().toLowerCase();
                      const nameB = `${b.firstName} ${b.lastName}`.trim().toLowerCase();
                      return nameA.localeCompare(nameB);
                    }).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.firstName} {u.lastName} {u.employeeId ? `(${u.employeeId})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Recurrence Configuration */}
          <div className="md:col-span-2">
            <h3 className="text-sm font-semibold uppercase tracking-[0.2em] text-[var(--text-primary)] mb-4 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-primary-500" />
              Recurrence Settings
            </h3>
          </div>

          <div>
            <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Recurrence Type *
            </label>
            <select
              value={formData.recurrenceType}
              onChange={(e) => setFormData({ ...formData, recurrenceType: e.target.value as any })}
              className={`${inputBase} mt-2`}
            >
              <option value="DAILY">Daily</option>
              <option value="WEEKLY">Weekly</option>
              <option value="MONTHLY">Monthly</option>
              <option value="CUSTOM">Custom Interval</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Interval *
            </label>
            <input
              type="number"
              min="1"
              required
              value={formData.intervalValue}
              onChange={(e) => setFormData({ ...formData, intervalValue: parseInt(e.target.value) || 1 })}
              className={`${inputBase} mt-2`}
              placeholder="Every X"
            />
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {formData.recurrenceType === 'DAILY' && 'days'}
              {formData.recurrenceType === 'WEEKLY' && 'weeks'}
              {formData.recurrenceType === 'MONTHLY' && 'months'}
              {formData.recurrenceType === 'CUSTOM' && 'days'}
            </p>
          </div>

          {formData.recurrenceType === 'WEEKLY' && (
            <div className="md:col-span-2">
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Days of Week
              </label>
              <div className="mt-2 flex gap-2">
                {dayLabels.map((label, index) => (
                  <button
                    key={index}
                    type="button"
                    onClick={() => handleDayToggle(index)}
                    className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                      formData.customDaysOfWeek?.includes(index)
                        ? 'bg-primary-500 text-white'
                        : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:bg-[var(--bg-muted)]/80'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {formData.recurrenceType === 'MONTHLY' && (
            <div className="md:col-span-2">
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Day of Month *
              </label>
              <input
                type="number"
                min="1"
                max="31"
                required
                value={formData.customDayOfMonth}
                onChange={(e) => setFormData({ ...formData, customDayOfMonth: parseInt(e.target.value) || 1 })}
                className={`${inputBase} mt-2`}
              />
            </div>
          )}

          <div>
            <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Start Date *
            </label>
            <input
              type="date"
              required
              value={formData.startDate}
              onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
              className={`${inputBase} mt-2`}
              min={new Date().toISOString().split('T')[0]}
            />
          </div>

          <div>
            <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Time of Day
            </label>
            <input
              type="time"
              value={formData.startTime}
              onChange={(e) => setFormData({ ...formData, startTime: e.target.value })}
              className={`${inputBase} mt-2`}
            />
          </div>

          <div className="md:col-span-2">
            <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
              End Condition
            </label>
            <select
              value={formData.endCondition}
              onChange={(e) => setFormData({ ...formData, endCondition: e.target.value as any })}
              className={`${inputBase} mt-2`}
            >
              <option value="never">No end (infinite)</option>
              <option value="after">End after N occurrences</option>
              <option value="on">End on specific date</option>
            </select>
          </div>

          {formData.endCondition === 'after' && (
            <div className="md:col-span-2">
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Max Occurrences *
              </label>
              <input
                type="number"
                min="1"
                required
                value={formData.maxOccurrences}
                onChange={(e) => setFormData({ ...formData, maxOccurrences: parseInt(e.target.value) || 10 })}
                className={`${inputBase} mt-2`}
              />
            </div>
          )}

          {formData.endCondition === 'on' && (
            <div className="md:col-span-2">
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                End Date *
              </label>
              <input
                type="date"
                required
                value={formData.endDateValue}
                onChange={(e) => setFormData({ ...formData, endDateValue: e.target.value })}
                className={`${inputBase} mt-2`}
                min={formData.startDate}
              />
            </div>
          )}

          {projectId && projectId !== '' && (
            <div className="md:col-span-2">
              <div className="rounded-2xl border border-primary-200/50 bg-primary-50/30 p-3 dark:border-primary-500/30 dark:bg-primary-500/10">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)] mb-1">
                  Project
                </p>
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  {projects.find(p => p.id === projectId)?.name || 'Project from board'}
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button3D
            type="button"
            onClick={onClose}
            variant="secondary"
          >
            Cancel
          </Button3D>
          <Button3D
            type="submit"
            disabled={loading}
            variant="primary"
          >
            {loading ? 'Creating…' : 'Create Recurring Ticket'}
          </Button3D>
        </div>
      </form>
    </Modal3D>
  );
}

