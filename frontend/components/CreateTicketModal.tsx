'use client';

import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import { ticketsAPI, usersAPI, projectsAPI, departmentsAPI, teamsAPI } from '@/lib/api';
import { User, Project } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { DEPARTMENTS, departmentRequiresTeams } from '@/lib/departments';
import Modal3D from './ui/Modal3D';
import Button3D from './ui/Button3D';

interface CreateTicketModalProps {
  isOpen?: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  onSubmit?: (data: any) => void;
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


export default function CreateTicketModal({ isOpen = true, onClose, onSuccess, onSubmit, projectId, projectName: propProjectName }: CreateTicketModalProps) {
  const user = useAuthStore((state) => state.user);
  const [departmentsFromDB, setDepartmentsFromDB] = useState<Department[]>([]);
  const [allTeams, setAllTeams] = useState<Team[]>([]);
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [projectTeamMembers, setProjectTeamMembers] = useState<User[]>([]);
  const [projectTeamLoadFailed, setProjectTeamLoadFailed] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  // Initialize projectName from localStorage if available (for immediate display)
  const [projectName, setProjectName] = useState<string>(() => {
    if (projectId && projectId !== '') {
      const saved = localStorage.getItem('board_selected_project_name');
      return saved || '';
    }
    return '';
  });
  
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    employeeId: user?.employeeId || '',
    employeeName: `${user?.firstName || ''} ${user?.lastName || ''}`.trim(),
    site: user?.site || '',
    impact: 'INFORMATIONAL' as const,  // NEW: Impact level (replaces manual severity)
    urgency: 'NORMAL' as const,        // NEW: Urgency level (replaces manual severity)
    responseTime: '',
    resolution: '',
    ticketState: 'OPEN' as const,
    status: 'OPEN' as const,
    taskOwner: user?.id || '',
    createdOnBehalfOfId: '',
    departmentCode: '', // Store department code instead of ID initially
    departmentId: '',
    assignedTeamId: '',
    assignedUserId: '',
    projectId: projectId !== undefined ? (projectId || '') : '',
    isMultiOwner: false,
    ownerIds: [] as string[],
  });
  
  // Track whether "on behalf of" mode is enabled (UI helper)
  const [isOnBehalfMode, setIsOnBehalfMode] = useState(false);

  // Project is automatically set from board - no need to update formData
  // Empty string means "All Projects" selected, so no project for this ticket
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  
  const roleName = user?.role?.name || '';
  const isManager = typeof roleName === 'string' && roleName.toLowerCase() === 'manager';
  const isCEO = typeof roleName === 'string' && roleName.toLowerCase() === 'ceo';
  
  // Helper to get department ID from code (case-insensitive, handles both code formats)
  const getDepartmentIdByCode = (code: string): string => {
    if (!code) return '';
    const dept = departmentsFromDB.find(d =>
      (d.code || '').toUpperCase() === (code || '').toUpperCase() ||
      d.code === code
    );
    console.log('🔍 Looking up department by code:', {
      code,
      found: dept ? { id: dept.id, code: dept.code, name: dept.name } : null,
      totalDepartments: departmentsFromDB.length
    });
    return dept?.id || '';
  };

  // Project is automatically set from board selection if available
  // No manual project selection needed
  
  // Get project name for creating virtual project teams
  // Priority: propProjectName > state projectName > localStorage > projects list > empty
  const selectedProject = projects.find(p => p.id === projectId);
  // Read from localStorage synchronously on every render (works even if API fails)
  // This ensures we always have the latest value, even if state hasn't updated yet
  const savedProjectName = projectId && projectId !== '' ? localStorage.getItem('board_selected_project_name') : null;
  const currentProjectName = propProjectName || projectName || savedProjectName || selectedProject?.name || '';
  
  // Debug: Log project name resolution (remove in production)
  if (projectId && projectId !== '' && !currentProjectName) {
    console.warn('⚠️ Project name not found:', { 
      projectId, 
      propProjectName, 
      projectName, 
      savedProjectName, 
      selectedProjectName: selectedProject?.name,
      localStorageValue: localStorage.getItem('board_selected_project_name')
    });
  } else if (projectId && projectId !== '' && currentProjectName) {
    console.log('✅ Project name resolved:', currentProjectName, { 
      source: propProjectName ? 'prop' : projectName ? 'state' : savedProjectName ? 'localStorage' : 'selectedProject'
    });
  }

  // Filtered teams based on project team members (if project selected from board) or department
  // For AI Department ONLY: show virtual project teams (all AI projects when no project selected, or specific project when selected)
  // For DBA Department: show regular department teams (not virtual project teams)
  // For other departments: don't show teams at all
  const isAIDepartment = formData.departmentCode === 'AI' || formData.departmentCode === 'AI_DEPARTMENT';
  const isDBADepartment = formData.departmentCode === 'DB' || formData.departmentCode === 'DATABASE_ADMINISTRATOR';
  
  const filteredTeams = departmentRequiresTeams(undefined, formData.departmentCode)
    ? isAIDepartment
      ? // AI Department: Show virtual project teams for ALL projects
        (() => {
          // Create virtual teams for ALL projects (not filtered by department)
          const virtualProjectTeams = projects.map(project => ({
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
          
          console.log('🎯 Virtual project teams created:', {
            totalProjects: projects.length,
            virtualTeams: virtualProjectTeams.map(t => t.name),
            selectedProjectId: projectId
          });
          
          return [allTeamsOption, ...virtualProjectTeams];
        })()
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
          : [])
    : []; // For non-AI/DBA departments, return empty array (teams won't be shown)
  
  // Load project team members when project is selected from board
  useEffect(() => {
    const loadProjectTeamMembers = async () => {
      // If a project is selected from board, try to load team members for that project
      if (projectId && projectId !== '') {
        try {
          const { team } = await projectsAPI.getTeam(projectId);
          // Convert ProjectTeamMember to User format and filter only approved members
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
    
    if (isOpen && projectId) {
      loadProjectTeamMembers();
    }
  }, [projectId, isOpen]);

  // Load project team members when a virtual project team is selected from dropdown
  useEffect(() => {
    const loadVirtualProjectTeamMembers = async () => {
      const isVirtualProjectTeam = formData.assignedTeamId && formData.assignedTeamId.startsWith('project-');
      
      if (isVirtualProjectTeam) {
        const selectedProjectId = formData.assignedTeamId.replace('project-', '');
        
        // Don't reload if we already have the right project's team loaded
        if (selectedProjectId === projectId && projectTeamMembers.length > 0) {
          console.log('✅ Project team already loaded for this project');
          return;
        }
        
        try {
          console.log('🔄 Loading team members for virtual project team:', selectedProjectId);
          const { team } = await projectsAPI.getTeam(selectedProjectId);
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
          setProjectTeamLoadFailed(false);
          console.log('✅ Loaded', approvedMembers.length, 'approved project team members');
        } catch (error: any) {
          console.error('❌ Failed to load virtual project team members:', error);
          if (error?.response?.status === 403) {
            setProjectTeamLoadFailed(true);
          }
          setProjectTeamMembers([]);
        }
      } else if (formData.assignedTeamId === 'all-teams' || !formData.assignedTeamId) {
        // Clear project team members when "all teams" or no team selected
        if (!projectId) {
          // Only clear if there's no project context from the board
          setProjectTeamMembers([]);
          setProjectTeamLoadFailed(false);
        }
      }
    };
    
    if (isOpen && formData.assignedTeamId) {
      loadVirtualProjectTeamMembers();
    }
  }, [formData.assignedTeamId, isOpen, projectId, projectTeamMembers.length]);

  // Helper function to filter users by department
  const filterUsersByDepartment = (users: User[]) => {
    if (!formData.departmentId && !formData.departmentCode) {
      console.log('⚠️ No department selected for filtering');
      return users;
    }
    
    // Get the selected department from DB to ensure we have the correct ID and code
    const selectedDept = departmentsFromDB.find(d =>
      (formData.departmentId && d.id === formData.departmentId) ||
      (formData.departmentCode && (d.code || '').toUpperCase() === (formData.departmentCode || '').toUpperCase())
    );
    
    // Debug logging
    console.log('🔍 Filtering users by department:', {
      departmentId: formData.departmentId,
      departmentCode: formData.departmentCode,
      selectedDeptFromDB: selectedDept ? { id: selectedDept.id, code: selectedDept.code, name: selectedDept.name } : null,
      totalUsers: users.length,
      departmentsFromDB: departmentsFromDB.length,
      sampleUsers: users.slice(0, 3).map((u: User) => ({
        id: u.id,
        name: `${u.firstName} ${u.lastName}`,
        departmentId: u.department?.id || u.departmentId,
        departmentCode: u.department?.code,
        hasDepartment: !!u.department,
        hasDepartmentId: !!u.departmentId
      }))
    });
    
    // If we found the department in DB, use its ID and code for matching
    const targetDeptId = selectedDept?.id || formData.departmentId;
    const targetDeptCode = (selectedDept?.code || formData.departmentCode || '').toUpperCase();
    
    const filtered = users.filter((u: User) => {
      // Get user's department info
      const userDeptId = u.department?.id || u.departmentId;
      const userDeptCode = (u.department?.code || '').toUpperCase();
      
      // Match by department ID (most reliable)
      if (targetDeptId && userDeptId && userDeptId === targetDeptId) {
        return true;
      }
      
      // Match by department code (case-insensitive)
      if (targetDeptCode && userDeptCode && userDeptCode === targetDeptCode) {
        return true;
      }
      
      // If user has departmentId but we only have code, look up the department
      if (targetDeptCode && userDeptId && !userDeptCode) {
        const userDept = departmentsFromDB.find(d => d.id === userDeptId);
        if (userDept && (userDept.code || '').toUpperCase() === targetDeptCode) {
          return true;
        }
      }

      // If user has departmentCode but we only have ID, match by ID
      if (targetDeptId && userDeptCode && !userDeptId) {
        const userDept = departmentsFromDB.find(d => (d.code || '').toUpperCase() === userDeptCode);
        if (userDept && userDept.id === targetDeptId) {
          return true;
        }
      }
      
      return false;
    });
    
    console.log('✅ Filtered users result:', {
      filteredCount: filtered.length,
      targetDeptId,
      targetDeptCode,
      sampleFilteredUsers: filtered.slice(0, 3).map((u: User) => ({
        id: u.id,
        name: `${u.firstName} ${u.lastName}`,
        departmentId: u.department?.id || u.departmentId,
        departmentCode: u.department?.code
      }))
    });
    
    return filtered;
  };

  // CORE PRINCIPLE: Project access does NOT control ticket assignment.
  // Always show all users from the selected department, regardless of project membership.
  // Projects are optional context, never a permission wall for ticket assignment.
  
  // Filtered users: Always show all users from selected department
  // Team filtering is optional (for departments that use teams)
  const filteredUsers = useMemo(() => {
    // Check if this is a virtual project team (for AI department)
    const isVirtualProjectTeam = formData.assignedTeamId && formData.assignedTeamId.startsWith('project-');
    
    if (isVirtualProjectTeam) {
      // Virtual project team selected: filter by project membership
      // Extract project ID from virtual team ID (format: "project-{uuid}")
      const projectIdFromTeam = formData.assignedTeamId.replace('project-', '');
      
      console.log('🎯 Filtering by virtual project team:', {
        teamId: formData.assignedTeamId,
        projectId: projectIdFromTeam,
        projectTeamMembers: projectTeamMembers.length
      });
      
      // If we have project team members loaded, use them
      if (projectTeamMembers.length > 0) {
        // Filter to only show project team members from the selected department
        const deptUsers = filterUsersByDepartment(allUsers);
        const projectMemberIds = new Set(projectTeamMembers.map((m: User) => m.id));
        return deptUsers.filter((u: User) => projectMemberIds.has(u.id));
      } else {
        // Fallback: show all department users if project team not loaded
        console.warn('⚠️ Project team members not loaded, showing all department users');
        return filterUsersByDepartment(allUsers);
      }
    } else if (formData.assignedTeamId && formData.assignedTeamId !== 'all-teams') {
      // Real team selected: filter by team AND department
      return allUsers.filter((u: User) => {
        const userTeamId = u.team?.id || u.teamId;
        const matchesTeam = userTeamId === formData.assignedTeamId;
        if (!matchesTeam) return false;
        
        // Also verify user is from selected department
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
    } else if (formData.departmentId || formData.departmentCode) {
      // No team selected or "all teams" selected: show all department users
      return filterUsersByDepartment(allUsers);
    } else {
      return allUsers;
    }
  }, [formData.departmentId, formData.departmentCode, formData.assignedTeamId, allUsers, departmentsFromDB, projectTeamMembers]);

  // Debug: Log filteredUsers changes
  useEffect(() => {
    console.log('👥 Filtered users updated:', {
      count: filteredUsers.length,
      departmentId: formData.departmentId,
      departmentCode: formData.departmentCode,
      assignedTeamId: formData.assignedTeamId,
      totalUsers: allUsers.length,
      sampleUsers: filteredUsers.slice(0, 3).map((u: User) => ({
        name: `${u.firstName} ${u.lastName}`,
        departmentId: u.department?.id || u.departmentId,
        departmentCode: u.department?.code
      }))
    });
  }, [filteredUsers, formData.departmentId, formData.departmentCode, allUsers.length]);

  useEffect(() => {
    const loadData = async () => {
      const startTime = performance.now();
      console.log('🔄 Loading data for Create Ticket modal...');
      
      try {
        // Time each API call individually
        const t1 = performance.now();
        const [
          usersResponse,
          departmentsRes,
          teamsRes,
          projectsResponse
        ] = await Promise.all([
          (async () => {
            const start = performance.now();
            const result = await usersAPI.getAll().catch((err) => {
              console.error('❌ Failed to load users:', err);
              return { users: [] };
            });
            console.log(`  ⏱️ Users loaded in ${(performance.now() - start).toFixed(0)}ms`);
            return result;
          })(),
          (async () => {
            const start = performance.now();
            const result = await departmentsAPI.getAll().catch((err) => {
              console.error('❌ Failed to load departments:', err);
              return { departments: [] };
            });
            console.log(`  ⏱️ Departments loaded in ${(performance.now() - start).toFixed(0)}ms`);
            return result;
          })(),
          (async () => {
            const start = performance.now();
            const result = await teamsAPI.getAll().catch((err) => {
              console.error('❌ Failed to load teams:', err);
              return { teams: [] };
            });
            console.log(`  ⏱️ Teams loaded in ${(performance.now() - start).toFixed(0)}ms`);
            return result;
          })(),
          (async () => {
            const start = performance.now();
            const result = await projectsAPI.getMyProjects().catch((err) => {
              console.error('❌ Failed to load projects:', err);
              return { projects: [] };
            });
            console.log(`  ⏱️ Projects loaded in ${(performance.now() - start).toFixed(0)}ms`);
            return result;
          })(),
        ]);
        
        const loadTime = performance.now() - startTime;
        console.log(`⚡ Total data load time: ${loadTime.toFixed(0)}ms`);
        
        console.log('📦 Raw API responses:', {
          usersResponse,
          departmentsRes,
          teamsRes,
          projectsResponse
        });
        
        // Extract users from response (handle both { users: [...] } and direct array)
        let fetchedUsers = [];
        if (Array.isArray(usersResponse)) {
          fetchedUsers = usersResponse;
        } else if (usersResponse?.users && Array.isArray(usersResponse.users)) {
          fetchedUsers = usersResponse.users;
        } else if ((usersResponse as any)?.data?.users && Array.isArray((usersResponse as any).data.users)) {
          fetchedUsers = (usersResponse as any).data.users;
        }
        
        console.log('👥 Extracted users:', {
          count: fetchedUsers.length,
          sample: fetchedUsers.slice(0, 3).map((u: User) => ({
            id: u.id,
            name: `${u.firstName} ${u.lastName}`,
            departmentId: u.departmentId,
            department: u.department
          }))
        });
        
        setAllUsers(fetchedUsers);
        
        // Extract departments safely
        let departments = [];
        if (Array.isArray(departmentsRes)) {
          departments = departmentsRes;
        } else if (departmentsRes?.departments && Array.isArray(departmentsRes.departments)) {
          departments = departmentsRes.departments;
        } else if ((departmentsRes as any)?.data?.departments && Array.isArray((departmentsRes as any).data.departments)) {
          departments = (departmentsRes as any).data.departments;
        }
        
        console.log('🏢 Extracted departments:', {
          count: departments.length,
          all: departments.map((d: Department) => ({ id: d.id, code: d.code, name: d.name }))
        });
        
        setDepartmentsFromDB(departments);
        
        // Extract teams safely
        let teams = [];
        if (Array.isArray(teamsRes)) {
          teams = teamsRes;
        } else if (teamsRes?.teams && Array.isArray(teamsRes.teams)) {
          teams = teamsRes.teams;
        } else if ((teamsRes as any)?.data?.teams && Array.isArray((teamsRes as any).data.teams)) {
          teams = (teamsRes as any).data.teams;
        }
        
        setAllTeams(teams);
        
        // Extract projects safely - needed for AI Department virtual teams
        let fetchedProjects = [];
        if (Array.isArray(projectsResponse)) {
          fetchedProjects = projectsResponse;
        } else if (projectsResponse?.projects && Array.isArray(projectsResponse.projects)) {
          fetchedProjects = projectsResponse.projects;
        } else if ((projectsResponse as any)?.data?.projects && Array.isArray((projectsResponse as any).data.projects)) {
          fetchedProjects = (projectsResponse as any).data.projects;
        }
        
        setProjects(fetchedProjects);
        
        console.log('✅ Data loaded successfully:', {
          users: fetchedUsers.length,
          departments: departments.length,
          teams: teams.length,
          projects: fetchedProjects.length
        });
        
      } catch (error) {
        console.error('❌ Failed to load data:', error);
        // Set empty arrays on error to prevent undefined errors
        setAllUsers([]);
        setDepartmentsFromDB([]);
        setAllTeams([]);
        setProjects([]);
      }
    };
    
    if (isOpen) {
      loadData();
    }
  }, [isOpen]);

  // Load project name for display if projectId is provided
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
          // Don't clear projectName - keep it if we had it from localStorage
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    
    // Validate multi-owner mode
    if (formData.isMultiOwner && formData.ownerIds.length === 0) {
      setError('Please add at least one owner when multi-owner mode is enabled');
      return;
    }
    
    setLoading(true);

    try {
      const ticketData: any = {
        ...formData,
      };
      
      // Remove UI-only fields
      delete ticketData.departmentCode;
      
      // If projectId was passed from board, use it automatically
      // Otherwise, don't include projectId (ticket will be created without project)
      if (projectId && projectId !== '') {
        ticketData.projectId = projectId;
      } else {
        // No project selected on board - ticket created without project
        delete ticketData.projectId;
      }
      
      // CRITICAL FIX: Remove virtual team IDs before sending to backend
      // Virtual team IDs (project-xxx, all-teams) are frontend-only concepts
      // Backend expects real team IDs from the teams table or null
      if (ticketData.assignedTeamId) {
        const isVirtualTeam = 
          ticketData.assignedTeamId.startsWith('project-') || 
          ticketData.assignedTeamId === 'all-teams';
        
        if (isVirtualTeam) {
          // Remove virtual team ID - backend doesn't need it
          // The projectId already provides context for project-based tickets
          delete ticketData.assignedTeamId;
        }
      }
      
      // Handle multi-owner and on-behalf-of logic
      // If multi-owner is disabled, remove ownerIds (backend will use default logic)
      if (!formData.isMultiOwner) {
        delete ticketData.ownerIds;
      }
      
      // If on-behalf mode is disabled, clear createdOnBehalfOfId
      if (!isOnBehalfMode) {
        ticketData.createdOnBehalfOfId = '';
      }
      
      if (onSubmit) {
        await onSubmit(ticketData);
      } else {
        await ticketsAPI.create(ticketData);
        if (onSuccess) {
          onSuccess();
        }
      }
      onClose();
    } catch (err: any) {
      setError(err.response?.data?.error || err.response?.data?.detail || 'Failed to create ticket');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal3D
      isOpen={isOpen}
      onClose={onClose}
      title="Create ticket"
      subtitle="New ticket"
      size="lg"
    >

      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto">
          {error && (
            <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50/60 px-4 py-3 text-sm text-rose-600 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
              {error}
            </div>
          )}

          <div className="grid gap-6 md:grid-cols-2">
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
                placeholder="Short summary of the request"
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
                placeholder="Add detailed description, context, constraints, dependencies..."
              />
            </div>

            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Employee ID * {isOnBehalfMode && <span className="text-amber-500 normal-case text-[10px]">(Auto-filled)</span>}
              </label>
              <input
                type="text"
                required
                value={formData.employeeId}
                onChange={(e) => setFormData({ ...formData, employeeId: e.target.value })}
                className={`${inputBase} mt-2 ${isOnBehalfMode ? 'bg-amber-50/50 dark:bg-amber-900/20 cursor-not-allowed' : ''}`}
                readOnly={isOnBehalfMode}
              />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Employee Name * {isOnBehalfMode && <span className="text-amber-500 normal-case text-[10px]">(Auto-filled)</span>}
              </label>
              <input
                type="text"
                required
                value={formData.employeeName}
                onChange={(e) => setFormData({ ...formData, employeeName: e.target.value })}
                className={`${inputBase} mt-2 ${isOnBehalfMode ? 'bg-amber-50/50 dark:bg-amber-900/20 cursor-not-allowed' : ''}`}
                readOnly={isOnBehalfMode}
              />
            </div>

            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                Site * {isOnBehalfMode && <span className="text-amber-500 normal-case text-[10px]">(Auto-filled)</span>}
              </label>
              <input
                type="text"
                required
                value={formData.site}
                onChange={(e) => setFormData({ ...formData, site: e.target.value })}
                className={`${inputBase} mt-2 ${isOnBehalfMode ? 'bg-amber-50/50 dark:bg-amber-900/20 cursor-not-allowed' : ''}`}
                readOnly={isOnBehalfMode}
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


            {/* Create On Behalf Of - Optional Feature 1 */}
            <div className="md:col-span-2">
              <div className="rounded-2xl border-2 border-amber-200/50 bg-amber-50/30 p-4 dark:border-amber-500/30 dark:bg-amber-500/10">
                <div className="flex items-center gap-2 mb-3">
                    <input
                      type="checkbox"
                      id="isOnBehalfMode"
                      checked={isOnBehalfMode}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setIsOnBehalfMode(checked);
                        if (!checked) {
                          // Reset to logged-in user's info when disabling on-behalf mode
                          setFormData({ 
                            ...formData, 
                            createdOnBehalfOfId: '',
                            employeeId: user?.employeeId || '',
                            employeeName: `${user?.firstName || ''} ${user?.lastName || ''}`.trim(),
                            site: user?.site || ''
                          });
                        }
                      }}
                      className="w-4 h-4 rounded border-amber-300 text-amber-600 focus:ring-amber-500 focus:ring-offset-0 focus:ring-2"
                    />
                  <label 
                    htmlFor="isOnBehalfMode" 
                    className="text-sm font-semibold text-[var(--text-primary)] cursor-pointer"
                  >
                    Create ticket on behalf of someone else
                  </label>
                </div>
                {isOnBehalfMode && (
                  <div>
                    <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                      Select Employee
                    </label>
                    <select
                      value={formData.createdOnBehalfOfId}
                      onChange={(e) => {
                        const selectedUserId = e.target.value;
                        const selectedUser = allUsers.find(u => u.id === selectedUserId);
                        
                        if (selectedUser) {
                          // Update employee info to reflect the selected user
                          setFormData({ 
                            ...formData, 
                            createdOnBehalfOfId: selectedUserId,
                            employeeId: selectedUser.employeeId || '',
                            employeeName: `${selectedUser.firstName} ${selectedUser.lastName}`.trim(),
                            site: selectedUser.site || formData.site
                          });
                        } else {
                          // Reset to logged-in user's info
                          setFormData({ 
                            ...formData, 
                            createdOnBehalfOfId: '',
                            employeeId: user?.employeeId || '',
                            employeeName: `${user?.firstName || ''} ${user?.lastName || ''}`.trim(),
                            site: user?.site || ''
                          });
                        }
                      }}
                      className={`${inputBase} mt-2`}
                      required={isOnBehalfMode}
                    >
                      <option value="">Select employee...</option>
                      {[...allUsers].sort((a, b) => {
                        const nameA = `${a.firstName} ${a.lastName}`.trim().toLowerCase();
                        const nameB = `${b.firstName} ${b.lastName}`.trim().toLowerCase();
                        return nameA.localeCompare(nameB);
                      }).map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.firstName} {u.lastName} ({u.employeeId})
                        </option>
                      ))}
                    </select>
                    {formData.createdOnBehalfOfId && (
                      <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                        This ticket will be created for {allUsers.find(u => u.id === formData.createdOnBehalfOfId)?.firstName} {allUsers.find(u => u.id === formData.createdOnBehalfOfId)?.lastName}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Multiple Owners - Optional Feature 2 */}
            <div className="md:col-span-2">
              <div className="rounded-2xl border-2 border-purple-200/50 bg-purple-50/30 p-4 dark:border-purple-500/30 dark:bg-purple-500/10">
                <div className="flex items-center gap-2 mb-3">
                  <input
                    type="checkbox"
                    id="isMultiOwner"
                    checked={formData.isMultiOwner}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setFormData({ 
                        ...formData, 
                        isMultiOwner: checked,
                        ownerIds: checked ? [] : []
                      });
                    }}
                    className="w-4 h-4 rounded border-purple-300 text-purple-600 focus:ring-purple-500 focus:ring-offset-0 focus:ring-2"
                  />
                  <label 
                    htmlFor="isMultiOwner" 
                    className="text-sm font-semibold text-[var(--text-primary)] cursor-pointer"
                  >
                    This ticket has multiple owners
                  </label>
                </div>
                {formData.isMultiOwner && (
                  <div>
                    <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)] mb-2 block">
                      Select Owners *
                    </label>
                    <div className="space-y-2">
                      {formData.ownerIds.map((ownerId, index) => {
                        const owner = allUsers.find(u => u.id === ownerId);
                        return (
                          <div key={index} className="flex items-center gap-2 bg-[var(--bg-card)] p-2 rounded-lg border border-[var(--border-soft)]">
                            <div className="flex-1">
                              <span className="text-sm font-medium text-[var(--text-primary)]">
                                {owner ? `${owner.firstName} ${owner.lastName}` : 'Unknown'}
                              </span>
                              <span className="text-xs text-[var(--text-muted)] ml-2">
                                {owner?.employeeId ? `(${owner.employeeId})` : ''}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const newOwnerIds = formData.ownerIds.filter((_, i) => i !== index);
                                setFormData({ ...formData, ownerIds: newOwnerIds });
                              }}
                              className="text-rose-500 hover:text-rose-700 p-1"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        );
                      })}
                      <select
                        value=""
                        onChange={(e) => {
                          if (e.target.value && !formData.ownerIds.includes(e.target.value)) {
                            setFormData({ 
                              ...formData, 
                              ownerIds: [...formData.ownerIds, e.target.value]
                            });
                          }
                        }}
                        className={`${inputBase}`}
                      >
                        <option value="">+ Add Owner</option>
                        {[...allUsers]
                          .filter(u => !formData.ownerIds.includes(u.id))
                          .sort((a, b) => {
                            const nameA = `${a.firstName} ${a.lastName}`.trim().toLowerCase();
                            const nameB = `${b.firstName} ${b.lastName}`.trim().toLowerCase();
                            return nameA.localeCompare(nameB);
                          })
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.firstName} {u.lastName} ({u.employeeId})
                            </option>
                          ))}
                      </select>
                    </div>
                    {formData.ownerIds.length === 0 && (
                      <p className="mt-2 text-xs text-rose-500">
                        Please add at least one owner
                      </p>
                    )}
                    {formData.ownerIds.length > 0 && (
                      <p className="mt-2 text-xs text-purple-600 dark:text-purple-400">
                        {formData.ownerIds.length} owner{formData.ownerIds.length !== 1 ? 's' : ''} selected
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Priority Automation Info */}
            <div className="md:col-span-2">
              <div className="rounded-2xl border border-blue-200/50 bg-blue-50/30 p-3 dark:border-blue-500/30 dark:bg-blue-500/10">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-blue-600 dark:text-blue-400 mb-1">
                  ⚡ Priority Auto-Assignment
                </p>
                <p className="text-sm text-[var(--text-primary)]">
                  Priority (P1-P4) will be automatically calculated based on the <strong>Impact</strong> and <strong>Urgency</strong> you select above.
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  This prevents "everyone choosing P1" and ensures fair priority assignment.
                </p>
              </div>
            </div>

            {/* Project is automatically set from board selection - show info if project selected */}
            {projectId && projectId !== '' && (
              <div className="md:col-span-2">
                <div className="rounded-2xl border border-primary-200/50 bg-primary-50/30 p-3 dark:border-primary-500/30 dark:bg-primary-500/10">
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)] mb-1">
                    Project
                  </p>
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    {projects.find(p => p.id === projectId)?.name || 'Project from board'}
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    This ticket will be created for the project selected on the board.
                  </p>
                </div>
              </div>
            )}

            {/* Cascading Dropdowns: Department → Team → User */}
            <div className="md:col-span-2">
              <div className="rounded-2xl border-2 border-primary-200/50 bg-primary-50/30 p-4 dark:border-primary-500/30 dark:bg-primary-500/10">
                <h3 className="mb-4 text-sm font-semibold uppercase tracking-[0.2em] text-[var(--text-primary)]">
                  Assignment Hierarchy
                </h3>
                
                <div className="grid grid-cols-1 sm:grid-cols-3 items-start gap-3">
                  {/* Department Field - Column 1 */}
                  <div className="flex flex-col w-full min-w-0">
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
                        
                        console.log('📝 Department selected:', {
                          code,
                          deptId,
                          departmentsFromDB: departmentsFromDB.length,
                          allUsers: allUsers.length,
                          shouldAutoSelectProjectTeam
                        });
                        
                        setFormData({ 
                          ...formData, 
                          departmentCode: code,
                          departmentId: deptId,
                          assignedTeamId: shouldAutoSelectProjectTeam ? `project-${projectId}` : '', // Auto-select project team if applicable
                          assignedUserId: ''  // Reset user when department changes
                          // Keep projectId from board - don't reset it
                        });
                      }}
                      className={`${inputBase} mt-2`}
                    >
                      <option value="">Select department...</option>
                      {departmentsFromDB.length > 0 ? (
                        // Use departments from database for exact matching
                        departmentsFromDB
                          .sort((a, b) => a.name.localeCompare(b.name))
                          .map((dept) => (
                            <option key={dept.id} value={dept.code}>
                              {dept.name}
                            </option>
                          ))
                      ) : (
                        // Fallback to hardcoded departments if database not loaded
                        DEPARTMENTS.map((dept) => (
                          <option key={dept.code} value={dept.code}>
                            {dept.label}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  {/* Team Field - Column 2 - Only visible for AI/DBA departments */}
                  <div className={`flex flex-col w-full min-w-0 ${!departmentRequiresTeams(undefined, formData.departmentCode) ? 'hidden' : ''}`}>
                    <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                      2. Team
                      {projectId && projectId !== '' && (
                        <span className="ml-2 text-xs font-normal normal-case text-[var(--text-secondary)]">
                          (Project Teams)
                        </span>
                      )}
                    </label>
                    <select
                      value={formData.assignedTeamId || (projectId && projectId !== '' && filteredTeams.length > 0 ? filteredTeams[0].id : '')}
                      onChange={(e) => setFormData({ 
                        ...formData, 
                        assignedTeamId: e.target.value,
                        assignedUserId: '' // Reset user when team changes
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
                    {projectId && projectId !== '' && departmentRequiresTeams(undefined, formData.departmentCode) && projectTeamMembers.length === 0 && (
                      <p className="mt-1 text-xs text-amber-500">Loading project teams...</p>
                    )}
                    {projectId && projectId !== '' && departmentRequiresTeams(undefined, formData.departmentCode) && projectTeamLoadFailed && (
                      <p className="mt-1 text-xs text-[var(--text-muted)]">No project access - showing department teams</p>
                    )}
                    {projectId && projectId !== '' && departmentRequiresTeams(undefined, formData.departmentCode) && projectTeamMembers.length > 0 && filteredTeams.length === 0 && (
                      <p className="mt-1 text-xs text-[var(--text-muted)]">No teams found in this project for selected department</p>
                    )}
                    {!projectId && !formData.departmentId && !formData.departmentCode && (
                      <p className="mt-1 text-xs text-[var(--text-muted)]">Select department first</p>
                    )}
                    {(!projectId || projectTeamLoadFailed) && departmentRequiresTeams(undefined, formData.departmentCode) && formData.departmentId && filteredTeams.length === 0 && (
                      <p className="mt-1 text-xs text-amber-500">No teams in selected department</p>
                    )}
                  </div>

                  {/* Assignee Field - Column 3 - Always visible */}
                  <div className={`flex flex-col w-full min-w-0 ${!departmentRequiresTeams(undefined, formData.departmentCode) ? 'sm:col-start-2' : ''}`}>
                    <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                      {departmentRequiresTeams(undefined, formData.departmentCode) ? '3. Assignee *' : '2. Assignee *'}
                      <span className="ml-2 text-xs font-normal normal-case text-[var(--text-secondary)]">
                        (Department Users)
                      </span>
                    </label>
                    <select
                      required
                      value={formData.assignedUserId}
                      onChange={(e) => setFormData({ ...formData, assignedUserId: e.target.value })}
                       disabled={
                         // Disable only if no department is selected
                         // When project access fails, we still allow selection from department users
                         !formData.departmentId && !formData.departmentCode
                       }
                      className={`${inputBase} mt-2 disabled:opacity-50`}
                    >
                      <option value="">Select user...</option>
                      {allUsers.length === 0 ? (
                        <option value="" disabled>
                          Loading users...
                        </option>
                      ) : filteredUsers.length === 0 ? (
                        <option value="" disabled>
                          No users found in selected department
                        </option>
                      ) : (
                        [...filteredUsers].sort((a, b) => {
                          const nameA = `${a.firstName} ${a.lastName}`.trim().toLowerCase();
                          const nameB = `${b.firstName} ${b.lastName}`.trim().toLowerCase();
                          return nameA.localeCompare(nameB);
                        }).map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.firstName} {u.lastName} {u.employeeId ? `(${u.employeeId})` : ''}
                          </option>
                        ))
                      )}
                    </select>
                     {formData.departmentId && filteredUsers.length === 0 && (
                       <p className="mt-1 text-xs text-amber-500">No users found in selected department</p>
                     )}
                     {!formData.departmentId && !formData.departmentCode && (
                       <p className="mt-1 text-xs text-[var(--text-muted)]">Select department first</p>
                     )}
                     {formData.departmentId && filteredUsers.length > 0 && (
                       <p className="mt-1 text-xs text-[var(--text-secondary)]">
                         {filteredUsers.length} user{filteredUsers.length !== 1 ? 's' : ''} available from selected department
                       </p>
                     )}
                  </div>
                </div>
                
                 <p className="mt-3 text-xs text-[var(--text-secondary)]">
                   💡 All department users are shown. Select a user from the selected department to assign the ticket. Project membership is not required for ticket assignment.
                 </p>
              </div>
            </div>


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
            {loading ? 'Creating…' : 'Create Ticket'}
          </Button3D>
        </div>
      </form>
    </Modal3D>
  );
}

