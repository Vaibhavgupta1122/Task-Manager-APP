'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { useAuthStore } from '@/lib/store';
import { productivityAPI, type DailyProductivity } from '@/lib/api';
// Removed getISTTime import - using local time with IST timezone instead
import { 
  Clock, 
  Coffee, 
  TrendingUp, 
  Calendar,
  RefreshCw,
  Loader2,
  CheckCircle2,
  PauseCircle,
  PlayCircle,
  X
} from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import AnimatedBackground from '@/components/ui/AnimatedBackground';
import Card3D from '@/components/ui/Card3D';
import GlassPanel from '@/components/ui/GlassPanel';
import Button3D from '@/components/ui/Button3D';
import Modal3D from '@/components/ui/Modal3D';

export const dynamic = 'force-dynamic';

function formatTime(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  
  if (hours > 0) {
    return `${hours}h ${minutes}m ${secs}s`;
  } else if (minutes > 0) {
    return `${minutes}m ${secs}s`;
  } else {
    return `${secs}s`;
  }
}

function formatHours(hours: number): string {
  const wholeHours = Math.floor(hours);
  const minutes = Math.floor((hours - wholeHours) * 60);
  
  if (wholeHours > 0) {
    return `${wholeHours}h ${minutes}m`;
  } else {
    return `${minutes}m`;
  }
}

