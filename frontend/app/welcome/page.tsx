'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuthStore } from '@/lib/store';
import { getRoleBasedRedirectPath } from '@/lib/role-utils';
import GlassPanel from '@/components/ui/GlassPanel';
import AnimatedBackground from '@/components/ui/AnimatedBackground';
import Logo from '@/components/ui/Logo';
import { 
  Zap, 
  Users, 
  Shield, 
  Lock,
  Eye, 
  EyeOff, 
  ArrowRight, 
  CheckCircle2,
  Crown,
  Briefcase,
  UserCheck,
  FileText,
  Building2
} from 'lucide-react';

export const dynamic = 'force-dynamic';

type TabType = 'overview' | 'how-it-works' | 'roles' | 'security';

export default function WelcomePage() {
  const router = useRouter();
  const { user, token } = useAuthStore();
  const [activeTab, setActiveTab] = useState<TabType>('overview');
  const [mounted, setMounted] = useState(false);
  
  // Initialize auth state - always false during SSR to prevent hydration mismatch
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  // Check if user is authenticated (but don't auto-redirect - let them stay on landing page)
  // Production-safe: All browser API access is guarded
  useEffect(() => {
    // Mark component as mounted (client-side only)
    setMounted(true);

    // Guard against SSR - only run in browser
    if (typeof window === 'undefined') return;

    const checkAuthState = (): boolean => {
      try {
        const storedToken = localStorage.getItem('access_token');
        const storedUser = localStorage.getItem('user');
        
        const hasToken = token || (storedToken && storedToken.trim().length > 0);
        const hasUser = user || (storedUser && storedUser !== 'null' && storedUser !== 'undefined' && storedUser !== '');

        return !!(hasToken && hasUser);
      } catch (error) {
        // Handle localStorage errors gracefully (e.g., in private browsing)
        console.warn('Auth check failed:', error);
        return false;
      }
    };

    const checkAuth = () => {
      const authState = checkAuthState();
      setIsAuthenticated(authState);
    };

    // Check immediately on mount
    checkAuth();
    
    // Also check after a short delay to catch Zustand hydration (works in both dev and production)
    const timer = setTimeout(checkAuth, 100);
    return () => clearTimeout(timer);
  }, [token, user]);

  const tabs: { id: TabType; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Overview', icon: <Zap className="w-4 h-4" /> },
    { id: 'how-it-works', label: 'How It Works', icon: <ArrowRight className="w-4 h-4" /> },
    { id: 'roles', label: 'Roles & Access', icon: <Users className="w-4 h-4" /> },
    { id: 'security', label: 'Security', icon: <Shield className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-slate-50 via-white to-slate-50 dark:from-slate-900 dark:via-slate-800 dark:to-slate-900">
      <AnimatedBackground />
      
      {/* Header */}
      <motion.header
        initial={{ y: -20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.5 }}
        className="relative z-10 p-6 sm:p-8"
      >
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.2, duration: 0.5 }}
            className="flex items-center gap-3"
          >
            <Logo size={40} animated={true} />
            <span className="text-2xl font-bold bg-gradient-to-r from-primary-600 to-accent-500 bg-clip-text text-transparent">
              Valtrix
            </span>
          </motion.div>
          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.3, duration: 0.5 }}
            className="flex items-center gap-4"
          >
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={() => {
                // Production-safe navigation
                if (typeof window !== 'undefined') {
                  router.push('/tasks-board');
                }
              }}
              className="px-6 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-500 text-white font-semibold shadow-lg hover:from-emerald-700 hover:to-emerald-600 transition-colors"
            >
              View Task Board
            </motion.button>
            {!mounted ? (
              // Show Login during SSR to match initial client render
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => {
                  if (typeof window !== 'undefined') {
                    router.push('/login');
                  }
                }}
                className="px-6 py-2 rounded-xl bg-gradient-to-r from-primary-600 to-primary-500 text-white font-semibold shadow-lg hover:from-primary-700 hover:to-primary-600 transition-colors"
              >
                Login
              </motion.button>
            ) : isAuthenticated ? (
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => {
                  if (typeof window !== 'undefined') {
                    // Get role-based redirect path (CEO → /home, everyone else → /board)
                    const currentUser = user || (localStorage.getItem('user') ? JSON.parse(localStorage.getItem('user') || '{}') : null);
                    const redirectPath = getRoleBasedRedirectPath(currentUser);
                    router.push(redirectPath);
                  }
                }}
                className="px-6 py-2 rounded-xl bg-gradient-to-r from-primary-600 to-primary-500 text-white font-semibold shadow-lg hover:from-primary-700 hover:to-primary-600 transition-colors"
              >
                Go to Dashboard
              </motion.button>
            ) : (
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => {
                  if (typeof window !== 'undefined') {
                    router.push('/login');
                  }
                }}
                className="px-6 py-2 rounded-xl bg-gradient-to-r from-primary-600 to-primary-500 text-white font-semibold shadow-lg hover:from-primary-700 hover:to-primary-600 transition-colors"
              >
                Login
              </motion.button>
            )}
          </motion.div>
        </div>
      </motion.header>

      {/* Main Content */}
      <main className="flex-1 relative z-10 px-4 sm:px-6 lg:px-8 pb-12">
        <div className="max-w-7xl mx-auto">
          {/* Hero Section */}
          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.4, duration: 0.6 }}
            className="text-center mb-12 mt-8"
          >
            <h1 className="text-5xl sm:text-6xl lg:text-7xl font-bold mb-6 bg-gradient-to-r from-primary-600 via-primary-500 to-accent-500 bg-clip-text text-transparent">
              Enterprise Task Management
              <br />
              <span className="text-4xl sm:text-5xl lg:text-6xl">Made Simple</span>
            </h1>
            <p className="text-xl sm:text-2xl text-gray-600 dark:text-gray-400 max-w-3xl mx-auto mb-8">
              Streamline workflows, enhance collaboration, and maintain complete visibility across your organization
            </p>
          </motion.div>

          {/* Tab Navigation */}
          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.5, duration: 0.6 }}
            className="mb-8"
          >
            <GlassPanel intensity="medium" className="p-2">
              <div className="flex flex-wrap gap-2 justify-center">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`
                      flex items-center gap-2 px-6 py-3 rounded-xl font-medium transition-all duration-200
                      ${activeTab === tab.id
                        ? 'bg-gradient-to-r from-primary-600 to-primary-500 text-white shadow-lg'
                        : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700/50'
                      }
                    `}
                  >
                    {tab.icon}
                    {tab.label}
                  </button>
                ))}
              </div>
            </GlassPanel>
          </motion.div>

          {/* Tab Content */}
          <div className="min-h-[600px]">
            <AnimatePresence mode="wait">
              {activeTab === 'overview' && (
                <motion.div
                  key="overview"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  transition={{ duration: 0.3 }}
                >
                  <OverviewTab />
                </motion.div>
              )}

              {activeTab === 'how-it-works' && (
                <motion.div
                  key="how-it-works"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  transition={{ duration: 0.3 }}
                >
                  <HowItWorksTab />
                </motion.div>
              )}

              {activeTab === 'roles' && (
                <motion.div
                  key="roles"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  transition={{ duration: 0.3 }}
                >
                  <RolesTab />
                </motion.div>
              )}

              {activeTab === 'security' && (
                <motion.div
                  key="security"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  transition={{ duration: 0.3 }}
                >
                  <SecurityTab />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </main>
    </div>
  );
}

