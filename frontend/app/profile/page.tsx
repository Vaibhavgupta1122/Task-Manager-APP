'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { useAuthStore } from '@/lib/store';
import { authAPI, ticketsAPI } from '@/lib/api';
import { User, Calendar, MapPin, Building2, LogOut, Briefcase, Users, Network, FileText, CheckCircle2, Circle, AlertCircle, ArrowRight } from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import AnimatedBackground from '@/components/ui/AnimatedBackground';
import Card3D from '@/components/ui/Card3D';
import GlassPanel from '@/components/ui/GlassPanel';
import Button3D from '@/components/ui/Button3D';
import { formatISTDateOnly } from '@/lib/timezone';

// Force dynamic rendering for this page (client-side only)
export const dynamic = 'force-dynamic';

interface UserDetails {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  employeeId: string;
  site: string;
  jobTitle?: string;
  role?: {
    id: string;
    name: string;
  };
  department?: {
    id: string;
    name: string;
    code: string;
  };
  team?: {
    id: string;
    name: string;
    departmentId: string;
  };
  manager?: {
    id: string;
    firstName: string;
    lastName: string;
    employeeId: string;
    email: string;
    site: string;
  } | null;
}

export default function ProfilePage() {
  const router = useRouter();
  const authUser = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const [userDetails, setUserDetails] = useState<UserDetails | null>(null);
  const [userTickets, setUserTickets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Check auth inside useEffect to avoid SSR issues
    if (typeof window === 'undefined') return;

    const checkAuth = () => {
      const storedToken = localStorage.getItem('access_token');
      const storedUser = localStorage.getItem('user');
      
      const hasToken = token || (storedToken && storedToken.trim().length > 0);
      const hasUser = authUser || (storedUser && storedUser !== 'null' && storedUser !== 'undefined');

      if (!hasToken || !hasUser) {
        router.push('/login');
        return false;
      }
      return true;
    };

    // Wait a moment for Zustand hydration, then check
    const timer = setTimeout(() => {
      if (checkAuth()) {
        loadProfileData();
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [token, authUser, router]);

  const loadProfileData = async () => {
    try {
      // Verify token exists before making API call
      if (typeof window !== 'undefined') {
        const storedToken = localStorage.getItem('access_token');
        if (!storedToken || storedToken.trim().length === 0) {
          console.error('No access_token found in localStorage');
          router.replace('/login');
          return;
        }
      }

      // Use cached user data if available and recent
      const storeState = useAuthStore.getState();
      const shouldRefresh = storeState.shouldRefreshUser();
      let user;

      if (authUser && !shouldRefresh && authUser.role) {
        // Use cached user data
        user = authUser;
        setUserDetails(user);
        await loadUserTickets(user.id);
        setLoading(false);
        return;
      }

      // Fetch fresh user data (will use cache/deduplication)
      user = await authAPI.getMe();
      
      // Update Zustand store
      const token = localStorage.getItem('access_token') || '';
      storeState.setAuth(user, token);
      
      setUserDetails(user);
      await loadUserTickets(user.id);
    } catch (err: any) {
      console.error('Failed to load profile:', err);
      
      // Try to use cached user data as fallback
      if (authUser) {
        setUserDetails(authUser);
        await loadUserTickets(authUser.id);
        setLoading(false);
        return;
      }
      
      if (err.response?.status === 401) {
        clearAuth();
        router.push('/login');
      }
    } finally {
      setLoading(false);
    }
  };

  const loadUserTickets = async (userId?: string) => {
    if (!userId) return;
    try {
      const { tickets } = await ticketsAPI.getAll();
      const recentTickets = tickets
        .filter((ticket: any) => 
          ticket.currentAssigneeId === userId || 
          ticket.createdById === userId ||
          ticket.taskOwner === userId
        )
        .slice(0, 10);
      setUserTickets(recentTickets);
    } catch (err: any) {
      console.error('Failed to load tickets:', err);
    }
  };


  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-base)]">
        <Card3D intensity={8}>
          <GlassPanel intensity="medium" className="p-8 text-center">
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
              className="w-12 h-12 mx-auto mb-4 rounded-full border-4 border-primary-200 border-t-primary-600"
            />
            <p className="text-[var(--text-secondary)]">Loading profile...</p>
          </GlassPanel>
        </Card3D>
      </div>
    );
  }

  if (!userDetails) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-base)]">
        <Card3D intensity={8}>
          <GlassPanel intensity="medium" className="p-8 text-center">
            <p className="text-red-600 dark:text-red-400 mb-4">Failed to load profile data</p>
            <Button3D onClick={() => router.push('/login')} variant="primary">
              Go to Login
            </Button3D>
          </GlassPanel>
        </Card3D>
      </div>
    );
  }

  return (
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
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.3em] text-[var(--text-muted)] mb-1">
                  User Profile
                </p>
                <h1 className="text-4xl font-bold bg-gradient-to-r from-primary-600 via-primary-500 to-accent-500 bg-clip-text text-transparent">
                  My Profile
                </h1>
              </div>
              <Button3D onClick={() => router.push('/board')} variant="secondary">
                <ArrowRight className="w-4 h-4 mr-2" />
                Go to Board
              </Button3D>
            </motion.div>

            {/* Profile Card */}
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: 'spring', stiffness: 300, damping: 25 }}
            >
              <Card3D intensity={10}>
                <GlassPanel intensity="strong" className="overflow-hidden">
                  <div className="bg-gradient-to-r from-primary-600 via-primary-500 to-accent-500 px-8 py-8">
                    <div className="flex items-center gap-6">
                      <motion.div
                        whileHover={{ scale: 1.1, rotate: 5 }}
                        className="w-24 h-24 rounded-3xl bg-white/20 backdrop-blur-xl flex items-center justify-center border-2 border-white/30 shadow-3d"
                      >
                        <User className="w-12 h-12 text-white" />
                      </motion.div>
                      <div>
                        <h2 className="text-3xl font-bold text-white mb-1">
                          {userDetails.firstName} {userDetails.lastName}
                        </h2>
                        <p className="text-white/80">{userDetails.email}</p>
                        {userDetails.role && (
                          <p className="text-white/70 text-sm mt-1">{userDetails.role.name}</p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="p-8">
                    <h3 className="text-lg font-bold text-[var(--text-primary)] mb-6 flex items-center gap-2">
                      <FileText className="w-5 h-5 text-primary-500" />
                      About
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {[
                        { icon: Briefcase, label: 'Job Title', value: userDetails.jobTitle || userDetails.role?.name || 'Not specified', condition: true },
                        { icon: Network, label: 'Department', value: userDetails.department?.name, condition: userDetails.department },
                        { icon: Building2, label: 'Company', value: 'TechBerry InfoTech Pvt. Ltd.', condition: true },
                        { icon: MapPin, label: 'Location', value: userDetails.site, condition: true },
                        { icon: Building2, label: 'Employee Code', value: userDetails.employeeId, condition: true },
                        { icon: Users, label: 'Team', value: userDetails.team?.name, condition: userDetails.team },
                        { icon: User, label: 'Reporting To', value: userDetails.manager ? `${userDetails.manager.firstName} ${userDetails.manager.lastName}` : null, condition: userDetails.manager },
                      ].filter(item => item.condition).map((item, index) => {
                        const Icon = item.icon;
                        return (
                          <motion.div
                            key={index}
                            initial={{ opacity: 0, x: -20 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: index * 0.05 }}
                          >
                            <Card3D intensity={5}>
                              <GlassPanel intensity="light" className="p-4">
                                <div className="flex items-start gap-3">
                                  <div className="p-2 rounded-xl bg-primary-500/10">
                                    <Icon className="w-5 h-5 text-primary-500" />
                                  </div>
                                  <div className="flex-1">
                                    <p className="text-xs uppercase tracking-wider text-[var(--text-muted)] mb-1">{item.label}</p>
                                    <p className="text-lg font-semibold text-[var(--text-primary)]">{item.value}</p>
                                    {item.label === 'Reporting To' && userDetails.manager && (
                                      <p className="text-xs text-[var(--text-secondary)] mt-1">
                                        {userDetails.manager.employeeId} • {userDetails.manager.email}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              </GlassPanel>
                            </Card3D>
                          </motion.div>
                        );
                      })}
                    </div>
                  </div>
                </GlassPanel>
              </Card3D>
            </motion.div>

            {/* Projects Working On */}
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ delay: 0.15, type: 'spring', stiffness: 300, damping: 25 }}
            >
              <Card3D intensity={10}>
                <GlassPanel intensity="strong" className="overflow-hidden">
                  <div className="px-8 py-6 border-b border-white/10 flex items-center justify-between">
                    <h3 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                      <Briefcase className="w-6 h-6 text-primary-500" />
                      Projects Working On
                    </h3>
                    <Button3D
                      onClick={() => router.push('/board')}
                      variant="secondary"
                      className="text-sm"
                    >
                      View all
                      <ArrowRight className="w-4 h-4 ml-2" />
                    </Button3D>
                  </div>

                  <div className="p-8">
                    {userTickets.length === 0 ? (
                      <p className="text-center py-8 text-[var(--text-secondary)]">No active projects or tickets</p>
                    ) : (
                      <div className="space-y-4">
                        {userTickets.map((ticket: any, index: number) => {
                          const getStatusIcon = () => {
                            switch (ticket.status) {
                              case 'COMPLETED':
                                return <CheckCircle2 className="w-5 h-5 text-emerald-500" />;
                              case 'IN_PROGRESS':
                                return <Circle className="w-5 h-5 text-primary-500 fill-primary-500" />;
                              case 'IN_REVIEW':
                                return <AlertCircle className="w-5 h-5 text-amber-500" />;
                              default:
                                return <Circle className="w-5 h-5 text-gray-400" />;
                            }
                          };

                          const getStatusColor = () => {
                            switch (ticket.status) {
                              case 'COMPLETED':
                                return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200';
                              case 'IN_PROGRESS':
                                return 'bg-primary-100 text-primary-800 dark:bg-primary-900/50 dark:text-primary-200';
                              case 'IN_REVIEW':
                                return 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200';
                              default:
                                return 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300';
                            }
                          };

                          const formatDate = (dateString: string) => {
                            const date = new Date(dateString);
                            const today = new Date();
                            const yesterday = new Date(today);
                            yesterday.setDate(yesterday.getDate() - 1);
                            
                            if (date.toDateString() === today.toDateString()) {
                              return 'today';
                            } else if (date.toDateString() === yesterday.toDateString()) {
                              return 'yesterday';
                            } else {
                              // Format date in IST
                              const istDate = new Intl.DateTimeFormat('en-IN', {
                                month: 'short',
                                day: 'numeric',
                                timeZone: 'Asia/Kolkata'
                              }).format(date);
                              return istDate;
                            }
                          };

                          return (
                            <motion.div
                              key={ticket.id}
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: index * 0.05 }}
                              whileHover={{ scale: 1.02, y: -2 }}
                              className="flex items-start gap-4 p-4 border border-white/10 bg-[var(--bg-muted)]/30 rounded-2xl hover:border-primary-300/50 hover:bg-primary-500/5 transition-all cursor-pointer"
                              onClick={() => router.push(`/board?ticket=${ticket.id}`)}
                            >
                              <div className="mt-1">{getStatusIcon()}</div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-start justify-between gap-2">
                                  <h4 className="font-semibold text-[var(--text-primary)] truncate">{ticket.title}</h4>
                                  <span className={`px-3 py-1 rounded-full text-xs font-medium ${getStatusColor()}`}>
                                    {ticket.status.replace('_', ' ')}
                                  </span>
                                </div>
                                <p className="text-sm text-[var(--text-secondary)] mt-1 line-clamp-2">
                                  {ticket.department?.name || 'General'} • {ticket.severity}
                                </p>
                                <p className="text-xs text-[var(--text-muted)] mt-2">
                                  {ticket.currentAssigneeId === userDetails?.id ? 'Assigned to you' : 
                                   ticket.createdById === userDetails?.id ? 'Created by you' : 
                                   'Owned by you'} • Updated {formatDate(ticket.updatedAt)}
                                </p>
                              </div>
                            </motion.div>
                          );
                        })}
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
  );
}