export default function ProductivityPage() {
  const router = useRouter();
  const authUser = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const [productivityData, setProductivityData] = useState<DailyProductivity | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sessionEnsuredRef = useRef(false);
  const refreshIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const [showBreakPopup, setShowBreakPopup] = useState(false);
  const breakPopupShownRef = useRef(false);
  const breakTimeCheckIntervalRef = useRef<NodeJS.Timeout | null>(null);

  const checkAuth = useCallback(() => {
    if (typeof window === 'undefined') return false;
    
    const storedToken = localStorage.getItem('access_token');
    const storedUser = localStorage.getItem('user');
    
    const hasToken = token || (storedToken && storedToken.trim().length > 0);
    const hasUser = authUser || (storedUser && storedUser !== 'null' && storedUser !== 'undefined');

    if (!hasToken || !hasUser) {
      router.replace('/login');
      return false;
    }

    return true;
  }, [token, authUser, router]);

  const isLoadingRef = useRef(false);
  
  const loadProductivity = useCallback(async (skipSessionCheck = false) => {
    // Prevent multiple simultaneous calls using ref instead of state
    if (isLoadingRef.current && !skipSessionCheck) return;
    
    isLoadingRef.current = true;
    
    try {
      if (!skipSessionCheck) {
        setLoading(true);
      }
      setError(null);
      
      // CRITICAL: Ensure work session is active ONLY on initial load
      // Don't call this on every refresh to avoid unnecessary API calls
      if (!sessionEnsuredRef.current && !skipSessionCheck) {
        try {
          await productivityAPI.ensureWorkSessionActive();
          console.log('✅ Work session ensured active');
          sessionEnsuredRef.current = true;
        } catch (sessionErr: any) {
          console.warn('⚠️ Failed to ensure work session (non-blocking):', sessionErr.message || sessionErr);
          // Fallback: try /auth/me as backup
          try {
            const { authAPI } = await import('@/lib/api');
            await authAPI.getMe(true); // forceRefresh to bypass cache
            sessionEnsuredRef.current = true;
          } catch (authErr: any) {
            console.warn('⚠️ Fallback /auth/me also failed:', authErr.message || authErr);
          }
        }
      }
      
      const data = await productivityAPI.getDaily();
      setProductivityData(data);
    } catch (err: any) {
      console.error('Error loading productivity:', err);
      setError(err.message || 'Failed to load productivity data');
    } finally {
      isLoadingRef.current = false;
      if (!skipSessionCheck) {
        setLoading(false);
      }
    }
  }, []); // No dependencies to prevent recreation

  // Initial load and auth check - only run once on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const timer = setTimeout(() => {
      if (checkAuth()) {
        loadProductivity();
      }
    }, 200);

    return () => {
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Only run once on mount

  // Auto-refresh interval - only refresh data, don't check session again
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!checkAuth()) return;

    // Only start auto-refresh after initial load is complete
    if (!productivityData) return;

    // Clear any existing interval
    if (refreshIntervalRef.current) {
      clearInterval(refreshIntervalRef.current);
    }

    // Set up auto-refresh every 30 seconds (increased from 10 to reduce load)
    // Only refresh if page is visible and not currently loading
    refreshIntervalRef.current = setInterval(() => {
      if (document.visibilityState === 'visible' && !isLoadingRef.current && !refreshing) {
        loadProductivity(true); // Skip session check on refresh
      }
    }, 30000); // Refresh every 30 seconds

    return () => {
      if (refreshIntervalRef.current) {
        clearInterval(refreshIntervalRef.current);
        refreshIntervalRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productivityData]); // Only re-run when productivityData changes (initial load complete)

  // Request notification permission on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    
    // Request notification permission
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().then((permission) => {
        if (permission === 'granted') {
          console.log('✅ Browser notification permission granted for break time reminders');
        }
      });
    }
  }, []);

  // Break time popup - show at 1 PM IST (break time: 1 PM - 2 PM)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!checkAuth()) return;

    const checkBreakTime = async () => {
      try {
        // Use local time with IST timezone - no API call needed
        const now = new Date();
        const istTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
        
        // Get IST hour and minute using Intl.DateTimeFormat
        const istParts = new Intl.DateTimeFormat('en-US', {
          hour: 'numeric',
          minute: 'numeric',
          hour12: false,
          timeZone: 'Asia/Kolkata'
        }).formatToParts(istTime);
        
        const hourPart = istParts.find(part => part.type === 'hour');
        const minutePart = istParts.find(part => part.type === 'minute');
        
        const hour = hourPart ? parseInt(hourPart.value) : 0;
        const minute = minutePart ? parseInt(minutePart.value) : 0;
        
        // Shift: 9:30 AM - 6:30 PM IST
        // Break: 1 PM - 2 PM IST
        const isWithinShift = (hour > 9 || (hour === 9 && minute >= 30)) && 
                              (hour < 18 || (hour === 18 && minute <= 30));
        
        // Check if it's exactly 1:00 PM or within break time (1 PM - 2 PM IST)
        const isBreakTime = hour === 13; // 1:00 PM - 1:59 PM IST (13:00 - 13:59)
        const isExactly1PM = hour === 13 && minute === 0; // Exactly 1:00 PM
        
        // Show popup during break time (1 PM - 2 PM) if within shift hours and not already shown today
        // Also check localStorage to persist across page refreshes
        const todayKey = `break_popup_${istTime.toISOString().split('T')[0]}`;
        const alreadyShownToday = localStorage.getItem(todayKey) === 'true';
        
        // Show browser notification at exactly 1:00 PM
        if (isWithinShift && isExactly1PM && 'Notification' in window && Notification.permission === 'granted') {
          try {
            const notification = new Notification('☕ Break Time Reminder', {
              body: 'It\'s 1:00 PM! Time for your break (1:00 PM - 2:00 PM IST)',
              icon: '/favicon.ico',
              badge: '/favicon.ico',
              tag: 'break-time-reminder',
              requireInteraction: false,
            });
            
            notification.onclick = () => {
              window.focus();
              setShowBreakPopup(true);
              notification.close();
            };
            
            // Auto-close notification after 10 seconds
            setTimeout(() => {
              notification.close();
            }, 10000);
            
            console.log('✅ Break time notification sent at 1:00 PM IST');
          } catch (error) {
            console.error('Error showing notification:', error);
          }
        }
        
        if (isWithinShift && isBreakTime && !breakPopupShownRef.current && !alreadyShownToday) {
          setShowBreakPopup(true);
          breakPopupShownRef.current = true;
          localStorage.setItem(todayKey, 'true');
        }
      } catch (error) {
        console.error('Error checking break time:', error);
        // Fallback: use local time if IST API fails
        const now = new Date();
        const hour = now.getHours();
        const minute = now.getMinutes();
        const isWithinShift = (hour > 9 || (hour === 9 && minute >= 30)) && 
                              (hour < 18 || (hour === 18 && minute <= 30));
        const isBreakTime = hour === 13; // 1:00 PM - 1:59 PM (13:00 - 13:59)
        const isExactly1PM = hour === 13 && minute === 0;
        const todayKey = `break_popup_${now.toISOString().split('T')[0]}`;
        const alreadyShownToday = localStorage.getItem(todayKey) === 'true';
        
        // Show notification at exactly 1 PM
        if (isWithinShift && isExactly1PM && 'Notification' in window && Notification.permission === 'granted') {
          try {
            new Notification('☕ Break Time Reminder', {
              body: 'It\'s 1:00 PM! Time for your break (1:00 PM - 2:00 PM IST)',
              icon: '/favicon.ico',
              tag: 'break-time-reminder',
            });
          } catch (error) {
            console.error('Error showing notification:', error);
          }
        }
        
        if (isWithinShift && isBreakTime && !breakPopupShownRef.current && !alreadyShownToday) {
          setShowBreakPopup(true);
          breakPopupShownRef.current = true;
          localStorage.setItem(todayKey, 'true');
        }
      }
    };

    // Check immediately
    checkBreakTime();

    // Check every minute for break time
    breakTimeCheckIntervalRef.current = setInterval(checkBreakTime, 60000);

    return () => {
      if (breakTimeCheckIntervalRef.current) {
        clearInterval(breakTimeCheckIntervalRef.current);
        breakTimeCheckIntervalRef.current = null;
      }
    };
  }, [checkAuth]);

  const refreshData = useCallback(async () => {
    if (refreshing) return; // Prevent multiple simultaneous refreshes
    
    try {
      setRefreshing(true);
      await loadProductivity(true); // Skip session check on manual refresh
    } catch (err: any) {
      console.error('Error refreshing productivity:', err);
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, loadProductivity]);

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
            <p className="text-[var(--text-secondary)]">Loading productivity data...</p>
          </GlassPanel>
        </Card3D>
      </div>
    );
  }

  if (error && !productivityData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-base)]">
        <Card3D intensity={8}>
          <GlassPanel intensity="medium" className="p-8 text-center max-w-md">
            <p className="text-red-600 dark:text-red-400 mb-4 font-semibold">{error}</p>
            <Button3D onClick={() => loadProductivity()} variant="primary">
              Retry
            </Button3D>
          </GlassPanel>
        </Card3D>
      </div>
    );
  }

  const stateConfig = {
    WORKING: {
      icon: PlayCircle,
      label: 'Working',
      color: 'text-green-500',
      bgColor: 'bg-green-500/10',
      borderColor: 'border-green-500/20'
    },
    ON_BREAK: {
      icon: PauseCircle,
      label: 'On Break',
      color: 'text-yellow-500',
      bgColor: 'bg-yellow-500/10',
      borderColor: 'border-yellow-500/20'
    },
    IDLE: {
      icon: CheckCircle2,
      label: 'Idle',
      color: 'text-gray-500',
      bgColor: 'bg-gray-500/10',
      borderColor: 'border-gray-500/20'
    }
  };

  const currentState = productivityData?.currentState || 'IDLE';
  const stateInfo = stateConfig[currentState];
  const StateIcon = stateInfo.icon;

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
                  Daily Productivity
                </p>
                <h1 className="text-4xl font-bold bg-gradient-to-r from-primary-600 via-primary-500 to-accent-500 bg-clip-text text-transparent">
                  Productivity Tracker
                </h1>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">
                  Automatic tracking of work time and breaks
                </p>
              </div>
              <Button3D 
                onClick={refreshData} 
                variant="secondary" 
                disabled={refreshing}
              >
                {refreshing ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4 mr-2" />
                )}
                Refresh
              </Button3D>
            </motion.div>

            {/* Current State */}
            {productivityData && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
              >
                <Card3D intensity={10}>
                  <GlassPanel intensity="strong" className="p-6">
                    <div className={`flex items-center justify-between p-6 rounded-xl border ${stateInfo.bgColor} ${stateInfo.borderColor}`}>
                      <div className="flex items-center gap-4">
                        <StateIcon className={`w-12 h-12 ${stateInfo.color}`} />
                        <div>
                          <p className="text-sm text-[var(--text-muted)] mb-1">Current Status</p>
                          <p className={`text-2xl font-bold ${stateInfo.color}`}>{stateInfo.label}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-[var(--text-muted)] mb-1">Date</p>
                        <p className="text-lg font-semibold text-[var(--text-primary)]">
                          {new Date(productivityData.date).toLocaleDateString('en-US', { 
                            weekday: 'long', 
                            year: 'numeric', 
                            month: 'long', 
                            day: 'numeric' 
                          })}
                        </p>
                      </div>
                    </div>
                  </GlassPanel>
                </Card3D>
              </motion.div>
            )}

            {/* Productivity Metrics */}
            {productivityData && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Total Work Time */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.2 }}
                >
                  <Card3D intensity={8}>
                    <GlassPanel intensity="medium" className="p-6">
                      <div className="flex items-center justify-between mb-4">
                        <Clock className="w-8 h-8 text-primary-500" />
                        <TrendingUp className="w-5 h-5 text-primary-400" />
                      </div>
                      <p className="text-sm text-[var(--text-muted)] mb-2">Total Work Time</p>
                      <p className="text-3xl font-bold text-[var(--text-primary)] mb-1">
                        {formatHours(productivityData.totalWorkHours)}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {formatTime(productivityData.totalWorkSeconds)} total
                      </p>
                    </GlassPanel>
                  </Card3D>
                </motion.div>

                {/* Total Break Time */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.3 }}
                >
                  <Card3D intensity={8}>
                    <GlassPanel intensity="medium" className="p-6">
                      <div className="flex items-center justify-between mb-4">
                        <Coffee className="w-8 h-8 text-yellow-500" />
                        <PauseCircle className="w-5 h-5 text-yellow-400" />
                      </div>
                      <p className="text-sm text-[var(--text-muted)] mb-2">Total Break Time</p>
                      <p className="text-3xl font-bold text-[var(--text-primary)] mb-1">
                        {formatHours(productivityData.totalBreakHours)}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {formatTime(productivityData.totalBreakSeconds)} total
                      </p>
                    </GlassPanel>
                  </Card3D>
                </motion.div>

                {/* Break Count */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.4 }}
                >
                  <Card3D intensity={8}>
                    <GlassPanel intensity="medium" className="p-6">
                      <div className="flex items-center justify-between mb-4">
                        <Calendar className="w-8 h-8 text-blue-500" />
                        <RefreshCw className="w-5 h-5 text-blue-400" />
                      </div>
                      <p className="text-sm text-[var(--text-muted)] mb-2">Break Count</p>
                      <p className="text-3xl font-bold text-[var(--text-primary)] mb-1">
                        {productivityData.breakCount}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {productivityData.breakCount === 1 ? 'break' : 'breaks'} today
                      </p>
                    </GlassPanel>
                  </Card3D>
                </motion.div>

                {/* First Login / Last Logout */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.5 }}
                >
                  <Card3D intensity={8}>
                    <GlassPanel intensity="medium" className="p-6">
                      <div className="flex items-center justify-between mb-4">
                        <CheckCircle2 className="w-8 h-8 text-green-500" />
                      </div>
                      <p className="text-sm text-[var(--text-muted)] mb-2">Session Times</p>
                      <div className="space-y-2">
                        {productivityData.firstLoginTime ? (
                          <div>
                            <p className="text-xs text-[var(--text-secondary)]">First Login</p>
                            <p className="text-sm font-semibold text-[var(--text-primary)]">
                              {new Date(productivityData.firstLoginTime).toLocaleTimeString('en-US', {
                                hour: '2-digit',
                                minute: '2-digit'
                              })}
                            </p>
                          </div>
                        ) : (
                          <p className="text-xs text-[var(--text-muted)]">No login today</p>
                        )}
                        {productivityData.lastLogoutTime && (
                          <div>
                            <p className="text-xs text-[var(--text-secondary)]">Last Logout</p>
                            <p className="text-sm font-semibold text-[var(--text-primary)]">
                              {new Date(productivityData.lastLogoutTime).toLocaleTimeString('en-US', {
                                hour: '2-digit',
                                minute: '2-digit'
                              })}
                            </p>
                          </div>
                        )}
                      </div>
                    </GlassPanel>
                  </Card3D>
                </motion.div>
              </div>
            )}

            {/* Info Card */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.6 }}
            >
              <Card3D intensity={8}>
                <GlassPanel intensity="medium" className="p-6">
                  <div className="flex items-start gap-4">
                    <div className="p-3 rounded-lg bg-primary-500/10">
                      <Clock className="w-6 h-6 text-primary-500" />
                    </div>
                    <div className="flex-1">
                      <h3 className="text-lg font-bold text-[var(--text-primary)] mb-2">
                        How Productivity Tracking Works
                      </h3>
                      <ul className="space-y-2 text-sm text-[var(--text-secondary)]">
                        <li className="flex items-start gap-2">
                          <span className="text-primary-500 mt-1">•</span>
                          <span><strong>Work Time:</strong> Automatically starts when you log in and stops when you log out</span>
                        </li>
                        <li className="flex items-start gap-2">
                          <span className="text-primary-500 mt-1">•</span>
                          <span><strong>Break Time:</strong> Automatically calculated from logout to next login</span>
                        </li>
                        <li className="flex items-start gap-2">
                          <span className="text-primary-500 mt-1">•</span>
                          <span><strong>Break Count:</strong> Increments each time you log out</span>
                        </li>
                        <li className="flex items-start gap-2">
                          <span className="text-primary-500 mt-1">•</span>
                          <span><strong>No Manual Actions:</strong> Everything is tracked automatically based on your login/logout activity</span>
                        </li>
                      </ul>
                    </div>
                  </div>
                </GlassPanel>
              </Card3D>
            </motion.div>
          </div>
        </main>
      </div>

      {/* Break Time Reminder Popup */}
      <Modal3D
        isOpen={showBreakPopup}
        onClose={() => setShowBreakPopup(false)}
        title="Break Time Reminder"
        size="md"
        showCloseButton={true}
      >
        <div className="p-6">
          <div className="flex items-center gap-4 mb-6">
            <div className="p-4 rounded-2xl bg-yellow-500/10 border border-yellow-500/20">
              <Coffee className="w-12 h-12 text-yellow-500" />
            </div>
            <div className="flex-1">
              <h3 className="text-2xl font-bold text-[var(--text-primary)] mb-2">
                It's Break Time! ☕
              </h3>
              <p className="text-sm text-[var(--text-secondary)]">
                Take a well-deserved break
              </p>
            </div>
          </div>

          <div className="space-y-4 mb-6">
            <div className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-soft)]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-semibold text-[var(--text-primary)]">Break Time</span>
                <span className="text-sm text-[var(--text-secondary)]">1 hour</span>
              </div>
              <p className="text-lg font-bold text-primary-500">1:00 PM - 2:00 PM IST</p>
            </div>

            <div className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-soft)]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-semibold text-[var(--text-primary)]">Shift Hours</span>
                <span className="text-sm text-[var(--text-secondary)]">Today</span>
              </div>
              <p className="text-lg font-bold text-[var(--text-primary)]">9:30 AM - 6:30 PM IST</p>
            </div>

            <div className="p-4 rounded-xl bg-blue-500/10 border border-blue-500/20">
              <p className="text-sm text-[var(--text-secondary)]">
                <strong className="text-[var(--text-primary)]">Note:</strong> Break time is automatically tracked. 
                Your break will be recorded when you log out and resume when you log back in.
              </p>
            </div>
          </div>

          <div className="flex gap-3">
            <Button3D
              onClick={() => setShowBreakPopup(false)}
              variant="primary"
              className="flex-1"
            >
              Got it!
            </Button3D>
          </div>
        </div>
      </Modal3D>
    </div>
  );
}