// Overview Tab Component
function OverviewTab() {
  const features = [
    {
      icon: <Briefcase className="w-8 h-8" />,
      title: 'Project Management',
      description: 'Create, organize, and manage projects with granular access control',
    },
    {
      icon: <FileText className="w-8 h-8" />,
      title: 'Ticket System',
      description: 'Track tasks, assign priorities, and monitor progress in real-time',
    },
    {
      icon: <Users className="w-8 h-8" />,
      title: 'Team Collaboration',
      description: 'Work seamlessly with your team members and managers',
    },
    {
      icon: <Shield className="w-8 h-8" />,
      title: 'Role-Based Access',
      description: 'Strict permissions ensure data security and proper access control',
    },
  ];

  return (
    <GlassPanel intensity="strong" className="p-8 sm:p-12">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.2 }}
      >
        <h2 className="text-4xl font-bold mb-4 bg-gradient-to-r from-primary-600 to-accent-500 bg-clip-text text-transparent">
          Welcome to Valtrix
        </h2>
        <p className="text-lg text-gray-600 dark:text-gray-400 mb-8">
          A comprehensive enterprise task management solution designed to streamline your workflow,
          enhance team collaboration, and provide complete visibility across your organization.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-10">
          {features.map((feature, index) => (
            <motion.div
              key={feature.title}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 + index * 0.1 }}
              whileHover={{ scale: 1.02, y: -5 }}
              className="p-6 rounded-2xl bg-white/50 dark:bg-slate-800/50 backdrop-blur-sm border border-gray-200 dark:border-gray-700 hover:shadow-lg transition-all"
            >
              <div className="text-primary-600 dark:text-primary-400 mb-4">
                {feature.icon}
              </div>
              <h3 className="text-xl font-semibold mb-2 text-gray-900 dark:text-gray-100">
                {feature.title}
              </h3>
              <p className="text-gray-600 dark:text-gray-400">
                {feature.description}
              </p>
            </motion.div>
          ))}
        </div>
      </motion.div>
    </GlassPanel>
  );
}

