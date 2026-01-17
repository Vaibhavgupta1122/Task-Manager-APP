'use client';

import { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import ProtectedRoute from '@/components/ProtectedRoute';
import Sidebar from '@/components/Sidebar';
import AnimatedBackground from '@/components/ui/AnimatedBackground';
import Card3D from '@/components/ui/Card3D';
import GlassPanel from '@/components/ui/GlassPanel';
import { motion } from 'framer-motion';
import { Users, Mail, Briefcase, Loader2, Building2, ArrowLeft, ChevronDown } from 'lucide-react';
import { usersAPI, accessManagementAPI, teamsAPI, departmentsAPI, User } from '@/lib/api';
import UserProfileModal from '@/components/UserProfileModal';
import { useAuthStore } from '@/lib/store';
import { useRouter } from 'next/navigation';
import { departmentRequiresTeams } from '@/lib/departments';

function TeamsPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const user = useAuthStore((state) => state.user);
  const roleName = user?.role?.name || '';
  const isCEO = typeof roleName === 'string' && roleName.toLowerCase() === 'ceo';
  const [teamMembers, setTeamMembers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [showUserProfile, setShowUserProfile] = useState(false);
  const [selectedDepartment, setSelectedDepartment] = useState<string | null>(null);
  const [selectedTeam, setSelectedTeam] = useState<{ id: string; name: string } | null>(null);
  const [departments, setDepartments] = useState<any[]>([]);
  const [teams, setTeams] = useState<any[]>([]);
  const [teamsByDepartment, setTeamsByDepartment] = useState<any[]>([]);
  const [loadingFilters, setLoadingFilters] = useState(false);
  const [stats, setStats] = useState({
    totalMembers: 0,
    activeTeams: 0,
    departments: 0,
  });

  useEffect(() => {
    const deptParam = searchParams?.get('dept');
    const teamIdParam = searchParams?.get('teamId');
    
    if (deptParam) {
      setSelectedDepartment(deptParam);
    } else {
      setSelectedDepartment(null);
    }
    
    if (teamIdParam && teamIdParam !== 'unassigned') {
      // Load team info
      const loadTeamInfo = async () => {
        try {
          const teamsResponse = await teamsAPI.getAll();
          const team = teamsResponse.teams?.find((t: any) => t.id === teamIdParam);
          if (team) {
            setSelectedTeam({ id: teamIdParam, name: team.name });
          } else {
            setSelectedTeam({ id: teamIdParam, name: 'Team' });
          }
        } catch (error) {
          console.error('Failed to load team info:', error);
          setSelectedTeam({ id: teamIdParam, name: 'Team' });
        }
      };
      loadTeamInfo();
    } else if (teamIdParam === 'unassigned') {
      setSelectedTeam({ id: 'unassigned', name: 'Unassigned' });
    } else {
      setSelectedTeam(null);
    }
  }, [searchParams]);

  // Load departments and teams for filters (CEO only)
  useEffect(() => {
    if (isCEO) {
      const loadFilters = async () => {
        try {
          setLoadingFilters(true);
          // Force refresh to get latest data
          const { apiCache, CACHE_KEYS } = await import('@/lib/api-cache');
          apiCache.invalidate(CACHE_KEYS.DEPARTMENTS);
          
          const [deptsRes, teamsRes, teamsByDeptRes] = await Promise.all([
            departmentsAPI.getAll(),
            teamsAPI.getAll(),
            teamsAPI.getByDepartment(true),
          ]);
          console.log('Filter data loaded:', {
            departments: deptsRes.departments?.length || 0,
            teams: teamsRes.teams?.length || 0,
            teamsByDept: teamsByDeptRes.departments?.length || 0,
            departmentsList: deptsRes.departments?.map((d: any) => ({ id: d.id, name: d.name })) || [],
          });
          setDepartments(deptsRes.departments || []);
          setTeams(teamsRes.teams || []);
          setTeamsByDepartment(teamsByDeptRes.departments || []);
        } catch (error) {
          console.error('Failed to load filter data:', error);
          // Set empty arrays on error to prevent UI issues
          setDepartments([]);
          setTeams([]);
          setTeamsByDepartment([]);
        } finally {
          setLoadingFilters(false);
        }
      };
      loadFilters();
      
      // Refresh every 30 seconds
      const interval = setInterval(loadFilters, 30000);
      return () => clearInterval(interval);
    } else {
      // Clear filters for non-CEO users
      setDepartments([]);
      setTeams([]);
      setTeamsByDepartment([]);
    }
  }, [isCEO]);

  const loadTeamMembers = async () => {
    try {
      setLoading(true);
      let allUsers: User[] = [];
      let filteredUsers: User[] = [];
      
      // CEO sees ALL users, others see only direct reports
      if (isCEO) {
        const response = await accessManagementAPI.getUsers();
        allUsers = response.users || [];
        // Filter out users with GEN employee IDs (legacy/duplicate accounts)
        allUsers = allUsers.filter((u: User) => {
          const empId = u.employeeId || '';
          return !empId.toUpperCase().includes('GEN');
        });
      } else {
        const response = await usersAPI.getDirectReports();
        allUsers = response.users || [];
      }
      
      // Start with all users for filtering
      filteredUsers = [...allUsers];
      
      // Filter by department if selected
      // Check both departmentId and department.id for compatibility
      if (selectedDepartment) {
        filteredUsers = filteredUsers.filter((u: User) => {
          const deptId = u.departmentId || u.department?.id;
          return deptId === selectedDepartment;
        });
      }
      
      // Filter by team if selected
      if (selectedTeam) {
        if (selectedTeam.id === 'unassigned') {
          filteredUsers = filteredUsers.filter((u: User) => !u.teamId);
        } else {
          filteredUsers = filteredUsers.filter((u: User) => u.teamId === selectedTeam.id);
        }
      }
      
      setTeamMembers(filteredUsers);
      
      // Debug logging for filtering
      console.log('Team Members Filtering:', {
        totalUsers: allUsers.length,
        selectedDepartment,
        selectedTeam: selectedTeam?.id,
        filteredCount: filteredUsers.length,
        sampleUser: allUsers[0] ? {
          id: allUsers[0].id,
          departmentId: allUsers[0].departmentId,
          department: allUsers[0].department,
          teamId: allUsers[0].teamId,
          team: allUsers[0].team,
        } : null,
      });
      
      // Calculate stats from ALL users (not filtered) for accurate counts
      // Check both departmentId and department.id for compatibility
      const allDepartments = new Set(
        allUsers?.map((u: User) => u.departmentId || u.department?.id).filter(Boolean) || []
      );
      // Check both teamId and team.id for compatibility
      const allTeams = new Set(
        allUsers?.map((u: User) => u.teamId || u.team?.id).filter(Boolean) || []
      );
      
      // Debug logging
      console.log('Teams Page Stats Calculation:', {
        totalUsers: allUsers?.length,
        usersWithDepartments: allUsers?.filter(u => u.departmentId || u.department?.id).length,
        usersWithTeams: allUsers?.filter(u => u.teamId || u.team?.id).length,
        uniqueDepartments: allDepartments.size,
        uniqueTeams: allTeams.size,
        sampleUser: allUsers?.[0] ? {
          id: allUsers[0].id,
          departmentId: allUsers[0].departmentId,
          department: allUsers[0].department,
          teamId: allUsers[0].teamId,
          team: allUsers[0].team,
        } : null,
      });
      
      setStats({
        totalMembers: allUsers?.length || 0,
        activeTeams: allTeams.size,
        departments: allDepartments.size,
      });
    } catch (error) {
      console.error('Failed to load team members:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTeamMembers();
    
    // Refresh every 30 seconds for real-time updates
    if (isCEO) {
      const interval = setInterval(loadTeamMembers, 30000);
      return () => clearInterval(interval);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCEO, selectedDepartment, selectedTeam]);

  const handleMemberClick = (member: User) => {
    setSelectedUser(member);
    setShowUserProfile(true);
  };

  const handleCloseProfile = () => {
    setShowUserProfile(false);
    setSelectedUser(null);
  };

  const getInitials = (firstName: string, lastName: string): string => {
    return `${firstName?.[0] || ''}${lastName?.[0] || ''}`.toUpperCase();
  };

  const shouldShowTeamFilter = (): boolean => {
    if (!selectedDepartment) return true;
    const dept = departments.find(d => d.id === selectedDepartment);
    return dept ? departmentRequiresTeams(undefined, dept.code) : false;
  };

  const isTeamFilterDisabled = (): boolean => {
    if (loadingFilters) return true;
    if (!selectedDepartment) return false;
    const dept = departments.find(d => d.id === selectedDepartment);
    return !(dept ? departmentRequiresTeams(undefined, dept.code) : false);
  };

  return (
    <ProtectedRoute>
      <div className="flex min-h-screen w-full bg-[var(--bg-base)] text-[var(--text-primary)] transition-colors">
        <AnimatedBackground />
        <Sidebar />
        <div className="relative z-10 flex flex-1 flex-col">
          <main className="relative flex-1 overflow-x-hidden pb-10">
            <div className="relative z-10 flex flex-col gap-6 px-4 py-8 lg:px-8">
              {/* Header */}
              <motion.div
                initial={{ opacity: 0, y: -20 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex flex-wrap justify-between items-center gap-4 mb-4"
              >
                <div className="flex-1">
                  <p className="text-xs font-semibold uppercase tracking-[0.3em] text-[var(--text-muted)] mb-1">
                    Team Management
                  </p>
                  <h1 className="text-4xl font-bold bg-gradient-to-r from-primary-600 via-primary-500 to-accent-500 bg-clip-text text-transparent">
                    {isCEO ? 'All Users' : 'Teams'}
                  </h1>
                  <p className="mt-2 text-sm text-[var(--text-secondary)]">
                    {isCEO 
                      ? 'View and manage all users in the organization' 
                      : 'View and manage team members reporting to you'}
                  </p>
                </div>
              </motion.div>

              {/* Filters for CEO */}
              {isCEO && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-wrap gap-4 mb-4"
                >
                  <div className="flex-1 min-w-[200px]">
                    <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)] block mb-2">
                      Department
                    </label>
                    <div className="relative">
                      <select
                        value={selectedDepartment || ''}
                        onChange={(e) => {
                          const deptId = e.target.value;
                          setSelectedDepartment(deptId || null);
                          setSelectedTeam(null); // Clear team when department changes
                          if (deptId) {
                            router.push(`/teams?dept=${deptId}`);
                          } else {
                            router.push('/teams');
                          }
                        }}
                        className="appearance-none bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl px-4 py-2.5 pr-10 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none cursor-pointer hover:border-primary-400/50 transition-colors w-full"
                        disabled={loadingFilters}
                      >
                        <option value="">All Departments</option>
                        {departments.length > 0 ? (
                          departments.map((dept) => (
                            <option key={dept.id} value={dept.id}>
                              {dept.name}
                            </option>
                          ))
                        ) : (
                          <option value="" disabled>Loading departments...</option>
                        )}
                      </select>
                      <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)] pointer-events-none" />
                    </div>
                  </div>

                  {/* Only show Team filter for AI Department or Database Administrator */}
                  {shouldShowTeamFilter() && (
                    <div className="flex-1 min-w-[200px]">
                      <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)] block mb-2">
                        Team
                      </label>
                      <div className="relative">
                        <select
                          value={selectedTeam?.id || ''}
                          onChange={(e) => {
                            const teamId = e.target.value;
                            if (teamId === 'unassigned') {
                              setSelectedTeam({ id: 'unassigned', name: 'Unassigned' });
                              const deptParam = selectedDepartment ? `&dept=${selectedDepartment}` : '';
                              router.push(`/teams?teamId=unassigned${deptParam}`);
                            } else if (teamId) {
                              const team = teams.find(t => t.id === teamId);
                              if (team) {
                                setSelectedTeam({ id: teamId, name: team.name });
                                const deptParam = selectedDepartment ? `&dept=${selectedDepartment}` : '';
                                router.push(`/teams?teamId=${teamId}${deptParam}`);
                              }
                            } else {
                              setSelectedTeam(null);
                              router.push(selectedDepartment ? `/teams?dept=${selectedDepartment}` : '/teams');
                            }
                          }}
                          className="appearance-none bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl px-4 py-2.5 pr-10 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none cursor-pointer hover:border-primary-400/50 transition-colors w-full"
                          disabled={isTeamFilterDisabled()}
                        >
                          <option value="">All Teams</option>
                        {selectedDepartment ? (
                          // Show teams from selected department
                          teamsByDepartment
                            .find((d: any) => d.id === selectedDepartment)
                            ?.teams?.map((team: any) => (
                              <option key={team.id || 'unassigned'} value={team.id || 'unassigned'}>
                                {team.name || 'Unassigned'}
                              </option>
                            ))
                        ) : (
                          // Show all teams when no department selected
                          <>
                            <option value="unassigned">Unassigned</option>
                            {teams.map((team) => (
                              <option key={team.id} value={team.id}>
                                {team.name}
                              </option>
                            ))}
                          </>
                        )}
                      </select>
                      <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)] pointer-events-none" />
                    </div>
                  </div>
                  )}

                  {(selectedDepartment || selectedTeam) && (
                    <div className="flex items-end">
                      <button
                        onClick={() => {
                          setSelectedDepartment(null);
                          setSelectedTeam(null);
                          router.push('/teams');
                        }}
                        className="px-4 py-2.5 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors flex items-center gap-2"
                      >
                        <ArrowLeft className="w-4 h-4" />
                        Clear Filters
                      </button>
                    </div>
                  )}
                </motion.div>
              )}

              {/* Team Stats */}
              <div className="grid gap-4 md:grid-cols-3">
                {[
                  { label: 'Total Members', value: stats.totalMembers.toString(), icon: Users, color: 'from-blue-500/20 to-blue-400/10', border: 'border-blue-200/50 dark:border-blue-800' },
                  { label: 'Active Teams', value: stats.activeTeams.toString(), icon: Briefcase, color: 'from-emerald-500/20 to-emerald-400/10', border: 'border-emerald-200/50 dark:border-emerald-800' },
                  { label: 'Departments', value: stats.departments.toString(), icon: Users, color: 'from-purple-500/20 to-purple-400/10', border: 'border-purple-200/50 dark:border-purple-800' },
                ].map((stat, index) => {
                  const Icon = stat.icon;
                  return (
                    <motion.div
                      key={stat.label}
                      initial={{ opacity: 0, y: 20, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ delay: index * 0.1, type: 'spring', stiffness: 300, damping: 25 }}
                    >
                      <Card3D intensity={8}>
                        <GlassPanel
                          intensity="medium"
                          className={`rounded-3xl border ${stat.border} bg-gradient-to-br ${stat.color} p-6`}
                        >
                          <div className="flex items-center justify-between">
                            <div>
                              <p className="text-xs text-[var(--text-muted)] mb-1">{stat.label}</p>
                              <p className="text-3xl font-bold text-[var(--text-primary)]">{stat.value}</p>
                            </div>
                            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 dark:bg-white/5">
                              <Icon className="h-6 w-6 text-primary-500" />
                            </div>
                          </div>
                        </GlassPanel>
                      </Card3D>
                    </motion.div>
                  );
                })}
              </div>

              {/* Team Members Grid */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3, type: 'spring', stiffness: 300, damping: 25 }}
              >
                <Card3D intensity={10}>
                  <GlassPanel intensity="strong" className="overflow-hidden">
                    <div className="px-8 py-6 border-b border-white/10">
                      <h3 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <Users className="w-6 h-6 text-primary-500" />
                        Team Members
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)] mt-1">
                        Click on a member to view their tickets
                      </p>
                    </div>

                    <div className="p-8">
                      {loading ? (
                        <div className="flex items-center justify-center py-12">
                          <Loader2 className="w-8 h-8 animate-spin text-primary-500" />
                        </div>
                      ) : teamMembers.length === 0 ? (
                        <div className="text-center py-12">
                          <Users className="w-16 h-16 mx-auto text-[var(--text-muted)] mb-4" />
                          <p className="text-lg text-[var(--text-secondary)] mb-2">
                            {isCEO ? 'No users found' : 'No direct reports'}
                          </p>
                          <p className="text-sm text-[var(--text-muted)]">
                            {isCEO 
                              ? 'No users are currently in the system' 
                              : 'Users that report directly to you will appear here'}
                          </p>
                        </div>
                       ) : (
                         <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                           {teamMembers.map((member, index) => (
                             <motion.div
                               key={member.id}
                               initial={{ opacity: 0, scale: 0.9 }}
                               animate={{ opacity: 1, scale: 1 }}
                               transition={{ delay: 0.4 + index * 0.1 }}
                               whileHover={{ scale: 1.02, y: -4 }}
                               className="cursor-pointer"
                               onClick={() => handleMemberClick(member)}
                             >
                               <Card3D intensity={8}>
                                 <GlassPanel intensity="medium" className="p-6 hover:border-primary-400/50 transition-colors">
                                   <div className="flex items-start gap-4 mb-4">
                                     <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-500 to-primary-600 text-white font-bold text-lg shadow-glow">
                                       {getInitials(member.firstName, member.lastName)}
                                     </div>
                                     <div className="flex-1 min-w-0">
                                       <h4 className="text-lg font-bold text-[var(--text-primary)] truncate">
                                         {member.firstName} {member.lastName}
                                       </h4>
                                       <p className="text-sm text-[var(--text-secondary)] truncate">
                                         {member.employeeId}
                                       </p>
                                       {member.department && (
                                         <p className="text-xs text-[var(--text-muted)] mt-1 truncate">
                                           {member.department.name}
                                         </p>
                                       )}
                                     </div>
                                   </div>
                                   <div className="space-y-2">
                                     <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                                       <Mail className="h-4 w-4 flex-shrink-0" />
                                       <span className="truncate">{member.email}</span>
                                     </div>
                                     {member.team && (
                                       <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                                         <Briefcase className="h-4 w-4 flex-shrink-0" />
                                         <span className="truncate">{member.team.name}</span>
                                       </div>
                                     )}
                                   </div>
                                 </GlassPanel>
                               </Card3D>
                             </motion.div>
                           ))}
                         </div>
                       )}
                    </div>
                  </GlassPanel>
                </Card3D>
              </motion.div>
            </div>
          </main>
        </div>
      </div>

      {/* User Profile Modal */}
      <UserProfileModal
        user={selectedUser}
        isOpen={showUserProfile}
        onClose={handleCloseProfile}
      />
    </ProtectedRoute>
  );
}

export default function TeamsPage() {
  const fallbackContent = (
    <ProtectedRoute>
      <div className="flex min-h-screen w-full bg-[var(--bg-base)] text-[var(--text-primary)] transition-colors">
        <AnimatedBackground />
        <Sidebar />
        <div className="relative z-10 flex flex-1 flex-col">
          <main className="relative flex-1 overflow-x-hidden pb-10">
            <div className="relative z-10 flex flex-col gap-6 px-4 py-8 lg:px-8">
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-8 h-8 animate-spin text-primary-500" />
              </div>
            </div>
          </main>
        </div>
      </div>
    </ProtectedRoute>
  );

  return (
    <Suspense fallback={fallbackContent}>
      <TeamsPageContent />
    </Suspense>
  );
}

