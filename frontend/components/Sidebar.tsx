'use client';

import { useEffect, useState, useMemo } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  LayoutDashboard,
  Home,
  LogOut,
  ShieldCheck,
  Settings,
  Target,
  UserCog,
  User,
  Users,
  Crown,
  FolderKanban,
  Briefcase,
  FileText,
  Building2,
  BarChart3,
  TrendingUp,
} from 'lucide-react';
import { useAuthStore } from '@/lib/store';
import { authAPI, analyticsAPI } from '@/lib/api';
import { AnimatePresence, motion } from 'framer-motion';
import GlassPanel from './ui/GlassPanel';
import Card3D from './ui/Card3D';

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number | string }>;
  badge?: string;
  children?: NavItem[];
}

// Base navigation items (without role restrictions)
const BASE_NAV_ITEMS: NavItem[] = [
  { 
    label: 'Home', 
    href: '/home', 
    icon: Home,
    badge: 'Live'
  },
  {
    label: 'Board',
    href: '/board',
    icon: LayoutDashboard,
    badge: 'Live',
    children: [
      { label: 'Created Tickets', href: '/created-tickets', icon: FileText },
      { label: 'Teams', href: '/teams', icon: Users },
    ],
  },
  { 
    label: 'Productivity', 
    href: '/productivity', 
    icon: TrendingUp 
  },
  { 
    label: 'Settings', 
    href: '/settings', 
    icon: Settings 
  },
];

const STORAGE_KEY = 'tm.sidebar.collapsed';