// How It Works Tab Component
function HowItWorksTab() {
  const steps = [
    {
      step: 1,
      title: 'Project Creation',
      description: 'Managers and Operations Heads create projects with specific access controls',
      icon: <Building2 className="w-6 h-6" />,
    },
    {
      step: 2,
      title: 'Role Assignment',
      description: 'Users are assigned roles (CEO, Manager, Team Member, HR, Sales) with appropriate permissions',
      icon: <UserCheck className="w-6 h-6" />,
    },
    {
      step: 3,
      title: 'Ticket Management',
      description: 'Tickets are created within projects and assigned to team members based on visibility rules',
      icon: <FileText className="w-6 h-6" />,
    },
    {
      step: 4,
      title: 'Hierarchical Visibility',
      description: 'Managers see their team\'s work, team members see assigned tickets, CEO sees everything',
      icon: <Eye className="w-6 h-6" />,
    },
  ];

  return (
    <GlassPanel intensity="strong" className="p-8 sm:p-12">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.2 }}
      >
        <h2 className="text-4xl font-bold mb-4 bg-gradient-to-r from-primary-600 to-accent-500 bg-clip-text text-transparent">
          How It Works
        </h2>
        <p className="text-lg text-gray-600 dark:text-gray-400 mb-12">
          Our system follows a clear workflow that ensures proper access control and efficient task management.
        </p>

        <div className="space-y-8">
          {steps.map((step, index) => (
            <motion.div
              key={step.step}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 + index * 0.15 }}
              className="flex gap-6 items-start relative"
            >
              <div className="flex-shrink-0 relative z-10">
                <div className="w-16 h-16 rounded-full bg-gradient-to-r from-primary-600 to-primary-500 flex items-center justify-center text-white font-bold text-xl shadow-lg">
                  {step.step}
                </div>
              </div>
              <div className="flex-1 pt-2">
                <div className="flex items-center gap-3 mb-2">
                  <div className="text-primary-600 dark:text-primary-400">
                    {step.icon}
                  </div>
                  <h3 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">
                    {step.title}
                  </h3>
                </div>
                <p className="text-gray-600 dark:text-gray-400 text-lg">
                  {step.description}
                </p>
              </div>
              {index < steps.length - 1 && (
                <motion.div
                  initial={{ scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{ delay: 0.5 + index * 0.15, duration: 0.5 }}
                  className="absolute left-8 top-16 w-0.5 h-20 bg-gradient-to-b from-primary-500 to-primary-300"
                />
              )}
            </motion.div>
          ))}
        </div>
      </motion.div>
    </GlassPanel>
  );
}

// Roles Tab Component
function RolesTab() {
  const roles = [
    {
      role: 'CEO',
      icon: <Crown className="w-6 h-6" />,
      color: 'from-yellow-500 to-yellow-600',
      description: 'Full system visibility and control',
      permissions: [
        'View all projects and tickets',
        'Create personal reminder tasks',
        'Executive access control',
        'Complete system oversight',
      ],
    },
    {
      role: 'Operations Head',
      icon: <Briefcase className="w-6 h-6" />,
      color: 'from-blue-500 to-blue-600',
      description: 'Project management and oversight',
      permissions: [
        'Create and manage projects',
        'Assign project managers',
        'View assigned projects',
        'Team coordination',
      ],
    },
    {
      role: 'Managers',
      icon: <Users className="w-6 h-6" />,
      color: 'from-green-500 to-green-600',
      description: 'Team and project management',
      permissions: [
        'View assigned projects only',
        'Manage team members',
        'Create and assign tickets',
        'Monitor team progress',
      ],
    },
    {
      role: 'Team Members',
      icon: <UserCheck className="w-6 h-6" />,
      color: 'from-purple-500 to-purple-600',
      description: 'Task execution and collaboration',
      permissions: [
        'View assigned tickets',
        'Update ticket status',
        'Collaborate on tasks',
        'Track personal progress',
      ],
    },
    {
      role: 'HR & Sales',
      icon: <FileText className="w-6 h-6" />,
      color: 'from-orange-500 to-orange-600',
      description: 'Ticket-based access only',
      permissions: [
        'View assigned tickets',
        'No project access required',
        'Department-specific tasks',
        'Focused workflow',
      ],
    },
  ];

  return (
    <GlassPanel intensity="strong" className="p-8 sm:p-12">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.2 }}
      >
        <h2 className="text-4xl font-bold mb-4 bg-gradient-to-r from-primary-600 to-accent-500 bg-clip-text text-transparent">
          Roles & Access Control
        </h2>
        <p className="text-lg text-gray-600 dark:text-gray-400 mb-12">
          Our system implements strict role-based access control to ensure data security and proper visibility.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {roles.map((role, index) => (
            <motion.div
              key={role.role}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 + index * 0.1 }}
              whileHover={{ scale: 1.05, y: -5 }}
              className="p-6 rounded-2xl bg-white/50 dark:bg-slate-800/50 backdrop-blur-sm border border-gray-200 dark:border-gray-700 hover:shadow-lg transition-all"
            >
              <div className={`w-12 h-12 rounded-xl bg-gradient-to-r ${role.color} flex items-center justify-center text-white mb-4 shadow-lg`}>
                {role.icon}
              </div>
              <h3 className="text-2xl font-bold mb-2 text-gray-900 dark:text-gray-100">
                {role.role}
              </h3>
              <p className="text-gray-600 dark:text-gray-400 mb-4">
                {role.description}
              </p>
              <ul className="space-y-2">
                {role.permissions.map((permission, permIndex) => (
                  <li key={permIndex} className="flex items-start gap-2 text-sm text-gray-600 dark:text-gray-400">
                    <CheckCircle2 className="w-4 h-4 text-primary-600 dark:text-primary-400 mt-0.5 flex-shrink-0" />
                    <span>{permission}</span>
                  </li>
                ))}
              </ul>
            </motion.div>
          ))}
        </div>
      </motion.div>
    </GlassPanel>
  );
}

