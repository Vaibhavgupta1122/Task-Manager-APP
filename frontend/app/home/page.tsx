'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuthStore } from '@/lib/store';
import { ceoAnalyticsAPI, authAPI, type CEODashboardData, type CEOInsights } from '@/lib/api';
import { isCEO } from '@/lib/role-utils';
import { 
  TrendingUp, 
  TrendingDown,
  AlertTriangle,
  CheckCircle2,
  Users,
  Building2,
  Activity,
  RefreshCw,
  Loader2,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Target,
  Clock,
  AlertCircle,
  BarChart3,
  Zap,
  Info,
  ArrowRight,
  Lightbulb,
  Gauge,
  TrendingUp as TrendUpIcon
} from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import AnimatedBackground from '@/components/ui/AnimatedBackground';
import Card3D from '@/components/ui/Card3D';
import GlassPanel from '@/components/ui/GlassPanel';
import Button3D from '@/components/ui/Button3D';
import InsightGraphs from '@/components/ai-insights/InsightGraphs';
import RiskTable from '@/components/ai-insights/RiskTable';
import RecommendationCard from '@/components/ai-insights/RecommendationCard';
import { formatISTTime, formatISTDate } from '@/lib/timezone';
import { LineChart, Line, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, AreaChart, Area } from 'recharts';

export const dynamic = 'force-dynamic';

// Animated number counter component
function AnimatedNumber({ value, duration = 1 }: { value: number; duration?: number }) {
  const [displayValue, setDisplayValue] = useState(0);

  useEffect(() => {
    const startValue = displayValue;
    const endValue = value;
    const startTime = Date.now();
    const durationMs = duration * 1000;

    const animate = () => {
      const now = Date.now();
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / durationMs, 1);
      
      // Easing function for smooth animation
      const easeOutQuart = 1 - Math.pow(1 - progress, 4);
      const current = Math.round(startValue + (endValue - startValue) * easeOutQuart);
      
      setDisplayValue(current);

      if (progress < 1) {
        requestAnimationFrame(animate);
      } else {
        setDisplayValue(endValue);
      }
    };

    requestAnimationFrame(animate);
  }, [value, duration]);

  return <span>{displayValue}</span>;
}