// Helper function to extract role name from user object
// Handles both correct and malformed role structures
function getRoleName(user: any): string {
  if (!user?.role) return '';
  
  const roleName = user.role.name;
  
  // Correct structure: role.name is a string
  if (typeof roleName === 'string') {
    return roleName;
  }
  
  // Malformed structure: role.name is an object with nested name
  // Use type assertion to handle malformed data from backend
  if (typeof roleName === 'object' && roleName !== null) {
    const roleNameAny = roleName as any;
    if (roleNameAny.name && typeof roleNameAny.name === 'string') {
      console.warn('⚠️ Malformed role structure: role.name is object, extracting role.name.name');
      return roleNameAny.name;
    }
  }
  
  return '';
}

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const setAuth = useAuthStore((state) => state.setAuth);
  const user = useAuthStore((state) => state.user);
  const [collapsed, setCollapsed] = useState(true);
  const [expandedItems, setExpandedItems] = useState<Set<string>>(new Set());
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState<number>(0);
  const [goalData, setGoalData] = useState<{ completionPercentage: number; totalAssigned: number; completed: number } | null>(null);
  
  // Refresh user data if role is missing (e.g., loaded from localStorage without role)
  // Only refresh if we haven't tried recently to prevent excessive calls
  useEffect(() => {
    if (user && !user.role && typeof window !== 'undefined') {
      const token = localStorage.getItem('access_token');
      if (token) {
        // Check if we should refresh (not too frequent)
        const shouldRefresh = useAuthStore.getState().shouldRefreshUser();
        if (shouldRefresh) {
          authAPI.getMe()
            .then((userData) => {
              setAuth(userData, token);
            })
            .catch((err) => {
              console.warn('Failed to refresh user data:', err);
            });
        }
      }
    }
  }, [user, setAuth]);


  // Compute navigation items with useMemo to avoid unnecessary recalculations
  const NAV_ITEMS = useMemo(() => {
    // Start with a copy of BASE_NAV_ITEMS
    const items = [...BASE_NAV_ITEMS];
    
    // Check if user is CEO using helper function
    const roleName = getRoleName(user);
    const isCEO = roleName.toLowerCase() === 'ceo';
    
    // DEBUG: Log user data to console
    console.log('🔍 Sidebar User Check:', {
      userId: user?.id,
      employeeId: user?.employeeId,
      rawRoleName: user?.role?.name,
      roleNameType: typeof user?.role?.name,
      extractedRoleName: roleName,
      roleObject: user?.role,
      isCEO,
      canCreateAccounts: user?.canCreateAccounts
    });
    
    // Departments that should not see "My Projects"
    const departmentsWithoutProjects = [
      'HR Department',
      'Marketing Department',
      'Sales Department',
      'Admin'
    ];
    const userDepartmentName = user?.department?.name || '';
    const shouldHideMyProjects = departmentsWithoutProjects.some(
      dept => userDepartmentName.toLowerCase() === dept.toLowerCase()
    );
    
    // Filter navigation items based on user permissions
    // Only users with canCreateAccounts permission or SUPER_ADMIN role can see Account Creation
    // Only CEO can see Home page (analytics) and Audit Logs
    const roleNameUpper = roleName.toUpperCase();
    const isSuperAdmin = roleNameUpper === 'SUPER_ADMIN';
    const filtered = items.filter((item) => {
      if (item.label === 'Home') {
        return isCEO; // Only CEO can see Home
      }
      // Account Creation is handled separately below (Super Admin gets it, CEO doesn't need it)
      // Since it's removed from BASE_NAV_ITEMS, this check is just for safety
      if (item.label === 'Account Creation') {
        return false;
      }
      return true;
    });
    
    // Add Audit Logs link for CEO users (CEO-only feature)
    if (isCEO) {
      filtered.push({
        label: 'Audit Logs',
        href: '/audit-logs',
        icon: FileText, // Using FileText icon for audit logs
      });
    }
    
    // Remove old Access Management if it exists
    const accessMgmtIndex = filtered.findIndex(item => item.label === 'Access Management');
    if (accessMgmtIndex !== -1) {
      filtered.splice(accessMgmtIndex, 1);
    }
    
    // CEO sees "Executive Access", Super Admin sees "Account Creation" (same page, different label)
    if (isCEO) {
      // Add Executive Access Control Center for CEO at the top (after Home)
      if (!filtered.find(item => item.label === 'Executive Access')) {
        filtered.splice(1, 0, {
          label: 'Executive Access',
          href: '/executive-access',
          icon: Crown,
          badge: 'CEO Only',
        });
      }
    } else if (isSuperAdmin) {
      // Super Admin sees "Account Creation" instead of "Executive Access"
      // The page is the same (/executive-access) but with a different label
      if (!filtered.find(item => item.label === 'Account Creation' && item.href === '/executive-access')) {
        // Remove the old "Account Creation" from BASE_NAV_ITEMS if it exists with different href
        const oldAccountCreationIndex = filtered.findIndex(item => item.label === 'Account Creation' && item.href !== '/executive-access');
        if (oldAccountCreationIndex !== -1) {
          filtered.splice(oldAccountCreationIndex, 1);
        }
        // Add Account Creation link for Super Admin at the beginning
        filtered.splice(0, 0, {
          label: 'Account Creation',
          href: '/executive-access',
          icon: UserCog,
        });
      }
    }
    
    // Add Project Management dropdown for Project Management role
    const roleForOps = roleNameUpper;
    const isHeadOfOps = roleForOps === 'PROJECT MANAGEMENT' ||
                        roleForOps === 'PROJECT_MANAGEMENT' ||
                        roleForOps === 'HEAD OF OPERATIONS' ||
                        roleForOps === 'HEAD_OF_OPERATIONS' ||
                        roleForOps === 'OPERATIONS_HEAD';
    if (isHeadOfOps) {
      const projectMgmtIndex = filtered.findIndex(item => item.label === 'Project Management');
      if (projectMgmtIndex === -1) {
        // Add after Home with dropdown children
        const overviewIndex = filtered.findIndex(item => item.label === 'Home');
        const approvalItem: NavItem = {
          label: 'Project Approvals',
          href: '/project-approvals',
          icon: ShieldCheck,
        };
        if (pendingApprovalsCount > 0) {
          approvalItem.badge = pendingApprovalsCount.toString();
        }
        // Build children array - exclude "My Projects" for departments without projects
        const projectMgmtChildren: NavItem[] = [
          { 
            label: 'All Projects', 
            href: '/project-management', 
            icon: FolderKanban,
          },
        ];
        // Only add "My Projects" if user's department should have access
        if (!shouldHideMyProjects) {
          projectMgmtChildren.push({
            label: 'My Projects', 
            href: '/my-projects', 
            icon: Briefcase,
          });
        }
        projectMgmtChildren.push(approvalItem);
        
        filtered.splice(overviewIndex + 1, 0, {
          label: 'Project Management',
          href: '/project-management',
          icon: Target,
          children: projectMgmtChildren,
        });
      } else {
        // Update badge if Project Management already exists
        const projectMgmtItem = filtered[projectMgmtIndex];
        if (projectMgmtItem.children) {
          const approvalChild = projectMgmtItem.children.find(child => child.label === 'Project Approvals');
          if (approvalChild) {
            if (pendingApprovalsCount > 0) {
              approvalChild.badge = pendingApprovalsCount.toString();
            } else {
              delete approvalChild.badge;
            }
          } else {
            // Add Project Approvals if it doesn't exist
            const approvalItem: NavItem = {
              label: 'Project Approvals',
              href: '/project-approvals',
              icon: ShieldCheck,
            };
            if (pendingApprovalsCount > 0) {
              approvalItem.badge = pendingApprovalsCount.toString();
            }
            projectMgmtItem.children.push(approvalItem);
          }
        }
      }
    } else {
      // Add My Projects link for non-Head of Operations users
      // This allows managers to see their assigned projects, and employees to see projects they're part of
      // BUT: Hide for departments that don't have projects (HR, Marketing, Sales, Admin)
      if (!shouldHideMyProjects && !filtered.find(item => item.label === 'My Projects')) {
        // Add after Board with dropdown children (only include Project Approvals for non-CEO users)
        const boardIndex = filtered.findIndex(item => item.label === 'Board');
        
        const myProjectsChildren: NavItem[] = [];
        
        // Only add Project Approvals if NOT CEO
        if (!isCEO) {
          const approvalItem: NavItem = {
            label: 'Project Approvals',
            href: '/project-approvals',
            icon: ShieldCheck,
          };
          if (pendingApprovalsCount > 0) {
            approvalItem.badge = pendingApprovalsCount.toString();
          }
          myProjectsChildren.push(approvalItem);
        }
        
        const myProjectsItem: NavItem = {
          label: 'My Projects',
          href: '/my-projects',
          icon: Target,
          children: myProjectsChildren.length > 0 ? myProjectsChildren : undefined,
        };
        
        if (boardIndex !== -1) {
          filtered.splice(boardIndex + 1, 0, myProjectsItem);
        } else {
          filtered.push(myProjectsItem);
        }
      } else if (!shouldHideMyProjects) {
        // If My Projects exists, add Project Approvals as a child (only for non-CEO)
        const myProjectsIndex = filtered.findIndex(item => item.label === 'My Projects');
        if (myProjectsIndex !== -1) {
          const myProjectsItem = filtered[myProjectsIndex];
          
          if (!isCEO) {
            // Add Project Approvals for non-CEO users
            if (!myProjectsItem.children) {
              myProjectsItem.children = [];
            }
            // Check if Project Approvals already exists as a child
            const hasApprovalsChild = myProjectsItem.children.some(child => child.label === 'Project Approvals');
            if (!hasApprovalsChild) {
              const approvalItem: NavItem = {
                label: 'Project Approvals',
                href: '/project-approvals',
                icon: ShieldCheck,
              };
              if (pendingApprovalsCount > 0) {
                approvalItem.badge = pendingApprovalsCount.toString();
              }
              myProjectsItem.children.push(approvalItem);
            } else {
              // Update badge
              const approvalChild = myProjectsItem.children.find(child => child.label === 'Project Approvals');
              if (approvalChild) {
                if (pendingApprovalsCount > 0) {
                  approvalChild.badge = pendingApprovalsCount.toString();
                } else {
                  delete approvalChild.badge;
                }
              }
            }
          } else {
            // For CEO, remove Project Approvals if it exists
            if (myProjectsItem.children) {
              myProjectsItem.children = myProjectsItem.children.filter(child => child.label !== 'Project Approvals');
              // If no children left, remove children property
              if (myProjectsItem.children.length === 0) {
                delete myProjectsItem.children;
              }
            }
          }
        }
      }
      
      // Remove "My Projects" if it exists and should be hidden
      if (shouldHideMyProjects) {
        const myProjectsIndex = filtered.findIndex(item => item.label === 'My Projects');
        if (myProjectsIndex !== -1) {
          filtered.splice(myProjectsIndex, 1);
        }
      }
      
      // Remove standalone Project Approvals if it exists (should be under My Projects)
      const standaloneApprovalIndex = filtered.findIndex(item => item.label === 'Project Approvals');
      if (standaloneApprovalIndex !== -1) {
        filtered.splice(standaloneApprovalIndex, 1);
      }
    }
    
    // Update Project Approvals badge if it exists
    const approvalIndex = filtered.findIndex(item => item.label === 'Project Approvals');
    if (approvalIndex !== -1 && pendingApprovalsCount > 0) {
      filtered[approvalIndex].badge = pendingApprovalsCount.toString();
    }
    
    return filtered;
  }, [user, pendingApprovalsCount]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const storedPreference = localStorage.getItem(STORAGE_KEY);
    if (storedPreference !== null) {
      setCollapsed(storedPreference === 'true');
    } else {
      setCollapsed(window.innerWidth < 1024);
    }

    const handleResize = () => {
      if (localStorage.getItem(STORAGE_KEY) !== null) return;
      setCollapsed(window.innerWidth < 1024);
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Auto-expand parent if child is active or parent is active
  useEffect(() => {
    const newExpandedItems = new Set<string>();
    
    NAV_ITEMS.forEach((item) => {
      if (item.children) {
        const hasActiveChild = item.children.some((child) => {
          // Check if current path matches child or any nested children
          if (pathname === child.href || pathname?.startsWith(child.href + '/')) {
            return true;
          }
          // Check nested children (for Teams > Departments > Teams structure)
          if (child.children) {
            return child.children.some((nestedChild) => 
              pathname === nestedChild.href || pathname?.startsWith(nestedChild.href + '/')
            );
          }
          return false;
        });
        const isParentActive = pathname === item.href || pathname?.startsWith(item.href + '/');
        if (hasActiveChild || isParentActive) {
          newExpandedItems.add(item.label);
        }
        
        // Also expand child items that have active nested children (for Teams > Departments)
        item.children.forEach((child) => {
          if (child.children) {
            const hasActiveNestedChild = child.children.some((nestedChild) => 
              pathname === nestedChild.href || pathname?.startsWith(nestedChild.href + '/')
            );
            // Auto-expand Teams if we're on teams page or if it has nested children
            if (hasActiveNestedChild || pathname === child.href || pathname?.startsWith(child.href + '/')) {
              newExpandedItems.add(child.label);
            }
          }
        });
      }
    });
    
    setExpandedItems(newExpandedItems);
  }, [pathname, NAV_ITEMS, user]);

  // Fetch pending approvals count for managers (only if manager role)
  useEffect(() => {
    if (!user?.id) return;
    
    // Only fetch for managers - check role name
    const roleName = getRoleName(user).toUpperCase();
    const isManager = roleName === 'MANAGER' ||
                     roleName === 'PROJECT MANAGEMENT' ||
                     roleName === 'PROJECT_MANAGEMENT' ||
                     roleName === 'HEAD OF OPERATIONS' ||
                     roleName === 'HEAD_OF_OPERATIONS' ||
                     roleName === 'OPERATIONS_HEAD';
    
    if (!isManager) {
      setPendingApprovalsCount(0);
      return;
    }
    
    const fetchPendingCount = async () => {
      try {
        const { projectsAPI } = await import('@/lib/api');
        const res = await projectsAPI.getPendingApprovals();
        setPendingApprovalsCount(res.projects?.length || 0);
      } catch (error) {
        // Silently fail if user is not a manager or endpoint fails
        setPendingApprovalsCount(0);
      }
    };
    
    fetchPendingCount();
    
    // Refresh count every 5 minutes (reduced frequency to avoid excessive API calls)
    const interval = setInterval(fetchPendingCount, 300000);
    
    // Listen for approval updates
    const handleApprovalUpdate = () => {
      fetchPendingCount();
    };
    window.addEventListener('projectApprovalUpdated', handleApprovalUpdate);
    
    return () => {
      clearInterval(interval);
      window.removeEventListener('projectApprovalUpdated', handleApprovalUpdate);
    };
  }, [pathname, user?.id, user]);

  // Check if user is CEO (for goal bar visibility)
  const isCEO = getRoleName(user).toLowerCase() === 'ceo';

  // Fetch goal completion data (skip for CEO users)
  useEffect(() => {
    if (!user?.id) {
      setGoalData(null);
      return;
    }

    // Skip goal fetching for CEO users
    if (isCEO) {
      setGoalData(null);
      return;
    }

    const fetchGoal = async () => {
      try {
        const goal = await analyticsAPI.getGoal();
        setGoalData(goal);
      } catch (error) {
        console.error('Failed to fetch goal data:', error);
        // Set default on error
        setGoalData({ completionPercentage: 0, totalAssigned: 0, completed: 0 });
      }
    };

    fetchGoal();

    // Refresh goal every 30 seconds to keep it real-time
    const interval = setInterval(fetchGoal, 30000);

    // Also refresh when tickets are updated (listen for custom events)
    const handleTicketUpdate = () => {
      fetchGoal();
    };
    window.addEventListener('ticketUpdated', handleTicketUpdate);
    window.addEventListener('ticketStatusChanged', handleTicketUpdate);

    return () => {
      clearInterval(interval);
      window.removeEventListener('ticketUpdated', handleTicketUpdate);
      window.removeEventListener('ticketStatusChanged', handleTicketUpdate);
    };
  }, [user?.id, isCEO]);

  const handleLogout = async () => {
    try {
      // Call logout API to clear server-side session
      const { default: api } = await import('@/lib/api');
      await api.post('/auth/logout').catch(() => {
        // Ignore errors - we'll clear local state anyway
      });
    } catch {
      // Ignore logout API errors
    }

    // Clear Supabase session
    try {
      const { supabase } = await import('@/lib/supabase');
      await supabase.auth.signOut();
    } catch (error) {
      console.error('Error signing out from Supabase:', error);
    }

    // Clear local auth state
    clearAuth();
    
    // Redirect to login
    router.push('/login');
  };

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, String(next));
      }
      return next;
    });
  };

  const toggleExpand = (label: string) => {
    setExpandedItems((prev) => {
      const next = new Set(prev);
      if (next.has(label)) {
        next.delete(label);
      } else {
        next.add(label);
      }
      return next;
    });
  };

  const isActive = (href: string) => {
    return pathname === href || pathname?.startsWith(href);
  };

  const renderNavItem = (item: NavItem, level: number = 0) => {
    const active = isActive(item.href);
    const hasChildren = item.children && item.children.length > 0;
    const isExpanded = expandedItems.has(item.label);
    const Icon = item.icon;

    return (
      <motion.li
        key={item.label}
        initial={{ opacity: 0, x: -10 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.2, delay: level * 0.02 }}
        className="w-full"
      >
        <div className="flex flex-col">
          <div className={`group flex w-full items-center ${
            collapsed ? 'justify-center' : 'justify-between'
          } rounded-2xl border border-transparent px-3 py-3 text-sm font-semibold transition ${
            active
              ? 'bg-primary-500/10 text-primary-600 dark:text-primary-200 shadow-soft'
              : 'text-[var(--text-secondary)] hover:border-primary-100 hover:bg-white/60 dark:hover:bg-white/5'
          } ${level > 0 ? 'ml-4' : ''}`}>
            <motion.button
              onClick={() => router.push(item.href)}
              title={collapsed ? item.label : undefined}
              whileHover={{ scale: 1.02, x: 4 }}
              whileTap={{ scale: 0.98 }}
              className="flex-1 flex items-center gap-3 text-left"
            >
              <Icon className="h-4.5 w-4.5 flex-shrink-0" strokeWidth={2} />
              <AnimatePresence initial={false}>
                {!collapsed && (
                  <motion.span
                    key={`${item.label}-text`}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -8 }}
                  >
                    {item.label}
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>
            {!collapsed && (
              <div className="flex items-center gap-2">
                {item.badge && (
                  <span className="rounded-full bg-[var(--bg-card)] px-2 py-0.5 text-xs text-[var(--text-secondary)] shadow-inner">
                    {item.badge}
                  </span>
                )}
                {hasChildren && !collapsed && (
                  <motion.button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleExpand(item.label);
                    }}
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.9 }}
                    className="p-1 rounded-lg hover:bg-white/10 transition-colors"
                    aria-label={isExpanded ? 'Collapse' : 'Expand'}
                  >
                    <motion.div
                      animate={{ rotate: isExpanded ? 180 : 0 }}
                      transition={{ type: 'spring', stiffness: 300, damping: 25 }}
                    >
                      <ChevronDown className="h-4 w-4 text-[var(--text-secondary)]" />
                    </motion.div>
                  </motion.button>
                )}
              </div>
            )}
          </div>

          {hasChildren && !collapsed && (
            <AnimatePresence initial={false}>
              {isExpanded && (
                <motion.ul
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                  className="mt-1 space-y-1 overflow-hidden pl-2 border-l-2 border-primary-500/20"
                >
                  {item.children!.map((child) => renderNavItem(child, level + 1))}
                </motion.ul>
              )}
            </AnimatePresence>
          )}
        </div>
      </motion.li>
    );
  };

  return (
    <motion.aside
      initial={false}
      animate={{
        width: collapsed ? 88 : 288,
        x: 0,
      }}
      transition={{
        type: 'spring',
        stiffness: 300,
        damping: 30,
      }}
      className="relative z-20 hidden h-full flex-col border-r border-white/10 bg-[var(--bg-muted)]/80 backdrop-blur-2xl transition-colors md:flex"
      style={{ transformStyle: 'preserve-3d' }}
    >
      <div className="flex items-center justify-between px-4 pb-5 pt-8">
        <div className="flex items-center gap-3 overflow-hidden">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-tr from-primary-500 to-primary-700 text-base font-semibold text-white shadow-glow-primary">
            TM
          </div>
          <AnimatePresence initial={false}>
            {!collapsed && (
              <motion.div
                key="sidebar-heading"
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                className="min-w-[8rem]"
              >
                <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-[var(--text-muted)]">
                  Task
                </p>
                <p className="text-lg font-semibold text-[var(--text-primary)]">Command Center</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <motion.button
          type="button"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={toggleCollapsed}
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          className="inline-flex h-10 w-10 items-center justify-center rounded-2xl border border-white/10 bg-[var(--bg-card)] text-[var(--text-secondary)] shadow-soft transition hover:text-primary-500 hover:border-primary-200"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </motion.button>
      </div>

      <nav className="mt-6 flex-1 px-2 overflow-y-auto">
        <ul className={`flex flex-col ${collapsed ? 'items-center gap-3' : 'space-y-1'}`}>
          {NAV_ITEMS.map((item) => renderNavItem(item))}
        </ul>
      </nav>

      <AnimatePresence initial={false}>
        {!collapsed && !isCEO && goalData && (
          <motion.div
            key="sidebar-metrics"
            initial={{ opacity: 0, y: 12, rotateX: 10 }}
            animate={{ opacity: 1, y: 0, rotateX: 0 }}
            exit={{ opacity: 0, y: 12, rotateX: 10 }}
            transition={{ type: 'spring', stiffness: 300, damping: 25 }}
            className="px-4"
          >
            <Card3D intensity={5}>
              <div className="rounded-3xl border border-white/10 bg-gradient-to-br from-primary-500/20 to-primary-500/5 backdrop-blur-xl px-5 py-4 text-sm shadow-3d">
                <div className="flex items-center gap-3 text-[var(--text-primary)]">
                  <motion.div
                    animate={{ scale: [1, 1.1, 1] }}
                    transition={{ duration: 2, repeat: Infinity, repeatDelay: 2 }}
                  >
                    <Target className="h-5 w-5 text-primary-500" />
                  </motion.div>
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.25em] text-[var(--text-muted)]">
                      Goal
                    </p>
                    <p className="font-semibold">
                      {goalData ? `${goalData.completionPercentage}% completion` : 'Loading...'}
                    </p>
                    {goalData && goalData.totalAssigned > 0 && (
                      <p className="text-[9px] text-[var(--text-muted)] mt-0.5">
                        {goalData.completed} / {goalData.totalAssigned} tickets
                      </p>
                    )}
                  </div>
                </div>
                <div className="mt-3 h-2 rounded-full bg-slate-200/50 overflow-hidden">
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-primary-500 to-primary-600"
                    initial={{ width: 0 }}
                    animate={{ width: goalData ? `${goalData.completionPercentage}%` : '0%' }}
                    transition={{ delay: 0.3, duration: 1, type: 'spring', stiffness: 200 }}
                  />
                </div>
              </div>
            </Card3D>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="px-3 pb-8 pt-6">
        <motion.button
          onClick={handleLogout}
          whileHover={{ scale: 1.02, x: 4 }}
          whileTap={{ scale: 0.98 }}
          className={`flex w-full items-center ${
            collapsed ? 'justify-center p-3' : 'justify-center gap-2 px-4 py-3'
          } rounded-2xl border border-white/10 bg-[var(--bg-card)] text-sm font-semibold text-rose-500 shadow-soft transition hover:border-rose-200 hover:bg-white/70 dark:text-rose-300`}
          title={collapsed ? 'Logout' : undefined}
        >
          <LogOut className="h-4 w-4" strokeWidth={2} />
          <AnimatePresence initial={false}>
            {!collapsed && (
              <motion.span
                key="logout-label"
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -6 }}
              >
                Logout
              </motion.span>
            )}
          </AnimatePresence>
        </motion.button>
      </div>
    </motion.aside>
  );
}