// Security Tab Component
function SecurityTab() {
  const securityFeatures = [
    {
      icon: <Lock className="w-8 h-8" />,
      title: 'Project-Level Isolation',
      description: 'Strict project-level access control ensures users only see data they\'re authorized to access',
    },
    {
      icon: <Shield className="w-8 h-8" />,
      title: 'Role-Based Permissions',
      description: 'Granular permissions based on user roles prevent unauthorized access to sensitive information',
    },
    {
      icon: <EyeOff className="w-8 h-8" />,
      title: 'Hierarchical Visibility',
      description: 'Managers see their team\'s work, while team members only see assigned tickets',
    },
    {
      icon: <CheckCircle2 className="w-8 h-8" />,
      title: 'Secure Authentication',
      description: 'Enterprise-grade authentication with Supabase ensures secure access to the system',
    },
  ];

  return (
    <GlassPanel intensity="strong" className="p-8 sm:p-12">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.2 }}
      >
        <h2 className="text-4xl font-bold mb-4 bg-gradient-to-r from-primary-600 to-accent-500 bg-clip-text text-transparent">
          Security & Permissions
        </h2>
        <p className="text-lg text-gray-600 dark:text-gray-400 mb-12">
          Security is at the core of our system. We implement multiple layers of protection to ensure your data remains safe and accessible only to authorized personnel.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-12">
          {securityFeatures.map((feature, index) => (
            <motion.div
              key={feature.title}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 + index * 0.1 }}
              whileHover={{ scale: 1.02, y: -5 }}
              className="p-6 rounded-2xl bg-white/50 dark:bg-slate-800/50 backdrop-blur-sm border border-gray-200 dark:border-gray-700 hover:shadow-lg transition-all"
            >
              <div className="text-primary-600 dark:text-primary-400 mb-4">
                {feature.icon}
              </div>
              <h3 className="text-xl font-semibold mb-2 text-gray-900 dark:text-gray-100">
                {feature.title}
              </h3>
              <p className="text-gray-600 dark:text-gray-400">
                {feature.description}
              </p>
            </motion.div>
          ))}
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.7 }}
          className="p-6 rounded-2xl bg-gradient-to-r from-primary-50 to-accent-50 dark:from-primary-900/20 dark:to-accent-900/20 border border-primary-200 dark:border-primary-800"
        >
          <h3 className="text-2xl font-semibold mb-4 text-gray-900 dark:text-gray-100">
            Key Security Principles
          </h3>
          <ul className="space-y-3">
            <li className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-primary-600 dark:text-primary-400 mt-0.5 flex-shrink-0" />
              <span className="text-gray-700 dark:text-gray-300">
                <strong>Zero Trust Architecture:</strong> Every access request is verified, regardless of user role
              </span>
            </li>
            <li className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-primary-600 dark:text-primary-400 mt-0.5 flex-shrink-0" />
              <span className="text-gray-700 dark:text-gray-300">
                <strong>Least Privilege:</strong> Users only receive the minimum permissions necessary for their role
              </span>
            </li>
            <li className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-primary-600 dark:text-primary-400 mt-0.5 flex-shrink-0" />
              <span className="text-gray-700 dark:text-gray-300">
                <strong>Data Isolation:</strong> Project-level isolation ensures complete data separation
              </span>
            </li>
            <li className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-primary-600 dark:text-primary-400 mt-0.5 flex-shrink-0" />
              <span className="text-gray-700 dark:text-gray-300">
                <strong>Audit Trail:</strong> All actions are logged for security and compliance purposes
              </span>
            </li>
          </ul>
        </motion.div>
      </motion.div>
    </GlassPanel>
  );
}