export default function HomePage() {
  const router = useRouter();
  const authUser = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const [dashboardData, setDashboardData] = useState<CEODashboardData | null>(null);
  const [insights, setInsights] = useState<CEOInsights | null>(null);
  const [loading, setLoading] = useState(true);
  const [insightsLoading, setInsightsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set(['executiveSummary', 'systemPulse']));
  const [hoveredCard, setHoveredCard] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const checkAuth = async () => {
      const storedToken = localStorage.getItem('access_token');
      const storedUser = localStorage.getItem('user');
      
      const hasToken = token || (storedToken && storedToken.trim().length > 0);
      const hasUser = authUser || (storedUser && storedUser !== 'null' && storedUser !== 'undefined');

      if (!hasToken || !hasUser) {
        router.replace('/login');
        return false;
      }

      // Get user from store or localStorage
      let user = authUser;
      if (!user && storedUser) {
        try {
          user = JSON.parse(storedUser);
        } catch (e) {
          console.error('Failed to parse user from localStorage:', e);
          router.replace('/login');
          return false;
        }
      }

      // If user data is missing role, try to refresh it
      if (user && !user.role) {
        try {
          const freshUser = await authAPI.getMe();
          const userData = freshUser.user || freshUser;
          if (userData && userData.role) {
            user = userData;
            // Update store
            const storeState = useAuthStore.getState();
            storeState.setAuth(userData, storedToken || '');
          }
        } catch (err) {
          console.warn('Failed to refresh user data:', err);
        }
      }

      // STRICT CEO-ONLY CHECK using utility function
      if (!isCEO(user)) {
        console.log('Access denied to /home - user is not CEO:', {
          role: user?.role,
          roleName: user?.role?.name,
          isCEO: isCEO(user)
        });
        router.replace('/board');
        return false;
      }

      return true;
    };

    const timer = setTimeout(() => {
      checkAuth().then((hasAccess) => {
        if (hasAccess) {
          loadData();
        }
      });
    }, 200);

    return () => clearTimeout(timer);
  }, [token, authUser, router]);

  const loadData = async () => {
    try {
      setLoading(true);
      setInsightsLoading(true);
      setError(null);
      
      const [dashboardResult, insightsResult] = await Promise.allSettled([
        ceoAnalyticsAPI.getDashboard(),
        ceoAnalyticsAPI.getInsights()
      ]);
      
      if (dashboardResult.status === 'fulfilled') {
        setDashboardData(dashboardResult.value);
      } else {
        console.error('Failed to load dashboard:', dashboardResult.reason);
        setError('Failed to load analytics data');
      }
      
      if (insightsResult.status === 'fulfilled') {
        setInsights(insightsResult.value);
      } else {
        console.warn('Failed to load insights:', insightsResult.reason);
      }
      
      setLoading(false);
      setInsightsLoading(false);
    } catch (err: any) {
      console.error('Error loading CEO analytics:', err);
      setError(err.message || 'Failed to load dashboard data');
      setLoading(false);
      setInsightsLoading(false);
    }
  };

  const refreshInsights = async () => {
    try {
      setRefreshing(true);
      const newInsights = await ceoAnalyticsAPI.getInsights(true);
      setInsights(newInsights);
    } catch (err: any) {
      console.error('Error refreshing insights:', err);
    } finally {
      setRefreshing(false);
    }
  };

  const toggleSection = (section: string) => {
    setExpandedSections(prev => {
      const next = new Set(prev);
      if (next.has(section)) {
        next.delete(section);
      } else {
        next.add(section);
      }
      return next;
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-base)]">
        <Card3D intensity={8}>
          <GlassPanel intensity="medium" className="p-8 text-center max-w-md">
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
              className="w-12 h-12 mx-auto mb-4 rounded-full border-4 border-primary-200 border-t-primary-600"
            />
            <p className="text-[var(--text-secondary)]">Loading executive dashboard...</p>
          </GlassPanel>
        </Card3D>
      </div>
    );
  }

  if (error && !dashboardData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-base)]">
        <Card3D intensity={8}>
          <GlassPanel intensity="medium" className="p-8 text-center max-w-md">
            <p className="text-red-600 dark:text-red-400 mb-4 font-semibold">{error}</p>
            <Button3D onClick={() => loadData()} variant="primary">
              Retry
            </Button3D>
          </GlassPanel>
        </Card3D>
      </div>
    );
  }

  // Prepare chart data
  const departmentChartData = dashboardData?.departmentIntelligence.map(dept => ({
    name: dept.departmentName.length > 10 ? dept.departmentName.substring(0, 10) + '...' : dept.departmentName,
    active: dept.activeTicketCount,
    completed: dept.completedTicketCount,
    overdue: dept.overdueTicketCount
  })) || [];

  const workloadChartData = dashboardData?.peopleIntelligence.workloadDistribution.slice(0, 10).map(person => ({
    name: person.name.length > 15 ? person.name.substring(0, 15) + '...' : person.name,
    tickets: person.activeTicketCount
  })) || [];

  const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899'];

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
                  Executive Dashboard
                </p>
                <h1 className="text-4xl font-bold bg-gradient-to-r from-primary-600 via-primary-500 to-accent-500 bg-clip-text text-transparent">
                  CEO Analytics
                </h1>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">
                  Executive-level intelligence and AI-powered insights
                </p>
              </div>
              <div className="flex gap-2">
                <Button3D 
                  onClick={refreshInsights} 
                  variant="secondary" 
                  disabled={refreshing}
                >
                  {refreshing ? (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4 mr-2" />
                  )}
                  Refresh Insights
                </Button3D>
                <Button3D 
                  onClick={() => router.push('/board')} 
                  variant="secondary"
                >
                  <BarChart3 className="w-4 h-4 mr-2" />
                  Go to Board
                </Button3D>
              </div>
            </motion.div>

            {/* Executive Summary */}
            {insights && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
              >
                <Card3D intensity={10}>
                  <GlassPanel intensity="strong" className="p-6">
                    <div className="flex items-center justify-between mb-4">
                      <h2 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <motion.div
                          animate={{ rotate: [0, 360] }}
                          transition={{ duration: 20, repeat: Infinity, ease: 'linear' }}
                        >
                          <Sparkles className="w-6 h-6 text-accent-500" />
                        </motion.div>
                        Executive Summary
                      </h2>
                      <motion.button
                        onClick={() => toggleSection('executiveSummary')}
                        className="p-1 rounded-lg hover:bg-white/5 transition-colors"
                        whileHover={{ scale: 1.1 }}
                        whileTap={{ scale: 0.9 }}
                      >
                        <motion.div
                          animate={{ rotate: expandedSections.has('executiveSummary') ? 180 : 0 }}
                          transition={{ duration: 0.2 }}
                        >
                          <ChevronDown className="w-4 h-4" />
                        </motion.div>
                      </motion.button>
                    </div>
                    <AnimatePresence>
                      {expandedSections.has('executiveSummary') && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden"
                        >
                          <div className="p-4 rounded-xl bg-gradient-to-br from-primary-500/10 to-accent-500/10 border border-primary-500/20">
                            <p className="text-[var(--text-secondary)] leading-relaxed text-base">
                              {insights.executiveSummary}
                            </p>
                            {insights.cached && (
                              <p className="text-xs text-[var(--text-muted)] mt-4 text-right flex items-center justify-end gap-2">
                                <Clock className="w-3 h-3" />
                                Cached • Last updated: {formatISTDate(insights.timestamp)}
                              </p>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </GlassPanel>
                </Card3D>
              </motion.div>
            )}

            {/* System Pulse - Enhanced with animations */}
            {dashboardData && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
              >
                <Card3D intensity={10}>
                  <GlassPanel intensity="strong" className="p-6">
                    <div className="flex items-center justify-between mb-6">
                      <h2 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <motion.div
                          animate={{ scale: [1, 1.2, 1] }}
                          transition={{ duration: 2, repeat: Infinity, repeatDelay: 1 }}
                        >
                          <Activity className="w-6 h-6 text-primary-500" />
                        </motion.div>
                        System Pulse
                      </h2>
                      <motion.button
                        onClick={() => toggleSection('systemPulse')}
                        className="p-1 rounded-lg hover:bg-white/5 transition-colors"
                        whileHover={{ scale: 1.1 }}
                        whileTap={{ scale: 0.9 }}
                      >
                        <motion.div
                          animate={{ rotate: expandedSections.has('systemPulse') ? 180 : 0 }}
                          transition={{ duration: 0.2 }}
                        >
                          <ChevronDown className="w-4 h-4" />
                        </motion.div>
                      </motion.button>
                    </div>
                    <AnimatePresence>
                      {expandedSections.has('systemPulse') && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden"
                        >
                          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                            <motion.div
                              whileHover={{ scale: 1.05, y: -5 }}
                              onHoverStart={() => setHoveredCard('total')}
                              onHoverEnd={() => setHoveredCard(null)}
                            >
                              <KPICard
                                label="Total Tickets"
                                value={dashboardData.systemPulse.totalTickets}
                                icon={Target}
                                trend={null}
                                color="primary"
                                animated
                              />
                            </motion.div>
                            <motion.div
                              whileHover={{ scale: 1.05, y: -5 }}
                              onHoverStart={() => setHoveredCard('open')}
                              onHoverEnd={() => setHoveredCard(null)}
                            >
                              <KPICard
                                label="Open Tickets"
                                value={dashboardData.systemPulse.openTickets}
                                icon={Activity}
                                trend={null}
                                color="blue"
                                animated
                              />
                            </motion.div>
                            <motion.div
                              whileHover={{ scale: 1.05, y: -5 }}
                              onHoverStart={() => setHoveredCard('sla')}
                              onHoverEnd={() => setHoveredCard(null)}
                            >
                              <KPICard
                                label="SLA Health"
                                value={`${dashboardData.systemPulse.slaHealthScore.toFixed(0)}%`}
                                icon={Gauge}
                                trend={dashboardData.systemPulse.slaHealthScore >= 80 ? 'up' : 'down'}
                                color={dashboardData.systemPulse.slaHealthScore >= 80 ? 'green' : 'red'}
                                animated
                                progress={dashboardData.systemPulse.slaHealthScore}
                              />
                            </motion.div>
                            <motion.div
                              whileHover={{ scale: 1.05, y: -5 }}
                              onHoverStart={() => setHoveredCard('balance')}
                              onHoverEnd={() => setHoveredCard(null)}
                            >
                              <KPICard
                                label="Workload Balance"
                                value={`${dashboardData.systemPulse.workloadBalanceIndex.toFixed(0)}%`}
                                icon={Users}
                                trend={dashboardData.systemPulse.workloadBalanceIndex >= 70 ? 'up' : 'down'}
                                color={dashboardData.systemPulse.workloadBalanceIndex >= 70 ? 'green' : 'yellow'}
                                animated
                                progress={dashboardData.systemPulse.workloadBalanceIndex}
                              />
                            </motion.div>
                          </div>
                          
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <motion.div
                              initial={{ opacity: 0, x: -20 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ delay: 0.3 }}
                              whileHover={{ scale: 1.02 }}
                              className="p-6 rounded-xl bg-gradient-to-br from-red-500/10 to-red-500/5 border border-red-500/20"
                            >
                              <div className="flex items-center justify-between mb-3">
                                <div className="text-sm font-semibold text-[var(--text-secondary)] flex items-center gap-2">
                                  <AlertCircle className="w-4 h-4 text-red-500" />
                                  Overdue Tickets
                                </div>
                                <span className="text-xs text-[var(--text-muted)]">
                                  {dashboardData.systemPulse.overdueRatio.toFixed(1)}% of total
                                </span>
                              </div>
                              <div className="text-4xl font-bold text-red-500 mb-2">
                                <AnimatedNumber value={dashboardData.systemPulse.overdueCount} />
                              </div>
                              <div className="h-2 rounded-full bg-red-500/20 overflow-hidden">
                                <motion.div
                                  initial={{ width: 0 }}
                                  animate={{ width: `${Math.min(dashboardData.systemPulse.overdueRatio, 100)}%` }}
                                  transition={{ duration: 1, delay: 0.5 }}
                                  className="h-full bg-gradient-to-r from-red-500 to-red-600 rounded-full"
                                />
                              </div>
                            </motion.div>
                            
                            <motion.div
                              initial={{ opacity: 0, x: 20 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ delay: 0.3 }}
                              whileHover={{ scale: 1.02 }}
                              className="p-6 rounded-xl bg-gradient-to-br from-green-500/10 to-green-500/5 border border-green-500/20"
                            >
                              <div className="flex items-center justify-between mb-3">
                                <div className="text-sm font-semibold text-[var(--text-secondary)] flex items-center gap-2">
                                  <CheckCircle2 className="w-4 h-4 text-green-500" />
                                  Completion Rate
                                </div>
                                <span className="text-xs text-[var(--text-muted)]">
                                  {dashboardData.systemPulse.closedTickets} completed
                                </span>
                              </div>
                              <div className="text-4xl font-bold text-green-500 mb-2">
                                <AnimatedNumber value={Math.round(dashboardData.systemPulse.completionRate)} />%
                              </div>
                              <div className="h-2 rounded-full bg-green-500/20 overflow-hidden">
                                <motion.div
                                  initial={{ width: 0 }}
                                  animate={{ width: `${Math.min(dashboardData.systemPulse.completionRate, 100)}%` }}
                                  transition={{ duration: 1, delay: 0.5 }}
                                  className="h-full bg-gradient-to-r from-green-500 to-green-600 rounded-full"
                                />
                              </div>
                            </motion.div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </GlassPanel>
                </Card3D>
              </motion.div>
            )}

            {/* Key Risks - Enhanced */}
            {insights && insights.keyRisks.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.25 }}
              >
                <Card3D intensity={10}>
                  <GlassPanel intensity="strong" className="p-6">
                    <div className="flex items-center justify-between mb-6">
                      <h2 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <AlertTriangle className="w-6 h-6 text-red-500" />
                        Key Risks
                      </h2>
                      <motion.button
                        onClick={() => toggleSection('risks')}
                        className="p-1 rounded-lg hover:bg-white/5 transition-colors"
                        whileHover={{ scale: 1.1 }}
                        whileTap={{ scale: 0.9 }}
                      >
                        <motion.div
                          animate={{ rotate: expandedSections.has('risks') ? 180 : 0 }}
                          transition={{ duration: 0.2 }}
                        >
                          <ChevronDown className="w-4 h-4" />
                        </motion.div>
                      </motion.button>
                    </div>
                    <AnimatePresence>
                      {expandedSections.has('risks') && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden"
                        >
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {insights.keyRisks.map((risk, idx) => (
                              <motion.div
                                key={idx}
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: idx * 0.1 }}
                                whileHover={{ scale: 1.02, y: -5 }}
                                className={`p-5 rounded-xl border ${
                                  risk.severity === 'HIGH' ? 'bg-red-500/10 border-red-500/30' :
                                  risk.severity === 'MEDIUM' ? 'bg-yellow-500/10 border-yellow-500/30' :
                                  'bg-blue-500/10 border-blue-500/30'
                                }`}
                              >
                                <div className="flex items-start justify-between mb-3">
                                  <h3 className="font-bold text-[var(--text-primary)] flex items-center gap-2">
                                    <AlertTriangle className={`w-5 h-5 ${
                                      risk.severity === 'HIGH' ? 'text-red-500' :
                                      risk.severity === 'MEDIUM' ? 'text-yellow-500' :
                                      'text-blue-500'
                                    }`} />
                                    {risk.title}
                                  </h3>
                                  <span className={`text-xs px-2 py-1 rounded-full font-semibold ${
                                    risk.severity === 'HIGH' ? 'bg-red-500/20 text-red-400' :
                                    risk.severity === 'MEDIUM' ? 'bg-yellow-500/20 text-yellow-400' :
                                    'bg-blue-500/20 text-blue-400'
                                  }`}>
                                    {risk.severity}
                                  </span>
                                </div>
                                <p className="text-sm text-[var(--text-secondary)] mb-3">
                                  {risk.description}
                                </p>
                                <div className="p-3 rounded-lg bg-black/20 border border-white/5">
                                  <p className="text-xs font-semibold text-[var(--text-muted)] mb-1">Impact</p>
                                  <p className="text-xs text-[var(--text-secondary)]">{risk.impact}</p>
                                </div>
                              </motion.div>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </GlassPanel>
                </Card3D>
              </motion.div>
            )}

            {/* Department Intelligence - Enhanced with charts */}
            {dashboardData && dashboardData.departmentIntelligence.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 }}
              >
                <Card3D intensity={10}>
                  <GlassPanel intensity="strong" className="p-6">
                    <div className="flex items-center justify-between mb-6">
                      <h2 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <Building2 className="w-6 h-6 text-primary-500" />
                        Department Intelligence
                      </h2>
                      <motion.button
                        onClick={() => toggleSection('departments')}
                        className="p-1 rounded-lg hover:bg-white/5 transition-colors"
                        whileHover={{ scale: 1.1 }}
                        whileTap={{ scale: 0.9 }}
                      >
                        <motion.div
                          animate={{ rotate: expandedSections.has('departments') ? 180 : 0 }}
                          transition={{ duration: 0.2 }}
                        >
                          <ChevronDown className="w-4 h-4" />
                        </motion.div>
                      </motion.button>
                    </div>
                    <AnimatePresence>
                      {expandedSections.has('departments') && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden space-y-6"
                        >
                          {/* Department Chart */}
                          {departmentChartData.length > 0 && (
                            <motion.div
                              initial={{ opacity: 0, y: 20 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="p-6 rounded-xl bg-[var(--bg-muted)]/30 border border-white/10"
                            >
                              <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-4">
                                Department Ticket Distribution
                              </h3>
                              <ResponsiveContainer width="100%" height={300}>
                                <BarChart data={departmentChartData}>
                                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                                  <XAxis 
                                    dataKey="name" 
                                    stroke="rgba(255,255,255,0.5)"
                                    tick={{ fill: 'rgba(255,255,255,0.7)', fontSize: 11 }}
                                    angle={-45}
                                    textAnchor="end"
                                    height={100}
                                  />
                                  <YAxis 
                                    stroke="rgba(255,255,255,0.5)"
                                    tick={{ fill: 'rgba(255,255,255,0.7)', fontSize: 12 }}
                                  />
                                  <Tooltip 
                                    contentStyle={{ 
                                      backgroundColor: 'rgba(0,0,0,0.9)', 
                                      border: '1px solid rgba(255,255,255,0.1)',
                                      borderRadius: '8px'
                                    }}
                                  />
                                  <Legend />
                                  <Bar dataKey="active" fill="#3b82f6" name="Active" radius={[8, 8, 0, 0]} />
                                  <Bar dataKey="completed" fill="#10b981" name="Completed" radius={[8, 8, 0, 0]} />
                                  <Bar dataKey="overdue" fill="#ef4444" name="Overdue" radius={[8, 8, 0, 0]} />
                                </BarChart>
                              </ResponsiveContainer>
                            </motion.div>
                          )}

                          {/* Department Cards */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {dashboardData.departmentIntelligence.map((dept, idx) => (
                              <motion.div
                                key={dept.departmentId}
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: idx * 0.1 }}
                                whileHover={{ scale: 1.02, y: -5 }}
                              >
                                <DepartmentCard
                                  department={dept}
                                  insights={insights?.departmentInsights[dept.departmentName]}
                                />
                              </motion.div>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </GlassPanel>
                </Card3D>
              </motion.div>
            )}

            {/* People Intelligence - Enhanced */}
            {dashboardData && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.4 }}
              >
                <Card3D intensity={10}>
                  <GlassPanel intensity="strong" className="p-6">
                    <div className="flex items-center justify-between mb-6">
                      <h2 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <Users className="w-6 h-6 text-primary-500" />
                        People Intelligence
                      </h2>
                      <motion.button
                        onClick={() => toggleSection('people')}
                        className="p-1 rounded-lg hover:bg-white/5 transition-colors"
                        whileHover={{ scale: 1.1 }}
                        whileTap={{ scale: 0.9 }}
                      >
                        <motion.div
                          animate={{ rotate: expandedSections.has('people') ? 180 : 0 }}
                          transition={{ duration: 0.2 }}
                        >
                          <ChevronDown className="w-4 h-4" />
                        </motion.div>
                      </motion.button>
                    </div>
                    <AnimatePresence>
                      {expandedSections.has('people') && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden space-y-6"
                        >
                          {/* Workload Chart */}
                          {workloadChartData.length > 0 && (
                            <motion.div
                              initial={{ opacity: 0, y: 20 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="p-6 rounded-xl bg-[var(--bg-muted)]/30 border border-white/10"
                            >
                              <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-4">
                                Top 10 Workload Distribution
                              </h3>
                              <ResponsiveContainer width="100%" height={250}>
                                <BarChart data={workloadChartData} layout="vertical">
                                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                                  <XAxis 
                                    type="number"
                                    stroke="rgba(255,255,255,0.5)"
                                    tick={{ fill: 'rgba(255,255,255,0.7)', fontSize: 12 }}
                                  />
                                  <YAxis 
                                    dataKey="name" 
                                    type="category"
                                    stroke="rgba(255,255,255,0.5)"
                                    tick={{ fill: 'rgba(255,255,255,0.7)', fontSize: 11 }}
                                    width={120}
                                  />
                                  <Tooltip 
                                    contentStyle={{ 
                                      backgroundColor: 'rgba(0,0,0,0.9)', 
                                      border: '1px solid rgba(255,255,255,0.1)',
                                      borderRadius: '8px'
                                    }}
                                  />
                                  <Bar dataKey="tickets" fill="#3b82f6" radius={[0, 8, 8, 0]} />
                                </BarChart>
                              </ResponsiveContainer>
                            </motion.div>
                          )}

                          {insights?.peopleInsights && (
                            <motion.div
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              className="p-5 rounded-xl bg-gradient-to-br from-primary-500/10 to-accent-500/10 border border-primary-500/20"
                            >
                              <div className="flex items-start gap-3">
                                <Lightbulb className="w-5 h-5 text-accent-500 flex-shrink-0 mt-0.5" />
                                <div>
                                  <h4 className="font-semibold text-[var(--text-primary)] mb-2">Rebalancing Suggestions</h4>
                                  <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                                    {insights.peopleInsights.rebalancingSuggestions}
                                  </p>
                                </div>
                              </div>
                            </motion.div>
                          )}
                          
                          {dashboardData.peopleIntelligence.overloaded.length > 0 && (
                            <div>
                              <h3 className="text-lg font-semibold text-red-500 mb-4 flex items-center gap-2">
                                <AlertTriangle className="w-5 h-5" />
                                Overloaded Employees ({dashboardData.peopleIntelligence.overloaded.length})
                              </h3>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {dashboardData.peopleIntelligence.overloaded.map((person, idx) => (
                                  <motion.div
                                    key={person.userId}
                                    initial={{ opacity: 0, x: -20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    transition={{ delay: idx * 0.1 }}
                                    whileHover={{ scale: 1.02, x: 5 }}
                                  >
                                    <PersonCard person={person} type="overloaded" />
                                  </motion.div>
                                ))}
                              </div>
                            </div>
                          )}

                          {dashboardData.peopleIntelligence.underutilized.length > 0 && (
                            <div>
                              <h3 className="text-lg font-semibold text-yellow-500 mb-4 flex items-center gap-2">
                                <Clock className="w-5 h-5" />
                                Underutilized Employees ({dashboardData.peopleIntelligence.underutilized.length})
                              </h3>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {dashboardData.peopleIntelligence.underutilized.map((person, idx) => (
                                  <motion.div
                                    key={person.userId}
                                    initial={{ opacity: 0, x: -20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    transition={{ delay: idx * 0.1 }}
                                    whileHover={{ scale: 1.02, x: 5 }}
                                  >
                                    <PersonCard person={person} type="underutilized" />
                                  </motion.div>
                                ))}
                              </div>
                            </div>
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </GlassPanel>
                </Card3D>
              </motion.div>
            )}

            {/* Predictive Insights - Enhanced */}
            {dashboardData && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.5 }}
              >
                <Card3D intensity={10}>
                  <GlassPanel intensity="strong" className="p-6">
                    <div className="flex items-center justify-between mb-6">
                      <h2 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <motion.div
                          animate={{ rotate: [0, 360] }}
                          transition={{ duration: 3, repeat: Infinity, ease: 'linear' }}
                        >
                          <Zap className="w-6 h-6 text-accent-500" />
                        </motion.div>
                        Predictive Insights
                      </h2>
                      <motion.button
                        onClick={() => toggleSection('predictive')}
                        className="p-1 rounded-lg hover:bg-white/5 transition-colors"
                        whileHover={{ scale: 1.1 }}
                        whileTap={{ scale: 0.9 }}
                      >
                        <motion.div
                          animate={{ rotate: expandedSections.has('predictive') ? 180 : 0 }}
                          transition={{ duration: 0.2 }}
                        >
                          <ChevronDown className="w-4 h-4" />
                        </motion.div>
                      </motion.button>
                    </div>
                    <AnimatePresence>
                      {expandedSections.has('predictive') && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden"
                        >
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                            <motion.div
                              whileHover={{ scale: 1.05, y: -5 }}
                              className="p-6 rounded-xl bg-gradient-to-br from-red-500/10 to-red-500/5 border border-red-500/20"
                            >
                              <div className="flex items-center justify-between mb-3">
                                <div className="text-sm font-semibold text-[var(--text-secondary)]">SLA Breach Probability</div>
                                <Info className="w-4 h-4 text-[var(--text-muted)]" />
                              </div>
                              <div className={`text-5xl font-bold mb-2 ${
                                dashboardData.predictiveInsights.slaBreachProbability > 50 ? 'text-red-500' :
                                dashboardData.predictiveInsights.slaBreachProbability > 25 ? 'text-yellow-500' :
                                'text-green-500'
                              }`}>
                                <AnimatedNumber value={Math.round(dashboardData.predictiveInsights.slaBreachProbability)} />%
                              </div>
                              <div className="h-3 rounded-full bg-red-500/20 overflow-hidden">
                                <motion.div
                                  initial={{ width: 0 }}
                                  animate={{ width: `${Math.min(dashboardData.predictiveInsights.slaBreachProbability, 100)}%` }}
                                  transition={{ duration: 1, delay: 0.5 }}
                                  className={`h-full rounded-full ${
                                    dashboardData.predictiveInsights.slaBreachProbability > 50 ? 'bg-red-500' :
                                    dashboardData.predictiveInsights.slaBreachProbability > 25 ? 'bg-yellow-500' :
                                    'bg-green-500'
                                  }`}
                                />
                              </div>
                            </motion.div>
                            
                            <motion.div
                              whileHover={{ scale: 1.05, y: -5 }}
                              className="p-6 rounded-xl bg-gradient-to-br from-yellow-500/10 to-yellow-500/5 border border-yellow-500/20"
                            >
                              <div className="flex items-center justify-between mb-3">
                                <div className="text-sm font-semibold text-[var(--text-secondary)]">Capacity Risk</div>
                                <Info className="w-4 h-4 text-[var(--text-muted)]" />
                              </div>
                              <div className={`text-4xl font-bold mb-2 ${
                                dashboardData.predictiveInsights.capacityRisk === 'HIGH' ? 'text-red-500' :
                                dashboardData.predictiveInsights.capacityRisk === 'MEDIUM' ? 'text-yellow-500' :
                                'text-green-500'
                              }`}>
                                {dashboardData.predictiveInsights.capacityRisk}
                              </div>
                              <div className="text-xs text-[var(--text-muted)] mt-2">
                                Based on creation vs completion trends
                              </div>
                            </motion.div>
                            
                            <motion.div
                              whileHover={{ scale: 1.05, y: -5 }}
                              className="p-6 rounded-xl bg-gradient-to-br from-blue-500/10 to-blue-500/5 border border-blue-500/20"
                            >
                              <div className="flex items-center justify-between mb-3">
                                <div className="text-sm font-semibold text-[var(--text-secondary)]">Workload Spike</div>
                                <Info className="w-4 h-4 text-[var(--text-muted)]" />
                              </div>
                              <div className={`text-4xl font-bold mb-2 ${
                                dashboardData.predictiveInsights.workloadSpikePrediction === 'HIGH' ? 'text-red-500' :
                                dashboardData.predictiveInsights.workloadSpikePrediction === 'MEDIUM' ? 'text-yellow-500' :
                                'text-green-500'
                              }`}>
                                {dashboardData.predictiveInsights.workloadSpikePrediction}
                              </div>
                              {dashboardData.predictiveInsights.predictedSpikeDays && (
                                <div className="text-xs text-[var(--text-muted)] mt-2">
                                  Predicted in {dashboardData.predictiveInsights.predictedSpikeDays} days
                                </div>
                              )}
                            </motion.div>
                          </div>

                          {/* Trend Indicators */}
                          <div className="grid grid-cols-2 gap-4">
                            <div className="p-4 rounded-xl bg-[var(--bg-muted)]/30 border border-white/10">
                              <div className="text-xs text-[var(--text-muted)] mb-2">Creation Rate Change</div>
                              <div className="flex items-center gap-2">
                                {dashboardData.predictiveInsights.trends.creationRateChange > 0 ? (
                                  <TrendingUp className="w-5 h-5 text-red-500" />
                                ) : (
                                  <TrendingDown className="w-5 h-5 text-green-500" />
                                )}
                                <span className={`text-lg font-bold ${
                                  dashboardData.predictiveInsights.trends.creationRateChange > 0 ? 'text-red-500' : 'text-green-500'
                                }`}>
                                  {Math.abs(dashboardData.predictiveInsights.trends.creationRateChange).toFixed(1)}%
                                </span>
                              </div>
                            </div>
                            <div className="p-4 rounded-xl bg-[var(--bg-muted)]/30 border border-white/10">
                              <div className="text-xs text-[var(--text-muted)] mb-2">Completion Rate Change</div>
                              <div className="flex items-center gap-2">
                                {dashboardData.predictiveInsights.trends.completionRateChange > 0 ? (
                                  <TrendingUp className="w-5 h-5 text-green-500" />
                                ) : (
                                  <TrendingDown className="w-5 h-5 text-red-500" />
                                )}
                                <span className={`text-lg font-bold ${
                                  dashboardData.predictiveInsights.trends.completionRateChange > 0 ? 'text-green-500' : 'text-red-500'
                                }`}>
                                  {Math.abs(dashboardData.predictiveInsights.trends.completionRateChange).toFixed(1)}%
                                </span>
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </GlassPanel>
                </Card3D>
              </motion.div>
            )}

            {/* Recommended Actions - Enhanced */}
            {insights && insights.recommendedActions.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.6 }}
              >
                <Card3D intensity={10}>
                  <GlassPanel intensity="strong" className="p-6">
                    <div className="flex items-center justify-between mb-6">
                      <h2 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <Target className="w-6 h-6 text-primary-500" />
                        Recommended Actions
                      </h2>
                      <span className="text-xs text-[var(--text-muted)]">
                        {insights.recommendedActions.length} action{insights.recommendedActions.length !== 1 ? 's' : ''}
                      </span>
                    </div>
                    <div className="space-y-4">
                      {insights.recommendedActions.map((action, idx) => (
                        <motion.div
                          key={idx}
                          initial={{ opacity: 0, x: -20 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: idx * 0.1 }}
                          whileHover={{ scale: 1.02, x: 5 }}
                        >
                          <ActionCard action={action} />
                        </motion.div>
                      ))}
                    </div>
                  </GlassPanel>
                </Card3D>
              </motion.div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

function KPICard({ 
  label, 
  value, 
  icon: Icon, 
  trend,
  color = 'primary',
  animated = false,
  progress
}: { 
  label: string; 
  value: string | number; 
  icon: any; 
  trend: 'up' | 'down' | null;
  color?: string;
  animated?: boolean;
  progress?: number;
}) {
  const colorClasses = {
    primary: 'text-primary-500 bg-primary-500/10 border-primary-500/20',
    blue: 'text-blue-500 bg-blue-500/10 border-blue-500/20',
    green: 'text-green-500 bg-green-500/10 border-green-500/20',
    red: 'text-red-500 bg-red-500/10 border-red-500/20',
    yellow: 'text-yellow-500 bg-yellow-500/10 border-yellow-500/20',
  };

  return (
    <motion.div
      className={`p-5 rounded-xl border ${colorClasses[color as keyof typeof colorClasses]} backdrop-blur-sm`}
      whileHover={{ scale: 1.05 }}
    >
      <div className="flex items-center justify-between mb-3">
        <div className={`p-2 rounded-lg ${colorClasses[color as keyof typeof colorClasses].split(' ')[1]}`}>
          <Icon className={`w-5 h-5 ${colorClasses[color as keyof typeof colorClasses].split(' ')[0]}`} />
        </div>
        {trend && (
          <motion.div
            animate={{ y: [0, -3, 0] }}
            transition={{ duration: 1.5, repeat: Infinity }}
          >
            {trend === 'up' ? (
              <TrendingUp className="w-5 h-5 text-green-500" />
            ) : (
              <TrendingDown className="w-5 h-5 text-red-500" />
            )}
          </motion.div>
        )}
      </div>
      <div className="text-3xl font-bold text-[var(--text-primary)] mb-1">
        {animated && typeof value === 'number' ? <AnimatedNumber value={value} /> : value}
      </div>
      <div className="text-xs text-[var(--text-secondary)] mb-2">{label}</div>
      {progress !== undefined && (
        <div className="h-2 rounded-full bg-white/10 overflow-hidden mt-2">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${Math.min(progress, 100)}%` }}
            transition={{ duration: 1, delay: 0.3 }}
            className={`h-full rounded-full ${
              progress >= 80 ? 'bg-green-500' :
              progress >= 60 ? 'bg-blue-500' :
              progress >= 40 ? 'bg-yellow-500' :
              'bg-red-500'
            }`}
          />
        </div>
      )}
    </motion.div>
  );
}

function DepartmentCard({ 
  department, 
  insights 
}: { 
  department: CEODashboardData['departmentIntelligence'][0];
  insights?: CEOInsights['departmentInsights'][string];
}) {
  const healthColor = 
    department.overdueRatio > 20 ? 'text-red-500' :
    department.overdueRatio > 10 ? 'text-yellow-500' :
    'text-green-500';

  const healthBg = 
    department.overdueRatio > 20 ? 'bg-red-500/10 border-red-500/30' :
    department.overdueRatio > 10 ? 'bg-yellow-500/10 border-yellow-500/30' :
    'bg-green-500/10 border-green-500/30';

  return (
    <motion.div
      whileHover={{ scale: 1.02, y: -5 }}
      className={`p-5 rounded-xl border ${healthBg} backdrop-blur-sm`}
    >
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-bold text-lg text-[var(--text-primary)]">{department.departmentName}</h3>
        <span className={`text-sm font-bold px-3 py-1 rounded-full ${healthColor} bg-black/20`}>
          {department.overdueRatio.toFixed(1)}% overdue
        </span>
      </div>
      <div className="grid grid-cols-3 gap-4 mb-4">
        <div className="text-center p-3 rounded-lg bg-black/20">
          <div className="text-xs text-[var(--text-muted)] mb-1">Active</div>
          <div className="text-2xl font-bold text-primary-500">
            <AnimatedNumber value={department.activeTicketCount} />
          </div>
        </div>
        <div className="text-center p-3 rounded-lg bg-black/20">
          <div className="text-xs text-[var(--text-muted)] mb-1">Completed</div>
          <div className="text-2xl font-bold text-green-500">
            <AnimatedNumber value={department.completedTicketCount} />
          </div>
        </div>
        <div className="text-center p-3 rounded-lg bg-black/20">
          <div className="text-xs text-[var(--text-muted)] mb-1">Avg Time</div>
          <div className="text-lg font-bold">{department.averageResolutionHours.toFixed(1)}h</div>
        </div>
      </div>
      
      {/* Backlog Trend */}
      <div className="mb-4 p-3 rounded-lg bg-black/20">
        <div className="text-xs text-[var(--text-muted)] mb-2">Backlog Trend (This Week)</div>
        <div className="flex items-center justify-between">
          <span className="text-sm text-[var(--text-secondary)]">
            Created: {department.backlogTrend.createdThisWeek}
          </span>
          <span className="text-sm text-[var(--text-secondary)]">
            Completed: {department.backlogTrend.completedThisWeek}
          </span>
          <span className={`text-sm font-bold ${
            department.backlogTrend.netChange > 0 ? 'text-red-500' : 'text-green-500'
          }`}>
            {department.backlogTrend.netChange > 0 ? '+' : ''}{department.backlogTrend.netChange}
          </span>
        </div>
      </div>

      {insights && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="mt-4 pt-4 border-t border-white/10"
        >
          <div className="flex items-start gap-2">
            <Info className="w-4 h-4 text-accent-500 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-[var(--text-muted)] mb-1">Bottleneck Analysis</p>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{insights.bottleneckReason}</p>
            </div>
          </div>
        </motion.div>
      )}
    </motion.div>
  );
}

function PersonCard({ 
  person, 
  type 
}: { 
  person: CEODashboardData['peopleIntelligence']['overloaded'][0] | CEODashboardData['peopleIntelligence']['underutilized'][0];
  type: 'overloaded' | 'underutilized';
}) {
  return (
    <motion.div
      whileHover={{ scale: 1.02, x: 5 }}
      className={`p-4 rounded-xl border backdrop-blur-sm ${
        type === 'overloaded' 
          ? 'bg-red-500/10 border-red-500/30' 
          : 'bg-yellow-500/10 border-yellow-500/30'
      }`}
    >
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1">
          <div className="font-bold text-[var(--text-primary)] mb-1">{person.name}</div>
          <div className="text-xs text-[var(--text-muted)]">{person.departmentName}</div>
        </div>
        <div className="text-right">
          <div className={`text-2xl font-bold ${
            type === 'overloaded' ? 'text-red-500' : 'text-yellow-500'
          }`}>
            <AnimatedNumber value={person.activeTicketCount} />
          </div>
          <div className="text-xs text-[var(--text-muted)]">active tickets</div>
        </div>
      </div>
      
      <div className="grid grid-cols-2 gap-2 mt-3">
        <div className="p-2 rounded-lg bg-black/20">
          <div className="text-xs text-[var(--text-muted)]">Total</div>
          <div className="text-sm font-bold">{person.totalTicketCount}</div>
        </div>
        <div className="p-2 rounded-lg bg-black/20">
          <div className="text-xs text-[var(--text-muted)]">Completed</div>
          <div className="text-sm font-bold text-green-500">{person.completedTicketCount}</div>
        </div>
      </div>

      {person.overdueTicketCount > 0 && (
        <div className="mt-3 p-2 rounded-lg bg-red-500/20 border border-red-500/30">
          <div className="text-xs text-red-400 font-semibold">
            ⚠️ {person.overdueTicketCount} overdue ticket{person.overdueTicketCount !== 1 ? 's' : ''}
          </div>
        </div>
      )}

      {type === 'overloaded' && 'severity' in person && (
        <div className="mt-2">
          <span className={`text-xs px-2 py-1 rounded-full ${
            person.severity === 'CRITICAL' 
              ? 'bg-red-500/20 text-red-400' 
              : 'bg-yellow-500/20 text-yellow-400'
          }`}>
            {person.severity} OVERLOAD
          </span>
        </div>
      )}
    </motion.div>
  );
}

function ActionCard({ action }: { action: CEOInsights['recommendedActions'][0] }) {
  const priorityColor = 
    action.priority === 'HIGH' ? 'border-red-500/50 bg-red-500/10' :
    action.priority === 'MEDIUM' ? 'border-yellow-500/50 bg-yellow-500/10' :
    'border-blue-500/50 bg-blue-500/10';

  return (
    <motion.div
      whileHover={{ scale: 1.02, x: 5 }}
      className={`p-5 rounded-xl border ${priorityColor} backdrop-blur-sm`}
    >
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-primary-500/20">
            <Lightbulb className="w-5 h-5 text-primary-400" />
          </div>
          <h3 className="font-bold text-lg text-[var(--text-primary)]">{action.title}</h3>
        </div>
        <span className={`text-xs px-3 py-1 rounded-full font-semibold ${
          action.priority === 'HIGH' ? 'bg-red-500/20 text-red-400' :
          action.priority === 'MEDIUM' ? 'bg-yellow-500/20 text-yellow-400' :
          'bg-blue-500/20 text-blue-400'
        }`}>
          {action.priority}
        </span>
      </div>
      <p className="text-sm text-[var(--text-secondary)] leading-relaxed mb-3">
        {action.description}
      </p>
      {action.department && (
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <Building2 className="w-3 h-3" />
          <span>Department: {action.department}</span>
        </div>
      )}
      <motion.div
        className="flex items-center gap-2 mt-4 text-xs text-primary-400"
        whileHover={{ x: 5 }}
      >
        <span>View details</span>
        <ArrowRight className="w-3 h-3" />
      </motion.div>
    </motion.div>
  );
}
